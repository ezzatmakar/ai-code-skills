#!/usr/bin/env node
// build-atlas: builds the Logic Atlas outputs from a validated logic-map.json.
//
// Usage:
//   node scripts/build-atlas.mjs <project-root> [--map <file>] [--date YYYY-MM-DD] [--title <name>]
//
// Input: <project-root>/logic-atlas/logic-map.json, or the file given with --map.
//
// The map is validated first, in-process, with the project root as the
// evidence root (the same checks as validate-map --root <project-root>).
// Errors stop the build and are printed; warnings are printed and the build
// goes on.
//
// Outputs, all written to <project-root>/logic-atlas/:
//   atlas.html      One self-contained interactive page. scale-ui.css,
//                   iso-kit.js and atlas-app.js are inlined into
//                   assets/atlas-template.html, and the data goes into
//                   <script type="application/json" id="atlas-data"> as
//                   { meta: { project, date, generator }, map, layout }.
//                   layout is IsoKit.autoLayout over every entity (computed
//                   here by running iso-kit.js in a vm context, so the browser
//                   and the build agree), with each entity's gx/gy override
//                   merged in.
//   logic-audit.md  The system summary and the findings sorted by severity,
//                   with the steps where each finding appears.
//   overview.mmd    A Mermaid flowchart of the whole system, for READMEs and
//                   pull requests.
//
// --date defaults to today in local time. The same map and the same date
// always give byte-identical files.
//
// Zero dependencies, no network access, Node 18 or newer.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { sortKeys } from "./lib/json.mjs";
import { validateMap, formatReport } from "./validate-map.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(HERE, "..", "assets");
const OUT_DIR_NAME = "logic-atlas";
export const VERSION = "1.0.0";
export const GENERATOR = `logic-atlas ${VERSION}`;
export const SEVERITIES = ["critical", "high", "med", "low"];

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const arr = (v) => (Array.isArray(v) ? v : []);

// ------------------------------------------------------------------ iso-kit

let kitCache = null;
// Runs iso-kit.js in a vm context with a minimal window stub. Only the parts
// that never touch the DOM (autoLayout, KIND_MAP, GRADIENTS) are used.
export function loadIsoKit() {
  if (kitCache) return kitCache;
  const context = { window: {} };
  vm.createContext(context);
  new vm.Script(readFileSync(path.join(ASSETS, "scale-ui", "iso-kit.js"), "utf8"), { filename: "iso-kit.js" }).runInContext(context);
  if (!context.window.IsoKit || typeof context.window.IsoKit.autoLayout !== "function") {
    throw new Error("assets/scale-ui/iso-kit.js did not define IsoKit.autoLayout");
  }
  kitCache = context.window.IsoKit;
  return kitCache;
}

// The overview layout: IsoKit.autoLayout over every entity, then each
// entity's own gx/gy (when both are numbers) replaces the computed cell.
export function overviewLayout(map) {
  const kit = loadIsoKit();
  const entities = arr(map.entities).map((e) => ({ id: e.id, kind: e.kind }));
  const links = arr(map.links).map((l) => ({ id: l.id, from: l.from, to: l.to }));
  const auto = kit.autoLayout(entities, links);
  const out = {};
  for (const e of arr(map.entities)) {
    const cell = typeof e.gx === "number" && typeof e.gy === "number" ? { gx: e.gx, gy: e.gy } : auto[e.id];
    // Normalize -0 and copy out of the vm realm.
    if (cell) out[e.id] = { gx: cell.gx + 0, gy: cell.gy + 0 };
  }
  return out;
}

// ------------------------------------------------------------------ atlas.html

