// A small, tolerant CSS / SCSS / Less reader.
//
// parseCss(text, { baseLine, rootSelector, lineComments }) returns
//   { decls: [{ prop, value, line, selector, atrules, ruleId, important }],
//     rules: [{ id, selector, atrules, line }],
//     atStatements: [{ name, params, line, selector, atrules }],
//     atBlocks: [{ prelude, line }] }
// It keeps line numbers exact (comments are blanked, not removed), resolves
// SCSS "&" nesting into a full selector string, keeps "#{...}" interpolation
// intact and never throws on malformed input.

export function blankComments(src, lineComments = false) {
  let out = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  if (lineComments) {
    // "//" comments in SCSS and Less, but not "://" inside url(http://...).
    out = out.replace(/(^|[^:"'(\\])\/\/[^\n]*/g, (m, pre) => pre + " ".repeat(m.length - pre.length));
  }
  return out;
}

function joinSelector(parent, child) {
  if (!parent) return child;
  if (child.includes("&")) return child.replace(/&/g, parent);
  return `${parent} ${child}`;
}

export function parseCss(text, { baseLine = 1, rootSelector = null, lineComments = false } = {}) {
  const src = blankComments(text, lineComments);
  const decls = [];
  const rules = [];
  const atStatements = [];
  const atBlocks = [];
  const stack = [];
  let ruleSeq = 0;
  if (rootSelector) {
    const id = ruleSeq++;
    stack.push({ kind: "rule", selector: rootSelector, id, line: baseLine });
    rules.push({ id, selector: rootSelector, atrules: [], line: baseLine });
  }
  let buf = "";
  let bufLine = baseLine;
  let line = baseLine;
  let quote = null;
  let paren = 0;

  const context = () => {
    let selector = "";
    let ruleId = null;
    const atrules = [];
    for (const f of stack) {
      if (f.kind === "rule") { selector = f.selector; ruleId = f.id; } else atrules.push(f.prelude);
    }
    return { selector, ruleId, atrules };
  };

  const handleStatement = (raw, stmtLine) => {
    const text = raw.trim();
    if (!text) return;
    const ctx = context();
    if (text.startsWith("@")) {
      const lessVar = text.match(/^@([\w-]+)\s*:\s*([\s\S]+)$/);
      if (lessVar && !/^(media|supports|import|include|apply|use|forward|extend|charset|layer|tailwind|container)$/.test(lessVar[1])) {
        decls.push({ prop: `@${lessVar[1]}`, value: lessVar[2].trim(), line: stmtLine, ...ctx, important: false });
        return;
      }
      const m = text.match(/^@([\w-]+)\s*([\s\S]*)$/);
      if (m) atStatements.push({ name: m[1], params: m[2].trim(), line: stmtLine, ...ctx });
      return;
    }
    const colon = text.indexOf(":");
    if (colon <= 0) return;
    const prop = text.slice(0, colon).trim();
    if (!/^(--[\w-]+|\$[\w-]+|-?[a-zA-Z][\w-]*)$/.test(prop)) return;
    let value = text.slice(colon + 1).trim();
    let important = false;
    if (/!important\s*$/i.test(value)) { important = true; value = value.replace(/\s*!important\s*$/i, ""); }
    value = value.replace(/\s*!default\s*$/i, "").replace(/\s*!global\s*$/i, "");
    decls.push({ prop: prop.startsWith("--") ? prop : prop.toLowerCase(), value, line: stmtLine, ...ctx, important });
  };

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      buf += ch;
      if (ch === "\n") line += 1;
      if (ch === quote && src[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (!buf.trim()) bufLine = line;
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === "#" && src[i + 1] === "{") {
      if (!buf.trim()) bufLine = line;
      let depth = 0;
      let j = i;
      for (; j < src.length; j += 1) {
        if (src[j] === "{") depth += 1;
        else if (src[j] === "}") { depth -= 1; if (depth === 0) break; }
        else if (src[j] === "\n") line += 1;
      }
      buf += src.slice(i, j + 1);
      i = j;
      continue;
    }
    if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    if (paren > 0) {
      if (ch === "\n") line += 1;
      buf += ch;
      continue;
    }
    if (ch === "{") {
      const prelude = buf.trim().replace(/\s+/g, " ");
      const ctx = context();
      if (prelude.startsWith("@")) {
        stack.push({ kind: "at", prelude, line: bufLine });
        atBlocks.push({ prelude, line: bufLine });
      } else {
        const selector = joinSelector(ctx.selector, prelude);
        const id = ruleSeq++;
        stack.push({ kind: "rule", selector, id, line: bufLine });
        rules.push({ id, selector, atrules: ctx.atrules, line: bufLine });
      }
      buf = "";
      continue;
    }
    if (ch === ";") {
      handleStatement(buf, bufLine);
      buf = "";
      continue;
    }
    if (ch === "}") {
      handleStatement(buf, bufLine);
      buf = "";
      if (stack.length > (rootSelector ? 1 : 0)) stack.pop();
      continue;
    }
    if (ch === "\n") line += 1;
    if (!buf.trim() && !/\s/.test(ch)) bufLine = line;
    buf += ch;
  }
  handleStatement(buf, bufLine);
  return { decls, rules, atStatements, atBlocks };
}

// Parses a bare declaration list such as an HTML style="" attribute.
export function parseDeclarationList(text, baseLine, selector) {
  return parseCss(text, { baseLine, rootSelector: selector }).decls;
}

// Splits a value on top-level separators (spaces or commas), keeping
// parenthesized groups such as rgb(1 2 3) or var(--x, 1px) whole.
export function splitTop(value, sep = /\s/) {
  const parts = [];
  let depth = 0;
  let cur = "";
  let quote = null;
  for (const ch of value) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (depth === 0 && sep.test(ch)) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

// Selector and at-rule tests for dark mode.
const DARK_SELECTOR_RE = /\.dark\b|\[data-theme=["']?dark|\[data-mode=["']?dark|\[data-color-scheme=["']?dark|\[data-bs-theme=["']?dark|\.theme-dark\b|\.dark-mode\b|\[class~=["']?dark/i;
const DARK_MEDIA_RE = /prefers-color-scheme\s*:\s*dark/i;

export function modeOf(selector, atrules = []) {
  if (DARK_SELECTOR_RE.test(selector || "")) return "dark";
  if (atrules.some((a) => DARK_MEDIA_RE.test(a))) return "dark";
  return "light";
}

export function inThemeBlock(atrules = []) {
  return atrules.some((a) => /^@theme\b/.test(a));
}
