// Tailwind CSS knowledge without running Tailwind.
//
// - The Tailwind v3 default theme: the color palette (every family 50-950,
//   plus black, white and transparent), spacing (n x 4px), radius, font size,
//   font weight, line height, letter spacing, shadow, duration, easing,
//   z-index and breakpoints.
// - parseTailwindConfig(): reads theme and theme.extend out of a
//   tailwind.config.* source with a small object-literal reader. The file is
//   never executed; anything that is not a literal (functions, spreads,
//   imports) is skipped.
// - parseThemeBlock(): reads a Tailwind v4 "@theme { --color-*: ... }" block.
// - resolveClass(): turns one class such as "md:hover:bg-blue-600/50",
//   "p-[13px]" or "text-brand" into { category, value, ... }.
// - RTL helpers that classify physical (ml-, pl-, left-, text-left,
//   rounded-l-, border-l-) and logical (ms-, ps-, start-, text-start,
//   rounded-s-, border-s-) utilities.

import { normalizeColor } from "./color.mjs";
import { toPx, formatPx } from "./units.mjs";

// ---------------------------------------------------------------------------
// Default theme (Tailwind v3)
// ---------------------------------------------------------------------------

const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
const PALETTE_SOURCE = {
  slate: "f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617",
  gray: "f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712",
  zinc: "fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3f3f46 27272a 18181b 09090b",
  neutral: "fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a",
  stone: "fafaf9 f5f5f4 e7e5e4 d6d3d1 a8a29e 78716c 57534e 44403c 292524 1c1917 0c0a09",
  red: "fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a",
  orange: "fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407",
  amber: "fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03",
  yellow: "fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006",
  lime: "f7fee7 ecfccb d9f99d bef264 a3e635 84cc16 65a30d 4d7c0f 3f6212 365314 1a2e05",
  green: "f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16",
  emerald: "ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22",
  teal: "f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e",
  cyan: "ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344",
  sky: "f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49",
  blue: "eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554",
  indigo: "eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b",
  violet: "f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065",
  purple: "faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764",
  fuchsia: "fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e",
  pink: "fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724",
  rose: "fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519",
};

export const PALETTE_FAMILIES = Object.keys(PALETTE_SOURCE);

// Flat map: "blue-600" -> "#2563eb", plus black, white and transparent.
export const DEFAULT_COLORS = (() => {
  const out = { black: "#000000", white: "#ffffff", transparent: "#00000000" };
  for (const [family, list] of Object.entries(PALETTE_SOURCE)) {
    list.split(" ").forEach((hex, i) => { out[`${family}-${SHADES[i]}`] = `#${hex}`; });
  }
  return out;
})();

// Reverse lookup: "#2563eb" -> "blue-600" (the first family wins for shared values).
export const DEFAULT_COLOR_NAMES = (() => {
  const out = {};
  for (const [name, hex] of Object.entries(DEFAULT_COLORS)) if (!out[hex]) out[hex] = name;
  return out;
})();

export const DEFAULT_SPACING = (() => {
  const out = { 0: "0px", px: "1px" };
  const steps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96];
  for (const n of steps) out[String(n)] = formatPx(n * 4);
  return out;
})();

export const DEFAULT_RADIUS = { none: "0px", sm: "2px", DEFAULT: "4px", md: "6px", lg: "8px", xl: "12px", "2xl": "16px", "3xl": "24px", full: "9999px" };

export const DEFAULT_FONT_SIZE = {
  xs: "12px", sm: "14px", base: "16px", lg: "18px", xl: "20px", "2xl": "24px", "3xl": "30px",
  "4xl": "36px", "5xl": "48px", "6xl": "60px", "7xl": "72px", "8xl": "96px", "9xl": "128px",
};

export const DEFAULT_FONT_WEIGHT = {
  thin: "100", extralight: "200", light: "300", normal: "400", medium: "500",
  semibold: "600", bold: "700", extrabold: "800", black: "900",
};

export const DEFAULT_FONT_FAMILY = {
  sans: 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
};