// JSON that is safe inside <script type="application/json">: "<" becomes
// < (so "</script>" and "<!--" cannot appear), the two JavaScript line
// separators are escaped, and the few substrings the self-containment check
// looks for are escaped too. JSON.parse restores every one of them. Keys are
// sorted so the output never depends on key order in the input file.
export function safeJson(data) {
  return JSON.stringify(sortKeys(data))
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/url\(/gi, (m) => `${m.slice(0, 3)}\\u0028`)
    .replace(/@import/gi, "\\u0040import")
    .replace(/fetch\(/g, "fetch\\u0028");
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function assertInlineSafe(name, text) {
  if (/<\/script/i.test(text)) throw new Error(`${name} contains "</script" and cannot be inlined`);
}

export function renderAtlas({ data, title }) {
  const template = readFileSync(path.join(ASSETS, "atlas-template.html"), "utf8");
  const css = readFileSync(path.join(ASSETS, "scale-ui", "scale-ui.css"), "utf8");
  const iso = readFileSync(path.join(ASSETS, "scale-ui", "iso-kit.js"), "utf8");
  const app = readFileSync(path.join(ASSETS, "atlas-app.js"), "utf8");
  assertInlineSafe("iso-kit.js", iso);
  assertInlineSafe("atlas-app.js", app);
  if (/<\/style/i.test(css)) throw new Error('scale-ui.css contains "</style" and cannot be inlined');
  const parts = {
    "__ATLAS_TITLE__": escHtml(title),
    "/*__SCALE_UI_CSS__*/": css,
    "/*__ISO_KIT_JS__*/": iso,
    "/*__ATLAS_APP_JS__*/": app,
    "__ATLAS_DATA__": safeJson(data),
  };
  return fillTemplate(template, parts);
}

// Replaces every marker in one pass over the template, so text that has been
// substituted (a title, the data, an inlined script) is never scanned again:
// a project name that contains a marker string stays literal.
export function fillTemplate(template, parts) {
  const markers = Object.keys(parts);
  for (const marker of markers) {
    if (!template.includes(marker)) throw new Error(`atlas-template.html is missing the ${marker} marker`);
  }
  const re = new RegExp(markers.map((m) => m.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|"), "g");
  return template.replace(re, (m) => parts[m]);
}

// ------------------------------------------------------------------ shared walks

// Every step of every flow, in reading order, with its place in the map.
export function walkSteps(map) {
  const out = [];
  arr(map.chapters).forEach((c, ci) => {
    arr(c.features).forEach((f) => {
      arr(f.flows).forEach((fl) => {
        arr(fl.steps).forEach((s, si) => {
          out.push({ chapter: c, chapterIndex: ci, feature: f, flow: fl, step: s, n: si + 1 });
        });
      });
    });
  });
  return out;
}

const chapterName = (c) => `${c.id}. ${c.title}`;
export const stepPlace = (w) => `${chapterName(w.chapter)} / ${w.feature.title} / ${w.flow.title} / step ${w.n}`;
export const stepRoute = (w) => `#/${w.feature.id}/${w.flow.id}/${w.n}`;

const findingNumber = (id) => {
  const m = String(id).match(/(\d+)$/);
  return m ? Number(m[1]) : 0;
};
// Severity order (critical, high, med, low), then the numeric part of the id.
export function sortFindings(findings) {
  return arr(findings).slice().sort((a, b) => {
    const sa = SEVERITIES.indexOf(a.severity);
    const sb = SEVERITIES.indexOf(b.severity);
    if (sa !== sb) return sa - sb;
    const na = findingNumber(a.id);
    const nb = findingNumber(b.id);
    if (na !== nb) return na - nb;
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
  });
}

export function severityCounts(findings) {
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  for (const f of arr(findings)) if (f.severity in counts) counts[f.severity] += 1;
  return counts;
}

// ------------------------------------------------------------------ logic-audit.md

// One Markdown table cell: no line breaks, and pipes escaped.
const cell = (s) => String(s ?? "").replace(/\r?\n+/g, " ").replace(/\|/g, "\\|").trim();
const code = (s) => `\`${String(s).replace(/`/g, "'")}\``;

export function renderAudit(map, { date, project }) {
  const findings = sortFindings(map.findings);
  const steps = walkSteps(map);
  const counts = severityCounts(findings);
  const featureCount = arr(map.chapters).reduce((n, c) => n + arr(c.features).length, 0);
  const flowCount = arr(map.chapters).reduce((n, c) => n + arr(c.features).reduce((m, f) => m + arr(f.flows).length, 0), 0);
  const lines = [];
  lines.push(`# Logic audit: ${project}`);
  lines.push("");
  lines.push(`Generated by ${GENERATOR} on ${date} from \`logic-atlas/logic-map.json\`. Do not edit this file by hand: fix the map and rebuild.`);
  lines.push("");
  lines.push("## System");
  lines.push("");
  lines.push(String((map.system && map.system.summary) || "No summary was written for this system.").trim());
  lines.push("");
  const repos = arr(map.system && map.system.repos).map((r) => `${code(r.id)} (${r.stack}, ${code(`${r.path}/`)})`);
  if (repos.length) lines.push(`Repos: ${repos.join(", ")}.`);
  lines.push(`The map has ${arr(map.entities).length} entities, ${arr(map.links).length} links, ${featureCount} features, ${flowCount} flows, ${steps.length} steps and ${findings.length} findings.`);
  lines.push("");
  lines.push("## Findings");
  lines.push("");
  if (!findings.length) {
    lines.push("The audit found no problems.");
    lines.push("");
  } else {
    lines.push("| ID | Severity | Category | Finding | Where | Impact | Fix |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const f of findings) {
      const ev = arr(f.evidence);
      const where = ev.length ? `${code(ev[0])}${ev.length > 1 ? ` (+${ev.length - 1} more)` : ""}` : "";
      lines.push(`| ${cell(f.id)} | ${cell(f.severity)} | ${cell(f.category)} | ${cell(f.title)} | ${cell(where)} | ${cell(f.impact)} | ${cell(f.fix)} |`);
    }
    lines.push("");
    lines.push("## Details");
    lines.push("");
    for (const f of findings) {
      lines.push(`### ${f.id} · ${String(f.title).trim()}`);
      lines.push("");
      lines.push(`- **Severity:** ${f.severity} · **Category:** ${f.category}`);
      const ev = arr(f.evidence);
      lines.push(`- **Evidence:** ${ev.length ? ev.map(code).join(", ") : "none"}`);
      const at = steps.filter((w) => arr(w.step.findings).includes(f.id));
      if (at.length) {
        lines.push("- **Appears in:**");
        for (const w of at) lines.push(`  - [${stepPlace(w)}](atlas.html${stepRoute(w)})${w.step.badge === "FINDING" ? "" : ` (${w.step.badge} step)`}`);
      } else {
        lines.push("- **Appears in:** no step yet. Attach it to the step where it happens.");
      }
      lines.push(`- **Impact:** ${String(f.impact).trim()}`);
      lines.push(`- **Fix:** ${String(f.fix).trim()}`);
      lines.push("");
    }
  }
  lines.push("## Counts by severity");
  lines.push("");
  lines.push("| Severity | Count |");
  lines.push("|---|---|");
  for (const s of SEVERITIES) lines.push(`| ${s} | ${counts[s]} |`);
  lines.push(`| **Total** | **${findings.length}** |`);
  lines.push("");
  return lines.join("\n");
}

// ------------------------------------------------------------------ overview.mmd

// Mermaid node ids: entity ids are lowercase slugs ([a-z0-9-]), so swapping
// "-" for "_" behind a prefix is unique and never hits a Mermaid keyword.
export const mmdId = (id) => `n_${String(id).replace(/[^A-Za-z0-9]/g, "_")}`;
export const mmdRepoId = (id) => `repo_${String(id).replace(/[^A-Za-z0-9]/g, "_")}`;
// Text inside a quoted Mermaid label. Quotes, pipes and angle brackets become
// entity codes; line breaks become spaces.
export const mmdText = (s) => String(s ?? "")
  .replace(/\r?\n+/g, " ")
  .replace(/"/g, "#quot;")
  .replace(/\|/g, "#124;")
  .replace(/</g, "#lt;")
  .replace(/>/g, "#gt;")
  .trim();

const SHAPES = {
  database: ["[(", ")]"], store: ["[(", ")]"],
  queue: ["[[", "]]"], job: ["[[", "]]"], cron: ["[[", "]]"],
  external: ["{{", "}}"], "3rd-party": ["{{", "}}"], dns: ["{{", "}}"], push: ["{{", "}}"], payment: ["{{", "}}"],
  actor: ["([", "])"],
  client: ["[/", "/]"], web: ["[/", "/]"], browser: ["[/", "/]"], mobile: ["[/", "/]"], admin: ["[/", "/]"],
};
const COLOR_FAMILIES = ["actor", "blue", "green", "orange", "purple", "slab", "store", "yellow"];

export function mmdNode(e) {
  const [open, close] = Object.hasOwn(SHAPES, e.kind) ? SHAPES[e.kind] : ["[", "]"];
  const text = e.sub ? `${mmdText(e.label)}<br/>${mmdText(e.sub)}` : mmdText(e.label);
  return `${mmdId(e.id)}${open}"${text}"${close}`;
}

export function mmdEdge(l) {
  // Dashed means async or inferred, the same rule the atlas draws by.
  const arrow = l.dashed === true || l.inferred === true || l.kind === "async" ? "-.->" : "-->";
  const label = mmdText(l.label);
  return `${mmdId(l.from)} ${arrow}${label ? `|"${label}"|` : ""} ${mmdId(l.to)}`;
}

export function renderMermaid(map, { date }) {
  const kit = loadIsoKit();
  const colorOf = (e) => {
    if (e.kind === "actor") return "actor";
    if (e.color && Object.hasOwn(kit.GRADIENTS, e.color)) return e.color;
    const spec = Object.hasOwn(kit.KIND_MAP, e.kind) ? kit.KIND_MAP[e.kind] : null;
    return spec && spec.color ? spec.color : "blue";
  };
  const repos = arr(map.system && map.system.repos);
  const entities = arr(map.entities);
  const lines = [];
  lines.push(`%% overview.mmd: the whole-system map of ${mmdText(map.system && map.system.name)}.`);
  lines.push(`%% Generated by ${GENERATOR} (scripts/build-atlas.mjs) from logic-atlas/logic-map.json on ${date}.`);
  lines.push("%% Do not edit by hand: change logic-map.json and rebuild. Dashed arrows are async or inferred links.");
  lines.push("flowchart LR");
  const groups = repos.map((r) => ({ id: mmdRepoId(r.id), title: `${r.id} · ${r.stack}`, members: entities.filter((e) => e.repo === r.id) }));
  const known = new Set(repos.map((r) => r.id));
  groups.push({ id: "repo_none", title: "Outside the repos", members: entities.filter((e) => !e.repo || !known.has(e.repo)) });
  for (const g of groups) {
    if (!g.members.length) continue;
    lines.push(`  subgraph ${g.id}["${mmdText(g.title)}"]`);
    for (const e of g.members) lines.push(`    ${mmdNode(e)}`);
    lines.push("  end");
  }
  for (const l of arr(map.links)) lines.push(`  ${mmdEdge(l)}`);
  const fills = {
    actor: ["#f8f0e6", "#1d1b18"],
  };
  for (const name of COLOR_FAMILIES) {
    const [fill, stroke] = fills[name] || [kit.GRADIENTS[name].top[1], "#46413b"];
    lines.push(`  classDef ${name} fill:${fill},stroke:${stroke},color:#1d1b18`);
  }
  lines.push("  classDef inferred stroke-dasharray:4 3");
  for (const name of COLOR_FAMILIES) {
    const ids = entities.filter((e) => colorOf(e) === name).map((e) => mmdId(e.id));
    if (ids.length) lines.push(`  class ${ids.join(",")} ${name}`);
  }
  const inferred = entities.filter((e) => e.inferred).map((e) => mmdId(e.id));
  if (inferred.length) lines.push(`  class ${inferred.join(",")} inferred`);
  return lines.join("\n") + "\n";
}

// ------------------------------------------------------------------ build

export function buildAtlas(rootArg, { map: mapArg = null, date = null, title = null } = {}) {
  const root = path.resolve(rootArg);
  const outDir = path.join(root, OUT_DIR_NAME);
  const mapFile = mapArg ? path.resolve(mapArg) : path.join(outDir, "logic-map.json");
  let map;
  try {
    map = JSON.parse(readFileSync(mapFile, "utf8"));
  } catch (err) {
    return { ok: false, report: `cannot read ${path.relative(process.cwd(), mapFile) || mapFile}: ${err.message}\n` };
  }
  const result = validateMap(map, { root });
  if (result.errors.length) return { ok: false, report: formatReport(result) };
  const warnings = result.warnings.length ? formatReport(result) : "";

  const project = title || (map.system && map.system.name) || path.basename(root);
  const when = date || today();
  const data = {
    meta: { project, date: when, generator: GENERATOR },
    map,
    layout: overviewLayout(map),
  };
  mkdirSync(outDir, { recursive: true });
  const file = (name) => path.join(outDir, name);
  writeFileSync(file("atlas.html"), renderAtlas({ data, title: `${project} · Logic Atlas` }));
  writeFileSync(file("logic-audit.md"), renderAudit(map, { date: when, project }));
  writeFileSync(file("overview.mmd"), renderMermaid(map, { date: when }));

  const counts = severityCounts(map.findings);
  const s = result.stats;
  const rel = (p) => path.relative(process.cwd(), p) || p;
  const summary = [
    `${project} · ${GENERATOR} · ${when}`,
    `features ${s.features} · flows ${s.flows} · steps ${s.steps} · entities ${s.entities} · links ${s.links}`,
    `findings ${s.findings} · ${SEVERITIES.map((k) => `${k} ${counts[k]}`).join(" · ")}`,
    `wrote ${rel(file("atlas.html"))}`,
    `wrote ${rel(file("logic-audit.md"))}`,
    `wrote ${rel(file("overview.mmd"))}`,
  ];
  return { ok: true, outDir, summary, warnings, data };
}

const HELP = `build-atlas: build the Logic Atlas page, the audit and the Mermaid overview.

Usage:
  node scripts/build-atlas.mjs <project-root> [--map <file>] [--date YYYY-MM-DD] [--title <name>]

  --map <file>    The logic map to build (default: <project-root>/logic-atlas/logic-map.json).
  --date <date>   The date printed in the outputs (default: today, local time).
  --title <name>  The project name shown in the atlas (default: system.name).

The map is validated first, with <project-root> as the evidence root. Errors
stop the build; warnings are printed and the build goes on.

Writes <project-root>/logic-atlas/{atlas.html, logic-audit.md, overview.mmd}.
Exit codes: 0 built, 1 invalid map, 2 usage error.
`;

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), { boolean: ["help"], string: ["map", "date", "title"] });
  } catch (err) {
    process.stderr.write(`build-atlas: ${err.message}\n\n${HELP}`);
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (args._.length !== 1) {
    process.stderr.write(HELP);
    process.exit(2);
  }
  if (args.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(args.date))) {
    process.stderr.write("build-atlas: --date must be YYYY-MM-DD\n");
    process.exit(2);
  }
  const res = buildAtlas(args._[0], { map: args.map || null, date: args.date || null, title: args.title || null });
  if (!res.ok) {
    process.stderr.write(`build-atlas: the map is not valid, nothing was written.\n${res.report}`);
    process.exit(1);
  }
  if (res.warnings) process.stderr.write(res.warnings);
  process.stdout.write(res.summary.join("\n") + "\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`build-atlas: ${err && err.stack ? err.stack : err}\n`);
    process.exit(1);
  }
}
