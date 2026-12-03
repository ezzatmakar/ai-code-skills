// Color parsing and color math with no dependencies.
//
// parseColor() understands hex (3, 4, 6 and 8 digits), rgb()/rgba() in comma
// and space syntax, hsl()/hsla(), oklch(), oklab(), the 148 CSS named colors,
// Flutter Color(0xAARRGGBB), Color.fromARGB(), Color.fromRGBO() and
// Colors.<name>[shade] / Colors.<name>.shadeNNN for the Material swatches.
// Every color is normalized to lowercase "#rrggbb", or "#rrggbbaa" when the
// alpha is below 1.
//
// The math covers sRGB <-> CIE Lab (D65), the full CIEDE2000 color difference
// (Sharma, Wu and Dalal, 2005), the WCAG 2.x contrast ratio with the
// foreground's alpha composited over the background, and a helper that finds
// the closest passing foreground by moving its Lab lightness.

// ---------------------------------------------------------------------------
// Named colors (CSS Color Module Level 4, 148 names)
// ---------------------------------------------------------------------------

const NAMED_SOURCE = `aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff
beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2
brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50
cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b
darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b
darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000
darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f
darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969
dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22
fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080
green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c
indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00
lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2
lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a
lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899
lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff
maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db
mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc
mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5
navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500
orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee
palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd
powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1
saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d
silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa
springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347
turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00
yellowgreen 9acd32`;

export const NAMED_COLORS = (() => {
  const parts = NAMED_SOURCE.split(/\s+/).filter(Boolean);
  const out = {};
  for (let i = 0; i < parts.length; i += 2) out[parts[i]] = `#${parts[i + 1]}`;
  return out;
})();

// ---------------------------------------------------------------------------
// Flutter Material swatches. The 500 shade (the value of Colors.<name>) is
// listed for every primary swatch; full shade tables are listed for the most
// common ones. An unknown shade resolves to null.
// ---------------------------------------------------------------------------

export const FLUTTER_SWATCHES = {
  red: { 50: "ffebee", 100: "ffcdd2", 200: "ef9a9a", 300: "e57373", 400: "ef5350", 500: "f44336", 600: "e53935", 700: "d32f2f", 800: "c62828", 900: "b71c1c" },
  pink: { 500: "e91e63" },
  purple: { 500: "9c27b0" },
  deepPurple: { 500: "673ab7" },
  indigo: { 500: "3f51b5" },
  blue: { 50: "e3f2fd", 100: "bbdefb", 200: "90caf9", 300: "64b5f6", 400: "42a5f5", 500: "2196f3", 600: "1e88e5", 700: "1976d2", 800: "1565c0", 900: "0d47a1" },
  lightBlue: { 500: "03a9f4" },
  cyan: { 500: "00bcd4" },
  teal: { 500: "009688" },
  green: { 50: "e8f5e9", 100: "c8e6c9", 200: "a5d6a7", 300: "81c784", 400: "66bb6a", 500: "4caf50", 600: "43a047", 700: "388e3c", 800: "2e7d32", 900: "1b5e20" },
  lightGreen: { 500: "8bc34a" },
  lime: { 500: "cddc39" },
  yellow: { 500: "ffeb3b" },
  amber: { 500: "ffc107" },
  orange: { 500: "ff9800" },
  deepOrange: { 500: "ff5722" },
  brown: { 500: "795548" },
  grey: { 50: "fafafa", 100: "f5f5f5", 200: "eeeeee", 300: "e0e0e0", 400: "bdbdbd", 500: "9e9e9e", 600: "757575", 700: "616161", 800: "424242", 900: "212121" },
  blueGrey: { 500: "607d8b" },
};

const FLUTTER_FIXED = {
  black: "#000000", white: "#ffffff", transparent: "#00000000",
  black87: "#000000dd", black54: "#0000008a", black45: "#00000073", black38: "#00000061",
  black26: "#00000042", black12: "#0000001f",
  white70: "#ffffffb3", white60: "#ffffff99", white54: "#ffffff8a", white38: "#ffffff62",
  white30: "#ffffff4d", white24: "#ffffff3d", white12: "#ffffff1f", white10: "#ffffff1a",
};

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function hexToRgba(hex) {
  let h = hex.replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(h)) return null;
  if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
  if (h.length !== 6 && h.length !== 8) return null;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, a };
}

