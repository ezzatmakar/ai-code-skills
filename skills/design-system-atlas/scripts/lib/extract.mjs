// Source-text extraction helpers shared by the scanner: line lookup,
// balanced segments, string literals, class-list sources, <style> blocks,
// JSX inline styles, styled-components / emotion templates and the named
// arguments of a Dart call. Everything works on raw text with regexes and
// bracket counting; no file is ever executed.

export function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i += 1) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

// Returns the index of the bracket that closes the one at `start`, skipping
// strings. Returns -1 when it is not closed.
export function matchBracket(src, start) {
  const open = src[start];
  const close = { "(": ")", "{": "}", "[": "]" }[open];
  if (!close) return -1;
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipString(src, i);
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Returns the index of the closing quote of the string that starts at `i`.
export function skipString(src, i) {
  const q = src[i];
  for (let j = i + 1; j < src.length; j += 1) {
    if (src[j] === "\\") { j += 1; continue; }
    if (q === "`" && src[j] === "$" && src[j + 1] === "{") {
      const end = matchBracket(src, j + 1);
      if (end === -1) return src.length;
      j = end;
      continue;
    }
    if (src[j] === q) return j;
    if (q !== "`" && src[j] === "\n") return j;
  }
  return src.length;
}

// Every string literal inside src[start, end), with template-literal
// interpolations blanked out (newlines are kept so offsets stay exact).
export function stringLiterals(src, start, end) {
  const out = [];
  for (let i = start; i < end; i += 1) {
    const ch = src[i];
    if (ch !== '"' && ch !== "'" && ch !== "`") continue;
    const close = skipString(src, i);
    let text = src.slice(i + 1, close);
    if (ch === "`") text = blankInterpolations(text);
    out.push({ text, offset: i + 1 });
    i = close;
  }
  return out;
}

export function blankInterpolations(text) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "$" && text[i + 1] === "{") {
      const end = matchBracket(text, i + 1);
      const stop = end === -1 ? text.length - 1 : end;
      out += text.slice(i, stop + 1).replace(/[^\n]/g, " ");
      i = stop;
      continue;
    }
    out += text[i];
  }
  return out;
}

// Finds the class-list literals of JSX, Vue, Svelte, HTML, Blade and PHP:
// className="", className={...}, class="", :class="", cn(...), clsx(...),
// cva(...), twMerge(...), classNames(...), cx(...), tw`...`, and the Blade
// 'class' => '...' array syntax. Returns [{ text, offset, tag }] where `tag`
// is the element name when the attribute sits on a raw element.
const CLASS_TRIGGER = /(?:\b(className|class)|(:class|v-bind:class))\s*=\s*|\b(cn|clsx|cva|twMerge|twJoin|classNames|classnames|cx|ctl)\s*\(|\btw\s*`|['"]class['"]\s*=>\s*/g;

export function classLiterals(src) {
  const out = [];
  CLASS_TRIGGER.lastIndex = 0;
  let m;
  while ((m = CLASS_TRIGGER.exec(src))) {
    const after = m.index + m[0].length;
    let start = after;
    let end;
    const ch = src[after];
    if (m[0].endsWith("(")) {
      start = after - 1;
      end = matchBracket(src, start);
    } else if (m[0].endsWith("`")) {
      start = after - 1;
      end = skipString(src, start);
    } else if (ch === '"' || ch === "'" || ch === "`") {
      end = skipString(src, after);
      if (m[2]) {
        // Vue :class binds an expression; read the literals inside it.
        for (const lit of stringLiterals(src, after + 1, end)) out.push({ ...lit, tag: null });
        CLASS_TRIGGER.lastIndex = end + 1;
        continue;
      }
      out.push({ text: src.slice(after + 1, end), offset: after + 1, tag: tagBefore(src, m.index) });
      CLASS_TRIGGER.lastIndex = end + 1;
      continue;
    } else if (ch === "{") {
      start = after;
      end = matchBracket(src, start);
    } else {
      continue;
    }
    if (end === -1) continue;
    for (const lit of stringLiterals(src, start + (m[0].endsWith("`") ? 0 : 1), end + (m[0].endsWith("`") ? 1 : 0))) {
      out.push({ ...lit, tag: m[0].endsWith("(") ? null : tagBefore(src, m.index) });
    }
    CLASS_TRIGGER.lastIndex = Math.max(after, end);
  }
  return out;
}

