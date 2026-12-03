#!/usr/bin/env node
// find-drift: clusters and normalizes the scanned values, infers the semantic
// layer, and audits the project (spec section 1.3, step 4 and the
// machine-checkable half of step 6).
//
// Usage:
//   node scripts/find-drift.mjs <scan.json> [--out-dir <dir>]
//
// Writes tokens.json (W3C DTCG), tokens.css, drift.json and drift-report.md
// to --out-dir (default: the folder that holds scan.json). Findings that an
// agent added to an existing drift.json (any finding without
// source: "engine") are kept, re-sorted and renumbered.
//
// tokens.json is the source of truth for the semantic layer. When an older
// tokens.json exists in --out-dir, each of its color.semantic mappings is kept
// (it wins over the fresh inference) as long as its primitive still exists.
// The primitive is matched by value, so a renamed primitive is followed. A
// mapping whose primitive is gone is dropped with a one-line note, and the
// role is inferred again. drift.json -> analysis.semantic is always derived
// from tokens.json; it is never a second source.
//
// Severity rubric
// ---------------
//   high  A WCAG AA contrast failure on normal (body) text: ratio < 4.5:1.
//   med   A contrast failure on large text (ratio < 3:1); a near-duplicate
//         color (CIEDE2000 < 3 between a hard-coded color and another color;
//         two declared or scale-only colors are never merged); a hard-coded
//         color that duplicates a
//         declared token; an interactive component (button, input, nav,
//         tabs) with no focus style; a dark-mode gap on a semantic token; RTL
//         readiness below 50% (mostly physical properties and utilities).
//   low   Near-duplicate spacing or radius values (within 1px); a hard-coded
//         color with no matching token; hard-coded values in other
//         categories; off-scale spacing; a one-off component that hard-codes
//         its values; a dark-mode gap on a non-semantic token; RTL readiness
//         of 50% or more with some physical properties left; a missing focus
//         style when a global :focus-visible rule exists; a suspicious
//         value (a six-digit Flutter Color(0xRRGGBB), which is fully
//         transparent).
//
// Finding IDs (D-01, D-02, ...) are assigned after sorting by severity
// (high, med, low), then rule, then first evidence, then title, so the same
// input always gives the same IDs.
//
// Every finding also has a stable `key` ("rule|subject|first file:line") that
// does not depend on its D-xx number. To dismiss a false positive, add
// { "key": "...", "reason": "..." } to the top-level `dismissed` array in
// drift.json. Dismissed findings stay out of the findings, the metrics and
// the fix list across rebuilds and rescans, and are listed with their reasons
// at the end of drift-report.md. Removing an entry brings an engine finding
// back on the next --rescan (a plain build reuses drift.json, where the
// dismissed finding is already gone); an agent finding has to be re-added.
//
// Zero dependencies, no network access, Node 18 or newer.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { parseColor, toHex, rgbToLab, deltaE2000, lch, contrastRatio, suggestPassingColor } from "./lib/color.mjs";
import { toPx, toMs, formatPx, round } from "./lib/units.mjs";
import { DEFAULT_COLOR_NAMES, DEFAULT_SCREENS, logicalFor, CSS_PHYSICAL } from "./lib/tailwind.mjs";
import { stableStringify, cmp, cmpEvidence } from "./lib/json.mjs";
import { splitTop } from "./lib/css.mjs";

export const VERSION = "1.0.0";
const EXT = "design-system-atlas";
const SEVERITY_RANK = { high: 0, med: 1, low: 2 };
export const RULES = ["contrast", "near-duplicate", "hard-coded", "off-scale", "one-off", "missing-focus", "dark-gap", "rtl", "suspicious-value"];
const TYPE_RATIOS = [
  [1.067, "minor second"], [1.125, "major second"], [1.2, "minor third"], [1.25, "major third"],
  [1.333, "perfect fourth"], [1.414, "augmented fourth"], [1.5, "perfect fifth"], [1.618, "golden ratio"],
];
const EVIDENCE_CAP = 12;

const ev = (o) => `${o.file}:${o.line}`;
const uniqEv = (list) => [...new Set(list)].sort(cmpEvidence);

// ---------------------------------------------------------------------------
// Color clustering and naming
// ---------------------------------------------------------------------------

const HUE_BINS = [
  [15, "pink"], [45, "red"], [70, "orange"], [92, "amber"], [105, "yellow"], [125, "lime"],
  [165, "green"], [195, "teal"], [230, "cyan"], [262, "sky"], [295, "blue"], [312, "indigo"],
  [325, "violet"], [340, "purple"], [355, "fuchsia"], [360, "pink"],
];
function lightnessStep(L) {
  const table = [[95, 50], [88, 100], [78, 200], [68, 300], [58, 400], [48, 500], [40, 600], [32, 700], [24, 800], [15, 900]];
  for (const [min, step] of table) if (L >= min) return step;
  return 950;
}
export function colorName(hex) {
  const base = hex.slice(0, 7);
  const alpha = hex.length === 9 ? Math.round((parseInt(hex.slice(7), 16) / 255) * 100) : 100;
  const suffix = alpha < 100 ? `-a${alpha}` : "";
  if (Object.hasOwn(DEFAULT_COLOR_NAMES, base)) return DEFAULT_COLOR_NAMES[base] + suffix;
  const c = parseColor(base);
  const { L, C, h } = lch(c);
  if (C < 6) {
    if (L > 99) return `white${suffix}`;
    if (L < 1) return `black${suffix}`;
    return `gray-${lightnessStep(L)}${suffix}`;
  }
  const family = HUE_BINS.find(([max]) => h < max)[1];
  return `${family}-${lightnessStep(L)}${suffix}`;
}

function labOf(hex) {
  return rgbToLab(parseColor(hex.slice(0, 7)));
}

// Clustering: entries are visited by usage (count desc; ties: declared
// first, then on-scale, then value). Each entry joins the nearest existing
// canonical within `near`, or becomes a canonical itself, so the canonical
// of every cluster is its most-used member.
function cluster(entries, near, distance) {
  const sorted = [...entries].sort((a, b) => b.count - a.count || (b.declared ? 1 : 0) - (a.declared ? 1 : 0) || (a.sortKey ?? 0) - (b.sortKey ?? 0) || cmp(a.normalized, b.normalized));
  const clusters = [];
  for (const e of sorted) {
    let best = null;
    for (const c of clusters) {
      const d = distance(c.canonical, e);
      if (d !== null && d < near && (!best || d < best.d)) best = { c, d };
    }
    if (best) best.c.members.push({ ...e, distance: best.d });
    else clusters.push({ canonical: e, members: [e] });
  }
  return clusters;
}

// ---------------------------------------------------------------------------
// Semantic layer
// ---------------------------------------------------------------------------

const ROLES = [
  { role: "surface.paper", exact: ["background", "bg", "paper", "surface", "canvas", "page", "base", "body", "body-bg", "bg-default", "surface-default", "scaffoldbackgroundcolor", "base-100", "white"], re: /^(bg|background|surface|paper|canvas|page)(-|$)/ },
  { role: "surface.card", exact: ["card", "surface-2", "panel", "popover", "elevated", "sheet", "surface-raised", "cardcolor", "surfacecontainer", "bg-subtle", "bg-muted", "base-200"], re: /card|panel|raised|elevated|container|popover/ },
  { role: "ink", exact: ["foreground", "fg", "text", "ink", "body-text", "text-primary", "text-default", "onsurface", "onbackground", "content", "base-content"], re: /(^|-)foreground$|^text(-|$)|ink$|^on-?(surface|background)$/ },
  { role: "muted", exact: ["muted-foreground", "text-muted", "muted", "text-secondary", "subtle", "onsurfacevariant", "secondary-text", "text-subtle", "fg-muted"], re: /muted|subtle|secondary-text|text-secondary/ },
  { role: "line", exact: ["border", "line", "divider", "outline", "input", "stroke", "outlinevariant", "dividercolor", "border-default"], re: /border|line|divider|outline|stroke/ },
  { role: "accent.primary", exact: ["primary", "brand", "accent", "seed", "primarycolor"], re: /^(primary|brand|accent)(-|$)/ },
  { role: "accent.secondary", exact: ["secondary", "tertiary"], re: /^(secondary|tertiary)(-|$)/ },
  { role: "success", exact: ["success", "positive", "valid"], re: /success|positive|valid/ },
  { role: "warning", exact: ["warning", "warn", "caution", "attention"], re: /warning|warn|caution|attention/ },
  { role: "danger", exact: ["danger", "destructive", "error", "critical", "negative", "invalid"], re: /danger|destructive|error|critical|negative|invalid/ },
  { role: "info", exact: ["info", "notice", "informative"], re: /info|notice/ },
];

function bareName(name) {
  return String(name)
    .replace(/^tw\.colors\./, "")
    .replace(/^--wp--preset--color--/, "")
    .replace(/^(--|\$|@)/, "")
    .replace(/^(filament|colorScheme|theme)\./, "")
    .replace(/^[A-Z]\w*\./, "")
    .replace(/^(color|colors|clr)-/, "")
    .toLowerCase();
}

