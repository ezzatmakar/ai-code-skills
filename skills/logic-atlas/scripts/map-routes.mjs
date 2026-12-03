#!/usr/bin/env node
// Maps the surface and the data of one or more repos (spec section 2.3,
// steps 1 and 2) and writes surface.json.
//
// Usage:
//   node scripts/map-routes.mjs <root> [<root> ...] [--repo id=path ...] [--out <file>] [--json]
//
// Each root is one repo of the system (web, API, dashboard, mobile, CMS). A
// --repo id=path names a repo; a positional root that is not named gets an id
// from its folder name. The same folder given twice is mapped once.
//
// The output is static and regex-based: it lists leads (routes, handlers,
// jobs, webhooks, SDKs, tables, state fields and the code that sets them),
// never findings. The agent reads the code behind each lead before it writes
// logic-map.json.
//
// Output (sorted, forward-slash paths relative to each repo root):
//   { tool, version, repos: [{ id, path, stack, frameworks }],
//     items: [{ repo, kind, name, method?, path?, file, line, detail? }],
//     data: { tables, models, stateCandidates }, sdks: [...],
//     errors: [{ repo, file, error }] }
//
// A file that makes an extractor throw is listed in `errors`, the rest of
// that file is skipped, and the run goes on; one bad file never aborts it.
//
// By default it writes ./logic-atlas/surface.json under the current folder,
// the only place the skill writes to. --out picks another file; --json prints
// to stdout and writes nothing.
//
// Zero dependencies, no network access, Node 18 or newer.

import { readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { walkProject } from "./lib/walk.mjs";
import { detectStack } from "./lib/stack.mjs";
import { stableStringify, cmp, cmpBy } from "./lib/json.mjs";
import { SDKS } from "./lib/sdks.mjs";
import {
  extractNext, extractNodeRoutes, extractNest, extractGraphql, extractLaravelRoutes, extractLaravelClasses,
  extractLaravelSchedule, extractFilament, extractWordPress, extractFlutter, extractOutbound, extractSdkImports,
  extractManifestSdks, extractNodeEvents, markWebhooks,
} from "./lib/surface.mjs";
import {
  extractMigrations, extractEloquentModels, extractPhpEnums, extractTsEnums, extractPrisma, extractTypeorm,
  extractDrizzle, extractStateSites, buildStateCandidates,
} from "./lib/data.mjs";

export const TOOL = "map-routes";
export const VERSION = "1.0.0";

export const ITEM_KINDS = [
  "page", "route", "api", "server-action", "graphql", "controller", "filament-resource", "filament-action",
  "wp-hook", "wp-rest", "wp-cpt", "wp-ajax", "flutter-screen", "flutter-route", "flutter-repository",
  "job", "cron", "webhook-in", "webhook-out", "event", "listener", "middleware", "policy", "sdk-call",
];

const JS_RE = /\.(js|jsx|ts|tsx|mjs|cjs)$/;
const read = (abs) => {
  try { return readFileSync(abs, "utf8"); } catch { return null; }
};
const toPosix = (p) => p.split(path.sep).join("/");

// Maps one repo. `root` is an absolute folder. Each file is read inside its
// own try/catch: a file that makes an extractor throw is recorded in `errors`
// as { file, error } and the run goes on. `onFile` is called with each file
// path before it is read; the selftest uses it to make one file fail.
export function mapRepo(id, root, { onFile = null } = {}) {
  const errors = [];
  const guard = (file, fn) => {
    try {
      if (onFile) onFile(file);
      fn();
    } catch (err) {
      errors.push({ repo: id, file, error: String((err && err.message) || err).split("\n")[0].slice(0, 300) });
    }
  };
  const { files } = walkProject(root);
  const stack = detectStack(root, files);
  const fw = new Set(stack.frameworks);
  const nodeServer = ["express", "fastify", "hono", "koa"].some((f) => fw.has(f));
  const items = [];
  const tables = [];
  const models = [];
  const enums = [];
  const sites = [];
  const manifestHits = [];

  for (const file of files) guard(file, () => {
    const isJs = JS_RE.test(file);
    const isPhp = file.endsWith(".php");
    const isDart = file.endsWith(".dart");
    const isGql = /\.(graphql|gql)$/.test(file);
    const isPrisma = file.endsWith(".prisma");
    const isManifest = /(^|\/)(package\.json|composer\.json|pubspec\.yaml)$/.test(file);
    if (!isJs && !isPhp && !isDart && !isGql && !isPrisma && !isManifest) return;
    const text = read(path.join(root, file));
    if (text === null) return;

    if (isManifest) {
      manifestHits.push(...extractManifestSdks(file, text));
      return;
    }
    if (isGql) {
      items.push(...extractGraphql(file, text));
      return;
    }
    if (isPrisma) {
      const p = extractPrisma(file, text);
      tables.push(...p.tables);
      models.push(...p.models);
      enums.push(...p.enums);
      return;
    }
    if (isJs) {
      items.push(...extractNext(file, text, { pagesRouter: fw.has("nextjs") }));
      if (nodeServer) items.push(...extractNodeRoutes(file, text));
      if (/@Controller\(/.test(text)) items.push(...extractNest(file, text));
      if (/\b(?:type\s+(?:Query|Mutation)\b|(?:Query|Mutation)\s*:\s*\{|@(?:Query|Mutation)\()/.test(text)) items.push(...extractGraphql(file, text));
      items.push(...extractOutbound(file, text));
      items.push(...extractSdkImports(file, text));
      items.push(...extractNodeEvents(file, text));
      if (/@Entity\(/.test(text)) {
        const t = extractTypeorm(file, text);
        tables.push(...t.tables);
        models.push(...t.models);
      }
      if (/\b(?:pgTable|mysqlTable|sqliteTable)\s*\(/.test(text)) tables.push(...extractDrizzle(file, text).tables);
      if (/\benum\s+\w+\s*\{/.test(text)) enums.push(...extractTsEnums(file, text));
      sites.push(...extractStateSites(file, text));
    }
    if (isPhp) {
      if (/(^|\/)routes\/[^/]+\.php$/.test(file)) items.push(...extractLaravelRoutes(file, text));
      items.push(...extractLaravelClasses(file, text));
      if (/Schedule::|\$schedule\s*->/.test(text)) items.push(...extractLaravelSchedule(file, text));
      items.push(...extractFilament(file, text));
      if (/\b(?:register_rest_route|add_action|add_filter|register_post_type|wp_schedule_(?:single_)?event)\s*\(/.test(text)) items.push(...extractWordPress(file, text));
      items.push(...extractOutbound(file, text));
      items.push(...extractSdkImports(file, text));
      if (/(^|\/)migrations\//.test(file)) tables.push(...extractMigrations(file, text));
      else {
        models.push(...extractEloquentModels(file, text));
        sites.push(...extractStateSites(file, text));
      }
      if (/\benum\s+\w+/.test(text)) enums.push(...extractPhpEnums(file, text));
    }
    if (isDart) {
      items.push(...extractFlutter(file, text));
      items.push(...extractSdkImports(file, text));
    }
  });

  // Merge Laravel alter migrations into their tables.
  const tableByName = new Map();
  const mergedTables = [];
  for (const t of tables) {
    const prev = tableByName.get(t.name);
    if (prev && t.source === "laravel-migration-alter") {
      for (const col of t.columns) {
        if (!prev.columns.some((c) => c.name === col.name)) prev.columns.push({ ...col, file: t.file });
      }
      continue;
    }
    const copy = { ...t, source: t.source === "laravel-migration-alter" ? "laravel-migration" : t.source, columns: [...t.columns] };
    tableByName.set(t.name, copy);
    mergedTables.push(copy);
  }

  // One item per unique (kind, name, method, file, line).
  const seen = new Set();
  const outItems = [];
  for (const it of markWebhooks(items)) {
    const k = [it.kind, it.name, it.method || "", it.file, it.line].join("\u0000");
    if (seen.has(k)) continue;
    seen.add(k);
    outItems.push({ repo: id, ...it });
  }

  // SDKs: manifest packages plus import sites.
  const sdkMap = new Map();
  const sdkEntry = (sdk) => {
    if (!sdkMap.has(sdk.id)) sdkMap.set(sdk.id, { repo: id, id: sdk.id, label: sdk.label, category: sdk.category, packages: new Set(), evidence: new Set() });
    return sdkMap.get(sdk.id);
  };
  for (const h of manifestHits) {
    const e = sdkEntry(h.sdk);
    e.packages.add(h.package);
    e.evidence.add(`${h.file}:${h.line}`);
  }
  // Import sites count too, even without a manifest entry (a monorepo may
  // hoist the dependency to its root).
  const SDK_BY_ID = new Map(SDKS.map((s) => [s.id, s]));
  for (const it of outItems) {
    if (it.kind !== "sdk-call" || !SDK_BY_ID.has(it.name)) continue;
    sdkEntry(SDK_BY_ID.get(it.name)).evidence.add(`${it.file}:${it.line}`);
  }
  const evidenceOrder = (a, b) => {
    const ma = /^(.*):(\d+)$/.exec(a);
    const mb = /^(.*):(\d+)$/.exec(b);
    return ma[1] !== mb[1] ? cmp(ma[1], mb[1]) : Number(ma[2]) - Number(mb[2]);
  };
  const sdks = [...sdkMap.values()].map((e) => ({ ...e, packages: [...e.packages].sort(cmp), evidence: [...e.evidence].sort(evidenceOrder) }));

  const stateCandidates = buildStateCandidates(id, { tables: mergedTables, models, enums, sites });

  return {
    repo: { id, stack: stack.stack, frameworks: stack.frameworks, name: stack.name },
    items: outItems,
    tables: mergedTables.map((t) => ({ repo: id, ...t })),
    models: models.map((m) => ({ repo: id, ...m })),
    stateCandidates,
    sdks,
    errors,
  };
}

// Turns positional roots and --repo id=path pairs into a unique repo list.
export function resolveRepos(roots, repoArgs, cwd = process.cwd()) {
  const repos = [];
  const byAbs = new Map();
  const ids = new Set();
  const uniqueId = (base) => {
    let id = base.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "repo";
    if (!/^[a-z0-9]/.test(id)) id = `r-${id}`;
    let n = 2;
    const start = id;
    while (ids.has(id)) id = `${start}-${n++}`;
    return id;
  };
  const add = (id, p) => {
    const abs = path.resolve(cwd, p);
    if (byAbs.has(abs)) return;
    let st;
    try { st = statSync(abs); } catch { throw new Error(`no such folder: ${p}`); }
    if (!st.isDirectory()) throw new Error(`not a folder: ${p}`);
    const finalId = id && !ids.has(id) ? id : uniqueId(id || path.basename(abs));
    ids.add(finalId);
    const rel = toPosix(path.relative(cwd, abs)) || ".";
    const entry = { id: finalId, abs, path: rel };
    byAbs.set(abs, entry);
    repos.push(entry);
  };
  for (const spec of repoArgs) {
    const eq = spec.indexOf("=");
    if (eq < 1) throw new Error(`--repo expects id=path, got "${spec}"`);
    const id = spec.slice(0, eq);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`--repo id "${id}" must be a lowercase slug (a-z, 0-9, -)`);
    add(id, spec.slice(eq + 1));
  }
  for (const r of roots) add(null, r);
  return repos;
}

export function mapSurface(repos, { onFile = null } = {}) {
  const out = { tool: TOOL, version: VERSION, repos: [], items: [], data: { tables: [], models: [], stateCandidates: [] }, sdks: [], errors: [] };
  for (const r of repos) {
    const res = mapRepo(r.id, r.abs, { onFile });
    out.repos.push({ id: r.id, path: r.path, stack: res.repo.stack, frameworks: res.repo.frameworks, name: res.repo.name });
    out.items.push(...res.items);
    out.data.tables.push(...res.tables);
    out.data.models.push(...res.models);
    out.data.stateCandidates.push(...res.stateCandidates);
    out.sdks.push(...res.sdks);
    out.errors.push(...res.errors);
  }
  out.repos.sort(cmpBy("id"));
  out.items.sort(cmpBy("repo", "kind", "file", "line", "name", "method"));
  out.data.tables.sort(cmpBy("repo", "name", "file", "line"));
  for (const t of out.data.tables) t.columns.sort(cmpBy("file", "line", "name"));
  out.data.models.sort(cmpBy("repo", "name", "file"));
  for (const m of out.data.models) m.relations.sort(cmpBy("line", "name"));
  out.data.stateCandidates.sort(cmpBy("repo", "table", "field"));
  for (const c of out.data.stateCandidates) c.sites.sort(cmpBy("file", "line", "value"));
  out.sdks.sort(cmpBy("repo", "id"));
  out.errors.sort(cmpBy("repo", "file"));
  return out;
}

export function summarize(surface) {
  const lines = [];
  for (const r of surface.repos) {
    const counts = new Map();
    for (const it of surface.items) if (it.repo === r.id) counts.set(it.kind, (counts.get(it.kind) || 0) + 1);
    const kinds = ITEM_KINDS.filter((k) => counts.has(k)).map((k) => `${counts.get(k)} ${k}`).join(", ") || "no items";
    const tables = surface.data.tables.filter((t) => t.repo === r.id).length;
    const states = surface.data.stateCandidates.filter((c) => c.repo === r.id).length;
    const sdks = surface.sdks.filter((s) => s.repo === r.id).map((s) => s.id);
    lines.push(`${r.id} (${r.stack}${r.frameworks.length ? `: ${r.frameworks.join(", ")}` : ""}) — ${r.path}`);
    lines.push(`  items: ${kinds}`);
    lines.push(`  data: ${tables} table${tables === 1 ? "" : "s"}, ${states} state field${states === 1 ? "" : "s"}${sdks.length ? ` · sdks: ${sdks.join(", ")}` : ""}`);
    const failed = (surface.errors || []).filter((e) => e.repo === r.id).length;
    if (failed) lines.push(`  errors: ${failed} file${failed === 1 ? "" : "s"} failed to map and ${failed === 1 ? "was" : "were"} skipped (see errors)`);
  }
  return `${lines.join("\n")}\n`;
}

const HELP = `map-routes: map the routes, handlers, jobs, webhooks, SDKs and data of one or more repos.

Usage:
  node scripts/map-routes.mjs <root> [<root> ...] [--repo id=path ...] [--out <file>] [--json]

Options:
  --repo id=path  Name a repo (repeatable). Named repos need no positional root.
  --out <file>    Where to write surface.json (default: ./logic-atlas/surface.json).
  --json          Print the surface JSON to stdout and write nothing.

The output lists leads, not findings: read the code behind each one.
`;

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), { boolean: ["json", "help"], string: ["out"], multi: ["repo"] });
  } catch (err) {
    process.stderr.write(`map-routes: ${err.message}\n\n${HELP}`);
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (!args._.length && !args.repo.length) {
    process.stderr.write(HELP);
    process.exit(2);
  }
  let repos;
  try {
    repos = resolveRepos(args._, args.repo);
  } catch (err) {
    process.stderr.write(`map-routes: ${err.message}\n`);
    process.exit(2);
  }
  const surface = mapSurface(repos);
  const json = stableStringify(surface);
  if (args.json) {
    process.stdout.write(json);
    return;
  }
  const out = path.resolve(typeof args.out === "string" ? args.out : path.join("logic-atlas", "surface.json"));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, json);
  process.stdout.write(`${summarize(surface)}wrote ${toPosix(path.relative(process.cwd(), out)) || out}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
