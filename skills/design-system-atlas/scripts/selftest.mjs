// Offline sanity tests for the color math, the parsers, the fixtures and the
// example build. No network, no keys, no dependencies.
// Run: node scripts/selftest.mjs  (or npm run selftest from the skill folder)
// Exit 0 = pass, 1 = fail.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  NAMED_COLORS,
  parseColor,
  parseFlutterColor,
  toHex,
  normalizeColor,
  rgbToLab,
  deltaE2000,
  contrastRatio,
  passesAA,
  suggestPassingColor,
} from "./lib/color.mjs";
import { DEFAULT_COLORS, PALETTE_FAMILIES, resolveClass, parseTailwindConfig } from "./lib/tailwind.mjs";
import { parseCss } from "./lib/css.mjs";
import { parseArgs } from "./lib/args.mjs";
import { toPx } from "./lib/units.mjs";
import { stableStringify } from "./lib/json.mjs";
import { bootAtlas } from "./lib/dom-shim.mjs";
import { scanProject } from "./scan-tokens.mjs";
import { buildAtlas, renderAtlas } from "./build-atlas.mjs";
import { emitTokens, FORMATS, projectNameFor } from "./emit-tokens.mjs";
import { findDrift, renderTokensCss } from "./find-drift.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.dirname(here);
const errors = [];
const assert = (cond, msg) => { if (!cond) errors.push(msg); };
const approx = (a, b, eps) => typeof a === "number" && Math.abs(a - b) <= eps;

// --- CIEDE2000 against the Sharma, Wu and Dalal test data -------------------
{
  const pairs = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [50, 3.2592, 0.335], 1.0],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[63.0109, -31.0961, -5.8663], [62.8187, -29.7946, -4.0864], 1.263],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [x, y, want] of pairs) {
    const got = deltaE2000(x, y);
    assert(approx(got, want, 0.0001), `deltaE2000(${x} / ${y}) = ${got}, expected ${want}`);
    const back = deltaE2000(y, x);
    assert(approx(back, want, 0.0001), `deltaE2000 is not symmetric for ${x} / ${y}`);
  }
  assert(deltaE2000(rgbToLab(parseColor("#2563eb")), rgbToLab(parseColor("#2563eb"))) === 0, "deltaE2000 of a color with itself must be 0");
}

// --- WCAG contrast -----------------------------------------------------------
{
  const black = parseColor("#000");
  const white = parseColor("#fff");
  assert(approx(contrastRatio(black, white), 21, 1e-9), `black on white must be 21:1, got ${contrastRatio(black, white)}`);
  assert(approx(contrastRatio(white, white), 1, 1e-9), "white on white must be 1:1");
  const gray = contrastRatio(parseColor("#777777"), white);
  assert(approx(gray, 4.48, 0.01), `#777777 on white must be about 4.48:1, got ${gray}`);
  assert(!passesAA(gray) && passesAA(gray, true), "#777777 on white fails AA for body text and passes for large text");
  const fix = suggestPassingColor("#9ca3af", "#f3f4f6", 4.5);
  const fixRatio = fix ? contrastRatio(parseColor(fix), parseColor("#f3f4f6")) : 0;
  assert(fixRatio >= 4.5, `the suggested replacement for #9ca3af on #f3f4f6 must pass AA, got ${fix}`);
  const half = contrastRatio(parseColor("rgba(0, 0, 0, 0.5)"), white);
  assert(half > 3 && half < 5, `semi-transparent text must be composited before measuring, got ${half}`);
}

// --- Color parsers -----------------------------------------------------------
{
  const cases = [
    ["#abc", "#aabbcc"],
    ["#abcd", "#aabbccdd"],
    ["#2563EB", "#2563eb"],
    ["#2563eb80", "#2563eb80"],
    ["rgb(37, 99, 235)", "#2563eb"],
    ["rgb(37 99 235)", "#2563eb"],
    ["rgba(37, 99, 235, 0.5)", "#2563eb80"],
    ["rgb(37 99 235 / 50%)", "#2563eb80"],
    ["hsl(0, 100%, 50%)", "#ff0000"],
    ["hsl(120 100% 25%)", "#008000"],
    ["oklch(0.546 0.245 262.881)", "#155dfc"],
    ["rebeccapurple", "#663399"],
    ["White", "#ffffff"],
  ];
  for (const [input, want] of cases) {
    const got = normalizeColor(input);
    assert(got === want, `normalizeColor(${input}) = ${got}, expected ${want}`);
  }
  assert(parseColor("not-a-color") === null, "an unknown word must not parse as a color");
  assert(toHex(parseFlutterColor("Color(0xFF2563EB)")) === "#2563eb", "Flutter Color(0xFF2563EB) must parse to #2563eb");
  assert(toHex(parseFlutterColor("Color(0x802563EB)")) === "#2563eb80", "Flutter ARGB alpha must move to the end of the hex");
  assert(toHex(parseFlutterColor("Colors.white")) === "#ffffff", "Flutter Colors.white must parse");
  // Dart reads 0xRRGGBB as 0x00RRGGBB: six digits are a fully transparent color.
  assert(toHex(parseFlutterColor("Color(0x2563EB)")) === "#2563eb00", `Flutter Color(0x2563EB) must parse as alpha 0, got ${toHex(parseFlutterColor("Color(0x2563EB)"))}`);
  // Names of Object.prototype members are not colors and must not crash the parser.
  for (const word of ["constructor", "__proto__", "toString", "hasOwnProperty", "Colors.constructor", "Colors.__proto__", "Colors.toString.shade500"]) {
    let got = "threw";
    try { got = parseColor(word); } catch { got = "threw"; }
    assert(got === null, `parseColor(${word}) must be null, got ${got === "threw" ? "an exception" : JSON.stringify(got)}`);
  }
  for (const cls of ["bg-constructor", "text-__proto__", "shadow-constructor", "p-valueOf", "rounded-toString", "ease-constructor", "font-constructor"]) {
    let got = "threw";
    try { got = resolveClass(cls); } catch { got = "threw"; }
    assert(got === null, `resolveClass(${cls}) must be null, got ${got === "threw" ? "an exception" : JSON.stringify(got)}`);
  }
  assert(Object.keys(NAMED_COLORS).length === 148, `there must be 148 CSS named colors, found ${Object.keys(NAMED_COLORS).length}`);
}

