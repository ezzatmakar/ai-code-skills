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

// Compares by several keys in turn. Numbers compare numerically, everything
// else by code point; a missing value sorts before a present one.
export function cmpBy(...keys) {
  return (a, b) => {
    for (const key of keys) {
      const x = a[key];
      const y = b[key];
      if (x === y) continue;
      if (x === undefined || x === null) return -1;
      if (y === undefined || y === null) return 1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : cmp(x, y);
      if (c !== 0) return c;
    }
    return 0;
  };
}
