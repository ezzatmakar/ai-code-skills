#!/usr/bin/env node
// Offline sanity tests for the logic-atlas engine. No network, no keys, no
// dependencies.
// Run: node scripts/selftest.mjs  (or npm run selftest from the skill folder)
// Exit 0 = pass, 1 = fail.
//
// The tests are a flat list of named checks. Each check is a function that
// calls assert(cond, message); a thrown error also counts as a failure. To add
// tests (for example the atlas builder assertions), push more entries onto
// CHECKS with check("name", () => { ... }) in the "Extension point" section at
// the end, before the runner.

import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { walkProject } from "./lib/walk.mjs";
import { stableStringify } from "./lib/json.mjs";
import { validate, collectKeywords, SUPPORTED_KEYWORDS, ANNOTATION_KEYWORDS } from "./lib/schema.mjs";
import { parseEvidence } from "./lib/evidence.mjs";
import { validateFile, validateMap, loadSchema, ERROR_CODES, WARNING_CODES } from "./validate-map.mjs";
import { mapSurface, resolveRepos, summarize, ITEM_KINDS } from "./map-routes.mjs";
import {
  extractNext, extractNodeRoutes, extractNest, extractGraphql, extractLaravelRoutes, extractLaravelClasses,
  extractLaravelSchedule, extractFilament, extractWordPress, extractFlutter, extractOutbound, extractSdkImports,
  extractManifestSdks, markWebhooks, nextAppRoute,
} from "./lib/surface.mjs";
import { extractPrisma, extractTypeorm, extractDrizzle, extractEloquentModels, extractPhpEnums, extractStateSites, buildStateCandidates } from "./lib/data.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_DIR = path.dirname(HERE);
export const DEMO_DIR = path.join(SKILL_DIR, "examples", "demo");
export const DEMO_MAP = path.join(DEMO_DIR, "logic-atlas", "logic-map.json");
const FIXTURES = path.join(HERE, "fixtures");

const CHECKS = [];
let current = "";
const failures = [];
export function check(name, fn) { CHECKS.push({ name, fn }); }
export function assert(cond, msg) { if (!cond) failures.push(`${current}: ${msg}`); }
const codes = (list) => list.map((e) => e.code);
const node = (args, opts = {}) => spawnSync(process.execPath, args, { encoding: "utf8", ...opts });

// ============================================================ schema validator

check("schema: type", () => {
  assert(validate({ type: "string" }, "x").length === 0, "a string must pass type string");
  const e = validate({ type: "string" }, 3);
  assert(e.length === 1 && e[0].keyword === "type" && e[0].path === "", `a number must fail type string at the root: ${JSON.stringify(e)}`);
  assert(validate({ type: "integer" }, 2).length === 0 && validate({ type: "integer" }, 2.5).length === 1, "integer must accept 2 and reject 2.5");
  assert(validate({ type: "number" }, 2.5).length === 0 && validate({ type: "number" }, NaN).length === 1, "number must accept 2.5 and reject NaN");
  assert(validate({ type: ["string", "number"] }, 1).length === 0 && validate({ type: ["string", "number"] }, true).length === 1, "a type list must accept any listed type");
  assert(validate({ type: "object" }, []).length === 1 && validate({ type: "array" }, {}).length === 1 && validate({ type: "null" }, null).length === 0, "object, array and null must be told apart");
  assert(validate({ type: "boolean" }, false).length === 0 && validate({ type: "boolean" }, 0).length === 1, "boolean must reject 0");
});

check("schema: required and properties", () => {
  const s = { type: "object", required: ["a"], properties: { a: { type: "object", properties: { "b/c": { type: "string" } } } } };
  const missing = validate(s, {});
  assert(missing.length === 1 && missing[0].keyword === "required" && /"a"/.test(missing[0].message), `a missing property must fail required: ${JSON.stringify(missing)}`);
  const nested = validate(s, { a: { "b/c": 1 } });
  assert(nested.length === 1 && nested[0].path === "/a/b~1c", `a nested error must carry an escaped JSON pointer, got ${nested[0] && nested[0].path}`);
  assert(nested[0].schemaPath === "#/properties/a/properties/b~1c/type", `the schema path must point at the failing keyword, got ${nested[0] && nested[0].schemaPath}`);
});

check("schema: additionalProperties", () => {
  const closed = validate({ type: "object", properties: { a: {} }, additionalProperties: false }, { a: 1, b: 2 });
  assert(closed.length === 1 && closed[0].keyword === "additionalProperties" && closed[0].path === "/b", `an unknown key must fail additionalProperties: false: ${JSON.stringify(closed)}`);
  const typed = validate({ type: "object", additionalProperties: { type: "number" } }, { x: 1, y: "no" });
  assert(typed.length === 1 && typed[0].path === "/y" && typed[0].keyword === "type", `additionalProperties as a schema must validate each extra value: ${JSON.stringify(typed)}`);
  assert(validate({ type: "object", additionalProperties: true }, { z: 1 }).length === 0, "additionalProperties: true must allow anything");
});

check("schema: items and minItems", () => {
  const e = validate({ type: "array", items: { type: "string" } }, ["a", 2, "c"]);
  assert(e.length === 1 && e[0].path === "/1", `items must validate every element: ${JSON.stringify(e)}`);
  const m = validate({ type: "array", minItems: 2 }, ["a"]);
  assert(m.length === 1 && m[0].keyword === "minItems", "minItems must reject a short array");
  assert(validate({ type: "array", minItems: 1 }, ["a"]).length === 0, "minItems must accept a long-enough array");
});

check("schema: enum and const", () => {
  assert(validate({ enum: ["a", 1, null] }, 1).length === 0, "enum must accept a listed number");
  const e = validate({ enum: ["a", "b"] }, "c");
  assert(e.length === 1 && e[0].keyword === "enum", "enum must reject an unlisted value");
  assert(validate({ const: 1 }, 1).length === 0 && validate({ const: 1 }, "1").length === 1, "const must compare type and value");
  assert(validate({ const: { a: [1] } }, { a: [1] }).length === 0, "const must compare structurally");
});

check("schema: pattern and minLength", () => {
  assert(validate({ type: "string", pattern: "^F-\\d{2,}$" }, "F-01").length === 0, "pattern must accept F-01");
  const p = validate({ type: "string", pattern: "^F-\\d{2,}$" }, "F-1");
  assert(p.length === 1 && p[0].keyword === "pattern", "pattern must reject F-1");
  assert(validate({ type: "string", minLength: 1 }, "").length === 1, "minLength 1 must reject the empty string");
  assert(validate({ type: "string", minLength: 2 }, "😀").length === 1 && validate({ type: "string", minLength: 1 }, "😀").length === 0, "minLength must count code points, not UTF-16 units");
});

check("schema: minimum and maximum", () => {
  assert(validate({ type: "number", minimum: 0 }, 0).length === 0 && validate({ type: "number", minimum: 0 }, -1).length === 1, "minimum is inclusive");
  assert(validate({ type: "number", maximum: 100 }, 100).length === 0 && validate({ type: "number", maximum: 100 }, 101).length === 1, "maximum is inclusive");
});

check("schema: $ref", () => {
  const s = { $defs: { id: { type: "string", pattern: "^[a-z]+$" } }, type: "object", properties: { a: { $ref: "#/$defs/id" } } };
  assert(validate(s, { a: "ok" }).length === 0, "$ref must resolve a local definition");
  const e = validate(s, { a: "NO" });
  assert(e.length === 1 && e[0].path === "/a" && e[0].schemaPath === "#/$defs/id/pattern", `an error through $ref must keep the data path and point into $defs: ${JSON.stringify(e)}`);
  let threw = false;
  try { validate({ $ref: "other.json#/x" }, 1); } catch { threw = true; }
  assert(threw, "a non-local $ref must throw");
});

check("schema: oneOf and anyOf", () => {
  const one = { oneOf: [{ type: "string" }, { type: "number", minimum: 0 }, { type: "integer" }] };
  assert(validate(one, "x").length === 0, "oneOf must accept a value that matches exactly one branch");
  assert(validate(one, 3).length === 1, "oneOf must reject a value that matches two branches");
  assert(validate(one, true).length === 1, "oneOf must reject a value that matches no branch");
  const any = { anyOf: [{ type: "string" }, { type: "integer" }] };
  assert(validate(any, 2).length === 0 && validate(any, 2.5).length === 1, "anyOf must accept any match and reject none");
});

check("schema: unsupported keywords throw", () => {
  let threw = false;
  try { validate({ type: "string", format: "email" }, "a"); } catch { threw = true; }
  assert(threw, "an unimplemented keyword (format) must throw instead of being ignored");
});

check("schema: the shipped schema uses only implemented keywords", () => {
  const used = collectKeywords(loadSchema());
  const unknown = [...used].filter((k) => !SUPPORTED_KEYWORDS.has(k) && !ANNOTATION_KEYWORDS.has(k));
  assert(unknown.length === 0, `logic-map.schema.json uses unimplemented keywords: ${unknown.join(", ")}`);
  JSON.parse(readFileSync(path.join(SKILL_DIR, "assets", "logic-map.schema.json"), "utf8"));
});

check("schema: enums match the iso-kit and the chapter palette", () => {
  const schema = loadSchema();
  const ctx = { window: {} };
  vm.createContext(ctx);
  new vm.Script(readFileSync(path.join(SKILL_DIR, "assets", "scale-ui", "iso-kit.js"), "utf8")).runInContext(ctx);
  const kit = ctx.window.IsoKit;
  assert(kit && kit.KIND_MAP, "iso-kit.js must expose IsoKit.KIND_MAP");
  if (!kit) return;
  const kinds = new Set(schema.$defs.entityKind.enum);
  const missing = Object.keys(kit.KIND_MAP).filter((k) => !kinds.has(k));
  assert(missing.length === 0, `the entity kind enum must accept every IsoKit.KIND_MAP key; missing ${missing.join(", ")}`);
  const extra = [...kinds].filter((k) => !(k in kit.KIND_MAP));
  assert(extra.length === 0, `every entity kind must have an iso-kit shape; unknown to the kit: ${extra.join(", ")}`);
  const gradients = schema.$defs.gradient.enum;
  assert(JSON.stringify([...gradients].sort()) === JSON.stringify(Object.keys(kit.GRADIENTS).sort()), `the color enum must equal IsoKit.GRADIENTS keys: ${gradients} vs ${Object.keys(kit.GRADIENTS)}`);
  const noColor = schema.$defs.packetType.enum.filter((t) => !(t in kit.PACKET_COLORS));
  assert(noColor.length === 0, `every packet type needs an iso-kit color: ${noColor.join(", ")}`);
  const css = readFileSync(path.join(SKILL_DIR, "assets", "scale-ui", "scale-ui.css"), "utf8");
  const chapterVars = (css.match(/--ch-\d+:/g) || []).length;
  assert(schema.$defs.chapterColor.enum.length === chapterVars, `the chapter palette has ${chapterVars} colors but the enum has ${schema.$defs.chapterColor.enum.length}`);
});

check("evidence: parser", () => {
  const f = parseEvidence("api:app/Models/Order.php:12-20");
  assert(f && f.kind === "file" && f.repo === "api" && f.file === "app/Models/Order.php" && f.line === 12 && f.end === 20, `repo-prefixed ranges must parse: ${JSON.stringify(f)}`);
  const p = parseEvidence("routes/api.php:9");
  assert(p && p.repo === null && p.file === "routes/api.php" && p.line === 9, "a plain path:line must parse without a repo");
  const r = parseEvidence("route:POST /orders");
  assert(r && r.kind === "ref" && r.prefix === "route", "route: references must parse");
  for (const bad of ["server.js", "server.js:0", "server.js:abc", "a b.js line 3", "route:", "unknown:thing here"]) {
    assert(parseEvidence(bad) === null, `"${bad}" must be rejected`);
  }
  const pattern = new RegExp(loadSchema().$defs.evidence.pattern, "u");
  for (const s of ["api:app/x.php:1", "x.ts:3-4", "cron:hourly", "webhook:stripe payment_intent.succeeded", "server.js", "route:"]) {
    assert(pattern.test(s) === (parseEvidence(s) !== null), `the schema pattern and the parser must agree on "${s}"`);
  }
});

// ============================================================ validate-map

check("validate-map: the example passes --root --strict with no warnings", () => {
  const r = validateFile(DEMO_MAP, { root: DEMO_DIR });
  assert(r.errors.length === 0, `example errors: ${r.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join(" | ")}`);
  assert(r.warnings.length === 0, `example warnings: ${r.warnings.map((e) => `${e.code} ${e.path} ${e.message}`).join(" | ")}`);
  const cli = node([path.join(HERE, "validate-map.mjs"), DEMO_MAP, "--root", DEMO_DIR, "--strict"]);
  assert(cli.status === 0 && /^logic-map OK — 12 entities, 17 links, 4 features, 6 flows, \d+ steps, 5 findings/.test(cli.stdout), `the CLI must print the OK line and exit 0, got ${cli.status}: ${cli.stdout}${cli.stderr}`);
});