export const DEFAULT_LEADING = {
  none: "1", tight: "1.25", snug: "1.375", normal: "1.5", relaxed: "1.625", loose: "2",
  3: "12px", 4: "16px", 5: "20px", 6: "24px", 7: "28px", 8: "32px", 9: "36px", 10: "40px",
};

export const DEFAULT_TRACKING = {
  tighter: "-0.05em", tight: "-0.025em", normal: "0em", wide: "0.025em", wider: "0.05em", widest: "0.1em",
};

export const DEFAULT_SHADOW = {
  sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  DEFAULT: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  xl: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
  "2xl": "0 25px 50px -12px rgb(0 0 0 / 0.25)",
  inner: "inset 0 2px 4px 0 rgb(0 0 0 / 0.05)",
  none: "none",
};

export const DEFAULT_DURATION = { 0: "0ms", 75: "75ms", 100: "100ms", 150: "150ms", 200: "200ms", 300: "300ms", 500: "500ms", 700: "700ms", 1000: "1000ms" };

export const DEFAULT_EASE = {
  linear: "linear",
  in: "cubic-bezier(0.4, 0, 1, 1)",
  out: "cubic-bezier(0, 0, 0.2, 1)",
  "in-out": "cubic-bezier(0.4, 0, 0.2, 1)",
};

export const DEFAULT_Z = { 0: "0", 10: "10", 20: "20", 30: "30", 40: "40", 50: "50" };

export const DEFAULT_SCREENS = { sm: "640px", md: "768px", lg: "1024px", xl: "1280px", "2xl": "1536px" };

export const DEFAULT_BORDER_WIDTH = { DEFAULT: "1px", 0: "0px", 2: "2px", 4: "4px", 8: "8px" };

// ---------------------------------------------------------------------------
// tailwind.config.* reader (never executed)
// ---------------------------------------------------------------------------

// Reads a JS object literal starting at `start` (which must point at "{").
// Returns { value, end } where value maps keys to strings, numbers, arrays of
// strings or nested objects. Each entry also records the source offset of its
// key in a hidden "__pos" map so callers can report line numbers.
export function readObjectLiteral(src, start) {
  let i = start;
  const skipWs = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i += 1;
      if (src.startsWith("//", i)) { while (i < src.length && src[i] !== "\n") i += 1; continue; }
      if (src.startsWith("/*", i)) { const e = src.indexOf("*/", i + 2); i = e === -1 ? src.length : e + 2; continue; }
      break;
    }
  };
  const readString = () => {
    const q = src[i];
    let out = "";
    i += 1;
    while (i < src.length && src[i] !== q) {
      if (src[i] === "\\") { out += src[i + 1]; i += 2; continue; }
      if (q === "`" && src.startsWith("${", i)) return null;
      out += src[i];
      i += 1;
    }
    i += 1;
    return out;
  };
  // Skips any value we cannot read, up to the next "," or "}" at depth 0.
  const skipValue = () => {
    let depth = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '"' || ch === "'" || ch === "`") { readString(); continue; }
      if (ch === "{" || ch === "[" || ch === "(") depth += 1;
      else if (ch === "}" || ch === "]" || ch === ")") {
        if (depth === 0) return;
        depth -= 1;
      } else if (ch === "," && depth === 0) return;
      i += 1;
    }
  };
  const readValue = () => {
    skipWs();
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const s = readString();
      skipWs();
      if (s !== null && (src[i] === "," || src[i] === "}" || src[i] === "]")) return s;
      skipValue();
      return undefined;
    }
    if (ch === "{") return readObj();
    if (ch === "[") {
      i += 1;
      const arr = [];
      for (;;) {
        skipWs();
        if (src[i] === "]") { i += 1; break; }
        const v = readValue();
        if (v !== undefined) arr.push(v);
        skipWs();
        if (src[i] === ",") i += 1;
        else if (src[i] === "]") { i += 1; break; }
        else { skipValue(); if (src[i] === ",") i += 1; else if (src[i] === "]") { i += 1; break; } else break; }
      }
      skipWs();
      return arr;
    }
    const m = src.slice(i).match(/^-?\d*\.?\d+/);
    if (m) {
      i += m[0].length;
      skipWs();
      if (src[i] === "," || src[i] === "}" || src[i] === "]") return Number(m[0]);
    }
    skipValue();
    return undefined;
  };
  const readObj = () => {
    // No prototype: a key such as "constructor" or "__proto__" in the
    // scanned source is stored as a plain own key.
    const obj = Object.create(null);
    Object.defineProperty(obj, "__pos", { value: Object.create(null), enumerable: false });
    i += 1;
    for (;;) {
      skipWs();
      if (i >= src.length) break;
      if (src[i] === "}") { i += 1; break; }
      if (src.startsWith("...", i)) { skipValue(); if (src[i] === ",") i += 1; continue; }
      let key;
      const keyPos = i;
      if (src[i] === '"' || src[i] === "'") key = readString();
      else if (src[i] === "[") { skipValue(); if (src[i] === ",") i += 1; continue; }
      else {
        const m = src.slice(i).match(/^[A-Za-z_$0-9][\w$-]*/);
        if (!m) { i += 1; continue; }
        key = m[0];
        i += key.length;
      }
      skipWs();
      if (src[i] === "(") { skipValue(); if (src[i] === ",") i += 1; continue; } // method shorthand
      if (src[i] !== ":") { skipValue(); if (src[i] === ",") i += 1; continue; }
      i += 1;
      const v = readValue();
      if (v !== undefined && key !== null) { obj[key] = v; obj.__pos[key] = keyPos; }
      skipWs();
      if (src[i] === ",") i += 1;
    }
    return obj;
  };
  skipWs();
  if (src[i] !== "{") return { value: null, end: i };
  const value = readObj();
  return { value, end: i };
}

