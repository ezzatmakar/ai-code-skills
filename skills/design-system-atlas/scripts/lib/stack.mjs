// Stack detection (spec section 1.3, step 1).
//
// detectStack(root, files) returns
//   { name, summary, frameworks: [...], tailwind: { version, config }, files: {...} }
// where `name` is the project name (package.json, then composer.json, then
// pubspec.yaml, then the folder name) and `frameworks` lists every detected
// stack id in a fixed order. It reads manifests and a few marker files only;
// nothing is executed.

import { readFileSync } from "node:fs";
import path from "node:path";

const read = (root, rel) => {
  try { return readFileSync(path.join(root, rel), "utf8"); } catch { return null; }
};
const readJson = (root, rel) => {
  const s = read(root, rel);
  if (s === null) return null;
  try { return JSON.parse(s); } catch { return null; }
};

const ORDER = [
  "next", "react", "vue", "nuxt", "svelte", "sveltekit", "astro", "tailwind", "scss", "less",
  "styled-components", "emotion", "laravel", "filament", "wordpress-theme", "wordpress-block-theme",
  "headless-wordpress", "flutter",
];
const LABELS = {
  next: "Next.js", react: "React", vue: "Vue", nuxt: "Nuxt", svelte: "Svelte", sveltekit: "SvelteKit",
  astro: "Astro", tailwind: "Tailwind", scss: "SCSS", less: "Less", "styled-components": "styled-components",
  emotion: "Emotion", laravel: "Laravel", filament: "Filament", "wordpress-theme": "WordPress theme",
  "wordpress-block-theme": "WordPress block theme (theme.json)", "headless-wordpress": "Headless WordPress",
  flutter: "Flutter",
};

const HEADLESS_WP_RE = /wp-json\/wp\/v2|wp-json\/|wpgraphql|WPGraphQL|@faustwp|graphql-request[\s\S]{0,200}wordpress/i;

