#!/usr/bin/env node
// Validates a logic-map.json: the JSON Schema first, then the semantic checks
// that a schema cannot express (spec section 2.3, step 6).
//
// Usage:
//   node scripts/validate-map.mjs <logic-map.json> [--root <dir>] [--json] [--strict]
//
// Errors always fail. Warnings fail only under --strict. With --root, every
// file:line evidence must resolve to an existing file under that directory and
// the line must be inside the file.
//
// Exit codes: 0 valid, 1 invalid, 2 usage error (bad arguments or an
// unreadable file).
//
// Every problem carries a stable code; the selftest asserts on codes, never on
// message text. The semantic checks run even when the schema fails, and they
// are written defensively, so one broken field never hides the rest.
//
// Zero dependencies, no network access, Node 18 or newer.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { validate as validateSchema } from "./lib/schema.mjs";
import { parseEvidence, resolveEvidenceFile, countLines, REF_PREFIXES, MAX_EVIDENCE_BYTES } from "./lib/evidence.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = path.join(HERE, "..", "assets", "logic-map.schema.json");

// The id of the chapter the atlas adds by itself.
export const RESERVED_CHAPTER_ID = "whole-system";
// Feature ids share the atlas hash-route space (#/{featureId}/...), and the
// Whole System views live under #/system/..., so no feature may use this id.
export const RESERVED_FEATURE_ID = "system";

// Every code validate-map can report, for the docs and the selftest.
export const ERROR_CODES = [
  "json-parse", "schema", "evidence-format", "duplicate-id", "duplicate-repo", "reserved-repo-id",
  "unknown-repo", "unknown-repo-prefix", "unknown-endpoint", "duplicate-finding", "duplicate-chapter",
  "reserved-chapter-id", "reserved-feature-id", "duplicate-feature", "duplicate-flow", "step-order", "unknown-entity",
  "unknown-link", "unknown-finding", "undeclared-hud-key", "covers-out-of-range", "finding-step-empty",
  "missing-evidence", "evidence-range", "duplicate-state-machine", "unknown-state",
  "evidence-file-missing", "evidence-line-out-of-range",
];
export const WARNING_CODES = [
  "entity-never-shown", "finding-unattached", "finding-step-no-failed-packet", "packet-endpoint-hidden",
  "goal-uncovered", "no-covers", "inferred-with-evidence", "evidence-line-unchecked",
];

const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === "string" ? v : null);

let cachedSchema = null;
export function loadSchema() {
  if (!cachedSchema) cachedSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  return cachedSchema;
}