check("validate-map: the example covers the brief", () => {
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  const byId = new Map(map.entities.map((e) => [e.id, e]));
  for (const [id, kind] of [["shopper", "actor"], ["web", "client"], ["edge-mw", "gateway"], ["auth-svc", "service"], ["catalog-svc", "service"], ["checkout-svc", "service"], ["mysql", "database"], ["jobs", "queue"], ["stripe", "external"], ["mailer", "external"]]) {
    assert(byId.get(id) && byId.get(id).kind === kind, `entity ${id} must exist with kind ${kind}`);
  }
  assert(map.entities.some((e) => e.inferred === true && e.kind === "cache" && !e.evidence), "the example must have an inferred cache entity without evidence");
  assert(map.links.some((l) => l.inferred === true && l.dashed === true), "the example must have an inferred, dashed link");
  assert(map.links.filter((l) => l.kind === "async").length >= 2, "the example must have async links to and from the queue");
  const steps = map.chapters.flatMap((c) => c.features.flatMap((f) => f.flows.flatMap((fl) => fl.steps)));
  for (const s of steps.filter((x) => x.badge === "FINDING")) {
    assert((s.packets || []).some((p) => p.type === "failed"), `FINDING step "${s.title}" needs a failed packet`);
    assert((s.labels || []).some((l) => l.icon === "✕"), `FINDING step "${s.title}" needs a ✕ note label`);
  }
  for (const f of map.chapters.flatMap((c) => c.features)) {
    assert(f.goals.length >= 2 && f.goals.length <= 3, `feature ${f.id} needs 2-3 goals`);
    assert(f.hud.length >= 2 && f.hud.length <= 3, `feature ${f.id} needs a 2-3 metric hud`);
    assert(f.flows.some((fl) => fl.steps.some((s) => s.keyIdea)), `feature ${f.id} needs at least one keyIdea`);
  }
  const checkout = map.chapters.flatMap((c) => c.features).find((f) => f.id === "checkout");
  assert(checkout && checkout.requirements && checkout.requirements.length, "checkout needs requirements rows");
  assert(checkout && JSON.stringify(checkout.flows.map((f) => f.id)) === JSON.stringify(["happy", "payment-failed", "audit"]), "checkout needs the happy, payment-failed and audit flows");
  assert(checkout && checkout.flows[0].recap && checkout.flows[0].recap.length, "the checkout happy flow needs a recap table");
});

check("validate-map: every finding cites the planted defect line", () => {
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  const expect = {
    "F-01": ["api/app/Http/Controllers/OrderController.php", 24, "$data['total']"],
    "F-02": ["api/app/Http/Controllers/StripeWebhookController.php", 24, "'status' => 'paid'"],
    "F-03": ["api/app/Jobs/SendOrderConfirmation.php", 26, "catch (\\Throwable $e) {"],
    "F-04": ["api/app/Http/Controllers/OrderController.php", 21, "Order::create(["],
    "F-05": ["api/app/Http/Controllers/ProductController.php", 14, "$product->category->name"],
  };
  for (const [id, [file, ln, token]] of Object.entries(expect)) {
    const f = map.findings.find((x) => x.id === id);
    assert(f, `finding ${id} must exist`);
    if (!f) continue;
    const first = parseEvidence(f.evidence[0]);
    assert(first && `${first.repo}/${first.file}` === file && first.line === ln, `${id} must cite ${file}:${ln} first, got ${f.evidence[0]}`);
    const text = readFileSync(path.join(DEMO_DIR, file), "utf8").split("\n")[ln - 1] || "";
    assert(text.includes(token), `${file}:${ln} must contain ${token}, got "${text.trim()}"`);
  }
  const sev = Object.fromEntries(map.findings.map((f) => [f.id, `${f.severity}/${f.category}`]));
  assert(JSON.stringify(sev) === JSON.stringify({ "F-01": "high/missing-server-validation", "F-02": "high/race-idempotency", "F-03": "med/silent-failure", "F-04": "med/missing-transaction", "F-05": "low/n-plus-one" }), `severities and categories must match the brief: ${JSON.stringify(sev)}`);
});

const FIXTURE_EXPECT = {
  "bad-link-endpoint.json": ["unknown-endpoint"],
  "bad-show-id.json": ["unknown-entity"],
  "missing-evidence.json": ["missing-evidence"],
  "duplicate-finding.json": ["duplicate-finding"],
  "finding-step-empty.json": ["finding-step-empty"],
  "bad-evidence.json": ["evidence-format"],
  "evidence-line-out-of-range.json": ["evidence-line-out-of-range"],
  // The chapter id pattern also fails in the schema; both errors are expected.
  "reserved-chapter.json": ["reserved-chapter-id", "schema"],
  // A feature called "system" would collide with the #/system/... routes.
  "reserved-feature.json": ["reserved-feature-id"],
};

check("validate-map: fixtures", () => {
  const clean = validateFile(path.join(FIXTURES, "valid-minimal.json"), { root: FIXTURES });
  assert(clean.errors.length === 0 && clean.warnings.length === 0, `valid-minimal.json must pass --strict: ${JSON.stringify(clean.errors.concat(clean.warnings))}`);
  const files = readdirSync(FIXTURES).filter((f) => f.endsWith(".json") && f !== "valid-minimal.json").sort();
  assert(JSON.stringify(files) === JSON.stringify(Object.keys(FIXTURE_EXPECT).sort()), `every fixture needs an expectation: ${files.join(", ")}`);
  for (const [file, expected] of Object.entries(FIXTURE_EXPECT)) {
    const r = validateFile(path.join(FIXTURES, file), { root: FIXTURES });
    const got = [...new Set(codes(r.errors))].sort();
    assert(JSON.stringify(got) === JSON.stringify([...expected].sort()), `${file} must fail with exactly ${expected.join(", ")}, got ${got.join(", ") || "no errors"}`);
    for (const c of got) assert(ERROR_CODES.includes(c), `${c} must be a documented error code`);
    for (const w of codes(r.warnings)) assert(WARNING_CODES.includes(w), `${w} must be a documented warning code`);
  }
  // Without --root, a line past the end of the file is not checked.
  const noRoot = validateFile(path.join(FIXTURES, "evidence-line-out-of-range.json"));
  assert(noRoot.errors.length === 0, "file and line checks must only run with --root");
  const missing = validateFile(path.join(FIXTURES, "valid-minimal.json"), { root: path.join(FIXTURES, "src") });
  assert(codes(missing.errors).includes("evidence-file-missing"), "a wrong --root must report evidence-file-missing");
});

check("validate-map: more semantic checks", () => {
  const base = () => JSON.parse(readFileSync(path.join(FIXTURES, "valid-minimal.json"), "utf8"));
  const steps = (m) => m.chapters[0].features[0].flows[0].steps;
  const errs = (m) => codes(validateMap(m).errors);
  const warns = (m) => codes(validateMap(m).warnings);
  let m = base(); m.links[0].id = "api";
  assert(errs(m).includes("duplicate-id"), "an entity and a link sharing an id must fail");
  m = base(); m.chapters[0].features[0].flows.push({ ...m.chapters[0].features[0].flows[0] });
  assert(errs(m).includes("duplicate-flow"), "two flows with one id in a feature must fail");
  m = base(); m.chapters.push(JSON.parse(JSON.stringify(m.chapters[0])));
  assert(errs(m).includes("duplicate-chapter") && errs(m).includes("duplicate-feature"), "a repeated chapter and feature must fail");
  m = base(); steps(m)[1].n = 5;
  assert(errs(m).includes("step-order"), "steps must run 1..N");
  m = base(); steps(m)[1].active = ["nope"];
  assert(errs(m).includes("unknown-link"), "an unknown active link must fail");
  m = base(); steps(m)[2].findings = ["F-99"];
  assert(errs(m).includes("unknown-finding"), "an unknown finding id must fail");
  m = base(); steps(m)[1].hud = { latency: 1 };
  assert(errs(m).includes("undeclared-hud-key"), "an undeclared HUD key must fail");
  m = base(); steps(m)[1].covers = [3];
  assert(errs(m).includes("covers-out-of-range"), "a covers index past the goals must fail");
  m = base(); steps(m)[1].rules = [{ text: "no evidence" }];
  assert(errs(m).includes("missing-evidence"), "a rule without evidence must fail");
  m = base(); m.stateMachines[0].transitions[0].to = "archived";
  assert(errs(m).includes("unknown-state"), "a transition to an undeclared state must fail");
  m = base(); m.stateMachines[0].entity = "ghost";
  assert(errs(m).includes("unknown-entity"), "a state machine on an unknown entity must fail");
  m = base(); m.entities[0].evidence = ["web:app/x.ts:1"];
  assert(errs(m).includes("unknown-repo-prefix"), "an unknown repo prefix must fail");
  m = base(); m.entities[1].repo = "ghost";
  assert(errs(m).includes("unknown-repo"), "an entity in an unknown repo must fail");
  m = base(); m.entities[0].evidence = ["app/server.js:9-3"];
  assert(errs(m).includes("evidence-range"), "a backwards line range must fail");
  m = base(); m.entities.push({ id: "lonely", label: "Lonely", kind: "cache", inferred: true });
  assert(warns(m).includes("entity-never-shown") && errs(m).length === 0, "an entity in no step must only warn");
  m = base(); m.entities[2].inferred = true;
  assert(warns(m).includes("inferred-with-evidence") && errs(m).length === 0, "inferred with evidence must only warn");
  m = base(); steps(m)[2].packets = [{ link: "l2", type: "write" }];
  assert(warns(m).includes("finding-step-no-failed-packet"), "a FINDING step without a failed packet must warn");
  m = base(); steps(m)[0].show = ["user"];
  assert(warns(m).includes("packet-endpoint-hidden"), "a packet whose endpoint is not on stage must warn");
  m = base(); delete steps(m)[1].covers;
  assert(warns(m).includes("no-covers"), "a feature without covers must warn");
  m = base(); m.chapters[0].features[0].goals.push("Second goal");
  assert(warns(m).includes("goal-uncovered"), "a goal no step covers must warn");
  m = base(); m.findings.push({ ...m.findings[0], id: "F-02" });
  assert(warns(m).includes("finding-unattached"), "a finding in no step must warn");
  m = base(); m.system.repos[0].id = "route";
  assert(errs(m).includes("reserved-repo-id"), "a repo id that is an evidence prefix must fail");
  const broken = validateMap({ version: 2, entities: "nope", chapters: [{ features: [{ flows: [{ steps: [null, 3] }] }] }] });
  assert(broken.errors.length > 0 && broken.errors.every((e) => typeof e.code === "string"), "garbage input must produce errors, not a crash");
});

check("validate-map: CLI exit codes", () => {
  const script = path.join(HERE, "validate-map.mjs");
  assert(node([script, path.join(FIXTURES, "bad-show-id.json")]).status === 1, "an invalid map must exit 1");
  assert(node([script]).status === 2, "no arguments must exit 2");
  assert(node([script, path.join(FIXTURES, "does-not-exist.json")]).status === 2, "an unreadable file must exit 2");
  const strictWarn = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-"));
  try {
    const m = JSON.parse(readFileSync(path.join(FIXTURES, "valid-minimal.json"), "utf8"));
    m.entities.push({ id: "lonely", label: "Lonely", kind: "cache", inferred: true });
    const f = path.join(strictWarn, "warn.json");
    writeFileSync(f, JSON.stringify(m));
    assert(node([script, f]).status === 0, "warnings alone must pass without --strict");
    const strict = node([script, f, "--strict"]);
    assert(strict.status === 1 && /warning \[entity-never-shown\]/.test(strict.stderr), `warnings must fail under --strict with a numbered list: ${strict.stderr}`);
    const json = JSON.parse(node([script, f, "--json"]).stdout);
    assert(json.ok === true && json.warnings.length === 1 && json.stats.entities === 4, "--json must print ok, warnings and stats");
    writeFileSync(f, "{ not json");
    const bad = node([script, f]);
    assert(bad.status === 1 && /json-parse/.test(bad.stderr), "a JSON syntax error must exit 1 with json-parse");
  } finally {
    rmSync(strictWarn, { recursive: true, force: true });
  }
});

// ============================================================ map-routes

let demoSurface = null;
const demoRepos = () => resolveRepos(
  [path.join(DEMO_DIR, "web"), path.join(DEMO_DIR, "api")],
  [`web=${path.join(DEMO_DIR, "web")}`, `api=${path.join(DEMO_DIR, "api")}`],
);
const surface = () => (demoSurface ||= mapSurface(demoRepos()));

check("map-routes: repos and stacks", () => {
  const s = surface();
  assert(JSON.stringify(s.repos.map((r) => `${r.id}:${r.stack}`)) === JSON.stringify(["api:laravel", "web:nextjs"]), `repos must be api (laravel) and web (nextjs), deduplicated: ${JSON.stringify(s.repos)}`);
  assert(s.tool === "map-routes" && s.version === "1.0.0", "surface.json must name the tool and version");
  for (const it of s.items) {
    assert(ITEM_KINDS.includes(it.kind), `unknown item kind ${it.kind}`);
    assert(!it.file.includes("\\") && !path.isAbsolute(it.file), `paths must be relative with forward slashes: ${it.file}`);
  }
});

check("map-routes: the demo surface", () => {
  const s = surface();
  const find = (pred) => s.items.find(pred);
  assert(find((i) => i.repo === "web" && i.kind === "page" && i.path === "/checkout" && i.file === "app/checkout/page.tsx"), "the Next page /checkout must be found");
  assert(find((i) => i.repo === "web" && i.kind === "api" && i.method === "POST" && i.path === "/api/cart" && i.line === 6), "the route handler POST /api/cart must be found at line 6");
  assert(find((i) => i.repo === "web" && i.kind === "middleware" && i.file === "middleware.ts" && /\/checkout/.test(i.detail)), "the Next middleware and its matcher must be found");
  assert(find((i) => i.repo === "api" && i.kind === "api" && i.method === "POST" && i.path === "/orders" && /OrderController@store/.test(i.detail) && /auth:sanctum/.test(i.detail)), "POST /orders → OrderController@store with its group middleware must be found");
  assert(find((i) => i.repo === "api" && i.kind === "webhook-in" && i.path === "/webhooks/stripe" && i.line === 18), "the webhook-in route /webhooks/stripe must be found");
  assert(find((i) => i.repo === "api" && i.kind === "job" && i.name === "SendOrderConfirmation" && i.line === 14), "the job SendOrderConfirmation must be found at its class line");
  assert(find((i) => i.repo === "api" && i.kind === "cron" && i.file === "routes/console.php" && i.line === 8 && /hourly/.test(i.detail)), "the hourly cron entry must be found");
  assert(find((i) => i.kind === "controller" && i.name === "OrderController@store" && i.line === 12), "controller methods must be listed");
  const orders = s.data.tables.find((t) => t.repo === "api" && t.name === "orders");
  const status = orders && orders.columns.find((c) => c.name === "status");
  assert(status && JSON.stringify(status.values) === JSON.stringify(["pending", "paid", "failed", "shipped"]) && status.line === 14, `the orders table must have the status enum: ${JSON.stringify(status)}`);
  const product = s.data.models.find((m) => m.name === "Product");
  assert(product && product.relations.some((r) => r.type === "belongsTo" && r.target === "Category"), "Eloquent relations must be found");
  const cand = s.data.stateCandidates.find((c) => c.repo === "api" && c.table === "orders" && c.field === "status");
  assert(cand && cand.sites.some((x) => x.value === "paid" && x.file === "app/Http/Controllers/StripeWebhookController.php" && x.line === 24), `a state site must set status to paid at StripeWebhookController.php:24: ${JSON.stringify(cand && cand.sites)}`);
  assert(cand && JSON.stringify(cand.observed) === JSON.stringify(["failed", "paid", "pending", "shipped"]), `every status value must be observed: ${JSON.stringify(cand && cand.observed)}`);
  const stripe = s.sdks.find((x) => x.repo === "api" && x.id === "stripe");
  assert(stripe && stripe.packages.includes("stripe/stripe-php") && stripe.evidence.includes("composer.json:9"), `the stripe SDK must be found in composer.json: ${JSON.stringify(stripe)}`);
});

