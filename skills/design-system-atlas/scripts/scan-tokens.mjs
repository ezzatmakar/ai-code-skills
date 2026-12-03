#!/usr/bin/env node
// scan-tokens: collects every raw design value and every declared token of a
// project (spec section 1.3, steps 1 to 3) and writes a deterministic scan.json.
//
// Usage:
//   node scripts/scan-tokens.mjs <project-root> [--out <file>] [--json]
//
//   --out <file>  where to write scan.json
//                 (default: <project-root>/design-system-atlas/scan.json)
//   --json        print the scan to stdout instead of a summary
//
// Sources: CSS, SCSS and Less files; <style> blocks and style="" attributes in
// Vue, Svelte, HTML, Blade and PHP; JSX inline style={{...}}; styled-components
// and emotion templates; Tailwind class lists (className, class, :class, cn,
// clsx, cva, twMerge, @apply) resolved against the default theme and the
// project's tailwind.config.* / @theme; WordPress theme.json; Filament
// ->colors([...]); Flutter Color, Colors, TextStyle, EdgeInsets, BorderRadius,
// BoxShadow, Duration, Curves, ThemeData, ColorScheme and ThemeExtension.
//
// Zero dependencies, no network access, Node 18 or newer. Files are read,
// never executed.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { walkProject } from "./lib/walk.mjs";
import { detectStack } from "./lib/stack.mjs";
import { normalizeColor, parseColor, toHex, NAMED_COLORS } from "./lib/color.mjs";
import { toPx, toMs, formatPx, round } from "./lib/units.mjs";
import { parseCss, splitTop, modeOf, inThemeBlock } from "./lib/css.mjs";
import {
  lineIndex, matchBracket, classLiterals, styleBlocks, styleAttributes, jsxStyleObjects,
  styledTemplates, namedArgs, enclosingCall,
} from "./lib/extract.mjs";
import {
  parseTailwindConfig, themeBlockSections, buildTheme, resolveClass, screenVariants, rtlKind,
  readObjectLiteral, CSS_PHYSICAL, CSS_LOGICAL_RE, DEFAULT_COLORS,
} from "./lib/tailwind.mjs";
import { stableStringify, cmp } from "./lib/json.mjs";

export const TOOL = "design-system-atlas";
export const VERSION = "1.0.0";
export const CATEGORIES = [
  "color", "fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "spacing",
  "radius", "shadow", "border", "zIndex", "breakpoint", "duration", "easing",
];
const OCCURRENCE_CAP = 25;
const RTL_EVIDENCE_CAP = 40;

// ---------------------------------------------------------------------------
// Value normalization
// ---------------------------------------------------------------------------

const WEIGHT_NAMES = { thin: "100", hairline: "100", extralight: "200", light: "300", normal: "400", regular: "400", medium: "500", semibold: "600", bold: "700", extrabold: "800", black: "900" };
const EASING_KEYWORDS = new Set(["ease", "ease-in", "ease-out", "ease-in-out", "linear", "step-start", "step-end"]);
const FLUTTER_CURVES = {
  linear: "linear", ease: "cubic-bezier(0.25, 0.1, 0.25, 1)", easeIn: "cubic-bezier(0.42, 0, 1, 1)",
  easeOut: "cubic-bezier(0, 0, 0.58, 1)", easeInOut: "cubic-bezier(0.42, 0, 0.58, 1)",
  fastOutSlowIn: "cubic-bezier(0.4, 0, 0.2, 1)", easeOutCubic: "cubic-bezier(0.215, 0.61, 0.355, 1)",
  easeInOutCubic: "cubic-bezier(0.645, 0.045, 0.355, 1)", easeInCubic: "cubic-bezier(0.55, 0.055, 0.675, 0.19)",
  decelerate: "cubic-bezier(0, 0, 0.2, 1)", easeOutQuart: "cubic-bezier(0.165, 0.84, 0.44, 1)",
};

function normalizeShadowText(v) {
  return v
    .replace(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)/g, (c) => normalizeColor(c) || c)
    .replace(/(^|[\s,])0(?=[\s,]|$)/g, "$10px")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .trim()
    .toLowerCase();
}

export function normalizeFamily(v) {
  return splitTop(v, /,/)
    .map((f) => f.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean)
    .map((f) => (/\s/.test(f) ? `"${f}"` : f))
    .join(", ");
}