function scoreToken(roleDef, name) {
  const n = bareName(name);
  const nonText = !/foreground|^on-?|-ink$|-text$|contrast/.test(n);
  const isAccentOrStatus = /^(accent|success|warning|danger|info)/.test(roleDef.role);
  if (isAccentOrStatus && !nonText) return 0;
  if (roleDef.role === "muted" && /^muted$/.test(n)) return 6;
  if (roleDef.exact.includes(n)) return 10;
  const shade = n.match(/-(\d{2,3})$/);
  const stem = shade ? n.slice(0, -shade[0].length) : n;
  if (roleDef.exact.includes(stem)) return shade && (shade[1] === "500" || shade[1] === "600") ? 8 : 4;
  if (roleDef.re.test(n)) return 3;
  return 0;
}

// ---------------------------------------------------------------------------
// The drift engine
// ---------------------------------------------------------------------------

export function findDrift(scan, { previous = null, previousTokens = null } = {}) {
  const values = scan.values || {};
  const declared = scan.declared || [];
  const findings = [];
  const add = (f) => findings.push({ source: "engine", data: {}, ...f });

  // ---- color entries: used values plus every declared color --------------
  // A fully transparent color (alpha 00) is never a primitive and never
  // clusters with anything: it is an absence of color, not a shade.
  const transparent = (hex) => typeof hex === "string" && hex.length === 9 && hex.endsWith("00");
  const colorEntries = new Map();
  for (const v of values.color || []) {
    if (transparent(v.normalized)) continue;
    colorEntries.set(v.normalized, { normalized: v.normalized, count: v.count, tokenizedCount: v.tokenizedCount, occurrences: v.occurrences, roles: v.roles || {}, declaredAs: v.declaredAs || [], declared: (v.declaredAs || []).length > 0, token: v.token });
  }
  const declaredColors = declared.filter((d) => d.category === "color" && d.normalized);
  for (const d of declaredColors) {
    if (transparent(d.normalized)) continue;
    const e = colorEntries.get(d.normalized);
    const names = d.mode === "light" ? [d.name] : [];
    if (e) {
      e.declared = true;
      if (names.length && !e.declaredAs.includes(d.name)) e.declaredAs = [...e.declaredAs, d.name].sort(cmp);
    } else {
      colorEntries.set(d.normalized, { normalized: d.normalized, count: 0, tokenizedCount: 0, occurrences: [], roles: {}, declaredAs: names, declared: true, token: d.name });
    }
  }
  // A color is "intentional" when it is a declared token or is only ever
  // used through a token or a framework scale class. Two intentional colors
  // are never merged (gray-50 next to white is a choice, not drift); a
  // near-duplicate always involves at least one hard-coded straggler.
  const intentional = (e) => e.declared || (e.count > 0 && e.tokenizedCount === e.count);
  const colorClusters = cluster([...colorEntries.values()], 3, (a, b) => {
    const aa = a.normalized.length === 9 ? a.normalized.slice(7) : "ff";
    const ba = b.normalized.length === 9 ? b.normalized.slice(7) : "ff";
    if (aa !== ba) return null;
    if (intentional(a) && intentional(b)) return null;
    return deltaE2000(labOf(a.normalized), labOf(b.normalized));
  });

  // Primitive names, unique and deterministic.
  const usedNames = new Set();
  const primitiveOf = new Map(); // normalized -> primitive name (of its cluster)
  const primitives = [];
  for (const c of colorClusters) {
    let name = colorName(c.canonical.normalized);
    let n = 2;
    const baseName = name;
    while (usedNames.has(name)) { name = `${baseName}-${n}`; n += 1; }
    usedNames.add(name);
    const total = c.members.reduce((s, m) => s + m.count, 0);
    const tokenized = c.members.reduce((s, m) => s + m.tokenizedCount, 0);
    primitives.push({ name, value: c.canonical.normalized, count: total, tokenized, members: c.members.map((m) => ({ value: m.normalized, count: m.count, deltaE: m.distance === undefined ? 0 : round(m.distance, 2) })), declaredAs: [...new Set(c.members.flatMap((m) => m.declaredAs))].sort(cmp) });
    for (const m of c.members) primitiveOf.set(m.normalized, name);
  }
  primitives.sort((a, b) => cmp(a.name, b.name));
  const primitiveValue = new Map(primitives.map((p) => [p.name, p.value]));

  // Near-duplicate color findings.
  for (const c of colorClusters) {
    if (c.members.length < 2) continue;
    const canon = c.canonical;
    const others = c.members.slice(1);
    const tokenName = canon.declaredAs[0] || null;
    const evidence = uniqEv(others.flatMap((m) => m.occurrences.map(ev))).slice(0, EVIDENCE_CAP);
    add({
      rule: "near-duplicate",
      severity: "med",
      title: `${others.length + 1} near-identical colors should be one: ${canon.normalized}`,
      evidence: evidence.length ? evidence : uniqEv(canon.occurrences.map(ev)).slice(0, 3),
      before: c.members.map((m) => `${m.normalized} (${m.count}×)`).join(" · "),
      after: `${canon.normalized}${tokenName ? ` via ${tokenName}` : ""} (color.primitive.${primitiveOf.get(canon.normalized)})`,
      fix: `Replace ${others.map((m) => m.normalized).join(", ")} with ${tokenName ? `the ${tokenName} token (${canon.normalized})` : canon.normalized}. The difference is below ΔE2000 3, which people cannot reliably tell apart.`,
      data: {
        category: "color",
        canonical: canon.normalized,
        members: c.members.map((m) => ({ value: m.normalized, count: m.count, deltaE: m.distance === undefined ? 0 : round(m.distance, 2), declaredAs: m.declaredAs })),
      },
    });
  }

  // ---- semantic layer ------------------------------------------------------
  const lightDecl = declaredColors.filter((d) => d.mode === "light");
  const darkByName = new Map(declaredColors.filter((d) => d.mode === "dark").map((d) => [d.name, d]));
  const takenTokens = new Set();
  const semantic = [];
  for (const def of ROLES) {
    let best = null;
    for (const d of lightDecl) {
      if (takenTokens.has(d.name)) continue;
      const s = scoreToken(def, d.name);
      if (!s) continue;
      const pref = d.source === "css" || d.source === "theme.json" || d.source === "flutter" ? 1 : 0;
      const cand = { d, s: s + pref };
      if (!best || cand.s > best.s || (cand.s === best.s && (bareName(cand.d.name).length < bareName(best.d.name).length || (bareName(cand.d.name).length === bareName(best.d.name).length && cmp(cand.d.name, best.d.name) < 0)))) best = cand;
    }
    if (best) {
      const d = best.d;
      takenTokens.add(d.name);
      // Mark tokens that alias the same CSS variable as taken too.
      for (const o of lightDecl) if (o.ref === d.name || d.ref === o.name) takenTokens.add(o.name);
      const darkDecl = darkByName.get(d.name) || (d.ref ? darkByName.get(d.ref) : null);
      semantic.push({
        role: def.role,
        value: d.normalized,
        primitive: primitiveOf.get(d.normalized),
        dark: darkDecl ? { value: darkDecl.normalized, primitive: primitiveOf.get(darkDecl.normalized) } : null,
        source: "declared",
        token: d.name,
        evidence: [`${d.file}:${d.line}`],
        reason: `declared token ${d.name} matches the ${def.role} role by name`,
      });
    }
  }
  // Heuristic fallback for roles with no declared token.
  const haveRole = new Set(semantic.map((s) => s.role));
  const usedValues = new Set(semantic.map((s) => s.value));
  const colorList = [...colorEntries.values()].filter((e) => e.count > 0 && e.normalized.length === 7);
  const withLch = colorList.map((e) => ({ ...e, ...lch(parseColor(e.normalized)) }));
  const pickBy = (filter, roleKey) => withLch
    .filter((e) => !usedValues.has(e.normalized) && filter(e))
    .sort((a, b) => (b.roles[roleKey] || 0) - (a.roles[roleKey] || 0) || b.count - a.count || cmp(a.normalized, b.normalized))[0];
  const heuristics = [
    ["surface.paper", (e) => (e.roles.bg || 0) > 0 && e.L >= 90, "bg", (e) => `most-used light background color (${e.roles.bg} background uses, lightness ${Math.round(e.L)})`],
    ["surface.card", (e) => (e.roles.bg || 0) > 0 && e.L >= 85, "bg", (e) => `second light background color (${e.roles.bg} background uses, lightness ${Math.round(e.L)})`],
    ["ink", (e) => (e.roles.text || 0) > 0 && e.L < 35, "text", (e) => `most-used dark text color (${e.roles.text} text uses, lightness ${Math.round(e.L)})`],
    ["muted", (e) => (e.roles.text || 0) > 0 && e.L >= 35 && e.L <= 72 && e.C < 15, "text", (e) => `most-used grey text color (${e.roles.text} text uses, lightness ${Math.round(e.L)})`],
    ["line", (e) => (e.roles.border || 0) > 0, "border", (e) => `most-used border color (${e.roles.border} border uses)`],
    ["accent.primary", (e) => e.C >= 30, "other", (e) => `most-used saturated color (${e.count} uses, chroma ${Math.round(e.C)})`],
    ["success", (e) => e.C >= 25 && e.h >= 120 && e.h < 175, "other", (e) => `most-used green hue (${Math.round(e.h)}°)`],
    ["warning", (e) => e.C >= 25 && e.h >= 60 && e.h < 100, "other", (e) => `most-used amber/orange hue (${Math.round(e.h)}°)`],
    ["danger", (e) => e.C >= 25 && (e.h < 50 || e.h >= 350), "other", (e) => `most-used red hue (${Math.round(e.h)}°)`],
    ["info", (e) => e.C >= 25 && e.h >= 220 && e.h < 300 && (accentHue() === null || Math.abs(e.h - accentHue()) > 15), "other", (e) => `most-used blue hue (${Math.round(e.h)}°) that is not the accent hue`],
  ];
  function accentHue() {
    const a = semantic.find((s) => s.role === "accent.primary");
    return a ? lch(parseColor(a.value.slice(0, 7))).h : null;
  }
  for (const [role, filter, roleKey, reason] of heuristics) {
    if (haveRole.has(role)) continue;
    const e = pickBy(filter, roleKey);
    if (!e) continue;
    usedValues.add(e.normalized);
    semantic.push({ role, value: e.normalized, primitive: primitiveOf.get(e.normalized), dark: null, source: "heuristic", token: null, evidence: uniqEv(e.occurrences.map(ev)).slice(0, 3), reason: reason(e) });
  }
  const roleOrder = ROLES.map((r) => r.role);
  semantic.sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));

  // ---- type scale -----------------------------------------------------------
  const fontSizes = new Map();
  for (const v of values.fontSize || []) { const px = toPx(v.normalized); if (px !== null) fontSizes.set(px, (fontSizes.get(px) || 0) + v.count); }
  for (const d of declared) if (d.category === "fontSize" && d.normalized) { const px = toPx(d.normalized); if (px !== null && !fontSizes.has(px)) fontSizes.set(px, 0); }
  const sizes = [...fontSizes.keys()].filter((px) => px >= 10 && px <= 96).sort((a, b) => a - b);
  let typeScale = null;
  if (sizes.length >= 2) {
    const ratios = [];
    for (let i = 1; i < sizes.length; i += 1) ratios.push(sizes[i] / sizes[i - 1]);
    const sortedR = [...ratios].sort((a, b) => a - b);
    const mid = Math.floor(sortedR.length / 2);
    const median = sortedR.length % 2 ? sortedR[mid] : (sortedR[mid - 1] + sortedR[mid]) / 2;
    const snapped = TYPE_RATIOS.reduce((best, r) => (Math.abs(r[0] - median) < Math.abs(best[0] - median) ? r : best));
    const near16 = sizes.filter((s) => s >= 14 && s <= 18).sort((a, b) => (fontSizes.get(b) || 0) - (fontSizes.get(a) || 0) || Math.abs(a - 16) - Math.abs(b - 16))[0];
    typeScale = { sizes: sizes.map((s) => formatPx(s)), medianRatio: round(median, 3), ratio: snapped[0], name: snapped[1], base: formatPx(near16 || sizes[0]) };
  }

  // ---- spacing base, near-duplicates and off-scale ---------------------------
  const spacingList = (values.spacing || []).map((v) => ({ ...v, px: toPx(v.normalized) })).filter((v) => v.px !== null && v.px > 0);
  const totalSpacing = spacingList.reduce((s, v) => s + v.count, 0);
  const share = (n) => (totalSpacing ? spacingList.filter((v) => v.px % n === 0).reduce((s, v) => s + v.count, 0) / totalSpacing : 0);
  const share4 = share(4);
  const share8 = share(8);
  const spacingBase = share8 >= 0.75 ? 8 : 4;
  const onScale = (px) => px % 4 === 0 || (px < 16 && px % 2 === 0) || px === 1;
  const nearestOnScale = (px) => {
    let best = null;
    for (let c = 0; c <= Math.max(16, px * 2); c += 1) {
      if (!onScale(c) || c === 0) continue;
      if (best === null || Math.abs(c - px) < Math.abs(best - px) || (Math.abs(c - px) === Math.abs(best - px) && c % 4 === 0 && best % 4 !== 0)) best = c;
    }
    return best;
  };
  const dimClusters = (category, minPx) => {
    const list = (values[category] || []).map((v) => ({ ...v, px: toPx(v.normalized) })).filter((v) => v.px !== null && v.px >= minPx && v.px < 9999);
    const declaredVals = new Set(declared.filter((d) => d.category === category).map((d) => d.normalized));
    const entries = list.map((v) => ({ ...v, declared: declaredVals.has(v.normalized), sortKey: (onScale(v.px) ? 0 : 1000000) + v.px }));
    return cluster(entries, 1.0001, (a, b) => Math.abs(a.px - b.px));
  };
  const spacingClusters = dimClusters("spacing", 1);
  const radiusClusters = dimClusters("radius", 1);
  for (const [category, clusters] of [["spacing", spacingClusters], ["radius", radiusClusters]]) {
    for (const c of clusters) {
      if (c.members.length < 2) continue;
      const others = c.members.slice(1);
      add({
        rule: "near-duplicate",
        severity: "low",
        title: `${category === "spacing" ? "Spacing" : "Radius"} ${others.map((m) => m.normalized).join(", ")} is within 1px of ${c.canonical.normalized}`,
        evidence: uniqEv(others.flatMap((m) => m.occurrences.map(ev))).slice(0, EVIDENCE_CAP),
        before: c.members.map((m) => `${m.normalized} (${m.count}×)`).join(" · "),
        after: c.canonical.normalized,
        fix: `Use ${c.canonical.normalized} everywhere ${others.map((m) => m.normalized).join(" and ")} appears; a 1px difference reads as a mistake, not a step.`,
        data: { category, canonical: c.canonical.normalized, members: c.members.map((m) => ({ value: m.normalized, count: m.count, delta: m.distance === undefined ? 0 : round(m.distance, 2) })) },
      });
    }
  }
  const offScale = [];
  for (const c of spacingClusters) {
    const v = c.canonical;
    if (onScale(v.px)) continue;
    const to = nearestOnScale(v.px);
    offScale.push({ value: v.normalized, count: v.count, suggestion: formatPx(to) });
  }
  offScale.sort((a, b) => b.count - a.count || toPx(a.value) - toPx(b.value));
  for (const o of offScale.slice(0, 12)) {
    const entry = spacingList.find((v) => v.normalized === o.value);
    add({
      rule: "off-scale",
      severity: "low",
      title: `Spacing ${o.value} is off the ${spacingBase}px scale`,
      evidence: uniqEv(entry.occurrences.map(ev)).slice(0, EVIDENCE_CAP),
      before: o.value,
      after: o.suggestion,
      fix: `Snap ${o.value} to ${o.suggestion}, the nearest step of the ${spacingBase}px spacing scale.`,
      data: { category: "spacing", value: o.value, count: o.count, suggestion: o.suggestion, base: spacingBase },
    });
  }

  // ---- contrast --------------------------------------------------------------
  const pairGroups = new Map();
  for (const p of scan.pairs || []) {
    if (transparent(p.fg) || transparent(p.bg)) continue;
    const key = `${p.fg}|${p.bg}|${p.mode}|${p.large ? 1 : 0}`;
    if (!pairGroups.has(key)) pairGroups.set(key, { ...p, evidence: [] });
    pairGroups.get(key).evidence.push(`${p.file}:${p.line}`);
  }
  const contrastPairs = [];
  for (const g of pairGroups.values()) {
    const ratio = contrastRatio(g.fg, g.bg);
    if (ratio === null) continue;
    const required = g.large ? 3 : 4.5;
    const r2 = round(ratio, 2);
    contrastPairs.push({ fg: g.fg, bg: g.bg, mode: g.mode, large: !!g.large, ratio: r2, required, pass: ratio >= required, evidence: uniqEv(g.evidence), selector: g.selector });
    if (ratio >= required) continue;
    const suggestion = suggestPassingColor(g.fg, g.bg, required);
    const sRatio = suggestion ? round(contrastRatio(suggestion, g.bg), 2) : null;
    add({
      rule: "contrast",
      severity: required === 4.5 ? "high" : "med",
      title: `${g.large ? "Large text" : "Text"} ${g.fg} on ${g.bg} is ${r2.toFixed(2)}:1${g.mode === "dark" ? " in dark mode" : ""} (AA needs ${required}:1)`,
      evidence: uniqEv(g.evidence).slice(0, EVIDENCE_CAP),
      before: `color ${g.fg} on ${g.bg} — ${r2.toFixed(2)}:1`,
      after: `color ${suggestion} on ${g.bg} — ${sRatio === null ? "?" : sRatio.toFixed(2)}:1`,
      fix: `Change the text color to ${suggestion} (same hue, adjusted lightness) or darken the background, so the pair reaches ${required}:1 (WCAG 2.x SC 1.4.3).`,
      data: { fg: g.fg, bg: g.bg, ratio: r2, required, suggestion, suggestionRatio: sRatio, mode: g.mode, large: !!g.large, selector: g.selector },
    });
  }
  contrastPairs.sort((a, b) => a.ratio - b.ratio || cmp(a.fg, b.fg) || cmp(a.bg, b.bg) || cmp(a.mode, b.mode));

  // ---- suspicious values ------------------------------------------------------
  // One finding per distinct literal. scan.json files written before this
  // rule existed have no `suspicious` list, which simply means none.
  const suspiciousByLiteral = new Map();
  for (const s of Array.isArray(scan.suspicious) ? scan.suspicious : []) {
    if (!s || s.kind !== "flutter-transparent" || typeof s.literal !== "string") continue;
    if (!suspiciousByLiteral.has(s.literal)) suspiciousByLiteral.set(s.literal, { ...s, evidence: [] });
    suspiciousByLiteral.get(s.literal).evidence.push(`${s.file}:${s.line}`);
  }
  for (const s of [...suspiciousByLiteral.values()].sort((a, b) => cmp(a.literal, b.literal))) {
    add({
      rule: "suspicious-value",
      severity: "low",
      title: `Flutter ${s.literal} is fully transparent; did you mean ${s.suggestion}?`,
      evidence: uniqEv(s.evidence).slice(0, EVIDENCE_CAP),
      before: `${s.literal} (alpha 0, invisible)`,
      after: s.suggestion,
      fix: `Dart reads 0x${s.literal.slice(8, 14)} as 0x00${s.literal.slice(8, 14)}: the first byte is the alpha. Write ${s.suggestion} for an opaque color, or Colors.transparent if transparency is intended.`,
      data: { category: "color", value: s.literal, suggestion: s.suggestion, kind: s.kind },
    });
  }

  // ---- hard-coded values -------------------------------------------------------
  const nearDupMembers = new Set(colorClusters.flatMap((c) => c.members.slice(1).map((m) => m.normalized)));
  const hardColors = (values.color || [])
    .filter((v) => v.count - v.tokenizedCount > 0 && !nearDupMembers.has(v.normalized) && !transparent(v.normalized))
    .sort((a, b) => (b.count - b.tokenizedCount) - (a.count - a.tokenizedCount) || cmp(a.normalized, b.normalized))
    .slice(0, 20);
  for (const v of hardColors) {
    const n = v.count - v.tokenizedCount;
    const tokenName = (v.declaredAs || [])[0] || null;
    const evidence = uniqEv(v.occurrences.filter((o) => !o.tokenized).map(ev)).slice(0, EVIDENCE_CAP);
    const prim = primitiveOf.get(v.normalized);
    add({
      rule: "hard-coded",
      severity: tokenName ? "med" : "low",
      title: tokenName ? `${v.normalized} is hard-coded ${n}× although ${tokenName} has the same value` : `${v.normalized} is hard-coded ${n}× and has no token`,
      evidence,
      before: `${v.normalized} (${n}× literal)`,
      after: tokenName ? `${tokenName}` : `color.primitive.${prim}`,
      fix: tokenName ? `Replace the literal with ${tokenName}${tokenName.startsWith("--") ? ` (var(${tokenName}))` : ""}${v.declaredAs.length > 1 ? `, or ${v.declaredAs.slice(1, 3).join(" / ")} if that role fits the usage better` : ""}.` :`Add ${v.normalized} to the token set as color.primitive.${prim}, or map it to the closest semantic token, then reference the token instead of the literal.`,
      data: { category: "color", value: v.normalized, count: n, token: tokenName, primitive: prim },
    });
  }
  for (const category of ["fontSize", "fontWeight", "fontFamily", "lineHeight", "letterSpacing", "spacing", "radius", "shadow", "zIndex", "duration", "easing", "border"]) {
    const list = (values[category] || []).filter((v) => v.count - v.tokenizedCount > 0);
    const n = list.reduce((s, v) => s + v.count - v.tokenizedCount, 0);
    if (!n) continue;
    add({
      rule: "hard-coded",
      severity: "low",
      title: `${n} hard-coded ${category} value${n === 1 ? "" : "s"} (${list.length} distinct)`,
      evidence: uniqEv(list.flatMap((v) => v.occurrences.filter((o) => !o.tokenized).map(ev))).slice(0, EVIDENCE_CAP),
      before: list.slice(0, 6).map((v) => `${v.normalized} (${v.count - v.tokenizedCount}×)`).join(" · "),
      after: `${category} tokens from tokens.json`,
      fix: `Reference the ${category} tokens in tokens.css (or the Tailwind theme) instead of literal values.`,
      data: { category, count: n, values: list.map((v) => ({ value: v.normalized, count: v.count - v.tokenizedCount })) },
    });
  }

  // ---- components: one-offs and focus -----------------------------------------
  for (const c of scan.components || []) {
    if (c.source === "file" && c.hardCoded >= 3 && c.usages <= 1) {
      add({
        rule: "one-off",
        severity: "low",
        title: `${c.name} is a one-off with ${c.hardCoded} hard-coded values`,
        evidence: uniqEv([...c.evidence, ...(c.usageEvidence || [])]).slice(0, EVIDENCE_CAP),
        before: `${c.name}: ${c.hardCoded} literal values, used ${c.usages}×`,
        after: `${c.name} built from existing components and tokens`,
        fix: `Rebuild ${c.name} from the shared components and tokens (or promote it to a documented pattern) so it follows the theme, dark mode and RTL.`,
        data: { component: c.id, hardCoded: c.hardCoded, tokenized: c.tokenized, usages: c.usages },
      });
    }
    const interactive = ["button", "input", "nav", "tabs"].includes(c.kind);
    if (interactive && !c.hasFocus) {
      const global = scan.focus && scan.focus.global;
      add({
        rule: "missing-focus",
        severity: global ? "low" : "med",
        title: `${c.name} ${/, |\(\d+ classes\)/.test(c.name) ? "have" : "has"} no focus style`,
        evidence: uniqEv(c.evidence).slice(0, EVIDENCE_CAP),
        before: `${c.name}: ${c.states.length ? c.states.join(", ") : "no states"}`,
        after: `${c.name}: ${[...new Set([...c.states, "focus-visible"])].join(", ")}`,
        fix: c.source === "selector"
          ? `Add a ${(c.selectors && c.selectors.length ? c.selectors : [c.name.replace(/^\./, "")]).slice(0, 6).map((s) => `.${s}:focus-visible`).join(", ")} rule with a visible outline (for example 2px solid with a 2px offset).`
          : `Add focus-visible styles (for example focus-visible:ring-2 focus-visible:ring-offset-2) so keyboard users can see where they are (WCAG 2.4.7).`,
        data: { component: c.id, kind: c.kind, source: c.source, globalFocus: !!global },
      });
    }
  }

  // ---- dark-mode gaps -------------------------------------------------------------
  const hasDark = (scan.dark && (scan.dark.declared > 0 || scan.dark.classes > 0));
  if (hasDark) {
    const cssLight = declaredColors.filter((d) => d.mode === "light" && (d.source === "css" || d.source === "tailwind-v4" || d.source === "flutter") && !d.ref);
    const gaps = cssLight.filter((d) => !darkByName.has(d.name));
    if (gaps.length) {
      const semanticTokens = new Set(semantic.map((s) => s.token).filter(Boolean));
      const anySemantic = gaps.some((d) => semanticTokens.has(d.name));
      add({
        rule: "dark-gap",
        severity: anySemantic ? "med" : "low",
        title: `${gaps.length} color token${gaps.length === 1 ? " has" : "s have"} no dark value: ${gaps.map((d) => d.name).join(", ")}`,
        evidence: uniqEv(gaps.map((d) => `${d.file}:${d.line}`)).slice(0, EVIDENCE_CAP),
        before: gaps.map((d) => `${d.name}: ${d.normalized} (light only)`).join(" · "),
        after: gaps.map((d) => `${d.name}: light + dark`).join(" · "),
        fix: "Give each token a dark value in the dark theme block, checked against the dark surfaces for contrast.",
        data: { tokens: gaps.map((d) => ({ name: d.name, light: d.normalized, file: d.file, line: d.line })) },
      });
    }
  }

  // ---- RTL readiness ----------------------------------------------------------------
  const rtl = scan.rtl || { physical: 0, logical: 0, score: null, evidence: [] };
  if (rtl.physical > 0) {
    const phys = (rtl.evidence || []).filter((e) => e.kind === "physical");
    const replacements = [];
    for (const e of phys) {
      let to = logicalFor(e.value);
      if (!to) {
        const m = e.value.match(/^([\w-]+)\s*:\s*(.*)$/);
        if (m && Object.hasOwn(CSS_PHYSICAL, m[1])) to = `${CSS_PHYSICAL[m[1]]}: ${m[2]}`;
        else if (m && /^(text-align|float|clear)$/.test(m[1])) to = `${m[1]}: ${m[2].replace(/left/, "start").replace(/right/, "end")}`;
        else if (/^EdgeInsets\./.test(e.value)) to = "EdgeInsetsDirectional (start/end)";
      }
      if (to && !replacements.some((r) => r.from === e.value)) replacements.push({ from: e.value, to });
    }
    add({
      rule: "rtl",
      severity: rtl.score !== null && rtl.score < 50 ? "med" : "low",
      title: `RTL readiness ${rtl.score}%: ${rtl.physical} physical vs ${rtl.logical} logical properties`,
      evidence: uniqEv(phys.map(ev)).slice(0, EVIDENCE_CAP),
      before: replacements.slice(0, 4).map((r) => r.from).join(" · "),
      after: replacements.slice(0, 4).map((r) => r.to).join(" · "),
      fix: "Swap physical properties and utilities for logical ones (ms-/me-/ps-/pe-, text-start, margin-inline-start, EdgeInsetsDirectional) so the layout mirrors under dir=\"rtl\".",
      data: { physical: rtl.physical, logical: rtl.logical, score: rtl.score, replacements: replacements.slice(0, 20) },
    });
  }

  // ---- tokens --------------------------------------------------------------------
  // tokens.json is the source of truth for the semantic layer once it exists:
  // a mapping in an earlier tokens.json (an agent's correction, or an earlier
  // inference) wins over the fresh inference while its primitive still exists.
  const tokens = buildTokens({ scan, primitives, semantic, primitiveValue, typeScale, spacingClusters, radiusClusters, onScale, spacingBase });
  const notes = keepSemanticMappings(tokens, previousTokens);
  const css = renderTokensCss(tokens, { name: scan.stack ? scan.stack.name : null });

  const analysis = {
    semantic: semanticFromTokens(tokens),
    typeScale,
    spacing: { base: spacingBase, share4: round(share4, 3), share8: round(share8, 3), offScale },
    clusters: {
      color: colorClusters.filter((c) => c.members.length > 1).map((c) => ({ canonical: c.canonical.normalized, members: c.members.map((m) => m.normalized) })),
      spacing: spacingClusters.filter((c) => c.members.length > 1).map((c) => ({ canonical: c.canonical.normalized, members: c.members.map((m) => m.normalized) })),
      radius: radiusClusters.filter((c) => c.members.length > 1).map((c) => ({ canonical: c.canonical.normalized, members: c.members.map((m) => m.normalized) })),
    },
    contrastPairs,
  };

  const { findings: merged, dismissed } = reconcileFindings(findings, previous);
  const drift = { tool: EXT, version: VERSION, metrics: computeMetrics(scan, merged), findings: merged, dismissed, analysis };
  return { tokens, css, drift, report: renderReport(scan, drift), notes };
}

