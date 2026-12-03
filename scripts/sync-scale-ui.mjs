#!/usr/bin/env node
// Copies the shared scale-ui kit into every skill that uses it.
//
// shared/scale-ui/ is the single source of truth. The copies under
// skills/<skill>/assets/scale-ui/ and skills/<skill>/references/ are generated
// by this script and must never be edited by hand.
//
// Usage:
//   node scripts/sync-scale-ui.mjs           copy the kit into every skill
//   node scripts/sync-scale-ui.mjs --check   copy nothing; exit 1 if any copy is missing or stale
//   node scripts/sync-scale-ui.mjs --help    print this help
//
// Zero dependencies, no network access, Node 18 or newer.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(REPO, "shared", "scale-ui");
const SKILLS = ["design-system-atlas", "logic-atlas"];
const ASSET_FILES = ["scale-ui.css", "iso-kit.js", "shell.html", "README.md"];
const STYLE_DOC = "designed-to-scale-style.md";

const HELP = `sync-scale-ui: copy shared/scale-ui into the skills that use it.

Usage:
  node scripts/sync-scale-ui.mjs           Copy the kit into every skill.
  node scripts/sync-scale-ui.mjs --check   Copy nothing. Exit 1 and list every
                                           destination that is missing or not
                                           byte-identical; exit 0 when in sync.
  node scripts/sync-scale-ui.mjs --help    Show this help.

Copies:
  shared/scale-ui/{${ASSET_FILES.join(",")}}
    -> skills/<skill>/assets/scale-ui/
  shared/scale-ui/${STYLE_DOC}
    -> skills/<skill>/references/${STYLE_DOC}

Skills: ${SKILLS.join(", ")}
`;

/** Every (source, destination) pair this script manages. */
function plan() {
  const pairs = [];
  for (const skill of SKILLS) {
    const skillDir = path.join(REPO, "skills", skill);
    for (const file of ASSET_FILES) {
      pairs.push({ from: path.join(SOURCE, file), to: path.join(skillDir, "assets", "scale-ui", file) });
    }
    pairs.push({ from: path.join(SOURCE, STYLE_DOC), to: path.join(skillDir, "references", STYLE_DOC) });
  }
  return pairs;
}

const rel = (p) => path.relative(REPO, p);

async function readSources(pairs) {
  const cache = new Map();
  for (const { from } of pairs) {
    if (cache.has(from)) continue;
    if (!existsSync(from)) throw new Error(`missing source file: ${rel(from)}`);
    cache.set(from, await readFile(from));
  }
  return cache;
}

async function check(pairs, sources) {
  const problems = [];
  for (const { from, to } of pairs) {
    if (!existsSync(to)) {
      problems.push(`missing  ${rel(to)}`);
      continue;
    }
    const current = await readFile(to);
    if (!current.equals(sources.get(from))) problems.push(`differs  ${rel(to)}  (source: ${rel(from)})`);
  }
  if (problems.length) {
    console.error("scale-ui copies are out of sync:");
    for (const line of problems) console.error(`  ${line}`);
    console.error("Run: node scripts/sync-scale-ui.mjs");
    return 1;
  }
  console.log("scale-ui copies are in sync");
  return 0;
}

async function sync(pairs, sources) {
  for (const { from, to } of pairs) {
    await mkdir(path.dirname(to), { recursive: true });
    await writeFile(to, sources.get(from));
    console.log(`copied  ${rel(from)}  ->  ${rel(to)}`);
  }
  console.log(`scale-ui synced into ${SKILLS.length} skills (${pairs.length} files).`);
  return 0;
}

async function main(argv) {
  const known = new Set(["--check", "--help", "-h"]);
  const unknown = argv.filter((a) => !known.has(a));
  if (unknown.length) {
    console.error(`Unknown argument: ${unknown.join(" ")}\n`);
    console.error(HELP);
    return 2;
  }
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(HELP);
    return 0;
  }
  const pairs = plan();
  const sources = await readSources(pairs);
  return argv.includes("--check") ? check(pairs, sources) : sync(pairs, sources);
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(`sync-scale-ui: ${err.message}`);
    process.exit(1);
  },
);
