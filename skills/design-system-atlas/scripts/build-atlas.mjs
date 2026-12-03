#!/usr/bin/env node
// build-atlas: builds the self-contained Design System Atlas page.
//
// Usage:
//   node scripts/build-atlas.mjs <project-root> [--rescan] [--date YYYY-MM-DD] [--title <name>]
//
// Output folder: <project-root>/design-system-atlas/
//   scan.json, tokens.json, tokens.css, drift.json, drift-report.md,
//   inventory.json (seeded once, never overwritten) and atlas.html.
//
// When scan.json, tokens.json or drift.json is missing, or --rescan is given,
// the scan and drift steps run first (in-process, no child processes).
// Otherwise the existing files are reused: findings the agent added to
// drift.json are kept, sorted, renumbered and counted in the metrics, and
// entries in its `dismissed` array ([{ key, reason }]) remove the matching
// findings. Either way drift-report.md is regenerated from the merged
// drift.json on every build, so the agent edits drift.json, never the
// Markdown.
//
// tokens.json is the source of truth for the semantic layer. Every build
// rewrites tokens.css from tokens.json and derives drift.json ->
// analysis.semantic from it, so a role corrected in tokens.json shows up in
// the atlas and the CSS after a plain build. A --rescan keeps each corrected
// mapping while its primitive still exists, and prints a note for each one it
// drops. --date defaults to today in local time; the same inputs and the
// same date always give byte-identical files.
//
// inventory.json shape (the agent edits this file; the builder only seeds it
// from the scan's component candidates when it does not exist yet):
//
//   {
//     "components": [
//       {
//         "id": "button",                       // unique, URL-safe
//         "name": "Button",
//         "kind": "button" | "input" | "card" | "badge" | "nav" | "table"
//               | "modal" | "toast" | "tabs" | "other",
//         "variants": [
//           {
//             "name": "primary",
//             "style": {                          // CSS values, hex colors or
//               "background": "#2563eb",          // DTCG references such as
//               "color": "#ffffff",               // "{color.semantic.accent.primary}"
//               "borderColor": "#2563eb",
//               "radius": "8px",
//               "paddingInline": "16px",
//               "paddingBlock": "8px",
//               "fontSize": "14px",
//               "fontWeight": "600",
//               "shadow": "none"
//             }
//           }
//         ],
//         "states": ["hover", "focus", "disabled", "active"],   // states that exist
//         "missingStates": ["focus"],                            // states that should exist but do not
//         "tokens": ["color.semantic.accent.primary", "radius.sm"],
//         "usages": 3,                            // places that reuse the component
//         "copies": 0,                            // places that copy-paste it instead
//         "evidence": ["components/Button.tsx:4"]
//       }
//     ],
//     "patterns": [
//       { "id": "product-grid", "name": "Product grid", "description": "...", "evidence": ["app/page.tsx:14"] }
//     ]
//   }
//
// Zero dependencies, no network access, Node 18 or newer.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { scanProject, VERSION } from "./scan-tokens.mjs";
import { findDrift, reconcileFindings, computeMetrics, renderReport, writeOutputs, renderTokensCss, semanticFromTokens } from "./find-drift.mjs";
import { stableStringify, sortKeys } from "./lib/json.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(HERE, "..", "assets");
const OUT_DIR_NAME = "design-system-atlas";
const GENERATOR = `design-system-atlas ${VERSION}`;
const INTERACTIVE = new Set(["button", "input", "nav", "tabs"]);
const ALL_STATES = ["hover", "focus", "disabled", "active"];

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

// Seeds inventory.json from the scan's component candidates.
export function seedInventory(scan) {
  const components = (scan.components || [])
    .filter((c) => c.kind !== "other" || c.source === "copy-paste")
    .map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      variants: (c.variants && c.variants.length ? c.variants : ["default"]).map((v) => ({ name: v, style: {} })),
      states: c.states || [],
      missingStates: INTERACTIVE.has(c.kind) ? ALL_STATES.filter((s) => !(c.states || []).includes(s)) : [],
      tokens: [],
      usages: c.usages || 0,
      copies: c.copies || 0,
      evidence: c.evidence || [],
      seeded: true,
    }));
  return { components, patterns: [] };
}

// Trims the scan values to what the atlas UI needs.
function trimValues(values) {
  const out = {};
  for (const [category, list] of Object.entries(values || {})) {
    out[category] = list.slice(0, 80).map((v) => ({
      value: v.value,
      normalized: v.normalized,
      count: v.count,
      tokenizedCount: v.tokenizedCount,
      token: v.token,
      declaredAs: v.declaredAs || [],
      roles: v.roles,
      occurrences: (v.occurrences || []).slice(0, 10).map((o) => ({ file: o.file, line: o.line, property: o.property, tokenized: o.tokenized })),
    }));
  }
  return out;
}

// JSON that is safe inside <script type="application/json">: "<" becomes
// < (so "</script>" and "<!--" cannot appear), the two JavaScript line
// separators are escaped, and the few substrings the self-containment check
// looks for are escaped too. JSON.parse restores every one of them. Keys are
// sorted so a build from files on disk and a build from a fresh scan embed
// byte-identical data.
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