export function detectStack(root, files) {
  const set = new Set();
  const info = {};
  const pkg = readJson(root, "package.json");
  const composer = readJson(root, "composer.json");
  const pubspec = read(root, "pubspec.yaml");
  const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}), ...(pkg.peerDependencies || {}) } : {};
  const has = (name) => Object.prototype.hasOwnProperty.call(deps, name);
  const fileSet = new Set(files);

  if (pkg) info.packageJson = "package.json";
  if (composer) info.composerJson = "composer.json";
  if (pubspec !== null) info.pubspec = "pubspec.yaml";

  if (has("next")) set.add("next");
  if (has("react") || has("next")) set.add("react");
  if (has("vue") || has("nuxt")) set.add("vue");
  if (has("nuxt")) set.add("nuxt");
  if (has("svelte")) set.add("svelte");
  if (has("@sveltejs/kit")) set.add("sveltekit");
  if (has("astro")) set.add("astro");
  if (has("styled-components")) set.add("styled-components");
  if (has("@emotion/react") || has("@emotion/styled") || has("@emotion/css")) set.add("emotion");
  if (has("sass") || has("node-sass") || files.some((f) => /\.(scss|sass)$/.test(f))) set.add("scss");
  if (has("less") || files.some((f) => /\.less$/.test(f))) set.add("less");

  // Tailwind: version from the dependency range, or v4 markers in CSS.
  const twConfig = files.find((f) => /(^|\/)tailwind\.config\.(js|cjs|mjs|ts|cts|mts)$/.test(f)) || null;
  let twVersion = null;
  const twRange = deps.tailwindcss || deps["@tailwindcss/vite"] || deps["@tailwindcss/postcss"];
  if (twRange) {
    const m = String(twRange).match(/(\d+)/);
    twVersion = m ? Number(m[1]) : null;
    if (deps["@tailwindcss/vite"] || deps["@tailwindcss/postcss"]) twVersion = 4;
  }
  const cssFiles = files.filter((f) => /\.(css|pcss|postcss)$/.test(f));
  for (const f of cssFiles) {
    const s = read(root, f) || "";
    if (/@import\s+["']tailwindcss["']|@theme\s*(inline\s*)?\{/.test(s)) { twVersion = 4; info.tailwindCss = f; break; }
    if (!twVersion && /@tailwind\s+(base|components|utilities)/.test(s)) { twVersion = 3; info.tailwindCss = f; }
  }
  if (twConfig && !twVersion) twVersion = 3;
  if (twVersion || twConfig) set.add("tailwind");
  if (twConfig) info.tailwindConfig = twConfig;

  // Laravel and Filament.
  const req = composer ? { ...(composer.require || {}), ...(composer["require-dev"] || {}) } : {};
  if (req["laravel/framework"] || fileSet.has("artisan")) set.add("laravel");
  const filamentDir = files.some((f) => f.startsWith("app/Filament/"));
  const providers = files.filter((f) => f.endsWith(".php") && /Provider|Panel/.test(f));
  const colorProviders = providers.filter((f) => /->colors\s*\(/.test(read(root, f) || ""));
  if (req["filament/filament"] || filamentDir || colorProviders.length) set.add("filament");
  if (colorProviders.length) info.filamentProviders = colorProviders;

  // WordPress: a classic theme has style.css with a "Theme Name:" header;
  // a block theme also has theme.json.
  const styleCss = files.find((f) => /(^|\/)style\.css$/.test(f) && /Theme Name\s*:/i.test((read(root, f) || "").slice(0, 2000)));
  if (styleCss) { set.add("wordpress-theme"); info.styleCss = styleCss; }
  const themeJson = files.find((f) => /(^|\/)theme\.json$/.test(f));
  if (themeJson) {
    const tj = readJson(root, themeJson);
    if (tj && (tj.settings || tj.styles || tj.version)) { set.add("wordpress-block-theme"); info.themeJson = themeJson; }
  }

  // Headless WordPress: a JS app that calls the WP REST or GraphQL API.
  if (pkg) {
    if (has("@wordpress/api-fetch") || has("@faustwp/core") || has("@faustwp/cli")) set.add("headless-wordpress");
    else {
      const jsFiles = files.filter((f) => /\.(js|jsx|ts|tsx|mjs|vue|svelte)$/.test(f)).slice(0, 400);
      if (jsFiles.some((f) => HEADLESS_WP_RE.test(read(root, f) || ""))) set.add("headless-wordpress");
    }
  }

  // Flutter.
  if (pubspec !== null && /\bflutter\s*:/.test(pubspec)) set.add("flutter");
  const themeDart = files.filter((f) => f.endsWith(".dart") && /\bThemeData\s*\(|\bColorScheme\b|ThemeExtension</.test(read(root, f) || ""));
  if (themeDart.length) { set.add("flutter"); info.flutterTheme = themeDart; }

  // Project name.
  let name = null;
  if (pkg && typeof pkg.name === "string" && pkg.name) name = pkg.name;
  else if (composer && typeof composer.name === "string" && composer.name) name = composer.name;
  else if (pubspec) {
    const m = pubspec.match(/^name:\s*["']?([\w.-]+)/m);
    if (m) name = m[1];
  }
  if (!name && styleCss) {
    const m = (read(root, styleCss) || "").match(/Theme Name\s*:\s*(.+)/i);
    if (m) name = m[1].trim();
  }
  if (!name) name = path.basename(path.resolve(root));

  const frameworks = ORDER.filter((id) => set.has(id));
  const summary = frameworks
    .filter((id) => !(id === "react" && set.has("next")) && !(id === "vue" && set.has("nuxt")) && !(id === "svelte" && set.has("sveltekit")))
    .map((id) => (id === "tailwind" && twVersion ? `Tailwind v${twVersion}` : LABELS[id]))
    .join(" · ") || "Plain CSS / unknown";

  return {
    name,
    summary,
    frameworks,
    tailwind: { version: twVersion, config: twConfig },
    files: info,
  };
}