// ---------------------------------------------------------------------------
// Findings: merge, sort, number, metrics
// ---------------------------------------------------------------------------

// The canonical subject of a finding: the color pair, component, canonical
// value, literal value, selector, token names or category it is about.
function findingSubject(f) {
  const d = f.data && typeof f.data === "object" ? f.data : {};
  // One project-wide finding whose title carries a changing score.
  if (f.rule === "rtl") return "physical-properties";
  if (d.fg && d.bg) return `${d.fg} on ${d.bg}${d.mode ? ` (${d.mode})` : ""}`;
  for (const k of ["component", "canonical", "value", "selector"]) {
    if (d[k] !== undefined && d[k] !== null && d[k] !== "") return `${d.category && k !== "component" && k !== "selector" ? `${d.category} ` : ""}${d[k]}`;
  }
  for (const v of Object.values(d)) {
    if (Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object" && x.name)) return v.map((x) => x.name).sort(cmp).join(",");
  }
  if (d.category) return String(d.category);
  return String(f.title || "").toLowerCase().replace(/[^a-z0-9#.]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

// A stable key, independent of the D-xx number: rule, canonical subject and
// the first evidence location. Used for dismissals and for the fix-list ticks.
export function findingKey(f) {
  const first = Array.isArray(f.evidence) && f.evidence.length ? [...f.evidence].map(String).sort(cmpEvidence)[0] : "";
  return `${f.rule}|${findingSubject(f)}|${first}`;
}

function normalizeFinding(f) {
  const out = {
    ...f,
    rule: RULES.includes(f.rule) ? f.rule : "hard-coded",
    severity: SEVERITY_RANK[f.severity] === undefined ? "low" : f.severity,
    title: String(f.title || "Untitled finding"),
    evidence: Array.isArray(f.evidence) ? f.evidence.map(String) : [],
    before: f.before === undefined ? "" : String(f.before),
    after: f.after === undefined ? "" : String(f.after),
    fix: f.fix === undefined ? "" : String(f.fix),
    data: f.data && typeof f.data === "object" ? f.data : {},
  };
  // Engine keys are always recomputed; an agent finding may bring its own.
  out.key = f.source !== "engine" && typeof f.key === "string" && f.key ? f.key : findingKey(out);
  return out;
}

export function sortFindings(list) {
  return [...list].sort((a, b) =>
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    || cmp(a.rule, b.rule)
    || cmpEvidence(a.evidence[0] || "", b.evidence[0] || "")
    || cmp(a.title, b.title)
    || cmp(a.key || "", b.key || ""));
}

// The dismissed list from a drift.json: [{ key, reason }], one entry per key,
// sorted by key. Extra fields the agent wrote are kept.
export function readDismissed(previous) {
  const list = previous && Array.isArray(previous.dismissed) ? previous.dismissed : [];
  const byKey = new Map();
  for (const d of list) {
    if (!d || typeof d.key !== "string" || !d.key) continue;
    if (!byKey.has(d.key)) byKey.set(d.key, { ...d, reason: d.reason === undefined ? "" : String(d.reason) });
  }
  return [...byKey.values()].sort((a, b) => cmp(a.key, b.key));
}

// Keeps every finding the agent added (no source: "engine"), drops stale
// engine findings, removes dismissed findings, then sorts and renumbers
// D-01, D-02, ... Returns { findings, dismissed }; a dismissed entry that
// matches a finding gets that finding's rule and title filled in (once) so
// the report can name it.
export function reconcileFindings(engineFindings, previous) {
  const agent = previous && Array.isArray(previous.findings) ? previous.findings.filter((f) => f && f.source !== "engine") : [];
  const dismissed = readDismissed(previous);
  const dismissedKeys = new Map(dismissed.map((d) => [d.key, d]));
  const seen = new Set();
  const kept = [];
  for (const f of [...engineFindings, ...agent].map(normalizeFinding)) {
    const d = dismissedKeys.get(f.key);
    if (d) {
      if (d.rule === undefined) d.rule = f.rule;
      if (d.title === undefined) d.title = f.title;
      continue;
    }
    if (seen.has(f.key) && f.source !== "engine") continue;
    seen.add(f.key);
    kept.push(f);
  }
  const all = sortFindings(kept);
  const width = Math.max(2, String(all.length).length);
  return { findings: all.map((f, i) => ({ ...f, id: `D-${String(i + 1).padStart(width, "0")}` })), dismissed };
}

// Findings only (kept for callers that do not need the dismissed list).
export function mergeFindings(engineFindings, previous) {
  return reconcileFindings(engineFindings, previous).findings;
}

export function computeMetrics(scan, findings) {
  let total = 0;
  let tokenized = 0;
  for (const list of Object.values(scan.values || {})) for (const v of list) { total += v.count; tokenized += v.tokenizedCount ?? (v.tokenized ? v.count : 0); }
  const names = new Set((scan.declared || []).map((d) => d.name));
  const nearDupes = findings.filter((f) => f.rule === "near-duplicate").reduce((s, f) => s + (Array.isArray(f.data && f.data.members) ? Math.max(1, f.data.members.length - 1) : 1), 0);
  const bySeverity = { high: 0, med: 0, low: 0 };
  for (const f of findings) bySeverity[f.severity] += 1;
  return {
    tokens: names.size,
    hardCoded: total - tokenized,
    nearDupes,
    contrastFails: findings.filter((f) => f.rule === "contrast").length,
    coverage: total ? Math.round((100 * tokenized) / total) : 0,
    rtlScore: scan.rtl && scan.rtl.score !== undefined ? scan.rtl.score : null,
    findings: findings.length,
    bySeverity,
  };
}

// ---------------------------------------------------------------------------
// tokens.json (W3C DTCG) and tokens.css
// ---------------------------------------------------------------------------

const ext = (o) => ({ [EXT]: o });
const keySafe = (s) => String(s).replace(/[{}.$]/g, "-").replace(/\s+/g, "-").replace(/^-+|-+$/g, "") || "x";
const SIZE_NAMES_DOWN = ["sm", "xs", "2xs", "3xs"];
const SIZE_NAMES_UP = ["lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"];
const WEIGHT_KEYS = { 100: "thin", 200: "extralight", 300: "light", 400: "regular", 500: "medium", 600: "semibold", 700: "bold", 800: "extrabold", 900: "black" };

function parseShadow(text) {
  const layers = splitTop(text, /,/);
  const out = [];
  for (const layer of layers) {
    const parts = splitTop(layer, /\s/);
    const inset = parts.includes("inset");
    const lens = parts.filter((p) => toPx(p) !== null);
    const color = parts.find((p) => parseColor(p));
    if (lens.length < 2) return null;
    out.push({
      color: color ? color.toLowerCase() : "#000000",
      offsetX: formatPx(toPx(lens[0])),
      offsetY: formatPx(toPx(lens[1])),
      blur: formatPx(toPx(lens[2] || "0")),
      spread: formatPx(toPx(lens[3] || "0")),
      ...(inset ? { inset: true } : {}),
    });
  }
  return out.length === 1 ? out[0] : out;
}

const EASING_BEZIER = { ease: [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1], linear: [0, 0, 1, 1] };
function bezierOf(v) {
  if (Object.hasOwn(EASING_BEZIER, v)) return EASING_BEZIER[v];
  const m = String(v).match(/^cubic-bezier\(([^)]*)\)$/);
  if (!m) return null;
  const n = m[1].split(",").map((x) => parseFloat(x));
  return n.length === 4 && n.every(Number.isFinite) ? n : null;
}

function buildTokens({ scan, primitives, semantic, typeScale, spacingClusters, radiusClusters, onScale }) {
  const values = scan.values || {};
  const declared = scan.declared || [];
  const json = { color: { primitive: {}, semantic: {} } };

  for (const p of primitives) {
    json.color.primitive[p.name] = {
      $type: "color",
      $value: p.value,
      $extensions: ext({ usage: { count: p.count, tokenized: p.tokenized, members: p.members, declaredAs: p.declaredAs } }),
    };
  }
  for (const s of semantic) {
    if (!s.primitive) continue;
    const [group, leaf] = s.role.includes(".") ? s.role.split(".") : [null, s.role];
    const target = group ? (json.color.semantic[group] = json.color.semantic[group] || {}) : json.color.semantic;
    const extension = { usage: { source: s.source, token: s.token, reason: s.reason, evidence: s.evidence } };
    if (s.dark && s.dark.primitive) extension.modes = { dark: `{color.primitive.${s.dark.primitive}}` };
    target[leaf] = { $type: "color", $value: `{color.primitive.${s.primitive}}`, $extensions: ext(extension) };
  }

  // Typography.
  const font = { family: {}, size: {}, weight: {}, lineHeight: {} };
  const famDeclared = declared.filter((d) => d.category === "fontFamily" && d.normalized);
  const families = new Map();
  for (const v of values.fontFamily || []) families.set(v.normalized, { count: v.count, evidence: v.occurrences.slice(0, 5).map(ev) });
  for (const d of famDeclared) if (!families.has(d.normalized)) families.set(d.normalized, { count: 0, evidence: [`${d.file}:${d.line}`] });
  const famNames = new Set();
  for (const [stackText, info] of [...families].sort((a, b) => b[1].count - a[1].count || cmp(a[0], b[0]))) {
    const decl = famDeclared.find((d) => d.normalized === stackText);
    let key = decl ? keySafe(decl.name.replace(/^(--|tw\.fontFamily\.)/, "").replace(/^font-(family-)?/, "")) : keySafe(stackText.split(",")[0].replace(/"/g, "").toLowerCase());
    if (famNames.has(key)) key = `${key}-${famNames.size + 1}`;
    famNames.add(key);
    font.family[key] = { $type: "fontFamily", $value: splitTop(stackText, /,/).map((f) => f.replace(/^"|"$/g, "")), $extensions: ext({ usage: info }) };
  }
  const sizeList = typeScale ? typeScale.sizes.map((s) => toPx(s)) : [];
  if (sizeList.length) {
    const base = toPx(typeScale.base);
    const bi = sizeList.indexOf(base);
    sizeList.forEach((px, i) => {
      const key = i === bi ? "base" : i < bi ? SIZE_NAMES_DOWN[bi - i - 1] || `s${px}` : SIZE_NAMES_UP[i - bi - 1] || `s${px}`;
      const v = (values.fontSize || []).find((x) => toPx(x.normalized) === px);
      font.size[key] = { $type: "dimension", $value: formatPx(px), $extensions: ext({ usage: { count: v ? v.count : 0, evidence: v ? v.occurrences.slice(0, 5).map(ev) : [] } }) };
    });
  }
  for (const v of [...(values.fontWeight || [])].sort((a, b) => +a.normalized - +b.normalized)) {
    const key = (Object.hasOwn(WEIGHT_KEYS, v.normalized) && WEIGHT_KEYS[v.normalized]) || `w${v.normalized}`;
    font.weight[key] = { $type: "fontWeight", $value: +v.normalized, $extensions: ext({ usage: { count: v.count } }) };
  }
  for (const v of [...(values.lineHeight || [])].sort((a, b) => cmp(a.normalized, b.normalized))) {
    const key = keySafe(v.normalized.replace(".", "_")).replace(/_/g, "-");
    const isNum = /^\d*\.?\d+$/.test(v.normalized);
    font.lineHeight[key] = { $type: isNum ? "number" : "dimension", $value: isNum ? +v.normalized : v.normalized, $extensions: ext({ usage: { count: v.count } }) };
  }
  json.font = font;

  // Spacing and radius (cluster canonicals; off-scale spacing is left out).
  json.space = {};
  const spaceCanon = spacingClusters.map((c) => c.canonical).filter((v) => onScale(v.px)).sort((a, b) => a.px - b.px);
  for (const v of spaceCanon) {
    const key = keySafe(String(round(v.px / 4, 2)).replace(".", "_")).replace(/_/g, "-");
    json.space[key] = { $type: "dimension", $value: v.normalized, $extensions: ext({ usage: { count: v.count, tokenized: v.tokenizedCount } }) };
  }
  json.radius = {};
  const radiusCanon = radiusClusters.map((c) => c.canonical).sort((a, b) => a.px - b.px);
  const RADIUS_KEYS = ["xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl"];
  radiusCanon.forEach((v, i) => {
    const key = radiusCanon.length <= RADIUS_KEYS.length ? RADIUS_KEYS[i + Math.max(0, Math.min(1, 4 - radiusCanon.length))] || `r${v.px}` : `r${v.px}`;
    json.radius[key] = { $type: "dimension", $value: v.normalized, $extensions: ext({ usage: { count: v.count } }) };
  });
  const full = (values.radius || []).find((v) => toPx(v.normalized) >= 9999 || v.normalized === "50%");
  if (full) {
    json.radius.full = { $type: "dimension", $value: full.normalized === "50%" ? "9999px" : full.normalized, $extensions: ext({ usage: { count: full.count } }) };
  }

  // Shadows, motion, breakpoints and z-index.
  json.shadow = {};
  const shadows = [...(values.shadow || [])].map((v) => ({ v, parsed: parseShadow(v.normalized) })).filter((x) => x.parsed);
  const blurOf = (p) => (Array.isArray(p) ? Math.max(...p.map((l) => toPx(l.blur))) : toPx(p.blur));
  shadows.sort((a, b) => blurOf(a.parsed) - blurOf(b.parsed) || cmp(a.v.normalized, b.v.normalized));
  const SHADOW_KEYS = ["sm", "md", "lg", "xl", "2xl"];
  shadows.forEach(({ v, parsed }, i) => {
    const key = SHADOW_KEYS[i] || `s${i + 1}`;
    json.shadow[key] = { $type: "shadow", $value: parsed, $extensions: ext({ usage: { count: v.count, css: v.normalized } }) };
  });
  json.duration = {};
  for (const v of [...(values.duration || [])].sort((a, b) => toMs(a.normalized) - toMs(b.normalized))) {
    const key = String(toMs(v.normalized)).replace(".", "-");
    json.duration[key] = { $type: "duration", $value: v.normalized, $extensions: ext({ usage: { count: v.count } }) };
  }
  json.easing = {};
  let custom = 0;
  for (const v of [...(values.easing || [])].sort((a, b) => cmp(a.normalized, b.normalized))) {
    const bz = bezierOf(v.normalized);
    if (!bz) continue;
    const key = Object.hasOwn(EASING_BEZIER, v.normalized) ? v.normalized : `custom-${(custom += 1)}`;
    json.easing[key] = { $type: "cubicBezier", $value: bz, $extensions: ext({ usage: { count: v.count, css: v.normalized } }) };
  }
  json.breakpoint = {};
  const screenNames = Object.fromEntries(Object.entries(DEFAULT_SCREENS).map(([k, v]) => [v, k]));
  for (const v of [...(values.breakpoint || [])].sort((a, b) => toPx(a.normalized) - toPx(b.normalized))) {
    const key = screenNames[v.normalized] || `bp-${toPx(v.normalized)}`;
    json.breakpoint[key] = { $type: "dimension", $value: v.normalized, $extensions: ext({ usage: { count: v.count } }) };
  }
  json.zIndex = {};
  for (const v of [...(values.zIndex || [])].sort((a, b) => +a.normalized - +b.normalized)) {
    json.zIndex[v.normalized.replace("-", "n")] = { $type: "number", $value: +v.normalized, $extensions: ext({ usage: { count: v.count } }) };
  }

  return json;
}

// ---------------------------------------------------------------------------
// tokens.json -> tokens.css
// ---------------------------------------------------------------------------
//
// The one writer of tokens.css. It works from the DTCG object alone (in memory
// or read back from tokens.json), so find-drift and emit-tokens produce the
// same file. Key order is never trusted, because tokens.json is written with
// sorted keys and JSON.parse moves integer-like keys first. Every group is
// sorted explicitly: primitives by name, semantic tokens in role order, sizes
// by pixel value, and so on.

const CSS_GROUP_PREFIX = {
  "font.family": "font-family", "font.size": "font-size", "font.weight": "font-weight", "font.lineHeight": "line-height",
  space: "space", radius: "radius", shadow: "shadow", duration: "duration", easing: "easing", breakpoint: "breakpoint", zIndex: "z",
};

// The CSS custom property for a token path such as "color.semantic.surface.paper"
// (--color-surface-paper) or "space.4" (--space-4). `prefix` adds a namespace:
// with prefix "ds" the result is --ds-color-surface-paper.
export function cssVarName(tokenPath, prefix = "") {
  const parts = String(tokenPath).split(".");
  let name;
  if (parts[0] === "color") name = `color-${parts.slice(parts[1] === "primitive" || parts[1] === "semantic" ? 2 : 1).join("-")}`;
  else if (parts[0] === "font") name = `${CSS_GROUP_PREFIX[`font.${parts[1]}`] || `font-${parts[1]}`}-${parts.slice(2).join("-")}`;
  else name = `${CSS_GROUP_PREFIX[parts[0]] || parts[0]}-${parts.slice(1).join("-")}`;
  return `--${prefix ? `${prefix}-` : ""}${name}`;
}

const refPath = (v) => {
  const m = typeof v === "string" ? v.match(/^\{([^{}]+)\}$/) : null;
  return m ? m[1] : null;
};

// The token objects (with $value) directly under a group, as [key, token].
export function groupTokens(group) {
  return Object.entries(group && typeof group === "object" ? group : {}).filter(([k, t]) => !k.startsWith("$") && t && typeof t === "object" && "$value" in t);
}

// The semantic color tokens in role order, as { role, path, token }. Roles
// are one level ("ink") or two ("surface.paper"); unknown roles follow the
// known ones in name order.
export function semanticTokens(tokens) {
  const sem = tokens && tokens.color && tokens.color.semantic ? tokens.color.semantic : {};
  const out = [];
  for (const [k, v] of Object.entries(sem)) {
    if (!v || typeof v !== "object" || k.startsWith("$")) continue;
    if ("$value" in v) out.push({ role: k, path: `color.semantic.${k}`, token: v });
    else for (const [leaf, t] of groupTokens(v)) out.push({ role: `${k}.${leaf}`, path: `color.semantic.${k}.${leaf}`, token: t });
  }
  const order = ROLES.map((r) => r.role);
  const rank = (role) => (order.includes(role) ? order.indexOf(role) : order.length);
  return out.sort((a, b) => rank(a.role) - rank(b.role) || cmp(a.role, b.role));
}

export const extOf = (t) => (t && t.$extensions && t.$extensions[EXT]) || {};

// CSS text for a font family stack: names with whitespace are quoted, exactly
// as the scanner normalizes them.
export function familyCss(value) {
  return Array.isArray(value) ? value.map((f) => (/\s/.test(f) ? `"${f}"` : f)).join(", ") : String(value);
}

// CSS text for a DTCG shadow value (one layer or a list of layers).
export function shadowCss(token) {
  const css = extOf(token).usage && extOf(token).usage.css;
  if (typeof css === "string" && css) return css;
  const layers = Array.isArray(token.$value) ? token.$value : [token.$value];
  return layers.map((l) => `${l.inset ? "inset " : ""}${l.offsetX} ${l.offsetY} ${l.blur} ${l.spread} ${l.color}`).join(", ");
}

function easingCss(token) {
  const css = extOf(token).usage && extOf(token).usage.css;
  if (typeof css === "string" && css) return css;
  return Array.isArray(token.$value) ? `cubic-bezier(${token.$value.join(", ")})` : String(token.$value);
}

// A color $value as CSS: a reference becomes var(--...), a literal stays.
function colorCss(value, prefix) {
  const p = refPath(value);
  return p ? `var(${cssVarName(p, prefix)})` : String(value);
}

const pxOf = (t) => { const px = toPx(String(t.$value)); return px === null ? Infinity : px; };
const byPx = (a, b) => pxOf(a[1]) - pxOf(b[1]) || cmp(a[0], b[0]);
const byNum = (a, b) => Number(a[1].$value) - Number(b[1].$value) || cmp(a[0], b[0]);
const shadowBlur = (t) => {
  const layers = Array.isArray(t.$value) ? t.$value : [t.$value];
  return Math.max(...layers.map((l) => (l && toPx(String(l.blur))) || 0));
};

// [name, value] pairs for :root (light) and for the dark blocks.
export function tokensCssEntries(tokens, { prefix = "" } = {}) {
  const t = tokens || {};
  const light = [];
  const dark = [];
  const v = (p) => cssVarName(p, prefix);
  for (const [k, tok] of groupTokens(t.color && t.color.primitive).sort((a, b) => cmp(a[0], b[0]))) light.push([v(`color.primitive.${k}`), colorCss(tok.$value, prefix)]);
  for (const s of semanticTokens(t)) {
    light.push([v(s.path), colorCss(s.token.$value, prefix)]);
    const d = extOf(s.token).modes && extOf(s.token).modes.dark;
    if (d) dark.push([v(s.path), colorCss(d, prefix)]);
  }
  const font = t.font || {};
  const famCount = (tok) => Number((extOf(tok).usage || {}).count) || 0;
  for (const [k, tok] of groupTokens(font.family).sort((a, b) => famCount(b[1]) - famCount(a[1]) || cmp(familyCss(a[1].$value), familyCss(b[1].$value)))) light.push([v(`font.family.${k}`), familyCss(tok.$value)]);
  for (const [k, tok] of groupTokens(font.size).sort(byPx)) light.push([v(`font.size.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(font.weight).sort(byNum)) light.push([v(`font.weight.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(font.lineHeight).sort((a, b) => cmp(String(a[1].$value), String(b[1].$value)) || cmp(a[0], b[0]))) light.push([v(`font.lineHeight.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(t.space).sort(byPx)) light.push([v(`space.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(t.radius).sort((a, b) => (a[0] === "full") - (b[0] === "full") || byPx(a, b))) light.push([v(`radius.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(t.shadow).sort((a, b) => shadowBlur(a[1]) - shadowBlur(b[1]) || cmp(shadowCss(a[1]), shadowCss(b[1])))) light.push([v(`shadow.${k}`), shadowCss(tok)]);
  for (const [k, tok] of groupTokens(t.duration).sort((a, b) => (toMs(String(a[1].$value)) ?? 0) - (toMs(String(b[1].$value)) ?? 0) || cmp(a[0], b[0]))) light.push([v(`duration.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(t.easing).sort((a, b) => cmp(easingCss(a[1]), easingCss(b[1])) || cmp(a[0], b[0]))) light.push([v(`easing.${k}`), easingCss(tok)]);
  for (const [k, tok] of groupTokens(t.breakpoint).sort(byPx)) light.push([v(`breakpoint.${k}`), String(tok.$value)]);
  for (const [k, tok] of groupTokens(t.zIndex).sort(byNum)) light.push([v(`zIndex.${k}`), String(tok.$value)]);
  return { light, dark };
}

// The tokens.css text: light values on :root, dark values for
// [data-theme="dark"] and for the OS dark preference.
export function renderTokensCss(tokens, { name = null, prefix = "" } = {}) {
  const { light, dark } = tokensCssEntries(tokens, { prefix });
  const decl = (list, indent) => list.map(([k, v]) => `${indent}${k}: ${v};`).join("\n");
  return [
    `/* Generated by design-system-atlas ${VERSION} for ${name || "the project"}. */`,
    "/* Light values on :root; dark values for [data-theme=\"dark\"] and the OS dark preference. */",
    "",
    ":root {",
    decl(light, "  "),
    "}",
    "",
    ":root[data-theme=\"dark\"] {",
    decl(dark, "  "),
    "}",
    "",
    "@media (prefers-color-scheme: dark) {",
    "  :root:not([data-theme=\"light\"]) {",
    decl(dark, "    "),
    "  }",
    "}",
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The semantic layer in tokens.json
// ---------------------------------------------------------------------------
//
// tokens.json -> color.semantic is the one place a role is defined. The two
// functions below derive drift.json -> analysis.semantic from it, and carry an
// earlier tokens.json's mappings across a rescan.

const PRIMITIVE_PREFIX = "color.primitive.";

function tokenAtPath(tokens, dotted) {
  let node = tokens;
  for (const part of String(dotted).split(".")) {
    if (!node || typeof node !== "object") return null;
    node = node[part];
  }
  return node && typeof node === "object" && "$value" in node ? node : null;
}

// A reference or a literal as a lowercase hex value, or null.
function hexOf(tokens, value, depth = 0) {
  const p = refPath(value);
  if (p) {
    const t = depth < 8 ? tokenAtPath(tokens, p) : null;
    return t ? hexOf(tokens, t.$value, depth + 1) : null;
  }
  return toHex(parseColor(value));
}

// The primitive whose value is `hex`, or whose cluster merged `hex` in.
function primitiveFor(tokens, hex) {
  if (!hex) return null;
  const prims = groupTokens(tokens && tokens.color && tokens.color.primitive).sort((a, b) => cmp(a[0], b[0]));
  const exact = prims.find(([, t]) => toHex(parseColor(t.$value)) === hex);
  if (exact) return exact[0];
  const merged = prims.find(([, t]) => ((extOf(t).usage || {}).members || []).some((m) => m && m.value === hex));
  return merged ? merged[0] : null;
}

const primitiveOfRef = (tokens, value, hex) => {
  const p = refPath(value);
  return p && p.startsWith(PRIMITIVE_PREFIX) ? p.slice(PRIMITIVE_PREFIX.length) : primitiveFor(tokens, hex);
};

// drift.json -> analysis.semantic, derived from tokens.json in role order:
// [{ role, value, primitive, dark: { value, primitive } | null, source, token,
// evidence, reason }] with resolved hex values.
export function semanticFromTokens(tokens) {
  const out = [];
  for (const { role, token } of semanticTokens(tokens)) {
    const usage = extOf(token).usage || {};
    const value = hexOf(tokens, token.$value);
    if (!value) continue;
    const darkRef = extOf(token).modes && extOf(token).modes.dark;
    const darkValue = darkRef ? hexOf(tokens, darkRef) : null;
    out.push({
      role,
      value,
      primitive: primitiveOfRef(tokens, token.$value, value) || null,
      dark: darkValue ? { value: darkValue, primitive: primitiveOfRef(tokens, darkRef, darkValue) || null } : null,
      source: usage.source || "declared",
      token: usage.token === undefined ? null : usage.token,
      evidence: Array.isArray(usage.evidence) ? usage.evidence : [],
      reason: usage.reason === undefined ? "" : String(usage.reason),
    });
  }
  return out;
}

// Copies every color.semantic mapping of an earlier tokens.json into the new
// one, where it replaces the fresh inference. A primitive reference is
// followed by value (the color it pointed at), so a renamed or re-clustered
// primitive is found again. A mapping whose color is gone is dropped and the
// fresh inference stays. Returns one note per dropped mapping or dark value.
export function keepSemanticMappings(tokens, previous) {
  const notes = [];
  if (!previous || !previous.color || !previous.color.semantic) return notes;
  tokens.color = tokens.color || { primitive: {}, semantic: {} };
  tokens.color.semantic = tokens.color.semantic || {};
  const describe = (value) => {
    const hex = hexOf(previous, value);
    return `${refPath(value) || value}${hex ? ` (${hex})` : ""}`;
  };
  // The reference in the new token set, or null when its color is gone.
  const remap = (value) => {
    const p = refPath(value);
    if (!p) return toHex(parseColor(value)) ? value : null;
    if (!p.startsWith(PRIMITIVE_PREFIX)) return tokenAtPath(tokens, p) ? value : null;
    const oldHex = hexOf(previous, value);
    const name = oldHex ? primitiveFor(tokens, oldHex) : tokenAtPath(tokens, p) ? p.slice(PRIMITIVE_PREFIX.length) : null;
    return name ? `{${PRIMITIVE_PREFIX}${name}}` : null;
  };
  for (const { role, token } of semanticTokens(previous)) {
    const kept = JSON.parse(JSON.stringify(token));
    const light = remap(kept.$value);
    if (!light) {
      notes.push(`dropped the ${role} mapping from the earlier tokens.json: ${describe(kept.$value)} no longer exists, so ${role} is inferred again`);
      continue;
    }
    kept.$value = light;
    const e = kept.$extensions && kept.$extensions[EXT];
    if (e && e.modes && e.modes.dark) {
      const dark = remap(e.modes.dark);
      if (dark) e.modes.dark = dark;
      else {
        notes.push(`dropped the dark value of ${role} from the earlier tokens.json: ${describe(e.modes.dark)} no longer exists`);
        delete e.modes.dark;
        if (!Object.keys(e.modes).length) delete e.modes;
      }
    }
    const dot = role.indexOf(".");
    if (dot === -1) tokens.color.semantic[role] = kept;
    else {
      const group = role.slice(0, dot);
      const target = tokens.color.semantic[group] && !("$value" in tokens.color.semantic[group]) ? tokens.color.semantic[group] : (tokens.color.semantic[group] = {});
      target[role.slice(dot + 1)] = kept;
    }
  }
  return notes;
}

// ---------------------------------------------------------------------------
// drift-report.md
// ---------------------------------------------------------------------------

export function renderReport(scan, drift) {
  const m = drift.metrics;
  const name = scan.stack ? scan.stack.name : "project";
  const lines = [];
  lines.push("<!-- Generated file: build-atlas.mjs rewrites it from drift.json on every build. Do not edit it; edit drift.json (findings, dismissed) and rebuild. -->");
  lines.push("");
  lines.push(`# Design drift report: ${name}`);
  lines.push("");
  lines.push(`> Generated from drift.json by design-system-atlas ${VERSION}. Edits to this file are lost on the next build: change drift.json instead (add findings, or move a false positive to \`dismissed\` with a reason).`);
  lines.push("");
  lines.push(`Stack: ${scan.stack ? scan.stack.summary : "unknown"}. This is a draft: review every finding, dismiss false positives and add what the scripts cannot see.`);
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("|---|---|");
  lines.push(`| Declared tokens | ${m.tokens} |`);
  lines.push(`| Hard-coded occurrences | ${m.hardCoded} |`);
  lines.push(`| Near-duplicates | ${m.nearDupes} |`);
  lines.push(`| Contrast failures | ${m.contrastFails} |`);
  lines.push(`| Token coverage | ${m.coverage}% |`);
  lines.push(`| RTL readiness | ${m.rtlScore === null ? "n/a" : `${m.rtlScore}%`} |`);
  lines.push("");
  const a = drift.analysis || {};
  if (a.typeScale) lines.push(`Type scale: median step ${a.typeScale.medianRatio}, closest to ${a.typeScale.ratio} (${a.typeScale.name}), base ${a.typeScale.base}.`);
  if (a.spacing) lines.push(`Spacing base: ${a.spacing.base}px (${Math.round(a.spacing.share4 * 100)}% of spacing values are multiples of 4, ${Math.round(a.spacing.share8 * 100)}% of 8).`);
  lines.push("");
  const groups = [["high", "High"], ["med", "Medium"], ["low", "Low"]];
  for (const [sev, label] of groups) {
    const list = drift.findings.filter((f) => f.severity === sev);
    if (!list.length) continue;
    lines.push(`## ${label} severity (${list.length})`);
    lines.push("");
    for (const f of list) {
      lines.push(`### ${f.id} · ${f.rule} · ${f.title}`);
      lines.push("");
      if (f.evidence.length) lines.push(`- **Evidence:** ${f.evidence.map((e) => `\`${e}\``).join(", ")}`);
      if (f.before) lines.push(`- **Before:** ${f.before}`);
      if (f.after) lines.push(`- **After:** ${f.after}`);
      if (f.fix) lines.push(`- **Fix:** ${f.fix}`);
      lines.push("");
    }
  }
  if (!drift.findings.length) lines.push("No drift found.\n");
  const dismissed = Array.isArray(drift.dismissed) ? drift.dismissed : [];
  if (dismissed.length) {
    lines.push(`## Dismissed (${dismissed.length})`);
    lines.push("");
    lines.push("These findings are excluded from the findings list, the metrics and the fix list. To bring an engine finding back, remove its entry from `dismissed` in drift.json and rebuild with `--rescan` (a plain build does not re-create engine findings).");
    lines.push("");
    for (const d of dismissed) {
      const label = d.title ? `${d.rule ? `${d.rule} · ` : ""}${d.title}` : "no current finding matches this key";
      lines.push(`- \`${d.key}\` (${label}): ${d.reason || "no reason given"}`);
    }
    lines.push("");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export function writeOutputs(outDir, result) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "tokens.json"), stableStringify(result.tokens));
  writeFileSync(path.join(outDir, "tokens.css"), result.css);
  writeFileSync(path.join(outDir, "drift.json"), stableStringify(result.drift));
  writeFileSync(path.join(outDir, "drift-report.md"), result.report);
}

const HELP = `find-drift: cluster, normalize and audit a scan.json.

Usage:
  node scripts/find-drift.mjs <scan.json> [--out-dir <dir>]

Writes tokens.json, tokens.css, drift.json and drift-report.md to --out-dir
(default: the folder that contains scan.json). Agent-added findings in an
existing drift.json are kept, and so are the color.semantic mappings of an
existing tokens.json whose primitive still exists.
`;

async function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ["help"], string: ["out-dir"] });
  if (args.help || !args._[0]) {
    process.stdout.write(HELP);
    process.exit(args.help ? 0 : 1);
  }
  const scanPath = path.resolve(args._[0]);
  const scan = JSON.parse(readFileSync(scanPath, "utf8"));
  const outDir = path.resolve(args["out-dir"] || path.dirname(scanPath));
  const prevPath = path.join(outDir, "drift.json");
  const previous = existsSync(prevPath) ? JSON.parse(readFileSync(prevPath, "utf8")) : null;
  const prevTokensPath = path.join(outDir, "tokens.json");
  const previousTokens = existsSync(prevTokensPath) ? JSON.parse(readFileSync(prevTokensPath, "utf8")) : null;
  const result = findDrift(scan, { previous, previousTokens });
  writeOutputs(outDir, result);
  for (const note of result.notes) process.stderr.write(`note: ${note}\n`);
  const mm = result.drift.metrics;
  process.stdout.write(`${mm.findings} findings (high ${mm.bySeverity.high}, med ${mm.bySeverity.med}, low ${mm.bySeverity.low}); coverage ${mm.coverage}%, ${mm.nearDupes} near-dupes, ${mm.contrastFails} contrast fails\nwrote ${path.relative(process.cwd(), outDir) || "."}/{tokens.json,tokens.css,drift.json,drift-report.md}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`find-drift: ${err.message}\n`);
    process.exit(1);
  });
}