export function buildAtlas(rootArg, { rescan = false, date = null, title = null } = {}) {
  const root = path.resolve(rootArg);
  const outDir = path.join(root, OUT_DIR_NAME);
  mkdirSync(outDir, { recursive: true });
  const file = (name) => path.join(outDir, name);
  const needScan = rescan || !existsSync(file("scan.json")) || !existsSync(file("tokens.json")) || !existsSync(file("drift.json"));

  let scan;
  let tokens;
  let drift;
  let notes = [];
  if (needScan) {
    scan = scanProject(root);
    writeFileSync(file("scan.json"), stableStringify(scan));
    const previous = existsSync(file("drift.json")) ? readJson(file("drift.json")) : null;
    const previousTokens = existsSync(file("tokens.json")) ? readJson(file("tokens.json")) : null;
    const result = findDrift(scan, { previous, previousTokens });
    writeOutputs(outDir, result);
    tokens = result.tokens;
    drift = result.drift;
    notes = result.notes;
  } else {
    scan = readJson(file("scan.json"));
    tokens = readJson(file("tokens.json"));
    drift = readJson(file("drift.json"));
    const findings = Array.isArray(drift.findings) ? drift.findings : [];
    const merged = reconcileFindings(findings.filter((f) => f && f.source === "engine"), { findings, dismissed: drift.dismissed });
    drift.findings = merged.findings;
    drift.dismissed = merged.dismissed;
    drift.metrics = computeMetrics(scan, drift.findings);
    // tokens.json is the source of truth for the semantic layer: the CSS and
    // analysis.semantic are derived from it on every build, so one edit to
    // tokens.json is a complete role correction.
    drift.analysis = { ...(drift.analysis || {}), semantic: semanticFromTokens(tokens) };
    writeFileSync(file("drift.json"), stableStringify(drift));
    writeFileSync(file("tokens.css"), renderTokensCss(tokens, { name: scan.stack ? scan.stack.name : null }));
  }
  // The report always mirrors the merged drift.json.
  writeFileSync(file("drift-report.md"), renderReport(scan, drift));

  let inventory;
  if (existsSync(file("inventory.json"))) {
    inventory = readJson(file("inventory.json"));
  } else {
    inventory = seedInventory(scan);
    writeFileSync(file("inventory.json"), stableStringify(inventory));
  }
  inventory = {
    components: Array.isArray(inventory.components) ? inventory.components : [],
    patterns: Array.isArray(inventory.patterns) ? inventory.patterns : [],
  };

  const project = title || (scan.stack && scan.stack.name) || path.basename(root);
  const when = date || today();
  const data = {
    meta: {
      project,
      date: when,
      stack: scan.stack ? scan.stack.summary : "",
      frameworks: scan.stack ? scan.stack.frameworks : [],
      fileCount: scan.fileCount,
      generator: GENERATOR,
    },
    tokens,
    values: trimValues(scan.values),
    pairs: (drift.analysis && drift.analysis.contrastPairs) || [],
    inventory,
    drift: {
      metrics: drift.metrics,
      findings: drift.findings,
      analysis: drift.analysis ? { semantic: drift.analysis.semantic, typeScale: drift.analysis.typeScale, spacing: drift.analysis.spacing, clusters: drift.analysis.clusters } : {},
    },
  };
  const html = renderAtlas({ data, title: `${project} · Design System Atlas` });
  writeFileSync(file("atlas.html"), html);

  const m = drift.metrics;
  const summary = [
    `${project} · ${data.meta.stack || "unknown stack"}`,
    `tokens ${m.tokens} · hard-coded ${m.hardCoded} · coverage ${m.coverage}%`,
    `near-dupes ${m.nearDupes} · contrast fails ${m.contrastFails}`,
    `components ${inventory.components.length} · patterns ${inventory.patterns.length} · findings ${drift.findings.length}`,
    `wrote ${path.relative(process.cwd(), file("atlas.html")) || file("atlas.html")}`,
  ];
  return { outDir, summary, data, notes };
}

const HELP = `build-atlas: build the Design System Atlas page.

Usage:
  node scripts/build-atlas.mjs <project-root> [--rescan] [--date YYYY-MM-DD] [--title <name>]

  --rescan        Run the scan and drift steps even when their outputs exist.
  --date <date>   The date printed in the atlas (default: today, local time).
  --title <name>  The project name shown in the atlas (default: from the manifest).

Writes <project-root>/design-system-atlas/{scan.json, tokens.json, tokens.css,
drift.json, drift-report.md, inventory.json (only if missing), atlas.html}.
`;

async function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ["rescan", "help"], string: ["date", "title"] });
  if (args.help || !args._[0]) {
    process.stdout.write(HELP);
    process.exit(args.help ? 0 : 1);
  }
  if (args.date && !/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error("--date must be YYYY-MM-DD");
  const { summary, notes } = buildAtlas(args._[0], { rescan: args.rescan, date: args.date || null, title: args.title || null });
  process.stdout.write(summary.join("\n") + "\n");
  for (const note of notes) process.stderr.write(`note: ${note}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`build-atlas: ${err.message}\n`);
    process.exit(1);
  });
}