export function normalizeValue(category, raw) {
  if (raw === null || raw === undefined) return null;
  const v = String(raw).trim();
  if (!v || /^(inherit|initial|unset|revert|auto|none|normal|currentcolor|transparent)$/i.test(v)) {
    if (category === "color" && /^transparent$/i.test(v)) return null;
    if (category === "shadow" || category === "color" || category === "lineHeight" || category === "letterSpacing") return null;
    if (!(category === "fontWeight" && /^normal$/i.test(v))) return null;
  }
  if (/var\(|\$|calc\(|clamp\(|min\(|max\(|url\(/i.test(v) && category !== "fontFamily" && category !== "shadow") return null;
  if (/url\(/i.test(v)) return null;
  switch (category) {
    case "color": {
      const hex = normalizeColor(v);
      return hex && hex.length === 9 && hex.endsWith("00") ? null : hex;
    }
    case "spacing":
    case "border":
    case "breakpoint": {
      const px = toPx(v);
      if (px === null || px === 0) return null;
      return formatPx(Math.abs(px));
    }
    case "radius": {
      if (/^\d*\.?\d+%$/.test(v)) return v;
      const px = toPx(v);
      if (px === null || px === 0) return null;
      return formatPx(px);
    }
    case "fontSize": {
      const px = toPx(v);
      return px === null || px <= 0 ? null : formatPx(px);
    }
    case "letterSpacing": {
      const m = v.match(/^(-?\d*\.?\d+)em$/i);
      if (m) return `${round(parseFloat(m[1]), 3)}em`;
      const px = toPx(v);
      return px === null ? null : formatPx(px);
    }
    case "lineHeight": {
      if (/^-?\d*\.?\d+$/.test(v)) return String(round(parseFloat(v), 3));
      const pct = v.match(/^(\d*\.?\d+)%$/);
      if (pct) return String(round(parseFloat(pct[1]) / 100, 3));
      const px = toPx(v);
      return px === null ? null : formatPx(px);
    }
    case "fontWeight": {
      const w = WEIGHT_NAMES[v.toLowerCase()];
      if (w) return w;
      return /^\d{3}$/.test(v) && +v >= 100 && +v <= 1000 ? v : null;
    }
    case "fontFamily": {
      if (/var\(/.test(v)) return null;
      const f = normalizeFamily(v);
      return f || null;
    }
    case "shadow":
      if (/var\(/.test(v)) return null;
      return normalizeShadowText(v);
    case "zIndex":
      return /^-?\d+$/.test(v) ? String(parseInt(v, 10)) : null;
    case "duration": {
      const ms = toMs(v);
      return ms === null ? null : `${ms}ms`;
    }
    case "easing": {
      const lower = v.toLowerCase();
      if (EASING_KEYWORDS.has(lower)) return lower;
      const m = lower.match(/^cubic-bezier\(([^)]*)\)$/);
      if (m) {
        const nums = m[1].split(",").map((n) => parseFloat(n));
        if (nums.length === 4 && nums.every(Number.isFinite)) return `cubic-bezier(${nums.map((n) => round(n, 3)).join(", ")})`;
      }
      if (/^steps\(/.test(lower)) return lower.replace(/\s+/g, "");
      if (/^curves\.\w+$/i.test(v)) return v;
      return null;
    }
    default:
      return null;
  }
}

// Color-literal finder for free text (gradients, borders, shorthands).
const COLOR_LITERAL_RE = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|\b(?:rgba?|hsla?|oklch|oklab)\([^()]*\)/g;
const NAMED_RE = new RegExp(`\\b(${Object.keys(NAMED_COLORS).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

function colorAtoms(text, allowNamed) {
  const out = [];
  const t = text.trim();
  if (parseColor(t) && (allowNamed || !NAMED_COLORS[t.toLowerCase()]) && !/^transparent$/i.test(t)) return [t];
  for (const m of t.matchAll(COLOR_LITERAL_RE)) out.push(m[0]);
  if (allowNamed && !out.length) {
    const stripped = t.replace(/\([^()]*\)/g, " ");
    for (const m of stripped.matchAll(NAMED_RE)) out.push(m[0]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// CSS property classification
// ---------------------------------------------------------------------------

function propKind(prop) {
  if (/^(color|background-color|border(-top|-right|-bottom|-left|-inline|-block)?(-start|-end)?-color|outline-color|fill|stroke|caret-color|accent-color|text-decoration-color|column-rule-color|stop-color|flood-color)$/.test(prop)) return "color";
  if (/^(background|background-image)$/.test(prop)) return "color";
  if (/^(border(-top|-right|-bottom|-left|-inline|-block)?(-start|-end)?|outline)$/.test(prop)) return "borderShorthand";
  if (/^border(-top|-right|-bottom|-left|-inline|-block)?(-start|-end)?-width$/.test(prop)) return "border";
  if (prop === "font-family") return "fontFamily";
  if (prop === "font-size") return "fontSize";
  if (prop === "font-weight") return "fontWeight";
  if (prop === "line-height") return "lineHeight";
  if (prop === "letter-spacing") return "letterSpacing";
  if (prop === "font") return "fontShorthand";
  if (/^((margin|padding)(-top|-right|-bottom|-left|-inline|-block)?(-start|-end)?|gap|row-gap|column-gap|grid-gap|grid-row-gap|grid-column-gap)$/.test(prop)) return "spacing";
  if (/^border(-top-left|-top-right|-bottom-left|-bottom-right|-start-start|-start-end|-end-start|-end-end)?-radius$/.test(prop)) return "radius";
  if (prop === "box-shadow") return "shadow";
  if (prop === "z-index") return "zIndex";
  if (/^(transition|animation)-duration$/.test(prop)) return "duration";
  if (/^(transition|animation)-timing-function$/.test(prop)) return "easing";
  if (prop === "transition" || prop === "animation") return "motion";
  return null;
}

function colorRole(prop) {
  if (/^(background|bg-|from-|via-|to-)|background/.test(prop)) return "bg";
  if (/^(color|text-|fill|stroke|caret|placeholder|decoration)/.test(prop)) return "text";
  if (/border|divide|ring|outline/.test(prop)) return "border";
  return "other";
}

const COLOR_NAME_HINT = /color|colour|bg|background|foreground|fg\b|surface|primary|secondary|accent|muted|destructive|danger|success|warning|info|ink|paper|brand|ring|card|popover|chart|border|line|text|neutral|gray|grey|slate|blue|red|green|yellow|orange|purple|pink|teal|indigo|violet|amber|emerald|cyan|sky|rose|lime|stone|zinc/i;

export function inferCategory(name, resolved) {
  const n = name.toLowerCase();
  const v = String(resolved || "").trim();
  if (/^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+%?)?$/.test(v)) return "color";
  if (/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(v) && COLOR_NAME_HINT.test(n)) return "color";
  if (parseColor(v) && !(NAMED_COLORS[v.toLowerCase()] && !COLOR_NAME_HINT.test(n))) return "color";
  if (/font-?size|^(--)?text-(2xs|xs|sm|base|md|lg|xl|\dxl)$|--fs-|size--?(xs|sm|md|lg|xl)|font-size/.test(n)) return "fontSize";
  if (/weight/.test(n)) return "fontWeight";
  if (/family|font-(sans|serif|mono|body|heading|display|base)|^(--)?font$/.test(n)) return "fontFamily";
  if (/line-?height|leading/.test(n)) return "lineHeight";
  if (/letter|tracking/.test(n)) return "letterSpacing";
  if (/radius|rounded|radii|corner/.test(n)) return "radius";
  if (/shadow|elevation/.test(n)) return "shadow";
  if (/duration|speed|delay|timing$/.test(n) && toMs(v) !== null) return "duration";
  if (/ease|easing|curve/.test(n)) return "easing";
  if (/breakpoint|screen|^--bp-|--bp-/.test(n)) return "breakpoint";
  if (/z-?index|(^|-)z-|layer/.test(n) && /^-?\d+$/.test(v)) return "zIndex";
  if (/border-?width|stroke-?width/.test(n)) return "border";
  if (/space|spacing|gap|gutter|pad|margin|inset|^--s-\d|size/.test(n) && toPx(v) !== null) return "spacing";
  if (toMs(v) !== null) return "duration";
  if (/^cubic-bezier\(/.test(v)) return "easing";
  return null;
}

// ---------------------------------------------------------------------------
// Component naming
// ---------------------------------------------------------------------------

export function kindOf(name) {
  const n = String(name || "");
  if (/button|btn|cta\b/i.test(n)) return "button";
  if (/input|textfield|textarea|select|checkbox|radio|switch|field|formcontrol|form-control/i.test(n)) return "input";
  if (/modal|dialog|drawer|popover|sheet(?!s)/i.test(n)) return "modal";
  if (/toast|snackbar|alert|notification|notice/i.test(n)) return "toast";
  if (/tabs?$|tablist|tab-|segmented/i.test(n)) return "tabs";
  if (/badge|tag|chip|pill|label$/i.test(n)) return "badge";
  if (/card|tile|panel/i.test(n)) return "card";
  if (/nav|navbar|menu|sidebar|breadcrumb|pagination|header|topbar/i.test(n)) return "nav";
  if (/table|datagrid|datatable/i.test(n)) return "table";
  return null;
}

const slug = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";

// ---------------------------------------------------------------------------
// The scanner
// ---------------------------------------------------------------------------

const CSS_EXT = /\.(css|scss|sass|less|pcss|postcss)$/i;
const MARKUP_EXT = /\.(vue|svelte|html?|astro|php)$/i;
const JS_EXT = /\.(jsx?|tsx?|mjs|cjs|mts|cts)$/i;
const TW_CONFIG_RE = /(^|\/)tailwind\.config\.(js|cjs|mjs|ts|cts|mts)$/;

// options.onFile(file), when given, runs before each file is processed. The
// selftest uses it to make one file fail and check that the scan goes on.
export function scanProject(rootArg, { onFile = null } = {}) {
  const root = path.resolve(rootArg);
  const { files, skipped } = walkProject(root);
  const stack = detectStack(root, files);
  const cache = new Map();
  const read = (f) => {
    if (!cache.has(f)) {
      let s = "";
      try { s = readFileSync(path.join(root, f), "utf8"); } catch { s = ""; }
      cache.set(f, s);
    }
    return cache.get(f);
  };
  const linesOf = new Map();
  const lineFn = (f) => {
    if (!linesOf.has(f)) linesOf.set(f, lineIndex(read(f)));
    return linesOf.get(f);
  };

  // A file that an extractor cannot handle is recorded in `errors`, with the
  // error, and the scan goes on: one bad file never aborts a run.
  const errors = [];
  const fail = (file, err) => {
    const error = String((err && err.message) || err).split("\n")[0].slice(0, 300);
    if (!errors.some((e) => e.file === file && e.error === error)) errors.push({ file: String(file), error });
  };
  const guard = (file, fn) => {
    try {
      if (onFile) onFile(file);
      fn();
    } catch (err) {
      fail(file, err);
    }
  };
  // Literals that parse but are almost certainly a mistake, for find-drift's
  // suspicious-value rule: a six-digit Flutter Color(0xRRGGBB) has alpha 0.
  const suspicious = [];
  const declared = [];
  const values = {};
  for (const c of CATEGORIES) values[c] = new Map();
  const pairs = [];
  const rtl = { physical: 0, logical: 0, evidence: [] };
  const fileStats = new Map();
  const cssRules = [];
  const dark = { declared: 0, classes: 0 };
  const copyPaste = new Map();
  let unresolved = 0;

  // ---- phase 1: parse style sources and collect declarations --------------

  const cssSources = []; // { file, decls, rules, atStatements, origin }
  const addCssSource = (file, text, baseLine, origin, rootSelector = null) => {
    const parsed = parseCss(text, { baseLine, rootSelector, lineComments: /\.(scss|sass|less)$/i.test(file) || origin === "styled" });
    cssSources.push({ file, origin, ...parsed });
  };

  for (const f of files) guard(f, () => {
    if (CSS_EXT.test(f)) addCssSource(f, read(f), 1, "css");
    else if (MARKUP_EXT.test(f)) {
      const src = read(f);
      const ln = lineFn(f);
      for (const b of styleBlocks(src)) addCssSource(f, b.text, ln(b.offset), "style-block");
      for (const a of styleAttributes(src)) addCssSource(f, a.text, ln(a.offset), "style-attr", `<${a.tag || "element"} style>`);
    } else if (JS_EXT.test(f) && !TW_CONFIG_RE.test(f)) {
      const src = read(f);
      if (!/styled|css`|createGlobalStyle|injectGlobal|keyframes`/.test(src)) return;
      const ln = lineFn(f);
      for (const t of styledTemplates(src)) {
        if (t.kind === "keyframes") continue;
        const sel = t.name ? t.name : t.element ? `styled.${t.element}` : t.kind;
        addCssSource(f, t.text, ln(t.offset), "styled", t.kind === "createGlobalStyle" || t.kind === "injectGlobal" ? null : sel);
      }
    }
  });

  const pushDeclared = (d) => {
    declared.push(d);
    if (d.mode === "dark") dark.declared += 1;
  };

  // CSS custom properties, SCSS $vars and Less @vars.
  const v4Decls = [];
  for (const s of cssSources) guard(s.file, () => {
    for (const d of s.decls) {
      if (!/^(--|\$|@)/.test(d.prop)) continue;
      const mode = modeOf(d.selector, d.atrules);
      const v4 = inThemeBlock(d.atrules);
      const source = d.prop.startsWith("$") ? "scss" : d.prop.startsWith("@") ? "less" : v4 ? "tailwind-v4" : "css";
      if (v4) v4Decls.push({ name: d.prop, value: d.value, line: d.line });
      pushDeclared({ name: d.prop, value: d.value, mode, source, file: s.file, line: d.line, selector: d.selector || null });
    }
  });

  // Tailwind config (never executed).
  let twSections = null;
  if (stack.tailwind.config) guard(stack.tailwind.config, () => {
    const parsed = parseTailwindConfig(read(stack.tailwind.config));
    twSections = parsed.sections;
    const CAT = { colors: "color", spacing: "spacing", radius: "radius", fontSize: "fontSize", fontFamily: "fontFamily", fontWeight: "fontWeight", lineHeight: "lineHeight", letterSpacing: "letterSpacing", shadow: "shadow", screens: "breakpoint", duration: "duration", ease: "easing", zIndex: "zIndex", borderWidth: "border" };
    const SEC = { colors: "colors", spacing: "spacing", radius: "borderRadius", fontSize: "fontSize", fontFamily: "fontFamily", fontWeight: "fontWeight", lineHeight: "lineHeight", letterSpacing: "letterSpacing", shadow: "boxShadow", screens: "screens", duration: "transitionDuration", ease: "transitionTimingFunction", zIndex: "zIndex", borderWidth: "borderWidth" };
    for (const [section, entries] of Object.entries(twSections)) {
      for (const [key, e] of Object.entries(entries)) {
        pushDeclared({ name: `tw.${SEC[section]}.${key}`, value: e.value, mode: "light", source: "tailwind", file: stack.tailwind.config, line: e.line, category: CAT[section] });
      }
    }
  });
  if (v4Decls.length) {
    const { sections } = themeBlockSections(v4Decls);
    twSections = twSections || {};
    for (const [k, entries] of Object.entries(sections)) twSections[k] = { ...(twSections[k] || {}), ...entries };
  }

  // theme.json (WordPress block themes).
  const themeJsonFiles = files.filter((f) => /(^|\/)theme\.json$/.test(f));
  const themeJsonData = [];
  for (const f of themeJsonFiles) guard(f, () => {
    let data;
    try { data = JSON.parse(read(f)); } catch { return; }
    themeJsonData.push({ file: f, data });
    const src = read(f);
    const ln = lineFn(f);
    const findLine = (needle, from = 0) => {
      const idx = src.indexOf(needle, from);
      return idx === -1 ? 1 : ln(idx);
    };
    const slugLine = (slugValue) => {
      const re = new RegExp(`"slug"\\s*:\\s*"${String(slugValue).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`);
      const m = re.exec(src);
      return m ? ln(m.index) : 1;
    };
    const st = data.settings || {};
    const presets = [
      [st.color && st.color.palette, "color", "color", "color"],
      [st.typography && st.typography.fontSizes, "font-size", "size", "fontSize"],
      [st.typography && st.typography.fontFamilies, "font-family", "fontFamily", "fontFamily"],
      [st.spacing && st.spacing.spacingSizes, "spacing", "size", "spacing"],
      [st.shadow && st.shadow.presets, "shadow", "shadow", "shadow"],
    ];
    for (const [list, kind, field, category] of presets) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item || !item.slug || item[field] === undefined) continue;
        const value = typeof item[field] === "string" ? item[field] : JSON.stringify(item[field]);
        pushDeclared({ name: `--wp--preset--${kind}--${item.slug}`, value, mode: "light", source: "theme.json", file: f, line: slugLine(item.slug), category, label: item.name || null });
      }
    }
    const walkCustom = (obj, prefix) => {
      for (const [k, v] of Object.entries(obj || {})) {
        const key = `${prefix}--${slug(k)}`;
        if (v && typeof v === "object" && !Array.isArray(v)) walkCustom(v, key);
        else if (typeof v === "string" || typeof v === "number") {
          pushDeclared({ name: `--wp--custom${key}`, value: String(v), mode: "light", source: "theme.json", file: f, line: findLine(`"${k}"`, src.indexOf('"custom"')), category: null });
        }
      }
    };
    if (st.custom) walkCustom(st.custom, "");
  });

  // Filament ->colors([...]).
  for (const f of files.filter((x) => x.endsWith(".php"))) guard(f, () => {
    const src = read(f);
    if (!/->colors\s*\(/.test(src)) return;
    const ln = lineFn(f);
    const re = /->colors\s*\(/g;
    let m;
    while ((m = re.exec(src))) {
      const open = m.index + m[0].length - 1;
      const close = matchBracket(src, open);
      if (close === -1) continue;
      const seg = src.slice(open, close);
      const entry = /['"]([\w-]+)['"]\s*=>\s*(?:Color::(\w+)(?:\(\s*['"]([^'"]*)['"]\s*\))?|['"]([^'"]+)['"])/g;
      let e;
      while ((e = entry.exec(seg))) {
        let value = null;
        let palette = null;
        if (e[2] === "hex" || e[2] === "rgb") value = e[3];
        else if (e[2]) {
          palette = e[2].toLowerCase();
          value = Object.hasOwn(DEFAULT_COLORS, `${palette}-500`) ? DEFAULT_COLORS[`${palette}-500`] : null;
        } else if (e[4]) value = e[4];
        if (!value) continue;
        pushDeclared({ name: `filament.${e[1]}`, value, mode: "light", source: "filament", file: f, line: ln(open + e.index), category: "color", palette });
      }
    }
  });

  // Flutter declarations.
  const dartFiles = files.filter((f) => f.endsWith(".dart"));
  const dartDeclRanges = new Map();
  const DART_COLOR_RE = /(?:const\s+)?(?:Color\(\s*0x[0-9A-Fa-f]{6,8}\s*\)|Color\.fromARGB\([^)]*\)|Color\.fromRGBO\([^)]*\)|Colors\.\w+(?:\[\d+\]|\.shade\d+)?)(?:\.withOpacity\(\s*([\d.]+)\s*\)|\.withValues\(\s*alpha:\s*([\d.]+)\s*\)|\.withAlpha\(\s*(\d+)\s*\))?/g;
  const DART_COLOR_START = /^(const\s+)?(Color\(|Color\.from|Colors\.)/;
  const dartColor = (expr) => {
    const m = new RegExp(DART_COLOR_RE.source).exec(expr);
    if (!m) return null;
    const base = m[0].replace(/\.with\w+\([^)]*\)$/, "");
    const c = parseColor(base);
    if (!c) return null;
    if (m[1]) c.a = parseFloat(m[1]);
    else if (m[2]) c.a = parseFloat(m[2]);
    else if (m[3]) c.a = parseInt(m[3], 10) / 255;
    return toHex(c);
  };
  const extThemeClasses = new Set();
  for (const f of dartFiles) guard(f, () => {
    for (const m of read(f).matchAll(/class\s+(\w+)\s+extends\s+ThemeExtension\s*</g)) extThemeClasses.add(m[1]);
  });
  const dartDeclared = new Map();
  for (const f of dartFiles) guard(f, () => {
    const src = read(f);
    const ln = lineFn(f);
    const ranges = [];
    dartDeclRanges.set(f, ranges);
    for (const m of src.matchAll(/\bColor\(\s*0x([0-9A-Fa-f]{6})\s*\)/g)) {
      suspicious.push({ kind: "flutter-transparent", literal: `Color(0x${m[1]})`, suggestion: `Color(0xFF${m[1]})`, file: f, line: ln(m.index) });
    }
    const isDarkAt = (idx, close) => {
      const seg = src.slice(idx, close);
      if (/Brightness\.dark/.test(seg)) return true;
      const before = src.slice(Math.max(0, idx - 120), idx);
      if (/dark\w*\s*[=:(]\s*[\w.]*\s*$|ColorScheme\.dark\s*$|ThemeData\.dark\s*$/i.test(before)) return true;
      // the enclosing ThemeData decides for a nested ColorScheme
      let open = enclosingCall(src, idx);
      for (let guard = 0; open !== -1 && guard < 6; guard += 1) {
        const head = src.slice(Math.max(0, open - 40), open);
        if (/ThemeData(\.dark)?\s*$/.test(head)) {
          const c = matchBracket(src, open);
          return /\.dark\s*$/.test(head) || /Brightness\.dark/.test(src.slice(open, c)) || /dark\w*\s*=\s*ThemeData/i.test(src.slice(Math.max(0, open - 80), open));
        }
        open = enclosingCall(src, open);
      }
      return false;
    };
    const declare = (name, value, category, offset, mode) => {
      const d = { name, value, mode, source: "flutter", file: f, line: ln(offset), category };
      pushDeclared(d);
      if (!dartDeclared.has(name)) dartDeclared.set(name, {});
      const slot = dartDeclared.get(name);
      if (!slot[mode]) slot[mode] = d;
    };
    // static const / top-level const colors and numbers
    const classStarts = [...src.matchAll(/class\s+(\w+)[^{]*\{/g)].map((m) => ({ name: m[1], idx: m.index }));
    const owner = (idx) => {
      let o = null;
      for (const c of classStarts) if (c.idx < idx) o = c.name;
      return o;
    };
    for (const m of src.matchAll(/\b(static\s+)?(?:const|final)\s+(?:(Color|double|int|Duration)\s+)?(\w+)\s*=\s*([^;]+);/g)) {
      const cls = m[1] ? owner(m.index) : null;
      const name = cls ? `${cls}.${m[3]}` : m[3];
      const valueText = m[4].trim();
      const color = dartColor(valueText);
      if (color && DART_COLOR_START.test(valueText)) {
        declare(name, color, "color", m.index, /dark/i.test(m[3]) ? "dark" : "light");
        ranges.push([m.index, m.index + m[0].length]);
        continue;
      }
      const num = valueText.match(/^(-?\d*\.?\d+)$/);
      if (num) {
        const scope = `${cls || ""} ${m[3]}`;
        const category = /radius|radii|corner/i.test(scope) ? "radius" : /spac|gap|inset|pad|margin|gutter/i.test(scope) ? "spacing" : /font|text/i.test(scope) && /size/i.test(scope) ? "fontSize" : null;
        if (category) { declare(name, `${num[1]}px`, category, m.index, "light"); ranges.push([m.index, m.index + m[0].length]); }
        continue;
      }
      const dur = valueText.match(/^(?:const\s+)?Duration\(\s*(milliseconds|seconds)\s*:\s*(\d+)\s*\)$/);
      if (dur) { declare(name, `${dur[1] === "seconds" ? +dur[2] * 1000 : +dur[2]}ms`, "duration", m.index, "light"); ranges.push([m.index, m.index + m[0].length]); }
    }
    // ColorScheme(...), ThemeData(...) and ThemeExtension instantiations
    const callRe = new RegExp(`\\b(ColorScheme(?:\\.(?:light|dark|fromSeed))?|ThemeData(?:\\.(?:light|dark))?${extThemeClasses.size ? `|${[...extThemeClasses].join("|")}` : ""})\\s*\\(`, "g");
    for (const m of src.matchAll(callRe)) {
      const open = m.index + m[0].length - 1;
      const close = matchBracket(src, open);
      if (close === -1) continue;
      const head = m[1];
      if (extThemeClasses.has(head) && /class\s+$|\bconst\s+$/.test(src.slice(Math.max(0, m.index - 10), m.index)) && /this\./.test(src.slice(open, close))) continue;
      const mode = /\.dark$/.test(head) || isDarkAt(m.index, close) ? "dark" : "light";
      const prefix = head.startsWith("ColorScheme") ? "colorScheme" : head.startsWith("ThemeData") ? "theme" : head;
      let any = false;
      for (const arg of namedArgs(src, open)) {
        if (!arg.name) continue;
        const color = dartColor(arg.value);
        if (color && DART_COLOR_START.test(arg.value.trim())) {
          declare(`${prefix}.${arg.name === "seedColor" ? "seed" : arg.name}`, color, "color", arg.offset, mode);
          any = true;
        } else if (prefix === "theme" && arg.name === "textTheme") {
          const tOpen = src.indexOf("(", arg.offset);
          if (tOpen === -1) continue;
          for (const slot of namedArgs(src, tOpen)) {
            if (!slot.name) continue;
            const sOpen = src.indexOf("(", slot.offset);
            if (sOpen === -1 || !/TextStyle\s*\($/.test(src.slice(slot.offset, sOpen + 1))) continue;
            for (const p of namedArgs(src, sOpen)) {
              if (p.name === "fontSize" && /^\d*\.?\d+$/.test(p.value)) declare(`textTheme.${slot.name}.fontSize`, `${p.value}px`, "fontSize", p.offset, mode);
              if (p.name === "fontWeight") {
                const w = p.value.match(/FontWeight\.(w(\d{3})|bold|normal)/);
                if (w) declare(`textTheme.${slot.name}.fontWeight`, w[2] || (w[1] === "bold" ? "700" : "400"), "fontWeight", p.offset, mode);
              }
              if (p.name === "height" && /^\d*\.?\d+$/.test(p.value)) declare(`textTheme.${slot.name}.lineHeight`, p.value, "lineHeight", p.offset, mode);
            }
          }
          any = true;
        }
      }
      if (any) ranges.push([open, close]);
    }
  });

  // ---- lookups --------------------------------------------------------------

  const varMap = new Map(); // CSS custom properties (incl. theme.json, @theme)
  const scssMap = new Map();
  const lessMap = new Map();
  for (const d of declared) {
    const map = d.name.startsWith("--") ? varMap : d.name.startsWith("$") ? scssMap : d.name.startsWith("@") ? lessMap : null;
    if (!map) continue;
    if (!map.has(d.name)) map.set(d.name, {});
    const slot = map.get(d.name);
    if (!slot[d.mode]) slot[d.mode] = d;
  }

  const twTheme = buildTheme(twSections);
  // v4 @theme colors resolve as project tokens named by their CSS variable.
  const themePath = (p) => {
    const parts = p.split(".");
    const sectionAlias = { colors: "colors", spacing: "spacing", borderRadius: "radius", fontSize: "fontSize", fontFamily: "fontFamily", fontWeight: "fontWeight", lineHeight: "lineHeight", letterSpacing: "letterSpacing", boxShadow: "shadow", screens: "screens", zIndex: "zIndex", transitionDuration: "duration" };
    const table = Object.hasOwn(sectionAlias, parts[0]) ? twTheme[sectionAlias[parts[0]]] : null;
    if (!table) return null;
    const key = parts.slice(1).filter((x) => x !== "DEFAULT").join("-");
    const e = Object.hasOwn(table, key) ? table[key] : null;
    return e ? e.value : null;
  };

  // Resolves var(--x), $x, @x and theme('a.b') references in a value.
  const resolveRefs = (text, mode = "light", depth = 0) => {
    const tokens = [];
    let bad = false;
    let out = String(text);
    const pick = (slot) => (slot ? (mode === "dark" && slot.dark ? slot.dark : slot.light || slot.dark) : null);
    for (let pass = 0; pass < 8; pass += 1) {
      let changed = false;
      out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (m, name, fb) => {
        changed = true;
        const d = pick(varMap.get(name));
        if (d && depth < 8) { tokens.push(name); return d.value; }
        if (fb !== undefined && fb.trim()) return fb.trim();
        bad = true;
        return "";
      });
      out = out.replace(/\$([A-Za-z_][\w-]*)/g, (m, name) => {
        const d = pick(scssMap.get(`$${name}`));
        if (!d) return m;
        changed = true;
        tokens.push(`$${name}`);
        return d.value;
      });
      out = out.replace(/(^|[\s,(])@([A-Za-z_][\w-]*)/g, (m, pre, name) => {
        const d = pick(lessMap.get(`@${name}`));
        if (!d) return m;
        changed = true;
        tokens.push(`@${name}`);
        return pre + d.value;
      });
      out = out.replace(/theme\(\s*['"]?([\w.-]+)['"]?\s*\)/g, (m, p) => {
        const v = themePath(p);
        changed = true;
        if (v === null) { bad = true; return ""; }
        tokens.push(`tw.${p}`);
        return v;
      });
      if (!changed) break;
    }
    if (/\$[A-Za-z_]/.test(out) && !/^['"]/.test(out)) bad = true;
    return { text: out.trim(), tokens: [...new Set(tokens)], unresolved: bad };
  };

  // Normalize declared tokens now that every reference can be resolved.
  for (const d of declared) guard(d.file, () => {
    const { text, tokens } = resolveRefs(d.value, d.mode);
    let t = text;
    if (/^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+%?)?$/.test(t)) t = `hsl(${t})`;
    else if (/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(t) && COLOR_NAME_HINT.test(d.name)) t = `rgb(${t})`;
    const category = d.category !== undefined && d.category !== null ? d.category : inferCategory(d.name, t);
    d.category = category || "other";
    d.normalized = category ? normalizeValue(category, t) : null;
    if (tokens.length) d.ref = tokens[0];
  });

  // ---- phase 2: usages --------------------------------------------------------

  const stat = (file) => {
    if (!fileStats.has(file)) fileStats.set(file, { hardCoded: 0, tokenized: 0 });
    return fileStats.get(file);
  };
  const addValue = (category, raw, occ) => {
    const normalized = normalizeValue(category, raw);
    if (!normalized) return null;
    const map = values[category];
    let e = map.get(normalized);
    if (!e) {
      e = { normalized, count: 0, tokenizedCount: 0, raws: new Map(), tokens: new Map(), occurrences: [], roles: { bg: 0, text: 0, border: 0, other: 0 } };
      map.set(normalized, e);
    }
    e.count += 1;
    if (occ.tokenized) e.tokenizedCount += 1;
    const rawKey = String(raw).trim();
    e.raws.set(rawKey, (e.raws.get(rawKey) || 0) + 1);
    if (occ.token) e.tokens.set(occ.token, (e.tokens.get(occ.token) || 0) + 1);
    if (category === "color") e.roles[colorRole(occ.property || "")] += 1;
    e.occurrences.push({ file: occ.file, line: occ.line, property: occ.property, tokenized: !!occ.tokenized });
    const s = stat(occ.file);
    if (occ.tokenized) s.tokenized += 1; else s.hardCoded += 1;
    return normalized;
  };
  const addRtl = (kind, file, line, value) => {
    if (!kind) return;
    rtl[kind] += 1;
    rtl.evidence.push({ file, line, value, kind });
  };

  // CSS declarations.
  const handleDecl = (file, d, origin) => {
    if (/^(--|\$|@)/.test(d.prop)) return;
    const prop = d.prop;
    // RTL readiness.
    if (Object.hasOwn(CSS_PHYSICAL, prop)) addRtl("physical", file, d.line, `${prop}: ${d.value}`);
    else if (CSS_LOGICAL_RE.test(prop)) addRtl("logical", file, d.line, `${prop}: ${d.value}`);
    else if ((prop === "text-align" || prop === "float" || prop === "clear") && /^(left|right)$/i.test(d.value.trim())) addRtl("physical", file, d.line, `${prop}: ${d.value}`);
    else if ((prop === "text-align" || prop === "float" || prop === "clear") && /^(start|end|inline-start|inline-end)$/i.test(d.value.trim())) addRtl("logical", file, d.line, `${prop}: ${d.value}`);

    const kind = propKind(prop);
    if (!kind) return;
    const mode = modeOf(d.selector, d.atrules);
    const base = { file, line: d.line, property: prop };
    const eachPart = (value, sep, fn) => {
      for (const part of splitTop(value, sep)) {
        const r = resolveRefs(part, mode);
        if (r.unresolved && !r.text) { unresolved += 1; continue; }
        fn(r.text, r.tokens);
      }
    };
    if (kind === "color") {
      eachPart(d.value, /\s/, (text, tokens) => {
        let t = text;
        if (/^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%$/.test(t)) t = `hsl(${t})`;
        for (const atom of colorAtoms(t, true)) addValue("color", atom, { ...base, tokenized: tokens.length > 0, token: tokens[0] || null });
      });
    } else if (kind === "borderShorthand") {
      eachPart(d.value, /\s/, (text, tokens) => {
        const opts = { ...base, tokenized: tokens.length > 0, token: tokens[0] || null };
        if (toPx(text) !== null) addValue("border", text, { ...opts, property: `${prop}-width` });
        else for (const atom of colorAtoms(text, true)) addValue("color", atom, { ...opts, property: `${prop}-color` });
      });
    } else if (kind === "spacing" || kind === "radius" || kind === "border") {
      eachPart(d.value, /[\s/]/, (text, tokens) => addValue(kind, text, { ...base, tokenized: tokens.length > 0, token: tokens[0] || null }));
    } else if (kind === "fontSize" || kind === "fontWeight" || kind === "lineHeight" || kind === "letterSpacing" || kind === "zIndex" || kind === "fontFamily" || kind === "shadow" || kind === "duration" || kind === "easing") {
      const r = resolveRefs(d.value, mode);
      if (r.unresolved && !r.text) { unresolved += 1; return; }
      if (kind === "duration") {
        for (const p of splitTop(r.text, /,/)) addValue("duration", p, { ...base, tokenized: r.tokens.length > 0, token: r.tokens[0] || null });
      } else if (kind === "easing") {
        for (const p of splitTop(r.text, /,/)) addValue("easing", p, { ...base, tokenized: r.tokens.length > 0, token: r.tokens[0] || null });
      } else {
        addValue(kind, r.text, { ...base, tokenized: r.tokens.length > 0, token: r.tokens[0] || null });
      }
    } else if (kind === "fontShorthand") {
      const r = resolveRefs(d.value, mode);
      const m = r.text.match(/(?:^|\s)(\d{3}|bold|normal)?\s*(\d*\.?\d+(?:px|rem|em))(?:\/(\S+))?\s+(.+)$/);
      if (m) {
        const opts = { ...base, tokenized: r.tokens.length > 0, token: r.tokens[0] || null };
        if (m[1]) addValue("fontWeight", m[1], { ...opts, property: "font-weight" });
        addValue("fontSize", m[2], { ...opts, property: "font-size" });
        if (m[3]) addValue("lineHeight", m[3], { ...opts, property: "line-height" });
        addValue("fontFamily", m[4], { ...opts, property: "font-family" });
      }
    } else if (kind === "motion") {
      const r = resolveRefs(d.value, mode);
      const opts = { ...base, tokenized: r.tokens.length > 0, token: r.tokens[0] || null };
      for (const part of splitTop(r.text, /,/)) {
        const words = splitTop(part, /\s/);
        const time = words.find((w) => toMs(w) !== null);
        if (time) addValue("duration", time, { ...opts, property: `${prop}-duration` });
        const ease = words.find((w) => EASING_KEYWORDS.has(w.toLowerCase()) || /^cubic-bezier\(|^steps\(/i.test(w));
        if (ease) addValue("easing", ease, { ...opts, property: `${prop}-timing-function` });
      }
    }
  };

  // Pairs from one CSS rule block.
  const rulePairs = (file, ruleDecls, selector, atrules) => {
    let fg = null;
    let bg = null;
    let size = null;
    let weight = null;
    for (const d of ruleDecls) {
      if (d.prop === "color") fg = d;
      if (d.prop === "background" || d.prop === "background-color") bg = d;
      if (d.prop === "font-size") size = d;
      if (d.prop === "font-weight") weight = d;
    }
    if (!fg || !bg) return;
    const baseMode = modeOf(selector, atrules);
    const modes = baseMode === "dark" ? ["dark"] : ["light", "dark"];
    for (const mode of modes) {
      const f = resolveRefs(fg.value, mode);
      const b = resolveRefs(bg.value, mode);
      if (mode === "dark" && baseMode === "light") {
        // only emit a dark pair when a token actually changes in dark mode
        const changes = [...f.tokens, ...b.tokens].some((t) => varMap.get(t) && varMap.get(t).dark);
        if (!changes) continue;
      }
      const fc = colorAtoms(f.text, true).map(normalizeColor).filter(Boolean)[0];
      const bAtoms = colorAtoms(b.text, true).map(normalizeColor).filter(Boolean);
      if (!fc || bAtoms.length !== 1) continue;
      const px = size ? toPx(resolveRefs(size.value, mode).text) : null;
      const w = weight ? normalizeValue("fontWeight", resolveRefs(weight.value, mode).text) : null;
      const large = px !== null && (px >= 24 || (px >= 18.66 && w !== null && +w >= 700));
      pairs.push({ fg: fc, bg: bAtoms[0], file, line: fg.line, selector, mode, large, source: "css", fgToken: f.tokens[0] || null, bgToken: b.tokens[0] || null });
    }
  };

  for (const s of cssSources) guard(s.file, () => {
    for (const d of s.decls) handleDecl(s.file, d, s.origin);
    const byRule = new Map();
    for (const d of s.decls) {
      if (d.ruleId === null || d.ruleId === undefined) continue;
      if (!byRule.has(d.ruleId)) byRule.set(d.ruleId, []);
      byRule.get(d.ruleId).push(d);
    }
    for (const r of s.rules) {
      cssRules.push({ file: s.file, selector: r.selector, line: r.line, origin: s.origin });
      if (byRule.has(r.id)) rulePairs(s.file, byRule.get(r.id), r.selector, r.atrules);
    }
    // @media breakpoints and @apply class lists
    for (const a of s.atBlocks) {
      if (!/^@media/.test(a.prelude)) continue;
      for (const m of a.prelude.matchAll(/\(\s*(min|max)-width\s*:\s*([^)]+)\)|\(\s*width\s*[<>]=?\s*([^)]+)\)/g)) {
        const r = resolveRefs((m[2] || m[3]).trim());
        addValue("breakpoint", r.text, { file: s.file, line: a.line, property: m[1] ? `${m[1]}-width` : "width", tokenized: r.tokens.length > 0, token: r.tokens[0] || null });
      }
    }
    for (const at of s.atStatements) {
      if (at.name !== "apply") continue;
      handleClassList(s.file, at.params.replace(/!important/g, ""), at.line, null, at.selector || "@apply");
    }
  });

  // Tailwind class lists.
  function handleClassList(file, text, firstLine, tag, selectorLabel, offsetLine = null) {
    const classes = [];
    let line = firstLine;
    for (const piece of text.split(/(\s+)/)) {
      if (/^\s+$/.test(piece)) { line += (piece.match(/\n/g) || []).length; continue; }
      if (!piece) continue;
      classes.push({ cls: piece, line });
    }
    const byVariant = new Map();
    let sizePx = null;
    let bold = false;
    for (const { cls, line: l } of classes) {
      addRtl(rtlKind(cls), file, l, cls);
      if (/(^|:)dark:/.test(`:${cls}`)) dark.classes += 1;
      const r = resolveClass(cls, twTheme);
      for (const v of screenVariants(cls, twTheme)) {
        const e = twTheme.screens[v];
        if (e) addValue("breakpoint", e.value, { file, line: l, property: `${v}:`, tokenized: true, token: e.project ? `tw.screens.${v}` : `tw.default.screen-${v}` });
      }
      if (!r) continue;
      const resolved = /var\(|theme\(/.test(r.value) ? resolveRefs(r.value) : { text: r.value, tokens: [] };
      if (!resolved.text) { unresolved += 1; continue; }
      addValue(r.category, resolved.text, { file, line: l, property: cls, tokenized: r.tokenized, token: resolved.tokens[0] || r.token });
      const key = r.variants.filter((v) => !/^(sm|md|lg|xl|2xl)$/.test(v)).join(":");
      if (!byVariant.has(key)) byVariant.set(key, {});
      const slot = byVariant.get(key);
      if (r.category === "color" && r.property === "color") slot.fg = { raw: r.value, line: l, cls };
      if (r.category === "color" && r.property === "background-color") slot.bg = { raw: r.value, line: l, cls };
      if (r.category === "fontSize" && !key) sizePx = toPx(r.value);
      if (r.category === "fontWeight" && !key && +r.value >= 700) bold = true;
    }
    const large = sizePx !== null && (sizePx >= 24 || (sizePx >= 18.66 && bold));
    for (const [key, slot] of byVariant) {
      if (!slot.fg || !slot.bg) continue;
      if (key && key !== "dark") continue;
      for (const mode of key === "dark" ? ["dark"] : ["light", "dark"]) {
        const f = resolveRefs(slot.fg.raw, mode);
        const b = resolveRefs(slot.bg.raw, mode);
        if (mode === "dark" && !key && ![...f.tokens, ...b.tokens].some((t) => varMap.get(t) && varMap.get(t).dark)) continue;
        if (mode === "dark" && !key && byVariant.has("dark") && (byVariant.get("dark").fg || byVariant.get("dark").bg)) continue;
        const fg = normalizeColor(f.text);
        const bg = normalizeColor(b.text);
        if (!fg || !bg) continue;
        pairs.push({ fg, bg, file, line: Math.min(slot.fg.line, slot.bg.line), selector: selectorLabel || "class list", classes: `${slot.fg.cls} ${slot.bg.cls}`, mode, large, source: "tailwind", fgToken: f.tokens[0] || null, bgToken: b.tokens[0] || null });
      }
    }
    if (tag && /^(button|input|table|select|textarea|a)$/.test(tag) && classes.length >= 4) {
      const sig = classes.map((c) => c.cls).sort(cmp).join(" ");
      if (!copyPaste.has(sig)) copyPaste.set(sig, { tag, evidence: [] });
      copyPaste.get(sig).evidence.push(`${file}:${firstLine}`);
    }
  }

  const markupFiles = files.filter((f) => (JS_EXT.test(f) && !TW_CONFIG_RE.test(f)) || MARKUP_EXT.test(f));
  for (const f of markupFiles) guard(f, () => {
    const src = read(f);
    const ln = lineFn(f);
    for (const lit of classLiterals(src)) {
      if (!lit.text.trim() || lit.text.length > 4000) continue;
      const label = lit.tag ? `<${lit.tag} class>` : "class list";
      handleClassList(f, lit.text, ln(lit.offset), lit.tag, `${label}`);
    }
    if (JS_EXT.test(f)) {
      for (const o of jsxStyleObjects(src)) {
        const { value } = readObjectLiteral(src, o.start);
        if (!value) continue;
        const decls = [];
        for (const key of Object.keys(value)) {
          let v = value[key];
          if (typeof v !== "string" && typeof v !== "number") continue;
          const prop = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
          if (typeof v === "number" && /^(margin|padding|gap|font-size|border-radius|letter-spacing|top|left|right|bottom|row-gap|column-gap|border-width)/.test(prop)) v = `${v}px`;
          decls.push({ prop, value: String(v), line: ln(value.__pos[key]), selector: `<${o.tag || "element"} style>`, atrules: [], ruleId: -1 });
        }
        for (const d of decls) handleDecl(f, d, "jsx-style");
        rulePairs(f, decls, `<${o.tag || "element"} style>`, []);
      }
    }
  });

  // theme.json styles section.
  for (const { file, data } of themeJsonData) guard(file, () => {
    const src = read(file);
    const ln = lineFn(file);
    const stylesIdx = src.indexOf('"styles"');
    const presetVar = (v) => String(v).replace(/^var:preset\|([\w-]+)\|([\w-]+)$/, "var(--wp--preset--$1--$2)").replace(/^var:custom\|(.+)$/, (m, p) => `var(--wp--custom--${p.split("|").join("--")})`);
    // Finds the line of `"key"` inside the object at pathName ("styles.elements.button.color").
    const keyLine = (pathName, key) => {
      let pos = stylesIdx === -1 ? 0 : stylesIdx;
      for (const seg of pathName.split(".").slice(1)) {
        const idx = src.indexOf(`"${seg}"`, pos);
        if (idx !== -1) pos = idx;
      }
      const idx = src.indexOf(`"${key}"`, pos);
      return idx === -1 ? 1 : ln(idx);
    };
    const walkStyles = (obj, pathName) => {
      if (!obj || typeof obj !== "object") return;
      const color = obj.color || {};
      const fgv = color.text ? presetVar(color.text) : null;
      const bgv = color.background ? presetVar(color.background) : null;
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === "object") { walkStyles(v, `${pathName}.${k}`); continue; }
        if (typeof v !== "string") continue;
        const parent = pathName.split(".").pop();
        const prop = parent === "color" ? (k === "text" ? "color" : k === "background" ? "background-color" : `${k}-color`)
          : parent === "typography" ? k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
            : parent === "border" ? `border-${k}` : parent === "padding" || parent === "margin" ? `${parent}-${k}` : parent === "spacing" ? k : k;
        const line = keyLine(pathName, k);
        handleDecl(file, { prop, value: presetVar(v), line, selector: `theme.json ${pathName}`, atrules: [], ruleId: -1 }, "theme.json");
      }
      if (fgv && bgv) {
        const line = keyLine(`${pathName}.color`, "text");
        rulePairs(file, [{ prop: "color", value: fgv, line }, { prop: "background-color", value: bgv, line }], `theme.json ${pathName}`, []);
      }
    };
    if (data.styles) walkStyles(data.styles, "styles");
  });

  // Flutter usages.
  const dartRef = (expr, mode = "light") => {
    const m = expr.match(/\b(?:Theme\.of\(\s*context\s*\)\.)?(colorScheme|textTheme)\.(\w+)|\b([A-Z]\w*)\.(\w+)\b/);
    if (!m) return null;
    const name = m[1] ? `${m[1]}.${m[2]}` : `${m[3]}.${m[4]}`;
    const slot = dartDeclared.get(name);
    if (!slot) return null;
    return { name, decl: mode === "dark" && slot.dark ? slot.dark : slot.light || slot.dark };
  };
  for (const f of dartFiles) guard(f, () => {
    const src = read(f);
    const ln = lineFn(f);
    const ranges = dartDeclRanges.get(f) || [];
    const inDecl = (idx) => ranges.some(([a, b]) => idx >= a && idx <= b);
    const propBefore = (idx) => {
      const m = src.slice(Math.max(0, idx - 60), idx).match(/(\w+)\s*:\s*(?:const\s+)?$/);
      return m ? m[1] : "value";
    };
    const re = new RegExp(DART_COLOR_RE.source, "g");
    for (const m of src.matchAll(re)) {
      if (inDecl(m.index)) continue;
      const hex = dartColor(m[0]);
      if (hex) addValue("color", hex, { file: f, line: ln(m.index), property: propBefore(m.index), tokenized: false, token: null });
    }
    for (const m of src.matchAll(/\b(?:Theme\.of\(\s*context\s*\)\.)?colorScheme\.(\w+)|\b([A-Z]\w*)\.(\w+)\b/g)) {
      if (inDecl(m.index)) continue;
      if (m[2] && /^(Colors|Color|FontWeight|Curves|EdgeInsets|EdgeInsetsDirectional|BorderRadius|Radius|Duration|Theme|MainAxisAlignment|CrossAxisAlignment|TextAlign|Icons|Alignment|AlignmentDirectional|Brightness|BoxShape|Offset)$/.test(m[2])) continue;
      const ref = dartRef(m[0]);
      if (!ref || !ref.decl || !ref.decl.normalized) continue;
      addValue(ref.decl.category, ref.decl.normalized, { file: f, line: ln(m.index), property: propBefore(m.index), tokenized: true, token: ref.name });
    }
    for (const m of src.matchAll(/\bTextStyle\s*\(/g)) {
      if (inDecl(m.index)) continue;
      const open = m.index + m[0].length - 1;
      for (const a of namedArgs(src, open)) {
        const line = ln(a.offset);
        if (a.name === "fontSize" && /^\d*\.?\d+$/.test(a.value)) addValue("fontSize", `${a.value}px`, { file: f, line, property: "fontSize", tokenized: false });
        if (a.name === "fontWeight") {
          const w = a.value.match(/FontWeight\.(?:w(\d{3})|(bold|normal))/);
          if (w) addValue("fontWeight", w[1] || (w[2] === "bold" ? "700" : "400"), { file: f, line, property: "fontWeight", tokenized: false });
        }
        if (a.name === "height" && /^\d*\.?\d+$/.test(a.value)) addValue("lineHeight", a.value, { file: f, line, property: "height", tokenized: false });
        if (a.name === "letterSpacing" && /^-?\d*\.?\d+$/.test(a.value)) addValue("letterSpacing", `${a.value}px`, { file: f, line, property: "letterSpacing", tokenized: false });
        if (a.name === "fontFamily") {
          const fam = a.value.match(/^['"]([^'"]+)['"]$/);
          if (fam) addValue("fontFamily", fam[1], { file: f, line, property: "fontFamily", tokenized: false });
        }
      }
    }
    for (const m of src.matchAll(/\b(EdgeInsets|EdgeInsetsDirectional)\.(all|symmetric|only|fromLTRB|fromSTEB)\s*\(/g)) {
      if (inDecl(m.index)) continue;
      const open = m.index + m[0].length - 1;
      const args = namedArgs(src, open);
      const line = ln(m.index);
      const physical = m[1] === "EdgeInsets" && (m[2] === "only" ? args.some((a) => a.name === "left" || a.name === "right") : m[2] === "fromLTRB" && args.length === 4 && args[0].value !== args[2].value);
      if (physical) addRtl("physical", f, line, src.slice(m.index, Math.min(src.length, open + 40)).split("\n")[0]);
      if (m[1] === "EdgeInsetsDirectional") addRtl("logical", f, line, `${m[1]}.${m[2]}`);
      for (const a of args) {
        const v = a.value.trim();
        if (/^\d*\.?\d+$/.test(v)) addValue("spacing", `${v}px`, { file: f, line: ln(a.offset), property: `${m[1]}.${m[2]}${a.name ? `(${a.name})` : ""}`, tokenized: false });
        else {
          const ref = dartRef(v);
          if (ref && ref.decl && ref.decl.normalized) addValue("spacing", ref.decl.normalized, { file: f, line: ln(a.offset), property: `${m[1]}.${m[2]}`, tokenized: true, token: ref.name });
        }
      }
    }
    for (const m of src.matchAll(/\b(BorderRadius\.circular|(?<!Border)Radius\.circular)\s*\(\s*([^)]*)\)/g)) {
      if (inDecl(m.index)) continue;
      const v = m[2].trim();
      if (/^\d*\.?\d+$/.test(v)) addValue("radius", `${v}px`, { file: f, line: ln(m.index), property: m[1], tokenized: false });
      else {
        const ref = dartRef(v);
        if (ref && ref.decl && ref.decl.normalized) addValue("radius", ref.decl.normalized, { file: f, line: ln(m.index), property: m[1], tokenized: true, token: ref.name });
      }
    }
    for (const m of src.matchAll(/\bBoxShadow\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const args = namedArgs(src, open);
      const get = (n) => (args.find((a) => a.name === n) || {}).value;
      const off = (get("offset") || "").match(/Offset\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/);
      const color = get("color") ? dartColor(get("color")) || "#000000" : "#000000";
      const shadow = `${off ? off[1] : 0}px ${off ? off[2] : 0}px ${get("blurRadius") || 0}px ${get("spreadRadius") || 0}px ${color}`;
      addValue("shadow", shadow, { file: f, line: ln(m.index), property: "BoxShadow", tokenized: false });
    }
    for (const m of src.matchAll(/\bDuration\s*\(\s*(milliseconds|seconds)\s*:\s*(\d+)\s*\)/g)) {
      if (inDecl(m.index)) continue;
      addValue("duration", `${m[1] === "seconds" ? +m[2] * 1000 : +m[2]}ms`, { file: f, line: ln(m.index), property: "Duration", tokenized: false });
    }
    for (const m of src.matchAll(/\bCurves\.(\w+)/g)) {
      addValue("easing", (Object.hasOwn(FLUTTER_CURVES, m[1]) && FLUTTER_CURVES[m[1]]) || `Curves.${m[1]}`, { file: f, line: ln(m.index), property: `Curves.${m[1]}`, tokenized: false });
    }
    // Pairs: one call that sets backgroundColor and color / foregroundColor.
    for (const m of src.matchAll(/\bbackgroundColor\s*:/g)) {
      const open = enclosingCall(src, m.index);
      if (open === -1) continue;
      const args = namedArgs(src, open);
      const bgArg = args.find((a) => a.name === "backgroundColor");
      const fgArg = args.find((a) => a.name === "foregroundColor" || a.name === "color");
      if (!bgArg || !fgArg) continue;
      const resolve = (expr, mode) => {
        const hex = dartColor(expr);
        if (hex) return { hex, token: null };
        const ref = dartRef(expr, mode);
        return ref && ref.decl && ref.decl.category === "color" ? { hex: ref.decl.normalized, token: ref.name } : null;
      };
      const head = src.slice(Math.max(0, open - 40), open).match(/([\w.]+)\s*$/);
      for (const mode of ["light", "dark"]) {
        const fg = resolve(fgArg.value, mode);
        const bg = resolve(bgArg.value, mode);
        if (!fg || !bg || !fg.hex || !bg.hex) continue;
        if (mode === "dark" && !fg.token && !bg.token) continue;
        if (mode === "dark") {
          const lightFg = resolve(fgArg.value, "light");
          const lightBg = resolve(bgArg.value, "light");
          if (lightFg && lightBg && lightFg.hex === fg.hex && lightBg.hex === bg.hex) continue;
        }
        pairs.push({ fg: fg.hex, bg: bg.hex, file: f, line: ln(m.index), selector: head ? `${head[1]}(...)` : "widget", mode, large: false, source: "flutter", fgToken: fg.token, bgToken: bg.token });
      }
    }
  });

  // ---- components ---------------------------------------------------------------

  const components = [];
  const usageCount = new Map();
  const usageEvidence = new Map();
  for (const f of markupFiles.concat(dartFiles)) guard(f, () => {
    const src = read(f);
    const ln = lineFn(f);
    const re = f.endsWith(".dart") ? /\b([A-Z]\w*)\s*\(/g : /<(?:x-)?([A-Za-z][\w-]*)[\s/>]/g;
    for (const m of src.matchAll(re)) {
      let name = m[1];
      if (/-/.test(name) || /^[a-z]/.test(name)) {
        if (!/-/.test(name) && !/^x-/.test(m[0].slice(1))) continue;
        name = name.split("-").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
      }
      usageCount.set(name, (usageCount.get(name) || 0) + 1);
      if (!usageEvidence.has(name)) usageEvidence.set(name, []);
      usageEvidence.get(name).push(`${f}:${ln(m.index)}`);
    }
  });
  const statesIn = (text) => {
    const s = [];
    if (/hover:|:hover/.test(text)) s.push("hover");
    if (/focus(-visible|-within)?:|:focus/.test(text)) s.push("focus");
    if (/disabled:|:disabled|\bdisabled\b/.test(text)) s.push("disabled");
    if (/active:|:active/.test(text)) s.push("active");
    return s;
  };
  const seenIds = new Set();
  const uniqueId = (base) => {
    let id = base;
    let n = 2;
    while (seenIds.has(id)) { id = `${base}-${n}`; n += 1; }
    seenIds.add(id);
    return id;
  };
  const componentFiles = files.filter((f) => /\.(tsx|jsx|vue|svelte)$/.test(f) || (/\.dart$/.test(f) && /extends\s+State(less|ful)Widget/.test(read(f))));
  for (const f of componentFiles) guard(f, () => {
    const src = read(f);
    const ln = lineFn(f);
    const baseName = path.posix.basename(f).replace(/\.\w+$/, "");
    const fileName = /^index$/i.test(baseName) ? path.posix.basename(path.posix.dirname(f)) : baseName;
    const exportsRe = f.endsWith(".dart") ? /class\s+([A-Z]\w*)\s+extends\s+State(?:less|ful)Widget/g : /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Z]\w*)/g;
    const exported = [...src.matchAll(exportsRe)].map((m) => ({ name: m[1], line: ln(m.index) }));
    const pascalFile = /^[A-Z][A-Za-z0-9]*$/.test(fileName) ? fileName : fileName.replace(/(^|[-_])(\w)/g, (m, p, c) => c.toUpperCase());
    const inComponentsDir = /(^|\/)(components?|ui|widgets)\//i.test(f);
    const names = [];
    if (exported.length) for (const e of exported) names.push(e);
    else if (inComponentsDir || /^[A-Z]/.test(fileName)) names.push({ name: pascalFile, line: 1 });
    const st = fileStats.get(f) || { hardCoded: 0, tokenized: 0 };
    const states = statesIn(src);
    const variants = [];
    const cvaIdx = src.search(/\bvariants\s*:\s*\{/);
    if (cvaIdx !== -1) {
      const { value } = readObjectLiteral(src, src.indexOf("{", cvaIdx));
      if (value) for (const group of Object.keys(value)) if (value[group] && typeof value[group] === "object") for (const k of Object.keys(value[group])) variants.push(`${group}:${k}`);
    }
    // One whitespace run per union member: two adjacent \s* runs would split
    // a long run of spaces in every possible way before failing.
    for (const m of src.matchAll(/\b(variant|size|tone|intent|color)\??\s*:((?:\s*(?:\|\s*)?['"][\w-]+['"])+)/g)) {
      for (const v of m[2].matchAll(/['"]([\w-]+)['"]/g)) variants.push(`${m[1]}:${v[1]}`);
    }
    for (const e of names) {
      const kind = kindOf(e.name);
      if (!kind && !inComponentsDir) continue;
      components.push({
        id: uniqueId(slug(e.name)),
        name: e.name,
        kind: kind || "other",
        source: "file",
        file: f,
        line: e.line,
        evidence: [`${f}:${e.line}`],
        usages: usageCount.get(e.name) || 0,
        usageEvidence: (usageEvidence.get(e.name) || []).slice(0, 10),
        copies: 0,
        hasFocus: states.includes("focus"),
        states,
        variants: [...new Set(variants)].sort(cmp),
        hardCoded: st.hardCoded,
        tokenized: st.tokenized,
      });
    }
  });
  // CSS selector candidates.
  const cssGroups = new Map();
  for (const r of cssRules) {
    for (const part of r.selector.split(",")) {
      const classes = [...part.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]);
      if (!classes.length) continue;
      const first = classes[0];
      const base = first.split(/__|--|-/)[0];
      if (!kindOf(base) || base.length < 3) continue;
      if (!cssGroups.has(base)) cssGroups.set(base, { rules: [], variants: new Set(), states: new Set(), selectors: new Set() });
      const g = cssGroups.get(base);
      g.rules.push(r);
      if (!first.includes("__")) g.selectors.add(first);
      if (first !== base && !first.includes("__")) g.variants.add(first);
      for (const s of statesIn(part)) g.states.add(s);
    }
  }
  for (const [base, g] of [...cssGroups].sort((a, b) => cmp(a[0], b[0]))) {
    const evidence = [...new Set(g.rules.map((r) => `${r.file}:${r.line}`))];
    // Name the group after the classes that really exist: `.btn` only when the
    // project has a `.btn` rule, otherwise the variant classes themselves.
    const selectors = [...g.selectors].sort(cmp);
    const name = selectors.includes(base) || !selectors.length
      ? `.${base}`
      : selectors.length <= 3 ? selectors.map((s) => `.${s}`).join(", ") : `.${base}-* (${selectors.length} classes)`;
    components.push({
      id: uniqueId(`css-${slug(base)}`),
      name,
      selectors,
      kind: kindOf(base),
      source: "selector",
      file: g.rules[0].file,
      line: g.rules[0].line,
      evidence: evidence.slice(0, 10),
      usages: 0,
      usageEvidence: [],
      copies: 0,
      hasFocus: g.states.has("focus"),
      states: [...g.states].sort(cmp),
      variants: [...g.variants].sort(cmp),
      hardCoded: 0,
      tokenized: 0,
    });
  }
  // Copy-pasted raw elements.
  for (const [sig, cp] of [...copyPaste].sort((a, b) => cmp(a[0], b[0]))) {
    if (cp.evidence.length < 2) continue;
    const kind = { button: "button", a: "button", input: "input", select: "input", textarea: "input", table: "table" }[cp.tag];
    components.push({
      id: uniqueId(`copy-${cp.tag}`),
      name: `<${cp.tag}> copy-paste`,
      kind,
      source: "copy-paste",
      file: cp.evidence[0].replace(/:\d+$/, ""),
      line: Number(cp.evidence[0].match(/:(\d+)$/)[1]),
      evidence: cp.evidence.sort(cmp).slice(0, 10),
      usages: cp.evidence.length,
      usageEvidence: [],
      copies: cp.evidence.length,
      hasFocus: /focus/.test(sig),
      states: statesIn(sig.replace(/ /g, " ")),
      variants: [],
      classes: sig,
      hardCoded: 0,
      tokenized: 0,
    });
  }
  components.sort((a, b) => cmp(a.id, b.id));

  // Global focus styles.
  const focusRules = cssRules.filter((r) => /(^|[\s,])(\*|html|body|:root|a|button|input|:where\([^)]*\)|:is\([^)]*\))?:focus(-visible)?(\s*[,{]|\s*$)/.test(r.selector) && !/\.[\w-]+:focus/.test(r.selector));
  const focus = { global: focusRules.length > 0, evidence: focusRules.map((r) => `${r.file}:${r.line}`).sort(cmp).slice(0, 10) };

  // ---- output -----------------------------------------------------------------

  const declaredByNorm = new Map();
  for (const d of declared) {
    if (d.mode !== "light" || !d.normalized) continue;
    const key = `${d.category}|${d.normalized}`;
    if (!declaredByNorm.has(key)) declaredByNorm.set(key, []);
    declaredByNorm.get(key).push(d.name);
  }
  const top = (map) => [...map].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0];
  const outValues = {};
  for (const c of CATEGORIES) {
    outValues[c] = [...values[c].values()]
      .map((e) => {
        const declaredAs = [...new Set(declaredByNorm.get(`${c}|${e.normalized}`) || [])].sort(cmp);
        const tok = top(e.tokens);
        const occurrences = e.occurrences
          .sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.property, b.property))
          .slice(0, OCCURRENCE_CAP);
        const out = {
          value: top(e.raws)[0],
          normalized: e.normalized,
          count: e.count,
          tokenizedCount: e.tokenizedCount,
          tokenized: e.tokenizedCount === e.count,
          token: tok ? tok[0] : declaredAs[0] || null,
          declaredAs,
          occurrences,
        };
        if (c === "color") out.roles = e.roles;
        return out;
      })
      .sort((a, b) => b.count - a.count || cmp(a.normalized, b.normalized));
  }

  const pairKey = (p) => `${p.fg}|${p.bg}|${p.file}|${p.line}|${p.mode}`;
  const seenPairs = new Set();
  const outPairs = pairs
    // A fully transparent color has no contrast to measure, as text or as background.
    .filter((p) => !(p.bg.length === 9 && p.bg.endsWith("00")) && !(p.fg.length === 9 && p.fg.endsWith("00")))
    .filter((p) => (seenPairs.has(pairKey(p)) ? false : (seenPairs.add(pairKey(p)), true)))
    .sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.mode, b.mode) || cmp(a.fg, b.fg) || cmp(a.bg, b.bg));

  const outDeclared = declared
    .map((d) => ({ name: d.name, category: d.category, value: d.value, normalized: d.normalized, mode: d.mode, source: d.source, file: d.file, line: d.line, ref: d.ref || null, label: d.label || null, palette: d.palette || null }))
    .sort((a, b) => cmp(a.category, b.category) || cmp(a.name, b.name) || cmp(a.mode, b.mode) || cmp(a.file, b.file) || a.line - b.line);

  const evidence = rtl.evidence.sort((a, b) => cmp(a.kind, b.kind) === 0 ? cmp(a.file, b.file) || a.line - b.line || cmp(a.value, b.value) : -cmp(a.kind, b.kind));
  const physicalEv = evidence.filter((e) => e.kind === "physical").slice(0, RTL_EVIDENCE_CAP);
  const logicalEv = evidence.filter((e) => e.kind === "logical").slice(0, 10);

  return {
    tool: TOOL,
    version: VERSION,
    root: ".",
    stack,
    fileCount: files.length,
    skipped,
    errors: errors.sort((a, b) => cmp(a.file, b.file) || cmp(a.error, b.error)),
    suspicious: suspicious.sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.literal, b.literal)),
    declared: outDeclared,
    values: outValues,
    pairs: outPairs,
    components,
    focus,
    dark,
    rtl: {
      physical: rtl.physical,
      logical: rtl.logical,
      score: rtl.physical + rtl.logical ? Math.round((100 * rtl.logical) / (rtl.physical + rtl.logical)) : null,
      evidence: physicalEv.concat(logicalEv),
    },
    unresolvedRefs: unresolved,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const HELP = `scan-tokens: collect raw design values and declared tokens.

Usage:
  node scripts/scan-tokens.mjs <project-root> [--out <file>] [--json]

  --out <file>  Where to write scan.json
                (default: <project-root>/design-system-atlas/scan.json).
  --json        Print the scan JSON to stdout and write nothing.
`;

async function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ["json", "help"], string: ["out"] });
  if (args.help || !args._[0]) {
    process.stdout.write(HELP);
    process.exit(args.help ? 0 : 1);
  }
  const root = path.resolve(args._[0]);
  const scan = scanProject(root);
  const json = stableStringify(scan);
  if (args.json) {
    process.stdout.write(json);
    return;
  }
  const out = path.resolve(args.out || path.join(root, "design-system-atlas", "scan.json"));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, json);
  const total = Object.values(scan.values).reduce((n, list) => n + list.reduce((m, v) => m + v.count, 0), 0);
  process.stdout.write(`${scan.stack.name} (${scan.stack.summary}): ${scan.fileCount} files, ${scan.declared.length} declared tokens, ${total} value occurrences, ${scan.pairs.length} text/background pairs, ${scan.components.length} component candidates\nwrote ${path.relative(process.cwd(), out) || out}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`scan-tokens: ${err.message}\n`);
    process.exit(1);
  });
}