check("map-routes: deterministic output and CLI", () => {
  const script = path.join(HERE, "map-routes.mjs");
  const args = [script, path.join(DEMO_DIR, "web"), path.join(DEMO_DIR, "api"), "--repo", `web=${path.join(DEMO_DIR, "web")}`, "--repo", `api=${path.join(DEMO_DIR, "api")}`, "--json"];
  const a = node(args, { cwd: SKILL_DIR });
  const b = node(args, { cwd: SKILL_DIR });
  assert(a.status === 0 && a.stdout.length > 100, `map-routes --json must succeed: ${a.stderr}`);
  assert(a.stdout === b.stdout, "two runs must produce byte-identical JSON");
  assert(stableStringify(mapSurface(demoRepos())) === stableStringify(surface()), "two in-process runs must be identical");
  const parsed = JSON.parse(a.stdout);
  assert(parsed.repos.length === 2 && parsed.repos.every((r) => !path.isAbsolute(r.path)), "repeated --repo flags must all count, and repo paths must be relative");
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-"));
  try {
    const out = path.join(tmp, "nested", "surface.json");
    const w = node([script, path.join(DEMO_DIR, "api"), "--out", out], { cwd: tmp });
    assert(w.status === 0 && existsSync(out) && /items: .*webhook-in/.test(w.stdout), `--out must write the file and print a per-repo summary: ${w.stdout}${w.stderr}`);
    const def = node([script, path.join(DEMO_DIR, "web")], { cwd: tmp });
    assert(def.status === 0 && existsSync(path.join(tmp, "logic-atlas", "surface.json")), "the default output must be ./logic-atlas/surface.json");
    assert(node([script], { cwd: tmp }).status === 2, "no roots must exit 2");
    assert(node([script, path.join(tmp, "missing")], { cwd: tmp }).status === 2, "a missing root must exit 2");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

check("map-routes: one failing file is recorded and the run goes on", () => {
  assert(Array.isArray(surface().errors) && surface().errors.length === 0, `a clean run must have an empty errors list: ${JSON.stringify(surface().errors)}`);
  const bad = "app/Http/Controllers/OrderController.php";
  const s = mapSurface(demoRepos(), { onFile: (file) => { if (file === bad) throw new Error("extractor blew up\nsecond line"); } });
  assert(JSON.stringify(s.errors) === JSON.stringify([{ repo: "api", file: bad, error: "extractor blew up" }]), `the failing file must be recorded once, first line only: ${JSON.stringify(s.errors)}`);
  assert(!s.items.some((i) => i.file === bad), "the failing file must contribute no items");
  assert(s.items.some((i) => i.repo === "api" && i.kind === "webhook-in" && i.path === "/webhooks/stripe"), "the other files of the repo must still be mapped");
  assert(s.items.some((i) => i.repo === "web" && i.kind === "page" && i.path === "/checkout"), "the other repos must still be mapped");
  const cand = s.data.stateCandidates.find((c) => c.repo === "api" && c.table === "orders" && c.field === "status");
  assert(cand && cand.sites.some((x) => x.file === "app/Http/Controllers/StripeWebhookController.php"), "state sites in other files must still be found");
  assert(/errors: 1 file failed to map/.test(summarize(s)) && !/errors:/.test(summarize(surface())), `the summary must report the skipped file: ${summarize(s)}`);
});

check("map-routes: walk ignore list", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-"));
  try {
    const put = (rel, body = "x") => { mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); writeFileSync(path.join(tmp, rel), body); };
    for (const rel of ["node_modules/a.js", "vendor/a.php", "storage/a.php", "bootstrap/cache/a.php", "api/bootstrap/cache/b.php", ".dart_tool/a.dart", "ios/Pods/a.dart", "android/build/a.dart", "logic-atlas/surface.json", ".claude/skills/a.js", "public/build/a.js", "app/x.min.js"]) put(rel);
    put("bootstrap/app.php");
    put("app/keep.php");
    const { files } = walkProject(tmp);
    assert(JSON.stringify(files) === JSON.stringify(["app/keep.php", "bootstrap/app.php"]), `only real sources must be walked, got ${files.join(", ")}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

check("args: repeated options accumulate", () => {
  const a = parseArgs(["x", "--repo", "a=1", "--repo=b=2", "--json", "y"], { boolean: ["json"], multi: ["repo"] });
  assert(JSON.stringify(a.repo) === JSON.stringify(["a=1", "b=2"]) && a.json === true && JSON.stringify(a._) === JSON.stringify(["x", "y"]), `got ${JSON.stringify(a)}`);
  assert(JSON.stringify(parseArgs([], { multi: ["repo"] }).repo) === "[]", "an absent multi option must be an empty list");
  const r = resolveRepos([path.join(DEMO_DIR, "web"), path.join(DEMO_DIR, "web")], []);
  assert(r.length === 1 && r[0].id === "web", "the same root twice must be mapped once");
});

// ============================================================ extractor snippets (stacks the demo does not use)

check("extract: Next.js paths, pages router and server actions", () => {
  assert(nextAppRoute("app/(shop)/orders/[id]/page.tsx") === "/orders/[id]", "route groups must be stripped and params kept");
  assert(nextAppRoute("src/app/@modal/(.)photo/page.tsx") === "/photo", "slots and intercept markers must be stripped");
  assert(nextAppRoute("app/_lib/page.tsx") === null, "private folders are not routes");
  const pages = extractNext("pages/api/orders/[id].ts", "export default function h(req, res) { if (req.method === 'DELETE') {} }");
  assert(pages.some((i) => i.kind === "api" && i.method === "DELETE" && i.path === "/api/orders/[id]"), "pages/api routes must be found with their methods");
  assert(extractNext("pages/index.tsx", "export default function Home() {}").some((i) => i.kind === "page" && i.path === "/"), "pages/index must map to /");
  assert(extractNext("pages/_app.tsx", "export default function App() {}").length === 0, "_app is not a page");
  assert(extractNext("pages/about.tsx", "export default function A() {}", { pagesRouter: false }).length === 0, "the pages router must be off outside Next.js");
  const actions = extractNext("app/actions.ts", "'use server'\nexport async function placeOrder(fd) {}\nexport const cancel = async () => {}");
  assert(actions.filter((i) => i.kind === "server-action").map((i) => i.name).join() === "placeOrder,cancel", `'use server' exports must be server actions: ${JSON.stringify(actions)}`);
  const inline = extractNext("app/form.tsx", "async function save(fd: FormData) {\n  'use server'\n}");
  assert(inline.some((i) => i.kind === "server-action" && i.name === "save" && i.line === 1), "inline 'use server' functions must be found");
  const reexp = extractNext("app/api/x/route.ts", "const handler = () => {}\nexport { handler as GET, handler as POST }");
  assert(reexp.filter((i) => i.kind === "api").length === 2, "re-exported HTTP methods must be found");
});

check("extract: Express, Fastify and Hono", () => {
  const src = "const app = express();\napp.get('/health', h);\nrouter.post(\"/orders/:id/pay\", pay);\naxios.get('/not-a-route');\nfastify.route({ method: 'PUT', url: '/items' });";
  const items = extractNodeRoutes("src/server.ts", src);
  assert(items.some((i) => i.method === "GET" && i.path === "/health" && i.line === 2), "app.get must be found");
  assert(items.some((i) => i.method === "POST" && i.path === "/orders/:id/pay"), "router.post must be found");
  assert(items.some((i) => i.method === "PUT" && i.path === "/items"), "fastify.route must be found");
  assert(!items.some((i) => i.path === "/not-a-route"), "HTTP client calls must not count as routes");
});

check("extract: NestJS", () => {
  const src = "@Controller('orders')\nexport class OrdersController {\n  @Get(':id')\n  find() {}\n  @Post()\n  @UseGuards(AuthGuard)\n  async create(@Body() dto) {}\n}";
  const items = extractNest("src/orders.controller.ts", src);
  assert(items.some((i) => i.kind === "api" && i.method === "GET" && i.path === "/orders/:id" && i.detail === "OrdersController.find"), `@Get must join the controller prefix: ${JSON.stringify(items)}`);
  assert(items.some((i) => i.kind === "api" && i.method === "POST" && i.path === "/orders" && i.detail === "OrdersController.create" && i.line === 5), "@Post with another decorator must find the method name");
});

check("extract: GraphQL", () => {
  const sdl = "type Query {\n  orders(first: Int,\n    after: String): [Order]\n  me: User\n}\ntype Mutation { placeOrder(input: X): Order }";
  const items = extractGraphql("schema.graphql", sdl);
  assert(JSON.stringify(items.map((i) => i.name)) === JSON.stringify(["Query.orders", "Query.me", "Mutation.placeOrder"]), `SDL fields must be listed once each: ${items.map((i) => i.name)}`);
  const res = extractGraphql("resolvers.ts", "export const resolvers = {\n  Query: {\n    orders: () => db.find({ where: { a: 1 } }),\n    async me(_, __, ctx) { return ctx.user },\n  },\n};");
  assert(JSON.stringify(res.map((i) => i.name)) === JSON.stringify(["Query.orders", "Query.me"]), `resolver map keys must be found at depth 0: ${res.map((i) => i.name)}`);
});

check("extract: Laravel routes, groups and resources", () => {
  const src = [
    "<?php",
    "Route::prefix('admin')->middleware(['auth', 'can:admin'])->group(function () {",
    "    Route::apiResource('orders', OrderController::class)->only(['index', 'update']);",
    "    Route::match(['get', 'post'], '/report', 'ReportController@run');",
    "});",
    "Route::group(['prefix' => 'v1'], function () {",
    "    Route::resource('photos.comments', CommentController::class)->except(['create', 'edit', 'destroy']);",
    "});",
    "Route::controller(PayController::class)->group(function () {",
    "    Route::post('/pay/callback', 'callback');",
    "});",
    "// Route::get('/commented', fn () => 1);",
    "Route::any('/ping', InvokableController::class);",
  ].join("\n");
  const items = extractLaravelRoutes("routes/web.php", src);
  const names = items.map((i) => `${i.name} ${i.detail || ""}`.trim());
  const has = (s) => names.some((n) => n.startsWith(s));
  assert(has("GET /admin/orders OrderController@index · middleware: auth, can:admin"), `apiResource with only() under a prefix group: ${names.join(" | ")}`);
  assert(has("PUT /admin/orders/{order} OrderController@update") && has("PATCH /admin/orders/{order} OrderController@update"), "update must expand to PUT and PATCH");
  assert(!has("POST /admin/orders"), "only() must drop store");
  assert(has("GET /admin/report ReportController@run") && has("POST /admin/report ReportController@run"), "Route::match must list each method");
  assert(has("GET /v1/photos/{photo}/comments CommentController@index") && has("POST /v1/photos/{photo}/comments CommentController@store") && !has("DELETE /v1/photos"), "nested resources with except() under an array group");
  assert(has("POST /pay/callback PayController@callback"), "a controller group must resolve string actions");
  assert(!names.some((n) => n.includes("/commented")), "commented-out routes must be ignored");
  assert(has("ANY /ping InvokableController@__invoke"), "Route::any with an invokable controller");
  assert(items.every((i) => i.kind === "route"), "routes/web.php routes are kind route");
  const hooks = markWebhooks(items);
  assert(hooks.some((i) => i.kind === "webhook-in" && i.path === "/pay/callback"), "a callback route must become webhook-in");
});

check("extract: Laravel classes, scheduler and Filament", () => {
  const listener = extractLaravelClasses("app/Listeners/SendReceipt.php", "<?php\nclass SendReceipt implements ShouldQueue\n{\n    public function handle(OrderPaid $event): void {}\n}");
  assert(listener.some((i) => i.kind === "listener" && i.detail === "handles OrderPaid · queued" && i.line === 2), `listeners must name their event: ${JSON.stringify(listener)}`);
  const policy = extractLaravelClasses("app/Policies/OrderPolicy.php", "<?php\nclass OrderPolicy {\n public function view(User $u, Order $o) {}\n}\nGate::define('refund', fn () => true);");
  assert(policy.some((i) => i.kind === "policy" && i.name === "OrderPolicy" && i.detail === "view") && policy.some((i) => i.name === "refund"), "policies and gates must be found");
  assert(extractLaravelClasses("app/Http/Middleware/Admin.php", "<?php\nclass Admin {}").some((i) => i.kind === "middleware"), "middleware classes must be found");
  assert(extractLaravelClasses("app/Events/OrderPaid.php", "<?php\nclass OrderPaid {}").some((i) => i.kind === "event"), "event classes must be found");
  const sched = extractLaravelSchedule("app/Console/Kernel.php", "<?php\n$schedule->job(new PruneCarts)->dailyAt('02:00');\n$schedule->command('reports:send')->weekly();");
  assert(sched.some((i) => i.name === "PruneCarts" && /dailyAt\('02:00'\)/.test(i.detail)) && sched.some((i) => i.name === "reports:send"), `the scheduler must be found: ${JSON.stringify(sched)}`);
  const fil = extractFilament("app/Filament/Resources/OrderResource.php", "<?php\nuse Filament\\Tables;\nclass OrderResource extends Resource {\n protected static ?string $model = Order::class;\n public static function table() { Tables\\Actions\\Action::make('refund'); }\n}");
  assert(fil.some((i) => i.kind === "filament-resource" && i.detail === "model Order") && fil.some((i) => i.kind === "filament-action" && i.name === "refund"), `Filament resources and actions must be found: ${JSON.stringify(fil)}`);
});

check("extract: WordPress", () => {
  const src = [
    "<?php",
    "register_rest_route('shop/v1', '/orders', ['methods' => WP_REST_Server::CREATABLE, 'callback' => [$this, 'create']]);",
    "register_rest_route('shop/v1', '/ipn', ['methods' => 'POST', 'callback' => 'shop_ipn', 'permission_callback' => '__return_true']);",
    "add_action('init', 'shop_register');",
    "add_filter('the_content', [$this, 'decorate']);",
    "add_action('wp_ajax_nopriv_add_to_cart', 'shop_add');",
    "register_post_type('product', $args);",
    "wp_schedule_event(time(), 'hourly', 'shop_sync');",
  ].join("\n");
  const items = markWebhooks(extractWordPress("wp-content/plugins/shop/shop.php", src));
  const find = (k, n) => items.find((i) => i.kind === k && i.name === n);
  assert(find("wp-rest", "POST /shop/v1/orders") && /no permission_callback/.test(find("wp-rest", "POST /shop/v1/orders").detail), "REST routes must be found and flag a missing permission_callback");
  assert(find("webhook-in", "POST /shop/v1/ipn"), "an IPN REST route must become webhook-in");
  assert(find("wp-hook", "init") && find("wp-hook", "the_content") && /\$this->decorate/.test(find("wp-hook", "the_content").detail), "actions and filters must be found with callbacks");
  assert(find("wp-ajax", "add_to_cart") && /nopriv/.test(find("wp-ajax", "add_to_cart").detail), "wp_ajax hooks must be found");
  assert(find("wp-cpt", "product") && find("cron", "shop_sync"), "post types and scheduled events must be found");
});

check("extract: Flutter", () => {
  const src = [
    "class CheckoutScreen extends StatelessWidget {}",
    "class OrdersPage extends StatefulWidget {}",
    "final router = GoRouter(routes: [GoRoute(path: '/orders', builder: (c, s) => const OrdersPage())]);",
    "Navigator.push(context, MaterialPageRoute(builder: (_) => CheckoutScreen()));",
    "class OrderRepository {",
    "  Future f() => dio.post('/orders', data: {});",
    "  Future g() => http.get(Uri.parse('https://api.stripe.com/v1/x'));",
    "}",
  ].join("\n");
  const items = extractFlutter("lib/main.dart", src);
  const kinds = (k) => items.filter((i) => i.kind === k).map((i) => i.name);
  assert(kinds("flutter-screen").join() === "CheckoutScreen,OrdersPage", `screens: ${kinds("flutter-screen")}`);
  assert(items.some((i) => i.kind === "flutter-route" && i.path === "/orders" && /OrdersPage/.test(i.detail)), "GoRoute must be found with its widget");
  assert(items.some((i) => i.kind === "flutter-route" && i.name === "CheckoutScreen"), "MaterialPageRoute must be found");
  assert(kinds("flutter-repository").join() === "OrderRepository", "repositories must be found");
  assert(items.some((i) => i.kind === "sdk-call" && i.name === "dio" && i.method === "POST" && i.path === "/orders"), "dio calls must be found");
  assert(items.some((i) => i.kind === "sdk-call" && i.name === "stripe" && i.method === "GET"), "http calls to a known host must name the SDK");
});

check("extract: outbound webhooks and SDK imports", () => {
  const php = extractOutbound("app/Services/Slack.php", "<?php\nHttp::withToken($t)->post('https://hooks.slack.com/services/x', $p);\nHttp::get('https://example.com');");
  assert(php.length === 1 && php[0].kind === "webhook-out" && php[0].method === "POST", `Http::post to an absolute URL is webhook-out; GET is not: ${JSON.stringify(php)}`);
  const js = extractOutbound("lib/notify.ts", "fetch('https://hooks.zapier.com/x', { method: 'POST', body })\nfetch('https://example.com/data')\naxios.post(`https://api.paymob.com/x`, b)");
  assert(js.length === 2 && js.some((i) => /Paymob/.test(i.detail)), `fetch POST and axios.post to absolute URLs are webhook-out: ${JSON.stringify(js)}`);
  const imports = extractSdkImports("lib/x.ts", "import Stripe from 'stripe';\nimport { S3Client } from '@aws-sdk/client-s3';\nconst tw = require('twilio');\nimport OpenAI from 'openai';\nimport a from '@anthropic-ai/sdk';");
  assert(JSON.stringify(imports.map((i) => i.name)) === JSON.stringify(["stripe", "aws-s3", "twilio", "openai", "anthropic"]), `npm imports must map to SDKs: ${imports.map((i) => i.name)}`);
  const phpUse = extractSdkImports("app/x.php", "<?php\nuse Twilio\\Rest\\Client;\nuse Illuminate\\Support\\Str;\n$c = new \\Sentry\\Client();");
  assert(JSON.stringify(phpUse.map((i) => i.name)) === JSON.stringify(["twilio", "sentry"]), `PHP use statements must map to SDKs: ${phpUse.map((i) => i.name)}`);
  const dart = extractSdkImports("lib/push.dart", "import 'package:firebase_messaging/firebase_messaging.dart';\nimport 'package:flutter/material.dart';");
  assert(dart.length === 1 && dart[0].name === "firebase-messaging", "Dart package imports must map to SDKs");
  const manifest = extractManifestSdks("package.json", JSON.stringify({ dependencies: { "@sendgrid/mail": "1", "mapbox-gl": "2", react: "18" } }, null, 2));
  assert(JSON.stringify(manifest.map((h) => h.sdk.id).sort()) === JSON.stringify(["mapbox", "sendgrid"]), "package.json dependencies must map to SDKs");
  const pub = extractManifestSdks("pubspec.yaml", "name: app\ndependencies:\n  flutter:\n    sdk: flutter\n  onesignal_flutter: ^5.0.0\n  google_maps_flutter: ^2.0.0\n");
  assert(JSON.stringify(pub.map((h) => `${h.sdk.id}:${h.line}`).sort()) === JSON.stringify(["google-maps:6", "onesignal:5"]), `pubspec dependencies must map to SDKs with lines: ${JSON.stringify(pub.map((h) => `${h.sdk.id}:${h.line}`))}`);
});

check("extract: Prisma, TypeORM, Drizzle and state sites", () => {
  const prisma = extractPrisma("prisma/schema.prisma", "enum PaymentStatus {\n  PENDING\n  CAPTURED\n}\nmodel Payment {\n  id Int @id\n  status PaymentStatus @default(PENDING)\n  order Order @relation(fields: [orderId], references: [id])\n  orderId Int\n  @@map(\"payments\")\n}\nmodel Order {\n  id Int @id\n  payments Payment[]\n}");
  const pay = prisma.tables.find((t) => t.name === "payments");
  const st = pay && pay.columns.find((c) => c.name === "status");
  assert(st && JSON.stringify(st.values) === JSON.stringify(["PENDING", "CAPTURED"]) && st.line === 7, `Prisma enums must attach to fields: ${JSON.stringify(st)}`);
  assert(prisma.models.find((m) => m.name === "Order").relations.some((r) => r.type === "hasMany" && r.target === "Payment"), "Prisma relations must be found");
  const typeorm = extractTypeorm("src/order.entity.ts", "@Entity('orders')\nexport class Order {\n  @PrimaryGeneratedColumn() id: number;\n  @Column({ type: 'enum', enum: ['open', 'closed'] })\n  state: string;\n  @ManyToOne(() => User, (u) => u.orders) user: User;\n}");
  const tcol = typeorm.tables[0] && typeorm.tables[0].columns.find((c) => c.name === "state");
  assert(tcol && JSON.stringify(tcol.values) === JSON.stringify(["open", "closed"]), `TypeORM enum columns must be found: ${JSON.stringify(typeorm)}`);
  assert(typeorm.models[0].relations.some((r) => r.type === "ManyToOne" && r.target === "User"), "TypeORM relations must be found");
  const drizzle = extractDrizzle("db/schema.ts", "export const statusEnum = pgEnum('status', ['new', 'done']);\nexport const tasks = pgTable('tasks', {\n  id: serial('id'),\n  status: statusEnum('status'),\n});");
  const dcol = drizzle.tables[0] && drizzle.tables[0].columns.find((c) => c.name === "status");
  assert(dcol && JSON.stringify(dcol.values) === JSON.stringify(["new", "done"]) && dcol.line === 4, `Drizzle enum columns must be found: ${JSON.stringify(drizzle)}`);
  const models = extractEloquentModels("app/Models/Invoice.php", "<?php\nclass Invoice extends Model {\n protected $casts = ['payment_status' => InvoiceStatus::class];\n}");
  const enums = extractPhpEnums("app/Enums/InvoiceStatus.php", "<?php\nenum InvoiceStatus: string {\n case Open = 'open';\n case Paid = 'paid';\n}");
  const sites = [
    ...extractStateSites("app/Http/Controllers/InvoiceController.php", "<?php\n$invoice->payment_status = InvoiceStatus::Paid;\nInvoice::where(['payment_status' => 'open'])->get();\n$request->validate(['status' => 'required']);"),
    ...extractStateSites("src/tasks.ts", "await prisma.task.update({ data: { status: 'done' } });\ntype T = { status: 'a' | 'b' };\ntask.status = 'new';"),
  ];
  assert(sites.length === 3, `writes must be found and filters, rules and union types skipped: ${JSON.stringify(sites)}`);
  const cands = buildStateCandidates("x", { tables: [], models, enums, sites: sites.filter((s) => s.file.endsWith(".php")) });
  const inv = cands.find((c) => c.table === "invoices" && c.field === "payment_status");
  assert(inv && JSON.stringify(inv.values) === JSON.stringify(["open", "paid"]) && inv.sites.length === 1 && JSON.stringify(inv.neverSet) === JSON.stringify(["open", "paid"]), `enum casts must give values and attach sites: ${JSON.stringify(cands)}`);
  const ts = sites.find((s) => s.file === "src/tasks.ts" && s.value === "done");
  assert(ts && ts.target === "tasks", `prisma writes must guess their table: ${JSON.stringify(ts)}`);
});

// ============================================================ Extension point
// Later tasks add their checks here with check("...", () => {...}). A check
// may be async; the runner awaits it.

// ============================================================ build-atlas

const BUILD = path.join(HERE, "build-atlas.mjs");
const COMMITTED_OUT = path.join(DEMO_DIR, "logic-atlas");
const OUTPUTS = ["atlas.html", "logic-audit.md", "overview.mmd"];
const SELF_CONTAINED = /(src|href)="https?:|url\(https?:|@import|fetch\(/;
const readOutputs = (dir) => Object.fromEntries(OUTPUTS.filter((n) => existsSync(path.join(dir, n))).map((n) => [n, readFileSync(path.join(dir, n), "utf8")]));
const embeddedData = (html) => {
  const m = html.match(/<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]) : null;
};
let builtExample = null; // { html, outputs } from the first build, shared with the app checks

check("build-atlas: the example builds clean, deterministic and up to date", async () => {
  const { overviewLayout, mmdId, mmdEdge, sortFindings, buildAtlas } = await import("./build-atlas.mjs");
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-build-"));
  try {
    const work = path.join(tmp, "demo");
    cpSync(DEMO_DIR, work, { recursive: true, filter: (src) => !OUTPUTS.includes(path.basename(src)) });
    const cli = node([BUILD, work, "--date", "2026-12-03"]);
    assert(cli.status === 0, `the build must exit 0, got ${cli.status}: ${cli.stderr}`);
    assert(/features 4 · flows 6 · steps 29/.test(cli.stdout) && /findings 5 · critical 0 · high 2 · med 2 · low 1/.test(cli.stdout), `the summary must count features, flows, steps and findings by severity: ${cli.stdout}`);
    const out = readOutputs(path.join(work, "logic-atlas"));
    for (const name of OUTPUTS) assert(typeof out[name] === "string" && out[name].length > 0, `the build must write ${name}`);
    const html = out["atlas.html"] || "";
    builtExample = { html, outputs: out };

    // Inline scripts compile, the data parses, nothing reaches the network.
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
    let compiled = 0;
    for (const [, attrs, body] of scripts) {
      if (/type="application\/json"/.test(attrs)) continue;
      try { new vm.Script(body); compiled += 1; } catch (err) { assert(false, `an inline script does not compile: ${err.message}`); }
    }
    assert(compiled === 2, `atlas.html must inline iso-kit.js and atlas-app.js as two scripts, found ${compiled}`);
    const external = html.match(SELF_CONTAINED);
    assert(!external, `atlas.html must be self-contained, found ${external && external[0]}`);
    assert(!/<\/script/i.test(html.match(/id="atlas-data">([\s\S]*?)<\/script>/)[1]), "the embedded data must not contain a closing script tag");

    const data = embeddedData(html);
    const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
    assert(data && data.meta.project === "Demo Shop" && data.meta.date === "2026-12-03" && data.meta.generator === "logic-atlas 1.0.0", `meta must carry the project, date and generator: ${JSON.stringify(data && data.meta)}`);
    assert(data && stableStringify(data.map) === stableStringify(map), "the embedded map must equal logic-map.json");
    assert(data && stableStringify(data.layout) === stableStringify(overviewLayout(map)) && map.entities.every((e) => data.layout[e.id]), "the embedded layout must be IsoKit.autoLayout over every entity");
    const steps = data ? data.map.chapters.flatMap((c) => c.features.flatMap((f) => f.flows.flatMap((fl) => fl.steps))) : [];
    assert(steps.some((s) => s.badge === "FINDING" && (s.packets || []).some((p) => p.type === "failed")), "the example must embed a FINDING step with a failed packet (DoD #4)");

    // overview.mmd: every entity, every link with its label, color classes.
    const mmd = out["overview.mmd"] || "";
    assert(/^%% .*\n%% Generated by logic-atlas 1\.0\.0/.test(mmd) && /\nflowchart LR\n/.test(mmd), "overview.mmd needs the generated-by header and flowchart LR");
    for (const e of map.entities) assert(new RegExp(`\\b${mmdId(e.id)}[\\[({]`).test(mmd), `overview.mmd must declare entity ${e.id} as ${mmdId(e.id)}`);
    for (const l of map.links) assert(mmd.includes(`  ${mmdEdge(l)}\n`), `overview.mmd must draw link ${l.id}: ${mmdEdge(l)}`);
    assert(mmd.includes("-.->|\"dispatch SendOrderConfirmation\"|") && mmd.includes("n_mysql[(\"") && mmd.includes("n_jobs[[\"") && mmd.includes("n_stripe{{\"") && mmd.includes("n_shopper([\"") && mmd.includes("n_web[/\""), "overview.mmd must use the shape per kind and dashed arrows for async links");
    assert(/subgraph repo_web\[/.test(mmd) && /subgraph repo_api\[/.test(mmd) && /subgraph repo_none\[/.test(mmd), "overview.mmd needs one subgraph per repo and one for nodes outside the repos");
    for (const c of ["blue", "orange", "green", "purple", "store", "yellow", "slab", "actor"]) assert(mmd.includes(`classDef ${c} `), `overview.mmd needs classDef ${c}`);

    // logic-audit.md: every finding in severity order, with its steps.
    const audit = out["logic-audit.md"] || "";
    const rows = [...audit.matchAll(/^\| (F-\d+) \| (\w+) \|/gm)].map((m) => m[1]);
    const order = sortFindings(map.findings).map((f) => f.id);
    assert(JSON.stringify(rows) === JSON.stringify(order) && JSON.stringify(order) === JSON.stringify(["F-01", "F-02", "F-03", "F-04", "F-05"]), `logic-audit.md must list every finding in severity order, got ${rows.join(", ")}`);
    assert(audit.includes("| ID | Severity | Category | Finding | Where | Impact | Fix |"), "logic-audit.md needs the findings table header");
    const shuffled = [{ id: "F-100", severity: "low" }, { id: "F-07", severity: "critical" }, { id: "F-12", severity: "med" }, { id: "F-02", severity: "low" }, { id: "F-99", severity: "low" }, { id: "F-03", severity: "high" }];
    assert(sortFindings(shuffled).map((f) => f.id).join() === "F-07,F-03,F-12,F-02,F-99,F-100", "the audit sorts by severity (critical first), then by the numeric id");
    assert(audit.includes("[03. Cart & Checkout / Place an order / Audit / step 1](atlas.html#/checkout/audit/1)"), "the details must list the steps where a finding appears");
    assert(/\| high \| 2 \|\n\| med \| 2 \|\n\| low \| 1 \|\n\| \*\*Total\*\* \| \*\*5\*\* \|/.test(audit), "logic-audit.md must end with counts by severity");
    assert(!audit.includes(tmp) && !html.includes(tmp) && !mmd.includes(tmp), "the outputs must not contain absolute paths");

    // A second build is byte-identical, and the committed example is current.
    const again = buildAtlas(work, { date: "2026-12-03" });
    assert(again.ok, "the in-process build must succeed");
    const second = readOutputs(path.join(work, "logic-atlas"));
    for (const name of OUTPUTS) assert(second[name] === out[name], `a second build changed ${name}; the output must be deterministic`);
    const committed = readOutputs(COMMITTED_OUT);
    const stale = OUTPUTS.filter((name) => committed[name] !== out[name]);
    assert(stale.length === 0, `example outputs are stale — rerun build-atlas with --date 2026-12-03 (differs: ${stale.join(", ")})`);

    // --title and --map are honoured.
    const titled = node([BUILD, work, "--map", path.join(work, "logic-atlas", "logic-map.json"), "--date", "2026-12-03", "--title", "Renamed <Shop>"]);
    assert(titled.status === 0 && readFileSync(path.join(work, "logic-atlas", "atlas.html"), "utf8").includes("<title>Renamed &lt;Shop&gt; · Logic Atlas</title>"), "--title must rename the atlas and be HTML-escaped");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

check("build-atlas: an invalid map stops the build", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-build-"));
  try {
    const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
    map.links[0].to = "ghost";
    mkdirSync(path.join(tmp, "logic-atlas"), { recursive: true });
    writeFileSync(path.join(tmp, "logic-atlas", "logic-map.json"), JSON.stringify(map));
    const r = node([BUILD, tmp, "--date", "2026-12-03"]);
    assert(r.status === 1 && /unknown-endpoint/.test(r.stderr), `a broken map must exit 1 and print its errors, got ${r.status}: ${r.stderr}`);
    // Evidence is checked against the project root, so files must exist.
    assert(/evidence-file-missing/.test(r.stderr), "the build must check evidence against <project-root>");
    assert(!existsSync(path.join(tmp, "logic-atlas", "atlas.html")), "nothing may be written when the map is invalid");
    assert(node([BUILD]).status === 2 && node([BUILD, tmp, "--date", "03-12-2026"]).status === 2, "usage errors must exit 2");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================ atlas-app

const loadCore = () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  new vm.Script(readFileSync(path.join(SKILL_DIR, "assets", "atlas-app.js"), "utf8"), { filename: "atlas-app.js" }).runInContext(ctx);
  return ctx.window.LogicAtlasCore;
};

check("atlas-app: core routing, HUD, goals, search and markdown run headless", () => {
  const C = loadCore();
  assert(C && typeof C.parseHash === "function", "atlas-app.js must expose LogicAtlasCore without a DOM");
  if (!C) return;
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  const M = C.buildModel(map);
  assert(M.features.length === 4 && M.steps.length === 29 && C.sequenceLength(M) === 33, `the model must flatten 4 features and 29 steps, got ${M.features.length}/${M.steps.length}`);
  const r = (h) => JSON.stringify(C.parseHash(M, h));
  assert(r("#/checkout/audit/2") === JSON.stringify({ kind: "step", fi: 2, li: 2, si: 1 }), `the long form must parse: ${r("#/checkout/audit/2")}`);
  assert(r("#/checkout/3") === JSON.stringify({ kind: "step", fi: 2, li: 0, si: 2 }), "the short form is a step of the first flow");
  assert(r("#/checkout/payment-failed") === JSON.stringify({ kind: "step", fi: 2, li: 1, si: 0 }) && r("#/checkout") === JSON.stringify({ kind: "step", fi: 2, li: 0, si: 0 }), "a flow id or a bare feature opens step 1");
  assert(r("#/checkout/happy/99") === JSON.stringify({ kind: "step", fi: 2, li: 0, si: 6 }), "a step past the end clamps to the last step");
  assert(r("#/system/data") === JSON.stringify({ kind: "system", view: "data" }) && r("#/system/nope") === JSON.stringify({ kind: "system", view: "overview" }), "system routes must parse");
  assert(C.parseHash(M, "#/nope/1") === null && C.parseHash(M, "") === null && C.parseHash(M, "#overview") === null, "unknown hashes must give null");
  for (const route of M.steps) assert(JSON.stringify(C.parseHash(M, C.formatHash(M, route))) === JSON.stringify({ kind: "step", fi: route.fi, li: route.li, si: route.si }), `formatHash must round-trip ${route.key}`);
  const at = (h) => C.parseHash(M, h);
  assert(C.formatHash(M, C.neighbor(M, at("#/checkout/happy/7"), 1)) === "#/checkout/payment-failed/1", "Next at the end of a flow goes to the next flow");
  assert(C.formatHash(M, C.neighbor(M, at("#/login/happy/5"), 1)) === "#/browse/list/1", "Next at the end of a feature goes to the next feature");
  assert(C.formatHash(M, C.neighbor(M, at("#/stripe-webhook/happy/6"), 1)) === "#/system/overview", "Next after the last step opens the Whole System views");
  assert(C.neighbor(M, at("#/system/findings"), 1) === null && C.neighbor(M, M.steps[0], -1) === null, "the sequence ends at both sides");

  const checkout = map.chapters[2].features[0];
  const happy = checkout.flows[0];
  assert(JSON.stringify(C.cumulativeShow(happy, 3)) === JSON.stringify(["shopper", "web", "edge-mw", "checkout-svc", "mysql"]), `show must be cumulative: ${C.cumulativeShow(happy, 3)}`);
  const h2 = C.hudState(checkout, happy, 2);
  assert(h2.values.trips === "1" && h2.values.writes === "0" && h2.values.status === "—", `HUD values must carry forward: ${JSON.stringify(h2.values)}`);
  assert(h2.finals.trips === "2" && h2.finals.status === "pending" && h2.ok.writes === false && h2.ok.trips === false, `finals and is-ok: ${JSON.stringify(h2)}`);
  const h4 = C.hudState(checkout, happy, 3);
  assert(h4.ok.writes === true && h4.ok.status === true && h4.changed.status === true && h4.changed.trips === false, `is-ok once the value equals the final one: ${JSON.stringify(h4)}`);
  const h0 = C.hudState(map.chapters[0].features[0], map.chapters[0].features[0].flows[0], 0);
  assert(h0.values.trips === "0" && h0.changed.trips === false, "0 is a real HUD value, and step 1 never flashes");
  const seen = new Set(["checkout/happy/1", "checkout/happy/2", "checkout/happy/3"]);
  assert(JSON.stringify(C.goalCoverage(checkout, (k) => seen.has(k))) === "[true,false,false]", "a goal ticks once a reached step covers it");
  seen.add("checkout/payment-failed/2");
  assert(JSON.stringify(C.goalCoverage(checkout, (k) => seen.has(k))) === "[true,false,true]", "covers from any flow of the feature count");
  assert(C.lastStepKey(checkout) === "checkout/audit/3", "a feature is reviewed at the last step of its last flow");
  assert(C.formatHash(M, C.findingSteps(M, "F-01")[0]) === "#/checkout/audit/1", "a finding links to its first FINDING step before other steps that list it");
  assert(C.entityFeatures(M, "mysql").map((x) => x.fe.feature.id).join() === "login,browse,checkout,stripe-webhook", "the popover lists every feature that shows the entity");

  const idx = C.buildSearchIndex(M);
  const find = (q) => C.search(idx, q).map((x) => `${x.kind}:${x.label}`);
  assert(find("F-02").some((x) => x.startsWith("finding:F-02")), `findings are searchable: ${find("F-02")}`);
  assert(find("stripe").some((x) => x === "entity:Stripe") && find("place order").some((x) => x === "feature:Place an order"), "entities and features are searchable");
  assert(find("OrderController.php:18").some((x) => x.startsWith("rule:")), "rules are searchable by evidence");
  assert(C.search(idx, "   ").length === 0, "an empty query finds nothing");
  const shuffled = [{ id: "F-100", severity: "low" }, { id: "F-07", severity: "critical" }, { id: "F-12", severity: "med" }, { id: "F-02", severity: "low" }, { id: "F-99", severity: "low" }, { id: "F-03", severity: "high" }];
  assert(C.sortFindings(shuffled).map((f) => f.id).join() === "F-07,F-03,F-12,F-02,F-99,F-100", `findings sort by severity, then by number: ${C.sortFindings(shuffled).map((f) => f.id)}`);

  const md = C.markdown("Hi <script>alert(1)</script> **bold** *em* `<i>x</i>` [docs](http://example.com)\n\n- one\n- **two**\n\n1. first");
  assert(!/<script|<i>|href|http/.test(md), `markdown must escape HTML and drop link targets: ${md}`);
  assert(md.includes("&lt;script&gt;") && md.includes("<strong>bold</strong>") && md.includes("<em>em</em>") && md.includes("<code>&lt;i&gt;x&lt;/i&gt;</code>") && md.includes(" docs</p>"), `markdown must render the subset: ${md}`);
  assert(md.includes("<ul><li>one</li><li><strong>two</strong></li></ul>") && md.includes("<ol><li>first</li></ol>"), `markdown must render lists: ${md}`);
  assert(C.markdown("a `b **c**` d") === "<p>a <code>b **c**</code> d</p>", "code spans are left alone");
});

check("atlas-app: boots in a DOM shim and walks every step and view", async () => {
  if (!builtExample) { assert(false, "the build check must run first"); return; }
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  for (const width of [1440, 800]) {
    const A = bootAtlas(builtExample.html, { width });
    const { doc, win, errors, run, storage, settle } = A;
    const $ = (id) => doc.getElementById(id);
    const text = (id) => ($(id) ? $(id).textContent : "");
    await settle();
    assert(A.scripts === 2, "the shim must run iso-kit.js and atlas-app.js");
    assert(text("title") === "Sign in" && text("step-count") === "Step 1 / 5", `with no hash the first step of the first feature opens, got "${text("title")}" "${text("step-count")}"`);
    assert(text("feature-total") === "4 features" && text("sidebar-title") === "Logic Atlas", "the sidebar head shows Logic Atlas and the feature count");

    const seen = new Set();
    for (let i = 0; i < 34; i += 1) {
      seen.add(win.location.hash || "(none)");
      run(`next ${i}`, () => doc.dispatchKey("ArrowRight"));
      await settle();
    }
    const expected = 29 + 4;
    assert([...seen].filter((h) => h.startsWith("#/")).length === expected, `ArrowRight must visit all 29 steps and 4 views, visited ${seen.size}`);
    assert(win.location.hash === "#/login/happy/1" || seen.has("#/system/findings"), "Next after the last view returns to the start");
    const prog = JSON.parse(storage.get("la:Demo Shop:progress") || "{}");
    assert(Array.isArray(prog.steps) && prog.steps.length === 29 && prog.system.length === 4, `progress must be saved under la:Demo Shop:progress: ${storage.get("la:Demo Shop:progress")}`);
    assert(text("progress-value") === "29 / 29", `the progress card must read 29 / 29, got ${text("progress-value")}`);

    // A FINDING step: badge, rust note, failed packet, finding card.
    win.location.hash = "#/browse/list/4";
    await settle();
    const iso = $("iso");
    assert(text("step-badge") === "Finding" && $("step-badge").className === "badge badge-finding", `the FINDING badge must use badge-finding, got ${$("step-badge").className}`);
    assert(iso.querySelectorAll(".la-note-finding").length === 1, "the ✕ label of a step with findings must be drawn rust");
    assert(iso.querySelectorAll(".ik-packet-failed").some((g) => g.classList.contains("is-failed")), "the failed packet must stay on stage with its ✕");
    assert($("finding-cards").querySelectorAll(".finding-card").length === 1 && !$("findings-section").hidden, "a FINDING step shows one finding card per id");
    assert(text("crumb") === "02. Catalog/Feature 1 of 1", `the crumb must read "02. Catalog / Feature 1 of 1" (counted within the chapter), got ${text("crumb")}`);
    assert(text("announce") === "Step 4 of 5: Then one query per product", `the live region must announce the step, got ${text("announce")}`);

    // A FINDING step whose map has no rust label on the failed target still gets one.
    win.location.hash = "#/stripe-webhook/happy/6";
    await settle();
    assert(iso.querySelectorAll(".la-note-finding").length === 1, "the existing ✕ note is reused, not duplicated");

    // HUD carry-forward and the final-value border.
    win.location.hash = "#/checkout/happy/4";
    await settle();
    const metrics = $("hud").querySelectorAll(".metric");
    assert(metrics.length === 3, `checkout has three HUD boxes, got ${metrics.length}`);
    const values = metrics.map((m) => m.querySelector(".metric-value").textContent);
    assert(JSON.stringify(values) === JSON.stringify(["1", "1 + lines", "pending"]), `HUD values must carry forward: ${values}`);
    assert(metrics.map((m) => m.classList.contains("is-ok")).join() === "false,true,true", "a box is ok once its value is final");
    assert(text("tags").includes("8 min") && text("tags").includes("Core") && text("tags").includes("13 steps"), `the tags must show minutes, level and steps: ${text("tags")}`);
    assert(!$("flow-tabs").hidden && $("flow-tabs").querySelectorAll("button").length === 3, "a feature with three flows shows three flow tabs");
    assert($("timeline").querySelectorAll(".is-passed").length === 3 && $("timeline").querySelectorAll(".is-current").length === 1, "the timeline marks passed and current steps");
    assert(!$("rules-section").hidden && $("rules").querySelectorAll(".ev-chip").length === 2, "rules show their evidence chips");
    run("copy evidence", () => $("rules").querySelectorAll(".ev-chip")[0].click());
    assert(iso.querySelectorAll(".ik-node").every((n) => n.getAttribute("role") === "img" && !n.getAttribute("tabindex")), "step nodes are not interactive and keep role=img");
    assert($("entities-section").hidden && $("evidence-section").hidden, "a step without its own evidence shows no EVIDENCE list and no entity index");
    assert($("learn-card") && $("goals").querySelectorAll("input").length === 3, "the learn card lists the goals");

    // Two links between the same nodes get one caption: the active one on a step.
    win.location.hash = "#/login/happy/4";
    await settle();
    const caption = (id) => { const g = iso.querySelectorAll(".ik-link").find((x) => x.getAttribute("data-id") === id); const lt = g && g.querySelector(".ik-link-label text"); return lt ? lt.textContent : null; };
    assert(caption("l-auth-web") === "{ token }" && caption("l-web-auth") === null, `only the active link of a pair is captioned: ${caption("l-auth-web")} / ${caption("l-web-auth")}`);

    // Recap tables.
    win.location.hash = "#/checkout/happy/7";
    await settle();
    assert(!$("recap-panel").hidden && $("recap-table").querySelectorAll("th").map((th) => th.textContent).join() === "Question,Decision,Because", "a RECAP step shows QUESTION | DECISION | BECAUSE");
    win.location.hash = "#/checkout/audit/3";
    await settle();
    assert($("recap-table").querySelectorAll("th").map((th) => th.textContent).join() === "Finding,Where,Fix", "an audit recap shows FINDING | WHERE | FIX");
    win.location.hash = "#/checkout/happy/3";
    await settle();
    assert($("recap-panel").hidden, "the recap panel is hidden on ordinary steps");
    assert($("callout").hidden, "an empty key idea callout must be hidden");

    // Whole System views.
    win.location.hash = "#/system/overview";
    await settle();
    const nodes = iso.querySelectorAll(".ik-node");
    // Overview nodes are interactive, so they are buttons that open a dialog.
    assert(nodes.length === map.entities.length && nodes.every((n) => n.getAttribute("tabindex") === "0" && n.getAttribute("role") === "button" && n.getAttribute("aria-haspopup") === "dialog"), "the overview draws every entity as a focusable role=button node with aria-haspopup=dialog");
    const mysqlLabel = nodes.find((n) => n.getAttribute("data-id") === "mysql").getAttribute("aria-label");
    assert(mysqlLabel === "MySQL: show the features it takes part in", `an overview node's aria-label says what Enter does, got ${mysqlLabel}`);
    // The HTML entity index: one button per entity, the accessible path to the popover.
    const index = $("entity-index").querySelectorAll("button");
    assert(!$("entities-section").hidden && text("entities-title") === "Entities" && index.length === map.entities.length, `the overview guide lists every entity under ENTITIES, got ${index.length}`);
    assert(index.every((b) => b.getAttribute("aria-haspopup") === "dialog" && b.type === "button"), "each entity index entry is a button that opens a dialog");
    const mysqlButton = index.find((b) => b.getAttribute("data-entity") === "mysql");
    run("index popover", () => { mysqlButton.focus(); mysqlButton.click(); });
    assert(!$("popover").hidden && $("popover").querySelectorAll("a").length === 4, "an ENTITIES button opens the same popover as its node");
    run("index escape", () => doc.dispatchKey("Escape"));
    assert($("popover").hidden && doc.activeElement === mysqlButton, "closing a popover opened from the list returns focus to the list button");
    const capO = (id) => { const g = iso.querySelectorAll(".ik-link").find((x) => x.getAttribute("data-id") === id); const lt = g && g.querySelector(".ik-link-label text"); return lt ? lt.textContent : null; };
    assert(capO("l-web-catalog") === "GET /products ⇄ products JSON" && capO("l-catalog-web") === null, `the overview joins the captions of a node pair: ${capO("l-web-catalog")}`);
    const mysql = nodes.find((n) => n.getAttribute("data-id") === "mysql");
    run("popover", () => mysql.dispatch("keydown", { key: "Enter" }));
    assert(!$("popover").hidden && $("popover").querySelectorAll("a").length === 4, "Enter on a node opens a popover linking to its features");
    run("escape", () => doc.dispatchKey("Escape"));
    assert($("popover").hidden, "Esc closes the popover");
    win.location.hash = "#/system/data";
    await settle();
    assert($("view").querySelectorAll(".sm-svg").length === 1 && $("view").querySelectorAll(".sm-state").length === 4 && $("view").querySelectorAll(".sm-arc").length === 4, "the data view draws the order state machine");
    win.location.hash = "#/system/integrations";
    await settle();
    assert($("view").querySelectorAll(".sys-card").length === 2, "the integrations view lists Stripe and the mailer");
    win.location.hash = "#/system/findings";
    await settle();
    const rows = $("view").querySelectorAll("tbody tr");
    assert(rows.length === 5 && rows.every((tr) => tr.querySelectorAll("a").length === 1), "the findings view links every finding to its step");

    // Keyboard: RTL mirrors the arrows, R replays, Space pauses, ⌘K searches.
    win.location.hash = "#/login/happy/2";
    await settle();
    run("dir", () => $("dir-toggle").click());
    run("rtl next", () => doc.dispatchKey("ArrowLeft"));
    assert(win.location.hash === "#/login/happy/3", `under RTL the left arrow means next, got ${win.location.hash}`);
    run("dir back", () => $("dir-toggle").click());
    run("replay", () => doc.dispatchKey("r"));
    run("pause", () => doc.dispatchKey(" "));
    assert($("pause").getAttribute("aria-pressed") === "true", "Space pauses the packets");
    run("resume", () => doc.dispatchKey(" "));
    assert($("pause").getAttribute("aria-pressed") === "false", "Space resumes them");
    const typed = doc.dispatchKey("ArrowRight", { target: $("search") });
    assert(win.location.hash === "#/login/happy/3" && !typed.defaultPrevented, "arrow keys are ignored while typing");
    run("search", () => doc.dispatchKey("k", { meta: true }));
    run("type", () => { $("search").value = "F-02"; $("search").dispatch("input"); });
    assert(!$("search-results").hidden && $("search-results").querySelectorAll(".search-item").length >= 1, "typing shows search results");
    run("enter", () => $("search").dispatch("keydown", { key: "Enter" }));
    await settle();
    assert(win.location.hash === "#/stripe-webhook/happy/6", `Enter opens the first result's step, got ${win.location.hash}`);
    run("theme", () => $("theme-toggle").click());
    assert(/dark|light/.test(storage.get("la:Demo Shop:theme") || ""), "the theme choice is saved under la:Demo Shop:theme");
    run("drawer", () => $("hamburger").click());
    run("drawer close", () => doc.dispatchKey("Escape"));
    await settle();
    assert(errors.length === 0, `the atlas app reported errors at width ${width}: ${errors.slice(0, 3).join(" || ")}`);
  }
});

check("atlas-app: packets animate, pause and resume, and a step change cancels them", async () => {
  if (!builtExample) { assert(false, "the build check must run first"); return; }
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const { doc, win, errors, run, settle } = bootAtlas(builtExample.html, { width: 1440, reducedMotion: false, hash: "#/checkout/happy/4" });
  const iso = doc.getElementById("iso");
  const packets = () => iso.querySelectorAll(".ik-packet");
  await settle(5);
  assert(packets().length === 1 && packets()[0].classList.contains("ik-packet-write"), `the first of two packets must be in flight, got ${packets().map((g) => g.className)}`);
  run("pause", () => doc.dispatchKey(" "));
  await settle(3);
  const frozen = packets()[0] && packets()[0].getAttribute("transform");
  await settle(40);
  assert(packets().length === 1 && packets()[0].getAttribute("transform") === frozen, "Space must freeze the packet in flight");
  run("resume", () => doc.dispatchKey(" "));
  await settle(30);
  assert(packets().length === 1 && packets()[0].getAttribute("transform") !== frozen, "Space again must resume it");
  await settle();
  assert(packets().length === 0, "both write packets must finish and leave the stage");
  run("replay", () => doc.dispatchKey("r"));
  await settle(5);
  assert(packets().length === 1, "R must replay the step's packets");
  run("next", () => doc.dispatchKey("ArrowRight"));
  await settle(5);
  assert(packets().length === 1 && packets()[0].classList.contains("ik-packet-request"), `a step change must cancel the old chain, got ${packets().map((g) => g.className)}`);
  await settle();
  win.location.hash = "#/browse/list/4";
  await settle();
  assert(packets().some((g) => g.classList.contains("is-failed")), "an animated failed packet must stop with its ✕");
  assert(errors.length === 0, `the animated run reported errors: ${errors.slice(0, 3).join(" || ")}`);
});

check("build-atlas + atlas-app: a minimal map gets the fallback finding note", async () => {
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-min-"));
  try {
    mkdirSync(path.join(tmp, "logic-atlas"), { recursive: true });
    writeFileSync(path.join(tmp, "logic-atlas", "logic-map.json"), readFileSync(path.join(FIXTURES, "valid-minimal.json")));
    cpSync(path.join(FIXTURES, "src"), path.join(tmp, "src"), { recursive: true });
    const r = node([BUILD, tmp, "--date", "2026-12-03"]);
    assert(r.status === 0 && /features 1 · flows 1 · steps 3/.test(r.stdout), `the minimal map must build: ${r.stdout}${r.stderr}`);
    const html = readFileSync(path.join(tmp, "logic-atlas", "atlas.html"), "utf8");
    const { doc, win, errors, settle } = bootAtlas(html, { width: 800, hash: "#/create-note/main/3" });
    await settle();
    const $ = (id) => doc.getElementById(id);
    const notes = $("iso").querySelectorAll(".la-note-finding");
    assert(notes.length === 1 && /Two writes without a transaction/.test(notes[0].textContent) && /✕/.test(notes[0].textContent), `a FINDING step with no ✕ label gets a rust note at the failed target: ${notes.map((n) => n.textContent)}`);
    assert($("flow-tabs").hidden && $("recap-panel").hidden && $("learn-card") && !$("learn-card").hidden, "one flow shows no tabs, and no recap appears without a recap");
    win.location.hash = "#/system/integrations";
    await settle();
    assert($("view").querySelectorAll(".empty-note").length === 1, "a map without integrations says so");
    win.location.hash = "#/system/data";
    await settle();
    assert($("view").querySelectorAll(".sm-svg").length === 1, "the minimal state machine is drawn");
    assert(errors.length === 0, `the minimal atlas reported errors: ${errors.slice(0, 3).join(" || ")}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================ stage geometry
//
// Node boxes come from a reference iso-kit stage drawn in the DOM shim with
// the same layout the app uses (the build's overview layout, and
// LogicAtlasCore.featureLayout per feature), so these checks measure what
// the browser draws without re-implementing the kit or the app's placement.

const measured = { minGap: Infinity, at: "" };
const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const boxesHit = (a, b, m = 0) => a.x0 - m < b.x1 && b.x0 - m < a.x1 && a.y0 - m < b.y1 && b.y0 - m < a.y1;
const inBox = (p, b) => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1;
const nums = (s) => (String(s).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
// A point on a path "M x y C x y x y x y" (cubic) or "M x y Q x y x y" (quadratic).
const pathAt = (d, t) => {
  const n = nums(d), u = 1 - t;
  if (/Q/.test(d)) return { x: u * u * n[0] + 2 * u * t * n[2] + t * t * n[4], y: u * u * n[1] + 2 * u * t * n[3] + t * t * n[5] };
  return { x: u * u * u * n[0] + 3 * u * u * t * n[2] + 3 * u * t * t * n[4] + t * t * t * n[6], y: u * u * u * n[1] + 3 * u * u * t * n[3] + 3 * u * t * t * n[5] + t * t * t * n[7] };
};
const rectBox = (r) => box(+r.getAttribute("x"), +r.getAttribute("y"), +r.getAttribute("x") + +r.getAttribute("width"), +r.getAttribute("y") + +r.getAttribute("height"));
// A kit pill (stage.label): translate(x y), first rect's width, 26px + 1.5px drop.
const pillBoxOf = (g) => {
  const [x, y] = nums(g.getAttribute("transform"));
  const w = +g.querySelector("rect").getAttribute("width");
  return box(x, y, x + w, y + 27.5);
};

const referenceKit = async () => {
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const kit = readFileSync(path.join(SKILL_DIR, "assets", "scale-ui", "iso-kit.js"), "utf8");
  const R = bootAtlas(`<div id="atlas-data"></div><svg id="ref"></svg><script>${kit}</script>`);
  const draw = (entities, layout, links) => {
    const st = R.win.IsoKit.create(R.doc.getElementById("ref"));
    for (const e of entities) st.node({ id: e.id, kind: e.kind, color: e.color, label: e.label, sub: e.sub, inferred: e.inferred === true, ...layout[e.id] });
    for (const l of links) st.link({ id: l.id, from: l.from, to: l.to });
    return st;
  };
  return { K: R.win.IsoKit, draw, errors: R.errors };
};

check("layout: neighbours keep 70px of link, nothing overlaps, no empty columns", async () => {
  const { overviewLayout } = await import("./build-atlas.mjs");
  const { K, draw, errors } = await referenceKit();
  const C = loadCore();
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  const M = C.buildModel(map);
  const cases = [["overview", map.entities, overviewLayout(map)]];
  for (const fe of M.features) {
    const ids = new Set(C.featureEntities(fe.feature));
    cases.push([fe.feature.id, map.entities.filter((e) => ids.has(e.id)), C.featureLayout(M, fe.feature, K)]);
  }
  for (const [name, ents, layout] of cases) {
    const ids = new Set(ents.map((e) => e.id));
    const links = map.links.filter((l) => ids.has(l.from) && ids.has(l.to));
    const st = draw(ents, layout, links);
    // Visible link: the part of the drawn curve outside both endpoints' full
    // boxes (shape plus name pill).
    for (const l of links) {
      const d = st.links[l.id].path.getAttribute("d"), a = st.nodes[l.from].box, b = st.nodes[l.to].box;
      let len = 0, prev = pathAt(d, 0);
      for (let i = 1; i <= 400; i += 1) {
        const p = pathAt(d, i / 400), mid = { x: (p.x + prev.x) / 2, y: (p.y + prev.y) / 2 };
        if (!inBox(mid, a) && !inBox(mid, b)) len += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
      }
      if (len < measured.minGap) { measured.minGap = len; measured.at = `${name}:${l.id}`; }
      assert(len >= 70, `${name}: ${l.id} shows only ${len.toFixed(1)}px of link between its nodes (needs 70)`);
    }
    const list = Object.values(st.nodes);
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
      assert(!boxesHit(list[i].box, list[j].box), `${name}: ${list[i].id} overlaps ${list[j].id}`);
    }
    // Columns sit at gx - gy = 12 * column; a subset must not leave a gap.
    const cols = [...new Set(ents.map((e) => Math.round((layout[e.id].gx - layout[e.id].gy) / 12)))].sort((x, y) => x - y);
    assert(cols.every((c, i) => c === i), `${name}: columns must run 0..n with no empty layer, got ${cols}`);
  }
  // Linked entities of one layer stay adjacent: a-c linked, b in between by id.
  const pos = K.autoLayout([{ id: "a", kind: "service" }, { id: "b", kind: "service" }, { id: "c", kind: "service" }], [{ from: "a", to: "c" }]);
  assert(pos.a.gy < pos.c.gy && pos.c.gy < pos.b.gy, `a link inside a layer keeps its ends adjacent: ${JSON.stringify(pos)}`);
  assert(errors.length === 0, `the reference stage reported errors: ${errors.join(" | ")}`);
});

check("atlas-app: captions, notes and failed markers stay clear of nodes on every step", async () => {
  if (!builtExample) { assert(false, "the build check must run first"); return; }
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const { K, draw } = await referenceKit();
  const C = loadCore();
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  const M = C.buildModel(map);
  const refs = {};
  const refFor = (feature) => {
    if (!refs[feature.id]) {
      const ids = new Set(C.featureEntities(feature));
      const ents = map.entities.filter((e) => ids.has(e.id));
      refs[feature.id] = draw(ents, C.featureLayout(M, feature, K), map.links.filter((l) => ids.has(l.from) && ids.has(l.to)));
    }
    return refs[feature.id];
  };
  let captions = 0, omitted = 0, markers = 0, notesBeside = 0;
  for (const width of [1440, 800]) {
    // The diagram gets a real width so that the mobile sizing runs.
    const { doc, win, errors, settle } = bootAtlas(builtExample.html, { width, rects: { iso: { width: width > 900 ? 1000 : 760, height: 420 } } });
    const $ = (id) => doc.getElementById(id);
    const iso = $("iso");
    const heights = [];
    for (const route of M.steps) {
      const hash = C.formatHash(M, route);
      win.location.hash = hash;
      await settle();
      const at = C.stepAt(M, route), ref = refFor(at.feature), s = at.step;
      const visible = iso.querySelectorAll(".ik-node").filter((g) => g.style.display !== "none").map((g) => g.getAttribute("data-id"));
      const nodeBoxes = visible.map((id) => [id, ref.nodes[id].box]);
      const chips = iso.querySelectorAll(".ik-link-label").map((g) => ({ link: g.getAttribute("data-link"), box: rectBox(g.querySelector("rect")) }));
      const active = (s.active || []).filter((id) => map.links.some((l) => l.id === id && l.label));
      for (const c of chips) {
        assert(active.includes(c.link), `${hash}: only active links are captioned, found ${c.link}`);
        for (const [id, b] of nodeBoxes) assert(!boxesHit(c.box, b), `${hash}: the caption of ${c.link} covers ${id}`);
      }
      for (let i = 0; i < chips.length; i += 1) for (let j = i + 1; j < chips.length; j += 1) assert(!boxesHit(chips[i].box, chips[j].box), `${hash}: captions of ${chips[i].link} and ${chips[j].link} overlap`);
      const pairs = new Set(active.map((id) => { const l = map.links.find((x) => x.id === id); return [l.from, l.to].sort().join("|"); }));
      captions += chips.length;
      omitted += pairs.size - chips.length;
      const labels = iso.querySelectorAll(".ik-label").map((g) => ({ g, box: pillBoxOf(g) }));
      for (const lb of labels) for (const [id, b] of nodeBoxes) assert(!boxesHit(lb.box, b), `${hash}: the label "${lb.g.textContent}" covers ${id}`);
      const failed = iso.querySelectorAll(".la-failed");
      if ((s.packets || []).some((p) => p.type === "failed")) {
        assert(failed.length >= 1, `${hash}: a failed packet must land as a grown marker`);
        for (const g of failed) {
          markers += 1;
          const [x, y] = nums(g.getAttribute("transform"));
          const disc = g.querySelector("circle"), cross = g.querySelectorAll("text").find((tx) => tx.textContent === "✕");
          assert(+disc.getAttribute("r") >= 7 && cross && +cross.getAttribute("font-size") >= 10, `${hash}: the failed marker must be at least 14px with a readable ✕`);
          const mb = box(x - 7.5, y - 7.5, x + 7.5, y + 7.5);
          for (const c of chips) assert(!boxesHit(c.box, mb), `${hash}: the caption of ${c.link} covers the failed marker`);
          const note = labels.find((lb) => lb.g.classList.contains("la-note-finding"));
          if (note) {
            assert(!boxesHit(note.box, mb), `${hash}: the finding note covers the failed marker`);
            // Beside: the note's box comes within 90px of the marker's center.
            const dx = Math.max(note.box.x0 - x, 0, x - note.box.x1), dy = Math.max(note.box.y0 - y, 0, y - note.box.y1);
            if (Math.hypot(dx, dy) <= 90) notesBeside += 1;
            for (const [id, b] of nodeBoxes) assert(!boxesHit(note.box, b), `${hash}: the finding note covers ${id}`);
          }
        }
      }
      const req = at.feature.requirements || [];
      heights.push(iso.style.height || "");
      assert($("stage").classList.contains("is-diagram"), `${hash}: a step marks the stage as showing the diagram`);
      if (width <= 900) {
        assert(/^\d+px$/.test(iso.style.height || "") && parseInt(iso.style.height, 10) >= 260, `${hash}: below 900px the diagram's height follows its content (min 260px), got "${iso.style.height}"`);
        assert(iso.querySelectorAll(".ik-req").length === 0, `${hash}: below 900px the SVG requirements card is not drawn`);
        assert(req.length ? !$("req-card").hidden && $("req-card").querySelectorAll("dt").length === req.length : $("req-card").hidden, `${hash}: below 900px the requirements are an HTML block under the diagram`);
      } else {
        assert(!iso.style.height, `${hash}: at 1440px the diagram keeps the stage's height`);
        assert(iso.querySelectorAll(".ik-req").length === (req.length ? 1 : 0) && $("req-card").hidden, `${hash}: at 1440px the requirements card is the SVG overlay`);
      }
    }
    if (width <= 900) assert(new Set(heights).size > 1, `below 900px the height differs with the content, got ${[...new Set(heights)]}`);
    win.location.hash = "#/system/data";
    await settle();
    assert(!$("stage").classList.contains("is-diagram") && $("req-card").hidden, "an HTML system view keeps the kit's stage height and no requirements block");
    assert(errors.length === 0, `the caption walk reported errors at ${width}: ${errors.slice(0, 3).join(" || ")}`);
  }
  assert(captions > 0 && omitted === 0, `every active, labelled node pair of the demo gets a caption (${captions} drawn, ${omitted} omitted)`);
  assert(markers > 0 && notesBeside === markers, `every failed marker in the demo has its finding note beside it (${notesBeside} of ${markers})`);
});

check("atlas-app: overview captions show only around the hovered, focused or selected node", async () => {
  if (!builtExample) { assert(false, "the build check must run first"); return; }
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const { overviewLayout } = await import("./build-atlas.mjs");
  const { draw } = await referenceKit();
  const map = JSON.parse(readFileSync(DEMO_MAP, "utf8"));
  const ref = draw(map.entities, overviewLayout(map), map.links);
  const { doc, errors, run, settle } = bootAtlas(builtExample.html, { width: 1440, hash: "#/system/overview" });
  await settle();
  const iso = doc.getElementById("iso");
  const shownLinks = () => iso.querySelectorAll(".ik-link").filter((g) => g.classList.contains("show-label")).map((g) => g.getAttribute("data-id")).sort().join();
  const touching = (id) => map.links.filter((l) => l.from === id || l.to === id).map((l) => l.id).sort().join();
  assert(iso.classList.contains("la-overview") && shownLinks() === "", "overview captions are hidden until a node is hovered, focused or selected");
  const node = (id) => iso.querySelectorAll(".ik-node").find((g) => g.getAttribute("data-id") === id);
  run("hover", () => node("mysql").dispatch("mouseenter"));
  assert(shownLinks() === touching("mysql"), `hovering mysql shows the captions of its links only: ${shownLinks()}`);
  run("leave", () => node("mysql").dispatch("mouseleave"));
  run("focus", () => node("stripe").dispatch("focus"));
  assert(shownLinks() === touching("stripe"), `focusing stripe shows its captions: ${shownLinks()}`);
  run("blur", () => node("stripe").dispatch("blur"));
  assert(shownLinks() === "", "blur hides them again");
  run("select", () => node("web").dispatch("keydown", { key: "Enter" }));
  assert(shownLinks() === touching("web"), `the popover's node counts as selected: ${shownLinks()}`);
  run("close", () => doc.dispatchKey("Escape"));
  assert(shownLinks() === "", "closing the popover hides its captions");
  const chips = iso.querySelectorAll(".ik-link-label").map((g) => ({ link: map.links.find((l) => l.id === g.getAttribute("data-link")), box: rectBox(g.querySelector("rect")) }));
  const labelledPairs = new Set(map.links.filter((l) => l.label).map((l) => [l.from, l.to].sort().join("|")));
  assert(chips.length === labelledPairs.size, `every labelled node pair of the overview gets one caption (${chips.length} of ${labelledPairs.size})`);
  for (const c of chips) for (const n of Object.values(ref.nodes)) assert(!boxesHit(c.box, n.box), `the overview caption of ${c.link.id} covers ${n.id}`);
  const share = (a, b) => [a.from, a.to].some((x) => x === b.from || x === b.to);
  for (let i = 0; i < chips.length; i += 1) for (let j = i + 1; j < chips.length; j += 1) {
    if (share(chips[i].link, chips[j].link)) assert(!boxesHit(chips[i].box, chips[j].box), `captions of ${chips[i].link.id} and ${chips[j].link.id} can show together and overlap`);
  }
  assert(errors.length === 0, `the overview reported errors: ${errors.slice(0, 3).join(" || ")}`);
});

check("atlas-app: state machine arcs stagger by span and badges touch no other arc", async () => {
  if (!builtExample) { assert(false, "the build check must run first"); return; }
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const { doc, errors, settle } = bootAtlas(builtExample.html, { width: 1440, hash: "#/system/data" });
  await settle();
  for (const svg of doc.getElementById("view").querySelectorAll(".sm-svg")) {
    const arcs = svg.querySelectorAll(".sm-arc").filter((p) => p.getAttribute("data-k")).map((p) => {
      const d = p.getAttribute("d"), n = nums(d), end = /Q/.test(d) ? [n[4], n[5]] : [n[6], n[7]];
      const pts = Array.from({ length: 121 }, (_, i) => pathAt(d, i / 120));
      const apex = pathAt(d, 0.5);
      return { k: p.getAttribute("data-k"), x0: n[0], x1: end[0], y0: n[1], up: apex.y < n[1], pts, apex };
    });
    const badges = svg.querySelectorAll(".sm-num").map((g) => { const c = g.querySelector("circle"); return { k: g.getAttribute("data-k"), x: +c.getAttribute("cx"), y: +c.getAttribute("cy"), r: +c.getAttribute("r") }; });
    assert(arcs.length > 0 && badges.length === arcs.length, "every arc has a number badge");
    for (const a of arcs) {
      if (a.x0 !== a.x1) assert((a.x1 > a.x0) === a.up, `arc ${a.k}: forward arcs run above the row, backward arcs below`);
      const b = badges.find((x) => x.k === a.k);
      assert(b && Math.hypot(b.x - a.apex.x, b.y - a.apex.y) < 0.6, `badge ${a.k} sits at its arc's apex`);
      for (const o of arcs) {
        if (o === a) continue;
        const gap = Math.min(...o.pts.map((p) => Math.hypot(p.x - b.x, p.y - b.y)));
        assert(gap > b.r + 1, `badge ${a.k} touches arc ${o.k} (${gap.toFixed(1)}px from its center)`);
      }
    }
    // Same-side arcs never cross: their spans nest or are disjoint.
    for (const a of arcs) for (const o of arcs) {
      if (a === o || a.up !== o.up) continue;
      const [p0, p1] = [Math.min(a.x0, a.x1), Math.max(a.x0, a.x1)], [q0, q1] = [Math.min(o.x0, o.x1), Math.max(o.x0, o.x1)];
      assert(!(p0 < q0 && q0 < p1 && p1 < q1), `arcs ${a.k} and ${o.k} cross on the same side`);
    }
  }
  assert(errors.length === 0, `the data view reported errors: ${errors.slice(0, 3).join(" || ")}`);
});

check("atlas-app: counted nouns use plural forms, and ar falls back to en", async () => {
  if (!builtExample) { assert(false, "the build check must run first"); return; }
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  for (const lang of ["en", "ar"]) {
    const { doc, win, errors, settle } = bootAtlas(builtExample.html, { width: 1440, lang, hash: "#/system/data" });
    await settle();
    const text = (id) => doc.getElementById(id).textContent;
    assert(text("feature-total") === "4 features", `${lang}: ${text("feature-total")}`);
    assert(/^1 state machine with 3 transitions, and 1 data store\.$/m.test(doc.getElementById("step-body").innerHTML.replace(/<[^>]+>/g, "\n")), `${lang}: the data view counts in singular and plural: ${doc.getElementById("step-body").innerHTML}`);
    win.location.hash = "#/system/overview";
    await settle();
    assert(/12 entities and 17 links across 2 repos/.test(doc.getElementById("step-body").innerHTML), `${lang}: the overview body counts: ${doc.getElementById("step-body").innerHTML}`);
    win.location.hash = "#/browse/list/1";
    await settle();
    assert(/\b\d+ steps?\b/.test(text("tags")) && !/object Object|\{n\}/.test(text("tags") + text("progress")), `${lang}: tags render counted nouns: ${text("tags")}`);
    assert(errors.length === 0, `${lang}: errors: ${errors.slice(0, 3).join(" || ")}`);
  }
  // One of each: the minimal map has one feature and one finding.
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-one-"));
  try {
    mkdirSync(path.join(tmp, "logic-atlas"), { recursive: true });
    writeFileSync(path.join(tmp, "logic-atlas", "logic-map.json"), readFileSync(path.join(FIXTURES, "valid-minimal.json")));
    cpSync(path.join(FIXTURES, "src"), path.join(tmp, "src"), { recursive: true });
    node([BUILD, tmp, "--date", "2026-12-03"]);
    const { doc, win, settle } = bootAtlas(readFileSync(path.join(tmp, "logic-atlas", "atlas.html"), "utf8"), { width: 1440, hash: "#/system/findings" });
    await settle();
    assert(doc.getElementById("feature-total").textContent === "1 feature", `one feature is singular: ${doc.getElementById("feature-total").textContent}`);
    assert(doc.getElementById("view").querySelectorAll("strong").some((s) => s.textContent === "1 finding"), "one finding is singular");
    win.location.hash = "#/system/data";
    await settle();
    assert(/1 state machine with \d+ transitions?, and 1 data store\./.test(doc.getElementById("step-body").innerHTML), `one machine and one store are singular: ${doc.getElementById("step-body").innerHTML}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================ hardening (review fixes)

check("text: string literals parse in linear time, and a Next.js matcher with ] inside a string", () => {
  // Run in a child with a timeout: the old regex backtracked exponentially
  // here and would hang this process instead of failing.
  const textUrl = pathToFileURL(path.join(HERE, "lib", "text.mjs")).href;
  const surfaceUrl = pathToFileURL(path.join(HERE, "lib", "surface.mjs")).href;
  const probe = [
    `import { stringList, firstString } from ${JSON.stringify(textUrl)};`,
    `import { extractNext } from ${JSON.stringify(surfaceUrl)};`,
    "const bs = '\\\\'.repeat(40);",
    "const t = performance.now();",
    "stringList(\"['\" + bs); stringList('\"' + bs); firstString(\"'\" + bs);",
    "const ms = performance.now() - t;",
    "const src = \"export function middleware() {}\\nexport const config = {\\n  matcher: ['/((?!api|_next\\\\\\\\/static|_next\\\\\\\\/image|favicon.ico|.*\\\\\\\\.png|.*\\\\\\\\.jpg|workbox-[^.]+\\\\\\\\.js).*)', '/account/:path*'],\\n};\\n\";",
    "console.log(JSON.stringify({ ms, items: extractNext('middleware.ts', src) }));",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", probe], { encoding: "utf8", timeout: 10000 });
  assert(!r.error && r.status === 0, `the string-literal probe must finish (it hangs with a backtracking regex): ${r.error ? r.error.message : r.stderr}`);
  if (r.status !== 0) return;
  const out = JSON.parse(r.stdout);
  assert(out.ms < 50, `40 backslashes in an unterminated string must parse in under 50 ms, took ${out.ms.toFixed(1)} ms`);
  const mw = out.items.find((i) => i.kind === "middleware");
  const want = "matcher: /((?!api|_next\\\\/static|_next\\\\/image|favicon.ico|.*\\\\.png|.*\\\\.jpg|workbox-[^.]+\\\\.js).*), /account/:path*";
  assert(mw && mw.detail === want, `the matcher must keep both patterns whole, despite the ] inside the first: ${mw && mw.detail}`);
});

check("evidence: a symlink out of the root is never read, and huge files skip the line check", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-link-"));
  try {
    const root = path.join(tmp, "project");
    const outside = path.join(tmp, "outside");
    cpSync(path.join(FIXTURES, "src"), path.join(root, "src"), { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(outside, "secret.js"), "one\ntwo\nthree\n");
    symlinkSync(path.join(outside, "secret.js"), path.join(root, "src", "app", "escape.js"));
    symlinkSync(path.join(root, "src", "app", "server.js"), path.join(root, "src", "app", "alias.js"));
    writeFileSync(path.join(root, "src", "app", "huge.js"), "x\n".repeat(2.75 * 1024 * 1024));
    const base = () => JSON.parse(readFileSync(path.join(FIXTURES, "valid-minimal.json"), "utf8"));
    let m = base(); m.entities[1].evidence = ["app/escape.js:2"];
    const escaped = validateMap(m, { root });
    const e = escaped.errors.find((x) => x.code === "evidence-file-missing");
    assert(e && /resolves outside the root/.test(e.message), `a symlink that leaves the root must be evidence-file-missing and say why: ${JSON.stringify(escaped.errors)}`);
    m = base(); m.entities[1].evidence = ["app/alias.js:5-9"];
    assert(validateMap(m, { root }).errors.length === 0, "a symlink to a file inside the root still resolves");
    m = base(); m.entities[1].evidence = ["app/huge.js:999999999"];
    const huge = validateMap(m, { root });
    assert(huge.errors.length === 0 && codes(huge.warnings).includes("evidence-line-unchecked"), `a file over the 5 MB cap is not read and its line check is reported as skipped: ${JSON.stringify(huge)}`);
    assert(WARNING_CODES.includes("evidence-line-unchecked"), "evidence-line-unchecked must be a documented warning code");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

check("build-atlas + atlas-app: ids named constructor, async links, step evidence and a title made of markers", async () => {
  const { bootAtlas } = await import("./lib/dom-shim.mjs");
  const { mmdEdge } = await import("./build-atlas.mjs");
  assert(mmdEdge({ from: "a", to: "b", kind: "async" }).includes("-.->") && mmdEdge({ from: "a", to: "b", kind: "request" }).includes("-->"), "overview.mmd draws an async link dashed without dashed: true");
  const C = loadCore();
  assert(C.isDashed({ kind: "async" }) && C.isDashed({ inferred: true }) && C.isDashed({ dashed: true }) && !C.isDashed({ kind: "request" }), "the app treats async, inferred and dashed links as dashed");
  const nasty = "X __ATLAS_TITLE__ /*__SCALE_UI_CSS__*/ /*__ISO_KIT_JS__*/ /*__ATLAS_APP_JS__*/ __ATLAS_DATA__";
  const variants = [
    ["entity", (s) => s.replaceAll('"api"', '"constructor"')],
    ["link", (s) => s.replaceAll('"l1"', '"constructor"')],
  ];
  for (const [what, rename] of variants) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "logic-atlas-proto-"));
    try {
      const map = JSON.parse(rename(readFileSync(path.join(FIXTURES, "valid-minimal.json"), "utf8")));
      const step2 = map.chapters[0].features[0].flows[0].steps[1];
      step2.evidence = ["app:app/server.js:5", "route:POST /notes"];
      map.links[1].kind = "async";
      mkdirSync(path.join(tmp, "logic-atlas"), { recursive: true });
      writeFileSync(path.join(tmp, "logic-atlas", "logic-map.json"), JSON.stringify(map));
      cpSync(path.join(FIXTURES, "src"), path.join(tmp, "src"), { recursive: true });
      const r = node([BUILD, tmp, "--date", "2026-12-03", "--title", nasty]);
      assert(r.status === 0, `a map with a ${what} id "constructor" must build: ${r.stderr}`);
      if (r.status !== 0) continue;
      const html = readFileSync(path.join(tmp, "logic-atlas", "atlas.html"), "utf8");
      const title = html.match(/<title>([\s\S]*?)<\/title>/);
      assert(title && title[1] === `${nasty} · Logic Atlas`, `a title holding every marker stays literal: ${title && JSON.stringify(title[1].slice(0, 100))}`);
      let compiled = 0;
      for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
        if (/type="application\/json"/.test(attrs)) { JSON.parse(body); continue; }
        try { new vm.Script(body); compiled += 1; } catch (err) { assert(false, `${what}: an inline script does not compile: ${err.message}`); }
      }
      assert(compiled === 2, `${what}: the page keeps its two scripts, found ${compiled}`);
      const mmd = readFileSync(path.join(tmp, "logic-atlas", "overview.mmd"), "utf8");
      assert(/n_\w+ -\.->\|"INSERT note"\|/.test(mmd), `the async link is dashed in overview.mmd: ${mmd}`);
      const { doc, win, errors, run, settle } = bootAtlas(html, { width: 1440, hash: "#/create-note/main/2" });
      await settle();
      const $ = (id) => doc.getElementById(id);
      const iso = $("iso");
      // A step draws every entity of its feature, the constructor one included.
      assert(iso.querySelectorAll(".ik-node").map((g) => g.getAttribute("data-id")).sort().join() === map.entities.map((e) => e.id).sort().join(), `${what}: the step draws every entity of the feature`);
      const chips = $("step-evidence").querySelectorAll(".ev-chip").map((b) => b.textContent);
      assert(!$("evidence-section").hidden && $("evidence-title").textContent === "Evidence" && JSON.stringify(chips) === JSON.stringify(step2.evidence), `the step's own evidence shows as chips: ${JSON.stringify(chips)}`);
      // The shim keeps the template's elements in document order.
      const sections = doc.querySelectorAll(".step-section").map((s) => s.getAttribute("id")).filter((id) => /-section$/.test(id));
      assert(sections.indexOf("evidence-section") === sections.indexOf("rules-section") + 1, `EVIDENCE comes right after RULES: ${sections}`);
      win.location.hash = "#/create-note/main/3";
      await settle();
      const asyncLink = iso.querySelectorAll(".ik-link").find((g) => g.getAttribute("data-id") === "l2");
      assert(asyncLink && asyncLink.classList.contains("is-dashed") && $("evidence-section").hidden, `${what}: an async link is drawn dashed, and a step without evidence hides the list`);
      win.location.hash = "#/system/overview";
      await settle();
      const ids = iso.querySelectorAll(".ik-node").map((g) => g.getAttribute("data-id")).sort();
      assert(JSON.stringify(ids) === JSON.stringify(map.entities.map((e) => e.id).sort()), `${what}: the overview draws every entity: ${ids}`);
      const button = $("entity-index").querySelectorAll("button").find((b) => b.getAttribute("data-entity") === map.entities[1].id);
      run("open", () => button.click());
      assert(!$("popover").hidden && $("popover").querySelectorAll("a").length === 1, `${what}: the entity index opens the popover`);
      run("close", () => doc.dispatchKey("Escape"));
      assert(errors.length === 0, `${what}: the atlas reported errors: ${errors.slice(0, 3).join(" || ")}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});

// ============================================================ runner

for (const { name, fn } of CHECKS) {
  current = name;
  try {
    await fn();
  } catch (err) {
    failures.push(`${name}: threw ${err && err.stack ? err.stack : err}`);
  }
}

if (failures.length) {
  console.error(`logic-atlas selftest: ${failures.length} failure(s) in ${CHECKS.length} checks`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`logic-atlas selftest: all ${CHECKS.length} checks passed (smallest visible link between neighbours: ${measured.minGap.toFixed(1)}px, ${measured.at})`);
