// Small text helpers shared by the regex extractors.

// Returns a function that maps a character offset to a 1-based line number.
export function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

// Finds the index of the bracket that closes the one at `open`, skipping
// quoted strings and // or /* */ comments (and # comments when hashComments
// is set, for PHP). Returns -1 when the bracket is never closed.
export function matchBracket(text, open, { hashComments = false } = {}) {
  const pairs = { "{": "}", "(": ")", "[": "]" };
  const openCh = text[open];
  const closeCh = pairs[openCh];
  if (!closeCh) return -1;
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = skipString(text, i);
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") { i = endOfLine(text, i); continue; }
    if (ch === "#" && hashComments && text[i + 1] !== "[") { i = endOfLine(text, i); continue; }
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 1;
      continue;
    }
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function skipString(text, start) {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\") { i += 1; continue; }
    if (text[i] === quote) return i;
    if (quote !== "`" && text[i] === "\n") return i; // unterminated: stop at the line end
  }
  return text.length;
}

function endOfLine(text, i) {
  const end = text.indexOf("\n", i);
  return end === -1 ? text.length : end;
}

// Blanks out comments while keeping every offset and newline in place, so
// that regexes do not match commented-out code and line numbers stay right.
export function stripComments(text, { hashComments = false } = {}) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const end = skipString(text, i);
      out += text.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    const lineComment = (ch === "/" && text[i + 1] === "/") || (hashComments && ch === "#" && text[i + 1] !== "[");
    if (lineComment) {
      const end = endOfLine(text, i);
      out += " ".repeat(end - i);
      i = end;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      let end = text.indexOf("*/", i + 2);
      end = end === -1 ? text.length : end + 2;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

// A single- or double-quoted string literal on one line: group 1 is the
// quote, group 2 the raw content. The two alternatives are disjoint (an
// escape starts with a backslash, a plain character is never one), so a
// long unterminated string of backslashes fails in linear time instead of
// backtracking exponentially.
export const STRING_LITERAL = /(['"])((?:\\[\s\S]|(?!\1)[^\\\n])*)\1/;

// Splits a PHP or JS array literal body ("'a', 'b'") into its string values.
export function stringList(body) {
  const out = [];
  const re = new RegExp(STRING_LITERAL.source, "g");
  let m;
  while ((m = re.exec(body))) out.push(m[2]);
  return out;
}

// The first string literal at the start of s (after whitespace), or null.
export function firstString(s) {
  const m = new RegExp(`^\\s*${STRING_LITERAL.source}`).exec(String(s || ""));
  return m ? m[2] : null;
}

// The value written after `key:` (JS) or `'key' =>` (PHP) when it starts at
// `from`: a bracketed list is read with matchBracket, so a "]" inside a
// string does not end it; otherwise one string literal. Returns the source
// text of the value, or null.
export function valueAt(text, from) {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  if (text[i] === "[") {
    const end = matchBracket(text, i);
    return end === -1 ? null : text.slice(i, end + 1);
  }
  const m = new RegExp(`^${STRING_LITERAL.source}`).exec(text.slice(i, i + 4096));
  return m ? m[0] : null;
}

// "orders" from "Order", "order_items" from "OrderItem", "categories" from "Category".
export function tableFromModel(name) {
  const snake = String(name).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return pluralize(snake);
}

export function pluralize(word) {
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

export function singularize(word) {
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(s|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (/s$/.test(word) && !/ss$/.test(word)) return word.slice(0, -1);
  return word;
}

export const trimLine = (s, max = 140) => {
  const t = String(s).trim().replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