// The element name of the opening tag that contains `index`, if any.
function tagBefore(src, index) {
  const lt = src.lastIndexOf("<", index);
  const gt = src.lastIndexOf(">", index);
  if (lt === -1 || gt > lt) return null;
  const m = src.slice(lt + 1, lt + 40).match(/^([A-Za-z][\w.-]*)/);
  return m ? m[1] : null;
}

// <style> blocks in Vue, Svelte, HTML, Blade and PHP files.
export function styleBlocks(src) {
  const out = [];
  const re = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(src))) {
    const offset = m.index + m[0].indexOf(">") + 1;
    out.push({ text: m[2], offset, lang: (m[1].match(/lang=["'](\w+)/) || [])[1] || "css" });
  }
  return out;
}

// HTML style="" attributes.
export function styleAttributes(src) {
  const out = [];
  const re = /\sstyle\s*=\s*(["'])([^"']*)\1/g;
  let m;
  while ((m = re.exec(src))) {
    if (!m[2].includes(":")) continue;
    out.push({ text: m[2], offset: m.index + m[0].indexOf(m[1]) + 1, tag: tagBefore(src, m.index) });
  }
  return out;
}

// JSX style={{ ... }} objects. Returns [{ start, end, tag }] where src[start]
// is the inner "{".
export function jsxStyleObjects(src) {
  const out = [];
  const re = /\bstyle\s*=\s*\{\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length - 1;
    const end = matchBracket(src, start);
    if (end === -1) continue;
    out.push({ start, end, tag: tagBefore(src, m.index) });
    re.lastIndex = end;
  }
  return out;
}

// styled.x`...`, styled(X)`...`, css`...`, createGlobalStyle`...`,
// injectGlobal`...` and keyframes`...` templates.
export function styledTemplates(src) {
  const out = [];
  const re = /\b(styled(?:\.(\w+)|\(\s*(\w+)[^)]*\))(?:\.attrs\([^`]*?\))?|css|createGlobalStyle|injectGlobal|keyframes)\s*(?:<[^`>]*>)?\s*`/g;
  let m;
  while ((m = re.exec(src))) {
    const tick = m.index + m[0].length - 1;
    const close = skipString(src, tick);
    const before = src.slice(Math.max(0, m.index - 80), m.index);
    const named = before.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*$/);
    out.push({
      text: blankInterpolations(src.slice(tick + 1, close)),
      offset: tick + 1,
      kind: m[1].startsWith("styled") ? "styled" : m[1],
      element: m[2] || m[3] || null,
      name: named ? named[1] : null,
    });
    re.lastIndex = close + 1;
  }
  return out;
}

// Named arguments at depth 0 of a call whose "(" is at `open`:
// "TextStyle(fontSize: 14, color: Colors.red)" -> [{ name, value, offset }].
export function namedArgs(src, open) {
  const close = matchBracket(src, open);
  if (close === -1) return [];
  const args = [];
  let depth = 0;
  let segStart = open + 1;
  const push = (from, to) => {
    const raw = src.slice(from, to);
    const m = raw.match(/^\s*([A-Za-z_]\w*)\s*:\s*([\s\S]*?)\s*$/);
    if (m) args.push({ name: m[1], value: m[2], offset: from + raw.indexOf(m[2]) });
    else if (raw.trim()) args.push({ name: null, value: raw.trim(), offset: from + raw.indexOf(raw.trim()) });
  };
  for (let i = open + 1; i < close; i += 1) {
    const ch = src[i];
    if (ch === '"' || ch === "'") { i = skipString(src, i); continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    else if (ch === "," && depth === 0) { push(segStart, i); segStart = i + 1; }
  }
  push(segStart, close);
  return args;
}

// The offset of the "(" of the call that encloses `index`, or -1.
export function enclosingCall(src, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const ch = src[i];
    if (ch === ")" || ch === "]" || ch === "}") depth += 1;
    else if (ch === "(" || ch === "[" || ch === "{") {
      if (depth === 0) return ch === "(" ? i : -1;
      depth -= 1;
    }
  }
  return -1;
}
