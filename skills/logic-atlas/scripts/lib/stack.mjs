// Stack detection for the surface mapper (spec section 2.3, step 1).
//
// detectStack(root, files) returns { stack, frameworks: [...], name } where
// `frameworks` lists every detected id in a fixed order and `stack` is the
// primary one, used as system.repos[].stack in logic-map.json. It reads
// manifests and a few marker files only; nothing is executed.
//
// This differs from the design-system-atlas detector on purpose: that one
// looks for styling stacks, this one for server and app frameworks, and it
// uses the ids logic-map.json expects (nextjs, laravel, wordpress, ...).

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

export const FRAMEWORK_ORDER = [
  "nextjs", "nuxt", "sveltekit", "remix", "nestjs", "express", "fastify", "hono", "koa",
  "graphql", "prisma", "typeorm", "drizzle", "react", "vue", "node",
  "laravel", "filament", "wordpress", "php", "flutter", "dart",
];
// The first of these that is present becomes the repo's primary stack.
const PRIMARY = [
  "nextjs", "nuxt", "sveltekit", "remix", "nestjs", "laravel", "wordpress", "flutter",
  "express", "fastify", "hono", "koa", "react", "vue", "node", "php", "dart",
];

export function detectStack(root, files) {
  const set = new Set();
  const pkg = readJson(root, "package.json");
  const composer = readJson(root, "composer.json");
  const pubspec = read(root, "pubspec.yaml");
  const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
  const has = (name) => Object.prototype.hasOwnProperty.call(deps, name);

  if (pkg) set.add("node");
  if (has("next")) set.add("nextjs");
  if (has("nuxt")) set.add("nuxt");
  if (has("@sveltejs/kit")) set.add("sveltekit");
  if (has("@remix-run/node") || has("@remix-run/react")) set.add("remix");
  if (has("@nestjs/core")) set.add("nestjs");
  if (has("express")) set.add("express");
  if (has("fastify")) set.add("fastify");
  if (has("hono")) set.add("hono");
  if (has("koa")) set.add("koa");
  if (has("graphql") || has("@apollo/server") || has("apollo-server") || has("graphql-yoga") || has("@nestjs/graphql")) set.add("graphql");
  if (has("prisma") || has("@prisma/client") || files.some((f) => f.endsWith(".prisma"))) set.add("prisma");
  if (has("typeorm")) set.add("typeorm");
  if (has("drizzle-orm")) set.add("drizzle");
  if (has("react")) set.add("react");
  if (has("vue")) set.add("vue");

  const req = composer ? { ...(composer.require || {}), ...(composer["require-dev"] || {}) } : {};
  if (composer || files.some((f) => f.endsWith(".php"))) set.add("php");
  if (req["laravel/framework"] || files.includes("artisan")) set.add("laravel");
  if (req["filament/filament"] || files.some((f) => f.startsWith("app/Filament/"))) set.add("filament");

  // WordPress: a theme (style.css with "Theme Name:"), a plugin header, a
  // wp-config.php, or a composer dependency on WordPress itself.
  const styleCss = files.find((f) => /(^|\/)style\.css$/.test(f) && /Theme Name\s*:/i.test((read(root, f) || "").slice(0, 2000)));
  const pluginHeader = files.filter((f) => /^[^/]+(\/[^/]+)?\.php$/.test(f)).slice(0, 60)
    .some((f) => /Plugin Name\s*:/i.test((read(root, f) || "").slice(0, 2000)));
  if (styleCss || pluginHeader || files.includes("wp-config.php") || req["johnpbloch/wordpress"] || req["roots/wordpress"]) set.add("wordpress");

  if (pubspec !== null) {
    set.add("dart");
    if (/\bflutter\s*:/.test(pubspec)) set.add("flutter");
  }

  let name = null;
  if (pkg && typeof pkg.name === "string" && pkg.name) name = pkg.name;
  else if (composer && typeof composer.name === "string" && composer.name) name = composer.name;
  else if (pubspec) {
    const m = pubspec.match(/^name:\s*["']?([\w.-]+)/m);
    if (m) name = m[1];
  }
  if (!name) name = path.basename(path.resolve(root));

  const frameworks = FRAMEWORK_ORDER.filter((id) => set.has(id));
  const stack = PRIMARY.find((id) => set.has(id)) || "unknown";
  return { stack, frameworks, name };
}