// --- Tailwind ---------------------------------------------------------------
{
  const paletteEntries = Object.keys(DEFAULT_COLORS).filter((k) => /-\d+$/.test(k)).length;
  assert(PALETTE_FAMILIES.length === 22 && paletteEntries === 242, `the v3 palette must have 22 families × 11 shades, found ${PALETTE_FAMILIES.length} / ${paletteEntries}`);
  assert(Object.keys(DEFAULT_COLORS).length === 245, `the default colors must be 242 shades plus black, white and transparent, found ${Object.keys(DEFAULT_COLORS).length}`);
  const blue = resolveClass("bg-blue-600");
  assert(blue && blue.value === "#2563eb" && blue.tokenized === true && blue.category === "color", `bg-blue-600 must resolve to the #2563eb token, got ${JSON.stringify(blue)}`);
  const arbitrary = resolveClass("text-[#2e67e0]");
  assert(arbitrary && arbitrary.value === "#2e67e0" && arbitrary.tokenized === false, "an arbitrary text color must resolve and count as hard-coded");
  const pad = resolveClass("md:hover:px-4");
  assert(pad && pad.value === "16px" && pad.category === "spacing", `md:hover:px-4 must resolve to 16px spacing, got ${JSON.stringify(pad)}`);
  const gap = resolveClass("gap-x-4");
  assert(gap && gap.value === "16px", "gap-x-4 must resolve to 16px");
  const cfg = parseTailwindConfig(`module.exports = { darkMode: 'class', theme: { extend: { colors: { brand: { 600: '#1d4ed8' } }, borderRadius: { card: "12px" } } } }`);
  const colors = cfg && cfg.sections && cfg.sections.colors;
  assert(colors && JSON.stringify(colors).includes("#1d4ed8"), "the Tailwind config reader must pick up extended colors");
  assert(cfg && cfg.darkMode === "class", "the Tailwind config reader must report darkMode");
}

// --- CSS parser, units, args and JSON ------------------------------------
{
  const css = parseCss("/* note */\n:root {\n  --brand: #2563eb;\n}\n@media (min-width: 768px) {\n  .a { color: var(--brand) !important; }\n}\n");
  const brand = css.decls.find((d) => d.prop === "--brand");
  assert(brand && brand.line === 3 && brand.selector === ":root", `the CSS parser must keep the line and selector, got ${JSON.stringify(brand)}`);
  const color = css.decls.find((d) => d.prop === "color");
  assert(color && color.important && color.atrules.length === 1 && color.line === 6, `the CSS parser must track @media and !important, got ${JSON.stringify(color)}`);
  assert(toPx("1.5rem") === 24 && toPx("12px") === 12, "toPx must convert rem at 16px");
  const args = parseArgs(["root", "--rescan", "--date", "2026-12-03"], { boolean: ["rescan"], string: ["date"] });
  assert(args._[0] === "root" && args.rescan === true && args.date === "2026-12-03", `parseArgs is wrong: ${JSON.stringify(args)}`);
  assert(stableStringify({ b: 1, a: { d: 1, c: 2 } }) === '{\n  "a": {\n    "c": 2,\n    "d": 1\n  },\n  "b": 1\n}\n', "stableStringify must sort keys");
}