const lineAt = (src, offset) => {
  let n = 1;
  for (let k = 0; k < offset && k < src.length; k += 1) if (src.charCodeAt(k) === 10) n += 1;
  return n;
};

// Flattens nested color objects: { brand: { DEFAULT: x, 500: y } } ->
// { brand: x, "brand-500": y }.
function flatten(obj, prefix, src, out, posOut) {
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    const name = key === "DEFAULT" ? prefix : prefix ? `${prefix}-${key}` : key;
    const pos = obj.__pos ? obj.__pos[key] : undefined;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, name, src, out, posOut);
    else if (typeof v === "string" || typeof v === "number" || Array.isArray(v)) {
      out[name] = v;
      if (pos !== undefined) posOut[name] = lineAt(src, pos);
    }
  }
}

const SECTIONS = {
  colors: "colors", spacing: "spacing", borderRadius: "radius", fontSize: "fontSize",
  fontFamily: "fontFamily", fontWeight: "fontWeight", lineHeight: "lineHeight",
  letterSpacing: "letterSpacing", boxShadow: "shadow", screens: "screens",
  transitionDuration: "duration", transitionTimingFunction: "ease", zIndex: "zIndex",
  borderWidth: "borderWidth",
};

// Parses a tailwind.config.{js,cjs,mjs,ts} source. Returns
// { sections: { colors: { name: { value, line, extend } }, ... }, darkMode }.
export function parseTailwindConfig(src) {
  const result = { sections: {}, darkMode: null };
  for (const k of Object.values(SECTIONS)) result.sections[k] = Object.create(null);
  const dm = src.match(/darkMode\s*:\s*\[?\s*["'`](\w+)/);
  if (dm) result.darkMode = dm[1];
  const themeIdx = src.search(/\btheme\s*:\s*\{/);
  if (themeIdx === -1) return result;
  const brace = src.indexOf("{", themeIdx);
  const { value: theme } = readObjectLiteral(src, brace);
  if (!theme) return result;
  const apply = (obj, extend) => {
    for (const [key, section] of Object.entries(SECTIONS)) {
      const v = obj[key];
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      const flat = Object.create(null);
      const lines = Object.create(null);
      flatten(v, "", src, flat, lines);
      for (const [name, val] of Object.entries(flat)) {
        let value = val;
        if (Array.isArray(val)) value = section === "fontSize" ? val[0] : val.join(", ");
        result.sections[section][name] = { value: String(value), line: lines[name] || 1, extend };
      }
    }
  };
  apply(theme, false);
  if (theme.extend && typeof theme.extend === "object") apply(theme.extend, true);
  return result;
}

// Reads Tailwind v4 "@theme" custom properties from a list of declared
// custom properties ({ name, value, line }) into the same section shape.
const V4_PREFIX = [
  ["--color-", "colors"], ["--spacing-", "spacing"], ["--radius-", "radius"], ["--text-", "fontSize"],
  ["--font-weight-", "fontWeight"], ["--font-", "fontFamily"], ["--leading-", "lineHeight"],
  ["--tracking-", "letterSpacing"], ["--shadow-", "shadow"], ["--breakpoint-", "screens"],
  ["--ease-", "ease"],
];
export function themeBlockSections(decls) {
  const sections = {};
  for (const k of Object.values(SECTIONS)) sections[k] = Object.create(null);
  let spacingBase = null;
  for (const d of decls) {
    if (d.name === "--spacing") { spacingBase = toPx(d.value); continue; }
    for (const [prefix, section] of V4_PREFIX) {
      if (d.name.startsWith(prefix)) {
        const key = d.name.slice(prefix.length);
        if (section === "fontSize" && key.includes("--")) break; // --text-xl--line-height
        sections[section][key] = { value: d.value, line: d.line, extend: true, v4: true };
        break;
      }
    }
  }
  return { sections, spacingBase };
}

// ---------------------------------------------------------------------------
// Class resolution
// ---------------------------------------------------------------------------

const SCREEN_VARIANTS = new Set(["sm", "md", "lg", "xl", "2xl"]);

// Splits "md:hover:!bg-blue-600/50" into variants and the utility, honoring
// brackets so "bg-[url(a:b)]" is not split.
export function splitVariants(cls) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of cls) {
    if (ch === "[") depth += 1;
    if (ch === "]") depth -= 1;
    if (ch === ":" && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += ch;
  }
  parts.push(cur);
  let utility = parts.pop();
  let important = false;
  if (utility.startsWith("!")) { important = true; utility = utility.slice(1); }
  if (utility.endsWith("!")) { important = true; utility = utility.slice(0, -1); }
  return { variants: parts, utility, important };
}

const COLOR_PREFIXES = [
  ["bg", "background-color"], ["text", "color"], ["border-x", "border-color"], ["border-y", "border-color"],
  ["border-t", "border-top-color"], ["border-b", "border-bottom-color"], ["border-l", "border-left-color"],
  ["border-r", "border-right-color"], ["border-s", "border-inline-start-color"], ["border-e", "border-inline-end-color"],
  ["border", "border-color"], ["ring-offset", "ring-offset-color"], ["ring", "ring-color"],
  ["outline", "outline-color"], ["fill", "fill"], ["stroke", "stroke"], ["from", "gradient-from"],
  ["via", "gradient-via"], ["to", "gradient-to"], ["divide", "divide-color"], ["placeholder", "placeholder-color"],
  ["accent", "accent-color"], ["caret", "caret-color"], ["decoration", "text-decoration-color"],
  ["shadow", "shadow-color"],
];

const SPACING_PREFIXES = [
  "p", "px", "py", "pt", "pr", "pb", "pl", "ps", "pe", "m", "mx", "my", "mt", "mr", "mb", "ml", "ms", "me",
  "gap", "gap-x", "gap-y", "space-x", "space-y",
];

const RADIUS_RE = /^rounded(?:-(t|r|b|l|s|e|tl|tr|br|bl|ss|se|ee|es))?(?:-(.+))?$/;

// Builds the lookup tables for one project: defaults merged with the
// project's config (theme replaces a section, theme.extend adds to it).
export function buildTheme(configSections = null) {
  const pick = (defaults, section) => {
    const cfg = configSections ? configSections[section] || {} : {};
    const replaced = Object.values(cfg).some((e) => !e.extend);
    // Class names index these tables, so they have no prototype: bg-constructor
    // finds nothing instead of Object.prototype.constructor.
    const out = Object.create(null);
    if (!replaced) for (const [k, v] of Object.entries(defaults)) out[k] = { value: v, project: false };
    for (const [k, e] of Object.entries(cfg)) out[k] = { value: e.value, project: true, line: e.line };
    return out;
  };
  return {
    colors: pick(DEFAULT_COLORS, "colors"),
    spacing: pick(DEFAULT_SPACING, "spacing"),
    radius: pick(DEFAULT_RADIUS, "radius"),
    fontSize: pick(DEFAULT_FONT_SIZE, "fontSize"),
    fontWeight: pick(DEFAULT_FONT_WEIGHT, "fontWeight"),
    fontFamily: pick(DEFAULT_FONT_FAMILY, "fontFamily"),
    lineHeight: pick(DEFAULT_LEADING, "lineHeight"),
    letterSpacing: pick(DEFAULT_TRACKING, "letterSpacing"),
    shadow: pick(DEFAULT_SHADOW, "shadow"),
    duration: pick(DEFAULT_DURATION, "duration"),
    ease: pick(DEFAULT_EASE, "ease"),
    zIndex: pick(DEFAULT_Z, "zIndex"),
    screens: pick(DEFAULT_SCREENS, "screens"),
    borderWidth: pick(DEFAULT_BORDER_WIDTH, "borderWidth"),
  };
}

const DEFAULT_THEME = buildTheme(null);

function arbitrary(rest) {
  const m = rest.match(/^\[(.+)\]$/);
  return m ? m[1].replace(/_/g, " ") : null;
}

const looksColor = (v) => normalizeColor(v) !== null && !/^\d/.test(v.trim());

// Resolves one class. Returns null when the class carries no design value,
// otherwise { category, value, normalized-ready raw value, property,
// tokenized, token, variants, screen }.
export function resolveClass(cls, theme = DEFAULT_THEME) {
  if (!cls || cls.length > 120) return null;
  const { variants, utility } = splitVariants(cls);
  let u = utility;
  let negative = false;
  if (u.startsWith("-")) { negative = true; u = u.slice(1); }
  const base = { variants, cls };
  const fromScale = (category, property, table, key, transform) => {
    const entry = table[key];
    if (!entry) return null;
    let value = entry.value;
    if (transform) value = transform(value);
    return { ...base, category, property, value, tokenized: true, token: entry.project ? `tw.${key}` : `tw.default.${key}`, project: entry.project };
  };
  const fromArbitrary = (category, property, raw) => ({ ...base, category, property, value: raw, tokenized: false, token: null, arbitrary: true });
  const neg = (v) => (negative && /^\d/.test(v) ? `-${v}` : v);

  // colors (with an optional /opacity modifier)
  for (const [prefix, property] of COLOR_PREFIXES) {
    if (!u.startsWith(`${prefix}-`)) continue;
    let rest = u.slice(prefix.length + 1);
    let alpha = null;
    const slash = rest.match(/^(.*?)\/(\d+|\[[^\]]+\])$/);
    if (slash && !rest.startsWith("[")) { rest = slash[1]; alpha = slash[2]; }
    const arb = arbitrary(rest);
    if (arb !== null) {
      const typed = arb.replace(/^color:/, "");
      if (looksColor(typed)) return fromArbitrary("color", property, typed);
      continue;
    }
    if (prefix === "text" && theme.fontSize[rest]) break;
    const entry = theme.colors[rest];
    if (entry) {
      let value = entry.value;
      if (alpha) {
        const a = Number(alpha.replace(/[[\]%]/g, "")) / 100;
        const hex = normalizeColor(value);
        if (hex && Number.isFinite(a)) value = hex.slice(0, 7) + Math.round(Math.min(1, a) * 255).toString(16).padStart(2, "0");
      }
      return { ...base, category: "color", property, value, tokenized: true, token: entry.project ? `tw.colors.${rest}` : `tw.default.${rest}`, project: entry.project, twName: rest };
    }
    if (prefix !== "text" && prefix !== "border" && prefix !== "shadow" && prefix !== "ring" && prefix !== "outline") break;
  }

  // font size, family, weight
  if (u.startsWith("text-")) {
    const rest = u.slice(5);
    const arb = arbitrary(rest);
    if (arb !== null && toPx(arb.replace(/^length:/, "")) !== null) return fromArbitrary("fontSize", "font-size", arb.replace(/^length:/, ""));
    const r = fromScale("fontSize", "font-size", theme.fontSize, rest);
    if (r) { r.token = r.project ? `tw.fontSize.${rest}` : `tw.default.text-${rest}`; return r; }
    return null;
  }
  if (u.startsWith("font-")) {
    const rest = u.slice(5);
    const arb = arbitrary(rest);
    if (arb !== null) return /^\d+$/.test(arb) ? fromArbitrary("fontWeight", "font-weight", arb) : fromArbitrary("fontFamily", "font-family", arb);
    if (theme.fontWeight[rest]) return fromScale("fontWeight", "font-weight", theme.fontWeight, rest);
    if (theme.fontFamily[rest]) return fromScale("fontFamily", "font-family", theme.fontFamily, rest);
    return null;
  }
  if (u.startsWith("leading-")) {
    const rest = u.slice(8);
    const arb = arbitrary(rest);
    if (arb !== null) return fromArbitrary("lineHeight", "line-height", arb);
    return fromScale("lineHeight", "line-height", theme.lineHeight, rest);
  }
  if (u.startsWith("tracking-")) {
    const rest = u.slice(9);
    const arb = arbitrary(rest);
    if (arb !== null) return fromArbitrary("letterSpacing", "letter-spacing", arb);
    return fromScale("letterSpacing", "letter-spacing", theme.letterSpacing, rest, neg);
  }

  // spacing
  const sp = u.match(/^(gap-x|gap-y|space-x|space-y|gap|px|py|pt|pr|pb|pl|ps|pe|p|mx|my|mt|mr|mb|ml|ms|me|m)-(.+)$/);
  if (sp && SPACING_PREFIXES.includes(sp[1])) {
    const rest = sp[2];
    if (rest === "auto" || rest === "reverse") return null;
    const property = { p: "padding", m: "margin", gap: "gap" }[sp[1]] || sp[1];
    const arb = arbitrary(rest);
    if (arb !== null) return toPx(arb) !== null ? fromArbitrary("spacing", property, neg(arb)) : null;
    return fromScale("spacing", property, theme.spacing, rest, neg);
  }

  // radius
  const rm = u.match(RADIUS_RE);
  if (rm) {
    const key = rm[2] || "DEFAULT";
    const arb = arbitrary(key);
    if (arb !== null) return fromArbitrary("radius", "border-radius", arb);
    const r = fromScale("radius", "border-radius", theme.radius, key);
    if (r) r.token = r.project ? `tw.borderRadius.${key}` : `tw.default.rounded-${key}`;
    return r;
  }

  // shadow
  if (u === "shadow" || u.startsWith("shadow-")) {
    const key = u === "shadow" ? "DEFAULT" : u.slice(7);
    const arb = arbitrary(key);
    if (arb !== null) return looksColor(arb) ? null : fromArbitrary("shadow", "box-shadow", arb);
    const r = fromScale("shadow", "box-shadow", theme.shadow, key);
    if (r) r.token = r.project ? `tw.boxShadow.${key}` : `tw.default.shadow-${key}`;
    return r;
  }

  // border width
  const bw = u.match(/^border(?:-(x|y|t|r|b|l|s|e))?(?:-(\d+|\[.+\]))?$/);
  if (bw) {
    const key = bw[2] || "DEFAULT";
    const arb = arbitrary(key);
    if (arb !== null) return toPx(arb) !== null ? fromArbitrary("border", "border-width", arb) : null;
    return fromScale("border", "border-width", theme.borderWidth, key);
  }

  // motion
  if (u.startsWith("duration-")) {
    const rest = u.slice(9);
    const arb = arbitrary(rest);
    if (arb !== null) return fromArbitrary("duration", "transition-duration", arb);
    return fromScale("duration", "transition-duration", theme.duration, rest);
  }
  if (u.startsWith("ease-")) {
    const rest = u.slice(5);
    const arb = arbitrary(rest);
    if (arb !== null) return fromArbitrary("easing", "transition-timing-function", arb);
    return fromScale("easing", "transition-timing-function", theme.ease, rest);
  }

  // z-index
  if (u.startsWith("z-")) {
    const rest = u.slice(2);
    const arb = arbitrary(rest);
    if (arb !== null) return fromArbitrary("zIndex", "z-index", neg(arb));
    return fromScale("zIndex", "z-index", theme.zIndex, rest, neg);
  }
  return null;
}

// Returns the responsive breakpoint variants used by a class ("md", "lg").
export function screenVariants(cls, theme = DEFAULT_THEME) {
  const { variants } = splitVariants(cls);
  return variants.filter((v) => SCREEN_VARIANTS.has(v) || (theme.screens && theme.screens[v]));
}

// ---------------------------------------------------------------------------
// RTL readiness
// ---------------------------------------------------------------------------

const PHYSICAL_RE = /^-?(ml|mr|pl|pr|left|right|scroll-ml|scroll-mr|scroll-pl|scroll-pr|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br)(-|$)|^(text-left|text-right|float-left|float-right|clear-left|clear-right)$/;
const LOGICAL_RE = /^-?(ms|me|ps|pe|start|end|scroll-ms|scroll-me|scroll-ps|scroll-pe|border-s|border-e|rounded-s|rounded-e|rounded-ss|rounded-se|rounded-es|rounded-ee)(-|$)|^(text-start|text-end|float-start|float-end|clear-start|clear-end)$/;

// "physical", "logical" or null for one class.
export function rtlKind(cls) {
  const { utility } = splitVariants(cls);
  if (PHYSICAL_RE.test(utility)) return "physical";
  if (LOGICAL_RE.test(utility)) return "logical";
  return null;
}

// Suggests the logical replacement for a physical utility.
export function logicalFor(cls) {
  const { variants, utility } = splitVariants(cls);
  const map = [
    [/^(-?)ml-/, "$1ms-"], [/^(-?)mr-/, "$1me-"], [/^pl-/, "ps-"], [/^pr-/, "pe-"],
    [/^(-?)left-/, "$1start-"], [/^(-?)right-/, "$1end-"], [/^text-left$/, "text-start"], [/^text-right$/, "text-end"],
    [/^float-left$/, "float-start"], [/^float-right$/, "float-end"], [/^border-l(-|$)/, "border-s$1"],
    [/^border-r(-|$)/, "border-e$1"], [/^rounded-l(-|$)/, "rounded-s$1"], [/^rounded-r(-|$)/, "rounded-e$1"],
    [/^rounded-tl(-|$)/, "rounded-ss$1"], [/^rounded-tr(-|$)/, "rounded-se$1"], [/^rounded-bl(-|$)/, "rounded-es$1"],
    [/^rounded-br(-|$)/, "rounded-ee$1"],
  ];
  for (const [re, rep] of map) {
    if (re.test(utility)) return [...variants, utility.replace(re, rep)].join(":");
  }
  return null;
}

// Physical CSS properties and the logical property that replaces each one.
export const CSS_PHYSICAL = {
  "margin-left": "margin-inline-start", "margin-right": "margin-inline-end",
  "padding-left": "padding-inline-start", "padding-right": "padding-inline-end",
  left: "inset-inline-start", right: "inset-inline-end",
  "border-left": "border-inline-start", "border-right": "border-inline-end",
  "border-left-width": "border-inline-start-width", "border-right-width": "border-inline-end-width",
  "border-left-color": "border-inline-start-color", "border-right-color": "border-inline-end-color",
  "border-top-left-radius": "border-start-start-radius", "border-top-right-radius": "border-start-end-radius",
  "border-bottom-left-radius": "border-end-start-radius", "border-bottom-right-radius": "border-end-end-radius",
};
export const CSS_LOGICAL_RE = /^(margin|padding|inset|border)-inline(-start|-end)?(-width|-color|-style)?$|^border-(start|end)-(start|end)-radius$/;