// validateMap(map, { root }) returns { errors, warnings, stats }.
// Each problem is { code, path, message } with a JSON-pointer path.
export function validateMap(map, { root = null, schema = loadSchema() } = {}) {
  const errors = [];
  const warnings = [];
  const error = (code, at, message) => errors.push({ code, path: at, message });
  const warn = (code, at, message) => warnings.push({ code, path: at, message });

  // 1. Schema. Evidence pattern failures are dropped here because the
  // semantic pass reports them with a clearer message (code evidence-format).
  for (const e of validateSchema(schema, map)) {
    if (e.keyword === "pattern" && e.schemaPath.startsWith("#/$defs/evidence/")) continue;
    error("schema", e.path, e.message);
  }
  const m = obj(map);

  // 2. Repos.
  const repos = arr(obj(m.system).repos).filter((r) => r && typeof r === "object");
  const repoIds = new Set();
  repos.forEach((r, i) => {
    if (typeof r.id !== "string") return;
    if (repoIds.has(r.id)) error("duplicate-repo", `/system/repos/${i}/id`, `repo id "${r.id}" is used twice`);
    if (REF_PREFIXES.includes(r.id)) error("reserved-repo-id", `/system/repos/${i}/id`, `repo id "${r.id}" clashes with the evidence prefix "${r.id}:"`);
    repoIds.add(r.id);
  });
  const repoList = repos.filter((r) => typeof r.id === "string" && typeof r.path === "string");

  // Evidence: format, repo prefix, line range and, under --root, the file.
  const checkEvidence = (s, at, defaultRepo = null) => {
    if (typeof s !== "string") return;
    const p = parseEvidence(s);
    if (!p) {
      error("evidence-format", at, `"${s}" is not path:LINE, path:LINE-LINE or one of ${REF_PREFIXES.map((x) => `${x}:`).join(" ")} followed by text`);
      return;
    }
    if (p.kind !== "file") return;
    if (p.repo && !repoIds.has(p.repo)) {
      error("unknown-repo-prefix", at, `"${s}" starts with repo "${p.repo}", which is not in system.repos`);
      return;
    }
    if (p.end !== null && p.end < p.line) {
      error("evidence-range", at, `"${s}" has a line range that ends before it starts`);
      return;
    }
    if (!root) return;
    const found = resolveEvidenceFile(p, { root, repos: repoList, defaultRepo });
    if (!found.abs) {
      const escaped = found.outside.length ? `; ${found.outside.join(", ")} resolves outside the root through a symlink and is not read` : "";
      error("evidence-file-missing", at, `"${s}": no such file under ${root} (tried ${found.candidates.join(", ") || "nothing inside the root"})${escaped}`);
      return;
    }
    if (found.size > MAX_EVIDENCE_BYTES) {
      warn("evidence-line-unchecked", at, `"${s}": ${found.rel} is ${(found.size / 1048576).toFixed(1)} MB, over the ${MAX_EVIDENCE_BYTES / 1048576} MB read cap, so its line number was not checked`);
      return;
    }
    const lines = countLines(found.abs);
    const last = p.end ?? p.line;
    if (last > lines) error("evidence-line-out-of-range", at, `"${s}": ${found.rel} has ${lines} lines`);
  };
  const checkEvidenceList = (list, at, defaultRepo) => arr(list).forEach((s, i) => checkEvidence(s, `${at}/${i}`, defaultRepo));

  // 3. Entities and links share one id namespace.
  const entities = arr(m.entities).map((e) => obj(e));
  const links = arr(m.links).map((l) => obj(l));
  const entityIds = new Set();
  const linkById = new Map();
  const seen = new Map();
  const claim = (id, at) => {
    if (typeof id !== "string") return;
    if (seen.has(id)) error("duplicate-id", at, `id "${id}" is already used at ${seen.get(id)}`);
    else seen.set(id, at);
  };
  entities.forEach((e, i) => {
    const at = `/entities/${i}`;
    claim(e.id, `${at}/id`);
    if (typeof e.id === "string") entityIds.add(e.id);
    if (typeof e.repo === "string" && !repoIds.has(e.repo)) error("unknown-repo", `${at}/repo`, `repo "${e.repo}" is not in system.repos`);
    const ev = arr(e.evidence);
    if (e.inferred === true) {
      if (ev.length) warn("inferred-with-evidence", `${at}/evidence`, `entity "${e.id}" is inferred but cites evidence; consider dropping inferred`);
    } else if (!ev.length) {
      error("missing-evidence", `${at}`, `entity "${e.id}" has no evidence; cite file:line or mark it inferred: true`);
    }
    checkEvidenceList(e.evidence, `${at}/evidence`, str(e.repo));
  });
  links.forEach((l, i) => {
    const at = `/links/${i}`;
    claim(l.id, `${at}/id`);
    if (typeof l.id === "string") linkById.set(l.id, l);
    for (const end of ["from", "to"]) {
      if (typeof l[end] === "string" && !entityIds.has(l[end])) error("unknown-endpoint", `${at}/${end}`, `link "${l.id}" ${end} "${l[end]}" is not an entity`);
    }
    const ev = arr(l.evidence);
    if (l.inferred === true) {
      if (ev.length) warn("inferred-with-evidence", `${at}/evidence`, `link "${l.id}" is inferred but cites evidence; consider dropping inferred`);
    } else if (!ev.length) {
      error("missing-evidence", `${at}`, `link "${l.id}" has no evidence; cite file:line or mark it inferred: true`);
    }
    checkEvidenceList(l.evidence, `${at}/evidence`, null);
  });

  // 4. Findings.
  const findingIds = new Set();
  arr(m.findings).forEach((f, i) => {
    f = obj(f);
    const at = `/findings/${i}`;
    if (typeof f.id === "string") {
      if (findingIds.has(f.id)) error("duplicate-finding", `${at}/id`, `finding id "${f.id}" is used twice`);
      findingIds.add(f.id);
    }
    if (!arr(f.evidence).length && Object.prototype.hasOwnProperty.call(f, "evidence")) {
      error("missing-evidence", `${at}/evidence`, `finding "${f.id}" must cite at least one evidence string`);
    }
    checkEvidenceList(f.evidence, `${at}/evidence`, null);
  });

  // 5. Chapters, features, flows and steps.
  const shown = new Set();
  const attachedFindings = new Set();
  const chapterIds = new Set();
  const featureIds = new Set();
  let featureCount = 0;
  let flowCount = 0;
  let stepCount = 0;
  arr(m.chapters).forEach((c, ci) => {
    c = obj(c);
    const cat = `/chapters/${ci}`;
    if (typeof c.id === "string") {
      if (c.id === RESERVED_CHAPTER_ID) error("reserved-chapter-id", `${cat}/id`, `chapter id "${RESERVED_CHAPTER_ID}" is reserved; the atlas adds that chapter itself`);
      else if (chapterIds.has(c.id)) error("duplicate-chapter", `${cat}/id`, `chapter id "${c.id}" is used twice`);
      chapterIds.add(c.id);
    }
    arr(c.features).forEach((f, fi) => {
      f = obj(f);
      featureCount += 1;
      const fat = `${cat}/features/${fi}`;
      if (typeof f.id === "string") {
        if (f.id === RESERVED_FEATURE_ID) error("reserved-feature-id", `${fat}/id`, `feature id "${RESERVED_FEATURE_ID}" is reserved; the atlas routes its Whole System views under #/${RESERVED_FEATURE_ID}/`);
        if (featureIds.has(f.id)) error("duplicate-feature", `${fat}/id`, `feature id "${f.id}" is used twice`);
        featureIds.add(f.id);
      }
      const hudKeys = new Set(arr(f.hud).map((h) => obj(h).key).filter((k) => typeof k === "string"));
      const goals = arr(f.goals);
      const covered = new Set();
      let anyCovers = false;
      const flowIds = new Set();
      arr(f.flows).forEach((fl, fli) => {
        fl = obj(fl);
        flowCount += 1;
        const flat = `${fat}/flows/${fli}`;
        if (typeof fl.id === "string") {
          if (flowIds.has(fl.id)) error("duplicate-flow", `${flat}/id`, `flow id "${fl.id}" is used twice in feature "${f.id}"`);
          flowIds.add(fl.id);
        }
        const visible = new Set(); // cumulative show over steps 1..n of this flow
        arr(fl.steps).forEach((s, si) => {
          s = obj(s);
          stepCount += 1;
          const sat = `${flat}/steps/${si}`;
          if (s.n !== si + 1) error("step-order", `${sat}/n`, `step ${si + 1} of flow "${fl.id}" has n = ${JSON.stringify(s.n)}; steps must run 1..N in order`);
          arr(s.show).forEach((id, i) => {
            if (typeof id !== "string") return;
            if (!entityIds.has(id)) error("unknown-entity", `${sat}/show/${i}`, `"${id}" is not an entity`);
            else { shown.add(id); visible.add(id); }
          });
          arr(s.active).forEach((id, i) => {
            if (typeof id === "string" && !linkById.has(id)) error("unknown-link", `${sat}/active/${i}`, `"${id}" is not a link`);
          });
          let failedPacket = false;
          arr(s.packets).forEach((p, i) => {
            p = obj(p);
            if (p.type === "failed") failedPacket = true;
            if (typeof p.link !== "string") return;
            const link = linkById.get(p.link);
            if (!link) {
              error("unknown-link", `${sat}/packets/${i}/link`, `"${p.link}" is not a link`);
              return;
            }
            const hidden = [link.from, link.to].filter((id) => typeof id === "string" && !visible.has(id));
            if (hidden.length) warn("packet-endpoint-hidden", `${sat}/packets/${i}/link`, `packet on "${p.link}" touches ${hidden.map((h) => `"${h}"`).join(" and ")}, not shown by step ${si + 1} of flow "${fl.id}"`);
          });
          arr(s.findings).forEach((id, i) => {
            if (typeof id !== "string") return;
            if (!findingIds.has(id)) error("unknown-finding", `${sat}/findings/${i}`, `"${id}" is not a finding`);
            else attachedFindings.add(id);
          });
          for (const key of Object.keys(obj(s.hud))) {
            if (!hudKeys.has(key)) error("undeclared-hud-key", `${sat}/hud/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, `HUD key "${key}" is not declared in feature "${f.id}"`);
          }
          if (Array.isArray(s.covers)) anyCovers = true;
          arr(s.covers).forEach((g, i) => {
            if (!Number.isInteger(g)) return;
            if (g < 0 || g >= goals.length) error("covers-out-of-range", `${sat}/covers/${i}`, `goal index ${g} is out of range; feature "${f.id}" has ${goals.length} goals`);
            else covered.add(g);
          });
          if (s.badge === "FINDING") {
            if (!arr(s.findings).length) error("finding-step-empty", `${sat}/findings`, `a FINDING step must list at least one finding id`);
            if (!failedPacket) warn("finding-step-no-failed-packet", `${sat}/packets`, `a FINDING step should show a "failed" packet where the problem happens`);
          }
          arr(s.rules).forEach((r, i) => {
            r = obj(r);
            if (typeof r.evidence !== "string" || !r.evidence) error("missing-evidence", `${sat}/rules/${i}`, `rule "${r.text}" has no evidence`);
            else checkEvidence(r.evidence, `${sat}/rules/${i}/evidence`, null);
          });
          checkEvidenceList(s.evidence, `${sat}/evidence`, null);
          arr(s.labels).forEach((l, i) => {
            l = obj(l);
            if (typeof l.at === "string" && !entityIds.has(l.at)) error("unknown-entity", `${sat}/labels/${i}/at`, `label anchor "${l.at}" is not an entity`);
          });
        });
      });
      if (!anyCovers) warn("no-covers", `${fat}`, `feature "${f.id}" has goals but no step declares covers`);
      else goals.forEach((g, i) => {
        if (!covered.has(i)) warn("goal-uncovered", `${fat}/goals/${i}`, `goal "${g}" of feature "${f.id}" is covered by no step`);
      });
    });
  });

  // 6. State machines.
  const machineIds = new Set();
  arr(m.stateMachines).forEach((sm, i) => {
    sm = obj(sm);
    const at = `/stateMachines/${i}`;
    if (typeof sm.id === "string") {
      if (machineIds.has(sm.id)) error("duplicate-state-machine", `${at}/id`, `state machine id "${sm.id}" is used twice`);
      machineIds.add(sm.id);
    }
    if (typeof sm.entity === "string" && !entityIds.has(sm.entity)) error("unknown-entity", `${at}/entity`, `"${sm.entity}" is not an entity`);
    const states = new Set(arr(sm.states).filter((s) => typeof s === "string"));
    if (typeof sm.initial === "string" && !states.has(sm.initial)) error("unknown-state", `${at}/initial`, `initial state "${sm.initial}" is not in states`);
    arr(sm.transitions).forEach((t, ti) => {
      t = obj(t);
      const tat = `${at}/transitions/${ti}`;
      for (const end of ["from", "to"]) {
        if (typeof t[end] === "string" && !states.has(t[end])) error("unknown-state", `${tat}/${end}`, `state "${t[end]}" is not in states of "${sm.id}"`);
      }
      if (t.inferred === true) {
        if (t.evidence) warn("inferred-with-evidence", `${tat}/evidence`, `transition ${t.from}→${t.to} is inferred but cites evidence; consider dropping inferred`);
      } else if (typeof t.evidence !== "string" || !t.evidence) {
        error("missing-evidence", tat, `transition ${t.from}→${t.to} has no evidence; cite file:line or mark it inferred: true`);
      }
      checkEvidence(t.evidence, `${tat}/evidence`, null);
    });
  });

  // 7. Coverage warnings.
  entities.forEach((e, i) => {
    if (typeof e.id === "string" && !shown.has(e.id)) warn("entity-never-shown", `/entities/${i}`, `entity "${e.id}" is never shown in any step`);
  });
  arr(m.findings).forEach((f, i) => {
    f = obj(f);
    if (typeof f.id === "string" && !attachedFindings.has(f.id)) warn("finding-unattached", `/findings/${i}`, `finding "${f.id}" is attached to no step`);
  });

  return {
    errors,
    warnings,
    stats: {
      entities: entities.length,
      links: links.length,
      features: featureCount,
      flows: flowCount,
      steps: stepCount,
      findings: arr(m.findings).length,
    },
  };
}

// Reads and validates a file. A JSON syntax error becomes a json-parse error.
export function validateFile(file, options = {}) {
  const text = readFileSync(file, "utf8");
  let map;
  try {
    map = JSON.parse(text);
  } catch (err) {
    return { errors: [{ code: "json-parse", path: "", message: err.message }], warnings: [], stats: null };
  }
  return validateMap(map, options);
}

export function formatReport(result, { strict = false } = {}) {
  const { errors, warnings, stats } = result;
  const failed = errors.length > 0 || (strict && warnings.length > 0);
  if (!failed) {
    const s = stats;
    const tail = warnings.length ? ` (${warnings.length} warning${warnings.length === 1 ? "" : "s"})` : "";
    let out = `logic-map OK — ${s.entities} entities, ${s.links} links, ${s.features} features, ${s.flows} flows, ${s.steps} steps, ${s.findings} findings${tail}\n`;
    warnings.forEach((w, i) => { out += `  ${i + 1}. warning [${w.code}] ${w.path || "/"}: ${w.message}\n`; });
    return out;
  }
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  let out = `logic-map INVALID — ${plural(errors.length, "error")}, ${plural(warnings.length, "warning")}${strict && warnings.length ? " (--strict: warnings fail)" : ""}\n`;
  let n = 0;
  for (const e of errors) out += `  ${(n += 1)}. error   [${e.code}] ${e.path || "/"}: ${e.message}\n`;
  for (const w of warnings) out += `  ${(n += 1)}. warning [${w.code}] ${w.path || "/"}: ${w.message}\n`;
  return out;
}

const HELP = `validate-map: check a logic-map.json against the schema and its own cross-references.

Usage:
  node scripts/validate-map.mjs <logic-map.json> [--root <dir>] [--json] [--strict]

Options:
  --root <dir>  Also check that every path:LINE evidence names an existing file
                under <dir> (through a repo prefix or system.repos[].path) and
                that the line is inside the file.
  --json        Print { ok, errors, warnings, stats } as JSON.
  --strict      Fail on warnings as well as errors.

Exit codes: 0 valid, 1 invalid, 2 usage error.
`;

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), { boolean: ["json", "strict", "help"], string: ["root"] });
  } catch (err) {
    process.stderr.write(`validate-map: ${err.message}\n\n${HELP}`);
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
  const file = path.resolve(args._[0]);
  let root = null;
  if (args.root !== undefined) {
    if (typeof args.root !== "string") {
      process.stderr.write(`validate-map: --root needs a directory\n`);
      process.exit(2);
    }
    root = path.resolve(args.root);
  }
  let result;
  try {
    result = validateFile(file, { root });
  } catch (err) {
    process.stderr.write(`validate-map: cannot read ${args._[0]}: ${err.message}\n`);
    process.exit(2);
  }
  const ok = result.errors.length === 0 && !(args.strict && result.warnings.length > 0);
  if (args.json) process.stdout.write(`${JSON.stringify({ ok, ...result }, null, 2)}\n`);
  else (ok ? process.stdout : process.stderr).write(formatReport(result, { strict: args.strict }));
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