// --- Fixtures: every supported stack yields declared tokens ---------------
{
  const fixture = (name) => scanProject(path.join(here, "fixtures", name));
  const names = (scan) => new Set(scan.declared.map((d) => d.name));

  const wp = fixture("wp-theme");
  const wpNames = names(wp);
  assert(wp.stack.frameworks.includes("wordpress-block-theme"), `the WordPress fixture must be detected, got ${wp.stack.frameworks}`);
  assert(wpNames.has("--wp--preset--color--primary") && wpNames.has("--wp--preset--font-size--medium") && wpNames.has("--wp--preset--spacing--40"), "theme.json presets must become declared tokens");
  assert(wpNames.has("--wp--custom--radius--card"), "theme.json custom settings must become declared tokens");
  assert(wp.pairs.some((p) => p.fg === "#8a8a8a" && p.bg === "#f2f2f2"), "the WordPress fixture must report its low-contrast pair");

  const fil = fixture("filament");
  const filament = Object.fromEntries(fil.declared.filter((d) => d.source === "filament").map((d) => [d.name, d.normalized]));
  assert(fil.stack.frameworks.includes("filament"), `the Filament fixture must be detected, got ${fil.stack.frameworks}`);
  assert(filament["filament.primary"] === "#f59e0b", `Color::Amber must map to #f59e0b, got ${filament["filament.primary"]}`);
  assert(filament["filament.danger"] === "#e11d48", "Color::hex must keep its value");
  assert(filament["filament.info"] === "#0ea5e9", `Color::rgb must keep its value, got ${filament["filament.info"]}`);
  assert(filament["filament.gray"] === "#64748b", "Color::Slate must map to #64748b");

  const fl = fixture("flutter");
  const flNames = names(fl);
  assert(fl.stack.frameworks.includes("flutter"), "the Flutter fixture must be detected");
  assert(flNames.has("AppColors.brand") && flNames.has("colorScheme.primary") && flNames.has("textTheme.bodyMedium.fontSize") && flNames.has("AppSpacing.md"), "Flutter consts, ColorScheme and TextTheme must become declared tokens");
  assert(!flNames.has("theme.colorScheme"), "a ColorScheme argument must not be read as a color token");
  const darkPrimary = fl.declared.find((d) => d.name === "colorScheme.primary" && d.mode === "dark");
  assert(darkPrimary && darkPrimary.normalized === "#60a5fa", "ColorScheme.dark values must be recorded in dark mode");
  assert(fl.components.some((c) => c.kind === "button"), "a Flutter button widget must be found as a component");

  // suspicious-value: the fixture plants two six-digit Color(0x...) literals.
  const sus = fl.suspicious || [];
  assert(JSON.stringify(sus.map((s) => `${s.literal}@${s.file}:${s.line}`)) === JSON.stringify(["Color(0x2563EB)@lib/theme.dart:81", "Color(0x111827)@lib/theme.dart:86"]), `the scan must record both transparent Flutter literals with file:line, got ${JSON.stringify(sus)}`);
  assert(!fl.pairs.some((p) => /^#[0-9a-f]{6}00$/.test(p.fg) || /^#[0-9a-f]{6}00$/.test(p.bg)), `a transparent color must never be a contrast pair: ${JSON.stringify(fl.pairs)}`);
  const flDrift = findDrift(fl).drift;
  const susFindings = flDrift.findings.filter((f) => f.rule === "suspicious-value");
  assert(susFindings.length === 2 && susFindings.every((f) => f.severity === "low"), `each transparent literal must give one low suspicious-value finding, got ${susFindings.length}`);
  assert(susFindings.some((f) => f.title === "Flutter Color(0x2563EB) is fully transparent; did you mean Color(0xFF2563EB)?" && f.evidence.includes("lib/theme.dart:81")), `the suspicious-value finding must name the literal, the fix and the evidence: ${JSON.stringify(susFindings.map((f) => [f.title, f.evidence]))}`);
  assert(!flDrift.analysis.contrastPairs.some((p) => p.fg.endsWith("00") && p.fg.length === 9 || p.bg.endsWith("00") && p.bg.length === 9), "a transparent color must not reach the contrast analysis");
  const isClear = (hex) => /^#[0-9a-f]{6}00$/.test(String(hex));
  assert(!flDrift.analysis.clusters.color.some((c) => isClear(c.canonical) || c.members.some(isClear)), "a transparent color must not join a primitive cluster");
  const flTokens = findDrift(fl).tokens;
  assert(!Object.values((flTokens.color && flTokens.color.primitive) || {}).some((t) => /^#[0-9a-f]{6}00$/.test(String(t.$value))), "a transparent color must not become a primitive token");
  // A drift run on a scan.json without the suspicious list (an older scan) still works.
  const older = { ...fl };
  delete older.suspicious;
  assert(!findDrift(older).drift.findings.some((f) => f.rule === "suspicious-value"), "a scan without `suspicious` must simply give no suspicious-value finding");

  // Values and keys named after Object.prototype members scan cleanly.
  let proto = null;
  try { proto = fixture("proto-keys"); } catch (err) { errors.push(`the proto-keys fixture crashed the scan: ${err.message}`); }
  if (proto) {
    assert(proto.errors.length === 0, `the proto-keys fixture must scan without errors: ${JSON.stringify(proto.errors)}`);
    const pn = names(proto);
    assert(pn.has("--x") && pn.has("$y") && pn.has("tw.colors.constructor"), `prototype-named values and keys must be kept as ordinary tokens: ${[...pn].join(", ")}`);
    assert(proto.declared.find((d) => d.name === "--x").normalized === null, "constructor is not a color value");
    try { findDrift(proto); } catch (err) { errors.push(`find-drift crashed on the proto-keys fixture: ${err.message}`); }
  }

  // One bad file never aborts a run: the error is recorded and the rest is scanned.
  const failing = scanProject(path.join(here, "fixtures", "wp-theme"), { onFile: (f) => { if (f === "style.css") throw new Error("planted failure"); } });
  assert(failing.errors.some((e) => e.file === "style.css" && e.error === "planted failure"), `a failing file must be listed in scan.errors: ${JSON.stringify(failing.errors)}`);
  assert(names(failing).has("--wp--preset--color--primary"), "the other files must still be scanned after one file fails");
  assert(Array.isArray(wp.errors) && wp.errors.length === 0, "a clean scan has an empty errors list");
}

// --- The demo build --------------------------------------------------------
const demoDir = path.join(skillDir, "examples", "demo");
const committedOut = path.join(demoDir, "design-system-atlas");
const readOut = (dir) => {
  const out = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) out[name] = readFileSync(path.join(dir, name), "utf8");
  return out;
};
const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "dsa-selftest-"));
try {
  const work = path.join(tmpRoot, "demo");
  cpSync(demoDir, work, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(demoDir, src).split(path.sep).join("/");
      return !rel.startsWith("design-system-atlas/") || rel === "design-system-atlas/inventory.json";
    },
  });
  // Coding-agent folders (other installed skills) must not be scanned.
  mkdirSync(path.join(work, ".claude", "skills", "other"), { recursive: true });
  writeFileSync(path.join(work, ".claude", "skills", "other", "style.css"), ".agent-ui { color: #123456; margin-left: 3px; }\n");
  const outDir = path.join(work, "design-system-atlas");
  const opts = { rescan: true, date: "2026-12-03" };
  const first = buildAtlas(work, opts);
  const firstOut = readOut(outDir);
  const drift = JSON.parse(firstOut["drift.json"]);
  const html = firstOut["atlas.html"] || "";

  assert(first.summary.length === 5, `build-atlas must print a 5-line summary, got ${first.summary.length}`);
  for (const name of ["scan.json", "tokens.json", "tokens.css", "drift.json", "drift-report.md", "inventory.json", "atlas.html"]) {
    assert(name in firstOut, `the build must write ${name}`);
  }
  const scan = JSON.parse(firstOut["scan.json"]);
  assert(scan.root === "." && !firstOut["scan.json"].includes(tmpRoot), "scan.json must not contain absolute paths");
  assert(!firstOut["scan.json"].includes("#123456") && !firstOut["scan.json"].includes(".claude/"), "the walker must skip .claude/ and other agent folders");
  assert(drift.findings.every((f) => typeof f.key === "string" && f.key.startsWith(`${f.rule}|`)), "every finding must carry a stable key");
  assert(new Set(drift.findings.map((f) => f.key)).size === drift.findings.length, "finding keys must be unique in the demo");
  assert(firstOut["drift-report.md"].startsWith("<!-- Generated file"), "drift-report.md must start with the generated-file note");
  assert(drift.findings.some((f) => f.rule === "contrast" && f.data && f.data.ratio < 4.5), "the demo must produce a contrast finding below 4.5:1");
  assert(drift.findings.some((f) => f.rule === "near-duplicate" && f.data && f.data.category === "color"), "the demo must produce a near-duplicate color finding");
  assert(drift.findings.some((f) => f.rule === "missing-focus"), "the demo must produce a missing-focus finding");
  assert(drift.findings.every((f, i) => f.id === `D-${String(i + 1).padStart(2, "0")}`), "finding ids must run D-01, D-02, … in order");
  assert(firstOut["tokens.css"].includes(":root") && firstOut["tokens.css"].includes('[data-theme="dark"]') && firstOut["tokens.css"].includes("prefers-color-scheme: dark"), "tokens.css must carry the light, dark and media blocks");

  assert(html.includes('id="atlas-data"'), "atlas.html must embed the data script");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  let compiled = 0;
  for (const [, attrs, body] of scripts) {
    if (/type="application\/json"/.test(attrs)) {
      try { JSON.parse(body); } catch (err) { errors.push(`the embedded atlas data is not valid JSON: ${err.message}`); }
      continue;
    }
    try { new vm.Script(body); compiled += 1; } catch (err) { errors.push(`an inline script does not compile: ${err.message}`); }
  }
  assert(compiled >= 2, `atlas.html must inline the kit and the app scripts, found ${compiled}`);
  const external = html.match(/(src|href)="https?:|url\(https?:|@import|fetch\(/);
  assert(!external, `atlas.html must be self-contained, found ${external && external[0]}`);

  const second = buildAtlas(work, opts);
  const secondOut = readOut(outDir);
  assert(second.summary.join("\n") === first.summary.join("\n"), "a second build must print the same summary");
  for (const name of Object.keys(firstOut)) {
    assert(firstOut[name] === secondOut[name], `a second build changed ${name}; the output must be deterministic`);
  }

  // A plain build (no rescan) from the files on disk must match too.
  buildAtlas(work, { date: "2026-12-03" });
  const plainOut = readOut(outDir);
  for (const name of Object.keys(firstOut)) {
    assert(firstOut[name] === plainOut[name], `a build without --rescan changed ${name}; it must match the rescan build`);
  }

  const committed = readOut(committedOut);
  const stale = Object.keys(firstOut).filter((name) => committed[name] !== firstOut[name]);
  if (stale.length) errors.push(`example outputs are stale — rerun build-atlas with --date 2026-12-03 (differs: ${stale.join(", ")})`);

  // Markers are replaced in one pass: a name made of every marker string
  // stays literal in <title>, and the page still compiles.
  {
    const nasty = "X __ATLAS_TITLE__ /*__SCALE_UI_CSS__*/ /*__ISO_KIT_JS__*/ /*__ATLAS_APP_JS__*/ __ATLAS_DATA__";
    const data = JSON.parse(html.match(/<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/)[1]);
    const page = renderAtlas({ data, title: nasty });
    const t = page.match(/<title>([\s\S]*?)<\/title>/);
    assert(t && t[1] === nasty, `a title holding every marker must appear literally in <title>, got ${t ? JSON.stringify(t[1].slice(0, 120)) : "no title"}`);
    assert(page.length < html.length + 1000, "a marker in the title must not be expanded into an inlined asset");
    let ok = 0;
    for (const [, attrs, body] of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/type="application\/json"/.test(attrs)) { try { JSON.parse(body); } catch (err) { errors.push(`the marker-title page data is not JSON: ${err.message}`); } continue; }
      try { new vm.Script(body); ok += 1; } catch (err) { errors.push(`the marker-title page has a script that does not compile: ${err.message}`); }
    }
    assert(ok === compiled, `the marker-title page must keep its ${compiled} scripts, found ${ok}`);
  }

  // The app boots offline and survives a full walk through every section.
  const app = readFileSync(path.join(skillDir, "assets", "atlas-app.js"), "utf8");
  for (const width of [1440, 800]) {
    const { doc, win, errors: appErrors, run, storage, flushTimers } = bootAtlas(html, app, { width });
    flushTimers();
    const seen = new Set();
    let toolClicks = 0;
    let pickClicks = 0;
    for (let i = 0; i < 40; i += 1) {
      const where = win.location.hash;
      seen.add(where);
      // Click every variant and state control, then every pickable card.
      run(`tools ${where}`, () => {
        for (const b of doc.getElementById("tools").querySelectorAll("button")) { b.click(); toolClicks += 1; flushTimers(); }
      });
      run(`picks ${where}`, () => {
        for (const p of doc.getElementById("view").querySelectorAll(".pick").slice(0, 6)) { p.click(); pickClicks += 1; flushTimers(); }
      });
      run(`next ${i}`, () => doc.dispatchKey("ArrowRight"));
      flushTimers();
    }
    assert(toolClicks > 0 && pickClicks > 0, `the walk must exercise the component tools and the pick cards (tools ${toolClicks}, picks ${pickClicks})`);
    run("theme", () => doc.getElementById("theme-toggle").click());
    run("dir", () => doc.getElementById("dir-toggle").click());
    run("back", () => doc.dispatchKey("ArrowLeft"));
    run("search", () => doc.dispatchKey("k", { meta: true }));
    flushTimers();
    assert(appErrors.length === 0, `the atlas app threw at width ${width}: ${appErrors.slice(0, 3).join(" || ")}`);
    assert(seen.size >= 20, `the arrow keys must walk through the sections, visited ${seen.size}`);
    assert(storage.get("dsa:acme-shop:theme") === '"dark"' || storage.get("dsa:acme-shop:theme") === "dark", `the theme choice must be stored under dsa:acme-shop:theme, got ${storage.get("dsa:acme-shop:theme")}`);

    // Swatch chips: a pure border color is neutral; a color in a real failing
    // pair shows that pair and names its location.
    win.location.hash = "#/color/primitives";
    flushTimers();
    const cards = doc.getElementById("view").querySelectorAll(".pick");
    const chipOf = (name) => {
      const card = cards.find((c) => String(c.getAttribute("aria-label") || "").startsWith(`${name} `));
      return card ? card.querySelector(".aa-chip") : null;
    };
    const lineChip = chipOf("gray-200");
    assert(lineChip && lineChip.classList.contains("is-neutral") && lineChip.textContent === "— no text pair", `a border-only color must get the neutral chip, got ${lineChip && lineChip.className} "${lineChip && lineChip.textContent}"`);
    const failChips = cards.map((c) => c.querySelector(".aa-chip")).filter((c) => c && c.classList.contains("is-fail"));
    const promo = failChips.find((c) => c.textContent === "AA ✗ 4.45");
    assert(promo && /components\/PromoBanner\.tsx:13/.test(promo.getAttribute("aria-label") || ""), "the muted gray chip must show its worst real pair (4.45:1) with the file:line in its label");

    // Component guide: proposals in What changed, tokens in their own list,
    // and a key idea derived from the data.
    const guideFor = (id) => {
      win.location.hash = `#/components/${id}`;
      flushTimers();
      return {
        changes: doc.getElementById("changes").textContent,
        tokens: doc.getElementById("token-list").querySelectorAll("li").map((li) => li.textContent),
        tokensHidden: doc.getElementById("tokens-section").hidden,
        callout: doc.getElementById("callout-text").textContent,
        calloutHidden: doc.getElementById("callout").hidden,
      };
    };
    const btn = guideFor("button");
    assert(btn.tokens.includes("color.semantic.accent.primary") && !btn.tokensHidden, `the Button guide must list its tokens under Tokens used, got ${JSON.stringify(btn.tokens)}`);
    assert(!/~\s*color\.semantic\.accent\.primary$/m.test(btn.changes) && !btn.changes.includes("~color.semantic"), `tokens a component uses must not appear as changes: ${btn.changes}`);
    assert(btn.changes.includes("add active style"), `the Button guide must propose its missing active state: ${btn.changes}`);
    assert(btn.callout && !btn.calloutHidden, "the Button guide must show a key idea");
    const legacy = guideFor("legacy-button");
    assert(legacy.changes.includes("add focus-visible style") && /#1d4ed8 → color\./.test(legacy.changes), `the legacy button guide must propose focus-visible and a token for #1d4ed8: ${legacy.changes}`);
    const raw = guideFor("raw-submit-button");
    assert(/merge 2 copies into/.test(raw.changes) && /2 copies of the same/.test(raw.callout), `the copied button guide must propose a merge and say so in the key idea: ${raw.changes} / ${raw.callout}`);
    win.location.hash = "#/type/families";
    flushTimers();
    assert(doc.getElementById("callout").hidden === true || doc.getElementById("callout-text").textContent !== "", "the key idea callout must be hidden when it has no text");
    assert(appErrors.length === 0, `the atlas app threw during the targeted checks: ${appErrors.slice(0, 3).join(" || ")}`);
  }

  // Agent-added findings survive rebuilds, with and without a rescan.
  const withAgent = JSON.parse(readFileSync(path.join(outDir, "drift.json"), "utf8"));
  withAgent.findings.push({
    id: "D-99",
    rule: "one-off",
    severity: "high",
    title: "Checkout duplicates the button styles by hand",
    evidence: ["app/checkout/page.tsx:17"],
    before: "raw <button> with copied classes",
    after: "<Button variant=\"primary\">",
    fix: "Replace the raw button with the shared Button component.",
    source: "agent",
  });
  writeFileSync(path.join(outDir, "drift.json"), stableStringify(withAgent));
  const engineCount = drift.findings.length;
  for (const rescan of [false, true]) {
    buildAtlas(work, { rescan, date: "2026-12-03" });
    const merged = JSON.parse(readFileSync(path.join(outDir, "drift.json"), "utf8"));
    const agent = merged.findings.filter((f) => f.source === "agent");
    assert(agent.length === 1, `the agent finding must be kept exactly once (rescan=${rescan}), found ${agent.length}`);
    assert(merged.findings.length === engineCount + 1, `the merged list must hold ${engineCount + 1} findings (rescan=${rescan}), found ${merged.findings.length}`);
    assert(merged.metrics.findings === engineCount + 1, `the metrics must count the agent finding (rescan=${rescan})`);
    // Sorting is by severity, then rule order: the two high contrast findings
    // come first, so the high one-off finding lands third.
    assert(agent[0] && agent[0].id === "D-03", `a high-severity agent finding must sort after the high contrast findings (rescan=${rescan}), got ${agent[0] && agent[0].id}`);
    const rank = { high: 0, med: 1, low: 2 };
    assert(merged.findings.every((f, i, all) => i === 0 || rank[all[i - 1].severity] <= rank[f.severity]), `findings must be sorted by severity (rescan=${rescan})`);
  }

  // Dismissing a finding: it stays gone across a rescan and a plain build,
  // the metrics drop by one, and the report lists it with its reason.
  const beforeDismiss = JSON.parse(readFileSync(path.join(outDir, "drift.json"), "utf8"));
  const target = beforeDismiss.findings.find((f) => f.rule === "contrast" && f.data && f.data.fg === "#9ca3af");
  assert(target && target.key, "the demo must have the #9ca3af contrast finding to dismiss");
  if (target) {
    const reason = "Legacy checkout note is removed in the next release.";
    beforeDismiss.dismissed = [{ key: target.key, reason }];
    writeFileSync(path.join(outDir, "drift.json"), stableStringify(beforeDismiss));
    for (const rescan of [true, false]) {
      buildAtlas(work, { rescan, date: "2026-12-03" });
      const after = JSON.parse(readFileSync(path.join(outDir, "drift.json"), "utf8"));
      const report = readFileSync(path.join(outDir, "drift-report.md"), "utf8");
      const atlas = readFileSync(path.join(outDir, "atlas.html"), "utf8");
      assert(!after.findings.some((f) => f.key === target.key), `a dismissed finding must stay gone (rescan=${rescan})`);
      assert(after.metrics.findings === beforeDismiss.metrics.findings - 1, `metrics.findings must drop by one after a dismissal (rescan=${rescan}): ${beforeDismiss.metrics.findings} → ${after.metrics.findings}`);
      assert(after.metrics.contrastFails === beforeDismiss.metrics.contrastFails - 1, `contrastFails must drop by one after dismissing a contrast finding (rescan=${rescan})`);
      assert(after.dismissed.length === 1 && after.dismissed[0].key === target.key && after.dismissed[0].reason === reason, `the dismissed list must be preserved (rescan=${rescan})`);
      assert(report.includes("## Dismissed (1)") && report.includes(reason) && report.includes(target.key), `drift-report.md must list the dismissed finding with its reason (rescan=${rescan})`);
      assert(!/### D-\d+ · contrast · Text #9ca3af/.test(report), `the dismissed finding must not appear among the report's findings (rescan=${rescan})`);
      const embedded = atlas.match(/<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/);
      const atlasFindings = embedded ? JSON.parse(embedded[1]).drift.findings : [];
      assert(embedded && !atlasFindings.some((f) => f.key === target.key), `the dismissed finding must not reach the atlas or its fix list (rescan=${rescan})`);
    }
  }

  // Semantic-role correction: one edit to tokens.json is enough for a plain
  // build, a rescan keeps it, and it is dropped with a note once its
  // primitive is gone from the project.
  {
    const tokPath = path.join(outDir, "tokens.json");
    const readTok = () => JSON.parse(readFileSync(tokPath, "utf8"));
    const cssNow = () => readFileSync(path.join(outDir, "tokens.css"), "utf8");
    const atlasMuted = () => {
      const m = readFileSync(path.join(outDir, "atlas.html"), "utf8").match(/<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/);
      return m ? JSON.parse(m[1]).drift.analysis.semantic.find((s) => s.role === "muted") : null;
    };
    const driftMuted = () => JSON.parse(readFileSync(path.join(outDir, "drift.json"), "utf8")).analysis.semantic.find((s) => s.role === "muted");
    const reason = "corrected by hand: captions use gray-700";

    const tok = readTok();
    assert(tok.color.semantic.muted.$value === "{color.primitive.gray-500}" && tok.color.primitive["gray-700"], "the demo must map muted to gray-500 and have a gray-700 primitive");
    tok.color.semantic.muted.$value = "{color.primitive.gray-700}";
    tok.color.semantic.muted.$extensions["design-system-atlas"].usage.reason = reason;
    writeFileSync(tokPath, stableStringify(tok));

    const plain = buildAtlas(work, { date: "2026-12-03" });
    assert(cssNow().includes("--color-muted: var(--color-gray-700);"), "a plain build must rewrite tokens.css from the edited tokens.json");
    const a1 = atlasMuted();
    assert(a1 && a1.value === "#374151" && a1.primitive === "gray-700" && a1.reason === reason, `a plain build must show the corrected muted role in the atlas, got ${JSON.stringify(a1)}`);
    const d1 = driftMuted();
    assert(d1 && d1.value === "#374151", "drift.json analysis.semantic must be derived from tokens.json on a plain build");
    assert(plain.notes.length === 0, "a plain build must not drop any mapping");

    const rescan = buildAtlas(work, { rescan: true, date: "2026-12-03" });
    const t2 = readTok();
    assert(t2.color.semantic.muted.$value === "{color.primitive.gray-700}" && t2.color.semantic.muted.$extensions["design-system-atlas"].usage.reason === reason, "a rescan must keep the corrected muted role");
    assert(cssNow().includes("--color-muted: var(--color-gray-700);"), "tokens.css must keep the corrected role after a rescan");
    const a2 = atlasMuted();
    assert(a2 && a2.value === "#374151", "the atlas must keep the corrected role after a rescan");
    assert(rescan.notes.length === 0, `a rescan that keeps every primitive must not print notes, got ${JSON.stringify(rescan.notes)}`);

    // The only use of #374151 (gray-700) in the demo is text-gray-700 in Badge.tsx.
    const badge = path.join(work, "components", "Badge.tsx");
    writeFileSync(badge, readFileSync(badge, "utf8").replace("text-gray-700", "text-gray-900"));
    const dropped = buildAtlas(work, { rescan: true, date: "2026-12-03" });
    const t3 = readTok();
    assert(!t3.color.primitive["gray-700"], "the gray-700 primitive must be gone once nothing uses it");
    assert(t3.color.semantic.muted.$value === "{color.primitive.gray-500}", `muted must be inferred again once its primitive is gone, got ${t3.color.semantic.muted.$value}`);
    assert(dropped.notes.length === 1 && /muted/.test(dropped.notes[0]) && dropped.notes[0].includes("#374151"), `dropping the mapping must give one note that names the role and the color, got ${JSON.stringify(dropped.notes)}`);
    assert(cssNow().includes("--color-muted: var(--color-gray-500);"), "tokens.css must follow the re-inferred role");
  }
} catch (err) {
  errors.push(`the demo build crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}

// --- emit-tokens: every codify format on the example's tokens.json ----------
{
  const tokensPath = path.join(committedOut, "tokens.json");
  const tokens = JSON.parse(readFileSync(tokensPath, "utf8"));
  const name = projectNameFor(tokensPath);
  const out = {};
  for (const format of FORMATS) {
    try {
      const first = emitTokens(tokens, format, { name });
      const second = emitTokens(JSON.parse(readFileSync(tokensPath, "utf8")), format, { name });
      out[format] = first;
      assert(first === second, `emit-tokens --format ${format} must be identical across two runs`);
    } catch (err) {
      errors.push(`emit-tokens --format ${format} crashed: ${err && err.stack ? err.stack : err}`);
      out[format] = "";
    }
  }

  const css = out.css;
  assert(css.includes(":root {") && css.includes(':root[data-theme="dark"] {') && css.includes("prefers-color-scheme: dark"), "the css format must carry the light and both dark blocks");
  const darkBlock = css.split(':root[data-theme="dark"] {')[1] || "";
  assert(darkBlock.split("}")[0].includes("--color-ink: var(--color-gray-50);"), "the css format must give --color-ink a dark value");
  assert(css === readFileSync(path.join(committedOut, "tokens.css"), "utf8"), "the css format must equal the committed tokens.css byte for byte (both come from renderTokensCss)");

  try {
    const context = { module: { exports: {} } };
    new vm.Script(out.tailwind).runInNewContext(context);
    const colors = context.module.exports.theme && context.module.exports.theme.extend && context.module.exports.theme.extend.colors;
    assert(colors && Object.keys(colors).length > 0, "the tailwind preset must define colors");
    assert(colors && colors.ink === "var(--color-ink)" && colors.surface && colors.surface.paper === "var(--color-surface-paper)", `tailwind colors must point at the tokens.css variables, got ${JSON.stringify(colors && colors.ink)}`);
    const extend = context.module.exports.theme.extend;
    assert(extend.spacing && extend.spacing["4"] === "16px" && extend.borderRadius && extend.boxShadow && extend.fontFamily && extend.fontSize, "the tailwind preset must carry spacing, borderRadius, boxShadow, fontFamily and fontSize");
  } catch (err) {
    errors.push(`the tailwind preset does not parse or run: ${err.message}`);
  }

  try {
    const theme = JSON.parse(out["wp-theme-json"]);
    const palette = theme.settings && theme.settings.color && theme.settings.color.palette;
    assert(theme.version === 3, "theme.json must be version 3");
    assert(Array.isArray(palette) && palette.length > 0 && palette.every((p) => p.slug && p.name && /^#[0-9a-f]{6,8}$/.test(p.color)), "theme.json must have a palette of resolved hex colors");
    assert(theme.settings.typography.fontSizes.length > 0 && theme.settings.spacing.spacingSizes.length > 0 && theme.settings.custom.radius && theme.settings.custom.shadow, "theme.json must carry font sizes, spacing sizes, radii and shadows");
  } catch (err) {
    errors.push(`the wp-theme-json output is not valid JSON: ${err.message}`);
  }

  assert(out.filament.includes("Color::hex('#2563eb')") && out.filament.includes("->colors(["), "the filament output must map accent.primary to Color::hex");
  assert(/\/\/ 'info': tokens\.json has no color\.semantic\.info/.test(out.filament), "the filament output must say which roles keep Filament's default");

  const dart = out.flutter;
  assert(dart.includes("class AtlasTokens extends ThemeExtension<AtlasTokens>") && dart.includes("static const light = AtlasTokens(") && dart.includes("static const dark = AtlasTokens("), "the flutter output must have the ThemeExtension class and both instances");
  assert(dart.includes("AtlasTokens copyWith(") && dart.includes("AtlasTokens lerp(") && dart.includes("ColorScheme atlasColorScheme("), "the flutter output must have copyWith, lerp and the ColorScheme mapping");
  assert(dart.includes("ink: Color(0xFFF9FAFB),"), "the flutter dark instance must use the dark ink value");

  const prefixed = emitTokens(tokens, "css", { name, prefix: "ds" });
  assert(prefixed.includes("--ds-color-ink: var(--ds-color-gray-900);") && !/--color-ink:/.test(prefixed), "--prefix must namespace every css variable and reference");
  assert(emitTokens(tokens, "tailwind", { prefix: "ds" }).includes('ink: "var(--ds-color-ink)"'), "--prefix must reach the tailwind variable references");
  let threw = false;
  try { emitTokens(tokens, "sass"); } catch { threw = true; }
  assert(threw, "an unknown format must throw");

  // tokens.css must survive a round trip through tokens.json on every stack:
  // the same writer, fed the JSON read back from disk, gives the same text.
  for (const name of ["wp-theme", "filament", "flutter"]) {
    const fscan = scanProject(path.join(here, "fixtures", name));
    const result = findDrift(fscan);
    const back = renderTokensCss(JSON.parse(stableStringify(result.tokens)), { name: fscan.stack.name });
    assert(back === result.css, `tokens.css for the ${name} fixture must be identical when rendered from tokens.json read back from disk`);
    for (const format of FORMATS) {
      try { emitTokens(JSON.parse(stableStringify(result.tokens)), format, { name: fscan.stack.name }); } catch (err) { errors.push(`emit-tokens --format ${format} crashed on the ${name} fixture: ${err.message}`); }
    }
  }
}

if (errors.length) {
  console.error(`design-system-atlas selftest: ${errors.length} failure(s)`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log("design-system-atlas selftest: all checks passed");