function parseAlpha(tok) {
  if (tok === undefined || tok === null || tok === "") return 1;
  const t = String(tok).trim();
  if (t.endsWith("%")) return clamp(parseFloat(t) / 100, 0, 1);
  const n = parseFloat(t);
  return Number.isFinite(n) ? clamp(n, 0, 1) : 1;
}

// Splits the inside of a color function into its channels and its alpha,
// accepting both "a, b, c, d" and "a b c / d".
function splitArgs(inner) {
  const s = inner.trim();
  let alpha;
  let body = s;
  const slash = s.indexOf("/");
  if (slash !== -1) {
    alpha = s.slice(slash + 1).trim();
    body = s.slice(0, slash).trim();
  }
  const parts = body.includes(",") ? body.split(",").map((p) => p.trim()) : body.split(/\s+/);
  if (alpha === undefined && parts.length === 4) alpha = parts.pop();
  return { parts: parts.filter((p) => p !== ""), alpha };
}

function parseHue(tok) {
  const m = String(tok).trim().match(/^(-?\d*\.?\d+)(deg|rad|grad|turn)?$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = (m[2] || "deg").toLowerCase();
  const deg = unit === "rad" ? (n * 180) / Math.PI : unit === "grad" ? n * 0.9 : unit === "turn" ? n * 360 : n;
  return ((deg % 360) + 360) % 360;
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

function oklabToRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return { r: linToSrgb(lr) * 255, g: linToSrgb(lg) * 255, b: linToSrgb(lb) * 255 };
}

function parsePercentOrNumber(tok, scaleForPercent) {
  const t = String(tok).trim();
  if (t.endsWith("%")) return (parseFloat(t) / 100) * scaleForPercent;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
}

function finish(rgb, a) {
  const vals = [rgb.r, rgb.g, rgb.b];
  if (vals.some((v) => !Number.isFinite(v)) || !Number.isFinite(a)) return null;
  return {
    r: clamp(Math.round(rgb.r), 0, 255),
    g: clamp(Math.round(rgb.g), 0, 255),
    b: clamp(Math.round(rgb.b), 0, 255),
    a: clamp(a, 0, 1),
  };
}

// Parses a CSS color, a Flutter color expression or a named color.
// Returns { r, g, b, a } with 0-255 channels and 0-1 alpha, or null.
export function parseColor(input) {
  if (input === null || input === undefined) return null;
  const s = String(input).trim();
  if (!s) return null;
  const lower = s.toLowerCase();

  if (lower.startsWith("#")) {
    const rgba = hexToRgba(lower);
    return rgba ? finish(rgba, rgba.a) : null;
  }
  if (lower === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (Object.hasOwn(NAMED_COLORS, lower)) return hexToRgba(NAMED_COLORS[lower]);

  let m = lower.match(/^rgba?\((.*)\)$/s);
  if (m) {
    const { parts, alpha } = splitArgs(m[1]);
    if (parts.length !== 3) return null;
    const [r, g, b] = parts.map((p) => parsePercentOrNumber(p, 255));
    return finish({ r, g, b }, parseAlpha(alpha));
  }
  m = lower.match(/^hsla?\((.*)\)$/s);
  if (m) {
    const { parts, alpha } = splitArgs(m[1]);
    if (parts.length !== 3) return null;
    const h = parseHue(parts[0]);
    const sat = parseFloat(parts[1]) / 100;
    const lig = parseFloat(parts[2]) / 100;
    if (h === null || !Number.isFinite(sat) || !Number.isFinite(lig)) return null;
    return finish(hslToRgb(h, clamp(sat, 0, 1), clamp(lig, 0, 1)), parseAlpha(alpha));
  }
  m = lower.match(/^oklch\((.*)\)$/s);
  if (m) {
    const { parts, alpha } = splitArgs(m[1]);
    if (parts.length !== 3) return null;
    const L = parsePercentOrNumber(parts[0], 1);
    const C = parsePercentOrNumber(parts[1], 0.4);
    const H = parseHue(parts[2]) ?? 0;
    const rad = (H * Math.PI) / 180;
    return finish(oklabToRgb(L, C * Math.cos(rad), C * Math.sin(rad)), parseAlpha(alpha));
  }
  m = lower.match(/^oklab\((.*)\)$/s);
  if (m) {
    const { parts, alpha } = splitArgs(m[1]);
    if (parts.length !== 3) return null;
    const L = parsePercentOrNumber(parts[0], 1);
    const A = parsePercentOrNumber(parts[1], 0.4);
    const B = parsePercentOrNumber(parts[2], 0.4);
    return finish(oklabToRgb(L, A, B), parseAlpha(alpha));
  }
  return parseFlutterColor(s);
}

// Parses Flutter color expressions:
// Color(0xFF2563EB), Color.fromARGB(255, 37, 99, 235),
// Color.fromRGBO(37, 99, 235, 1.0), Colors.blue, Colors.blue[700],
// Colors.blue.shade700, Colors.black54.
export function parseFlutterColor(input) {
  const s = String(input).replace(/^const\s+/, "").replace(/\s+/g, "");
  let m = s.match(/^Color\(0x([0-9a-fA-F]{8}|[0-9a-fA-F]{6})\)$/);
  if (m) {
    // Dart reads the literal as 0xAARRGGBB, so six digits leave the alpha
    // byte at 0: Color(0x2563EB) is fully transparent, exactly as Flutter draws it.
    const h = m[1].length === 6 ? `00${m[1]}` : m[1];
    const a = parseInt(h.slice(0, 2), 16) / 255;
    return finish({ r: parseInt(h.slice(2, 4), 16), g: parseInt(h.slice(4, 6), 16), b: parseInt(h.slice(6, 8), 16) }, a);
  }
  m = s.match(/^Color\.fromARGB\((\d+),(\d+),(\d+),(\d+)\)$/);
  if (m) return finish({ r: +m[2], g: +m[3], b: +m[4] }, +m[1] / 255);
  m = s.match(/^Color\.fromRGBO\((\d+),(\d+),(\d+),([\d.]+)\)$/);
  if (m) return finish({ r: +m[1], g: +m[2], b: +m[3] }, parseFloat(m[4]));
  m = s.match(/^Colors\.(\w+?)(?:\[(\d+)\]|\.shade(\d+))?$/);
  if (m) {
    const name = m[1];
    const shade = m[2] || m[3];
    // Own-property checks: Colors.constructor must not find Object.prototype members.
    if (!shade && Object.hasOwn(FLUTTER_FIXED, name)) return hexToRgba(FLUTTER_FIXED[name]);
    const sw = Object.hasOwn(FLUTTER_SWATCHES, name) ? FLUTTER_SWATCHES[name] : null;
    if (!sw) return null;
    const key = String(shade || 500);
    return Object.hasOwn(sw, key) ? hexToRgba(sw[key]) : null;
  }
  return null;
}

const hex2 = (n) => Math.round(n).toString(16).padStart(2, "0");

// Formats a parsed color as "#rrggbb", or "#rrggbbaa" when alpha < 1.
export function toHex(c) {
  if (!c) return null;
  const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  if (c.a === undefined || c.a >= 1) return base;
  return base + hex2(Math.round(c.a * 255));
}

// Parses anything parseColor() accepts and returns the normalized hex.
export function normalizeColor(input) {
  return toHex(parseColor(input));
}

// ---------------------------------------------------------------------------
// sRGB <-> CIE Lab (D65, 2 degree observer)
// ---------------------------------------------------------------------------

function srgbToLin(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function linToSrgb(v) {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return clamp(c, 0, 1);
}

const WHITE = [0.95047, 1.0, 1.08883];
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

export function rgbToLab(c) {
  const r = srgbToLin(c.r);
  const g = srgbToLin(c.g);
  const b = srgbToLin(c.b);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / WHITE[0];
  const y = (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / WHITE[1];
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / WHITE[2];
  const f = (t) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToRgb(lab) {
  const [L, A, B] = lab;
  const fy = (L + 16) / 116;
  const fx = fy + A / 500;
  const fz = fy - B / 200;
  const inv = (t) => (t ** 3 > EPS ? t ** 3 : (116 * t - 16) / KAPPA);
  const x = inv(fx) * WHITE[0];
  const y = (L > KAPPA * EPS ? fy ** 3 : L / KAPPA) * WHITE[1];
  const z = inv(fz) * WHITE[2];
  const r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const g = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
  const b = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  return {
    r: Math.round(linToSrgb(r) * 255),
    g: Math.round(linToSrgb(g) * 255),
    b: Math.round(linToSrgb(b) * 255),
    a: 1,
  };
}

// Lab lightness (0-100), chroma and hue (degrees) of a color.
export function lch(c) {
  const [L, a, b] = rgbToLab(c);
  const C = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { L, C, h };
}

// ---------------------------------------------------------------------------
// CIEDE2000
// ---------------------------------------------------------------------------

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// Full CIEDE2000 color difference between two Lab triples, with kL = kC = kH = 1.
export function deltaE2000(lab1, lab2) {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (b, ap) => {
    if (b === 0 && ap === 0) return 0;
    const h = deg(Math.atan2(b, ap));
    return h < 0 ? h + 360 : h;
  };
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));

  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp;
  if (C1p * C2p === 0) hbp = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
  else if (h1p + h2p < 360) hbp = (h1p + h2p + 360) / 2;
  else hbp = (h1p + h2p - 360) / 2;

  const T = 1
    - 0.17 * Math.cos(rad(hbp - 30))
    + 0.24 * Math.cos(rad(2 * hbp))
    + 0.32 * Math.cos(rad(3 * hbp + 6))
    - 0.2 * Math.cos(rad(4 * hbp - 63));
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Cbp7 = Cbp ** 7;
  const Rc = 2 * Math.sqrt(Cbp7 / (Cbp7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  const tl = dLp / Sl;
  const tc = dCp / Sc;
  const th = dHp / Sh;
  return Math.sqrt(tl * tl + tc * tc + th * th + Rt * tc * th);
}

// CIEDE2000 between two color strings (any syntax parseColor accepts).
export function deltaEColors(a, b) {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return Infinity;
  return deltaE2000(rgbToLab(ca), rgbToLab(cb));
}

// ---------------------------------------------------------------------------
// WCAG 2.x contrast
// ---------------------------------------------------------------------------

export function relativeLuminance(c) {
  return 0.2126 * srgbToLin(c.r) + 0.7152 * srgbToLin(c.g) + 0.0722 * srgbToLin(c.b);
}

// Composites a (possibly translucent) color over an opaque one.
export function composite(top, bottom) {
  const a = top.a === undefined ? 1 : top.a;
  return {
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
    a: 1,
  };
}

// WCAG 2.x contrast ratio. The background is composited over white first and
// the foreground over the background, so alpha is handled the way a browser
// paints it. Accepts color strings or parsed colors. Returns null when a
// color cannot be parsed.
export function contrastRatio(fg, bg) {
  const f = typeof fg === "string" ? parseColor(fg) : fg;
  const b = typeof bg === "string" ? parseColor(bg) : bg;
  if (!f || !b) return null;
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const bgOpaque = composite(b, white);
  const fgOpaque = composite(f, bgOpaque);
  const l1 = relativeLuminance(fgOpaque);
  const l2 = relativeLuminance(bgOpaque);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// WCAG AA: 4.5:1 for normal text, 3:1 for large text (24px, or 18.66px bold).
export function passesAA(ratio, large = false) {
  return ratio !== null && ratio >= (large ? 3 : 4.5);
}

// Finds the closest foreground that reaches `required` against `bg` by
// walking the foreground's Lab lightness darker or lighter in 0.25 steps and
// keeping its a/b (hue and chroma). Both directions are tried and the one
// with the smaller CIEDE2000 distance to the original wins.
export function suggestPassingColor(fg, bg, required = 4.5) {
  const f = parseColor(fg);
  const b = parseColor(bg);
  if (!f || !b) return null;
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const bgOpaque = composite(b, white);
  const fgOpaque = composite(f, bgOpaque);
  const lab = rgbToLab(fgOpaque);
  if (contrastRatio(fgOpaque, bgOpaque) >= required) return toHex(fgOpaque);
  let best = null;
  for (const dir of [-1, 1]) {
    for (let L = lab[0]; L >= 0 && L <= 100; L += dir * 0.25) {
      const candidate = labToRgb([L, lab[1], lab[2]]);
      if (contrastRatio(candidate, bgOpaque) >= required) {
        const d = deltaE2000(lab, rgbToLab(candidate));
        if (!best || d < best.d) best = { hex: toHex(candidate), d };
        break;
      }
    }
  }
  if (best) return best.hex;
  return relativeLuminance(bgOpaque) > 0.18 ? "#000000" : "#ffffff";
}
