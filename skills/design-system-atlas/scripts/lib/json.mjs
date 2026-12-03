// Deterministic JSON helpers. Object keys are written in code-point order so
// that the same input always produces byte-identical files.

export function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort(cmp)) {
      if (value[key] !== undefined) out[key] = sortKeys(value[key]);
    }
    return out;
  }
  return value;
}

export function stableStringify(value, indent = 2) {
  return JSON.stringify(sortKeys(value), null, indent) + "\n";
}

// Code-point comparison; never locale-dependent.
export function cmp(a, b) {
  a = String(a);
  b = String(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

// Compares "file:line" style evidence so that line numbers sort numerically.
export function cmpEvidence(a, b) {
  const ma = String(a).match(/^(.*):(\d+)$/);
  const mb = String(b).match(/^(.*):(\d+)$/);
  if (ma && mb) {
    if (ma[1] !== mb[1]) return cmp(ma[1], mb[1]);
    return Number(ma[2]) - Number(mb[2]);
  }
  return cmp(a, b);
}
