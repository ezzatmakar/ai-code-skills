// Length parsing and formatting. One rem (and one em, when no context is
// known) is treated as 16px, which is the browser default.

export const REM = 16;

// Rounds a number to a fixed number of decimals and removes "-0".
export function round(n, decimals = 2) {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

// Parses "12px", "0.75rem", "1.5em", "0" or a bare number into pixels.
// Returns null for anything else (percentages, calc(), keywords).
export function toPx(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(-?\d*\.?\d+)(px|rem|em)?$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = (m[2] || "").toLowerCase();
  if (unit === "rem" || unit === "em") return n * REM;
  if (unit === "px") return n;
  return n === 0 ? 0 : null;
}

// Formats a pixel number as "12px" with at most two decimals.
export function formatPx(px) {
  return `${round(px, 2)}px`;
}

// Parses a duration such as "200ms", "0.3s" or "1s" into milliseconds.
export function toMs(value) {
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(-?\d*\.?\d+)(ms|s)$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2].toLowerCase() === "s" ? round(n * 1000, 2) : round(n, 2);
}

// Finds every length token inside a CSS value, ignoring the ones inside
// var(), url() and other functions except calc-free plain values.
export function lengthsIn(value) {
  const out = [];
  const re = /(^|[\s,(])(-?\d*\.?\d+(?:px|rem|em))(?=$|[\s,)/])/gi;
  let m;
  while ((m = re.exec(value))) out.push(m[2]);
  return out;
}
