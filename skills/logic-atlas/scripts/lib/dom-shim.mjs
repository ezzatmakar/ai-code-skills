// A minimal DOM, used only by selftest.mjs to boot the built atlas.html
// offline and walk every step without a browser.
//
// It is a copy of the design-system-atlas shim (each skill carries its own
// copy so it works when installed alone), extended with what iso-kit.js and
// the Logic Atlas need: createElementNS, insertBefore, remove, contains,
// geometry stubs (getBoundingClientRect, getTotalLength, getPointAtLength)
// and a matchMedia that reports prefers-reduced-motion, so packets land at
// once instead of animating.
//
// It implements just the subset of the DOM the atlas uses: elements with ids
// from the template, class lists, attributes, inline styles, text content,
// events, a simple selector engine (tag, #id, .class, [attr], [attr="v"],
// descendant combinator), location hash routing with hashchange,
// localStorage and matchMedia. Events do not bubble.

import vm from "node:vm";

class ClassList {
  constructor(node) { this.node = node; }
  get list() { return this.node.className.split(/\s+/).filter(Boolean); }
  contains(c) { return this.list.includes(c); }
  add(...cs) { const l = this.list; for (const c of cs) if (!l.includes(c)) l.push(c); this.node.className = l.join(" "); }
  remove(...cs) { this.node.className = this.list.filter((c) => !cs.includes(c)).join(" "); }
  toggle(c, force) {
    const on = force === undefined ? !this.contains(c) : !!force;
    if (on) this.add(c); else this.remove(c);
    return on;
  }
}

class Style {
  constructor() { this.props = {}; }
  setProperty(k, v) { this.props[k] = String(v); }
  getPropertyValue(k) { return this.props[k] || ""; }
}

const RECT = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });

class Node {
  constructor(doc, tag, text = null) {
    this.ownerDocument = doc;
    this.tagName = tag ? tag.toUpperCase() : "#text";
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.className = "";
    this.classList = new ClassList(this);
    this.style = new Style();
    this.listeners = {};
    this.hidden = false;
    this._text = text;
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.type = "";
    this.href = "";
    this.title = "";
    this.offsetWidth = 100;
    this.offsetHeight = 100;
  }
  get firstChild() { return this.childNodes[0] || null; }
  get children() { return this.childNodes.filter((c) => c.tagName !== "#text"); }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  insertBefore(c, ref) {
    if (!ref) return this.appendChild(c);
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = this.childNodes.indexOf(ref);
    c.parentNode = this;
    this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c);
    return c;
  }
  removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); c.parentNode = null; return c; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let c = n; c; c = c.parentNode) if (c === this) return true; return false; }
  get textContent() { return this._text !== null ? this._text : this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v) { this.childNodes = []; this._text = this.tagName === "#text" ? String(v) : null; if (this.tagName !== "#text") this.appendChild(new Node(this.ownerDocument, null, String(v))); }
  set innerHTML(v) { this.childNodes = []; this._html = String(v); }
  get innerHTML() { return this._html || ""; }
  get id() { return this.attrs.id || ""; }
  set id(v) { this.attrs.id = String(v); this.ownerDocument._ids.set(String(v), this); }
  setAttribute(k, v) { if (k === "class") this.className = String(v); else if (k === "id") this.id = v; else this.attrs[k] = String(v); }
  getAttribute(k) { if (k === "class") return this.className; return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  hasAttribute(k) { return this.getAttribute(k) !== null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatch(type, extra = {}) {
    const ev = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
    for (const fn of this.listeners[type] || []) fn.call(this, ev);
    return ev;
  }
  click() { this.dispatch("click"); }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { this.dispatch("blur"); }
  select() {}
  scrollIntoView() {}
  scrollTo() {}
  getBoundingClientRect() {
    const r = this.ownerDocument._rects && this.ownerDocument._rects[this.id];
    return r ? { ...RECT, ...r, right: r.width, bottom: r.height } : RECT;
  }
  getTotalLength() { return 100; }
  getPointAtLength(d) { return { x: d, y: 0 }; }
  matches(sel) { return matchCompound(this, sel); }
  querySelectorAll(sel) { return queryAll(this, sel); }
  querySelector(sel) { return queryAll(this, sel)[0] || null; }
  descendants() { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.tagName !== "#text") { out.push(c); walk(c); } } }; walk(this); return out; }
}

function matchCompound(node, sel) {
  if (node.tagName === "#text") return false;
  const re = /([#.]?[\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let m;
  let any = false;
  while ((m = re.exec(sel))) {
    any = true;
    if (m[1]) {
      const tok = m[1];
      if (tok[0] === "#") { if (node.id !== tok.slice(1)) return false; }
      else if (tok[0] === ".") { if (!node.classList.contains(tok.slice(1))) return false; }
      else if (node.tagName !== tok.toUpperCase()) return false;
    } else {
      const v = node.getAttribute(m[2]);
      if (v === null) return false;
      if (m[3] !== undefined && v !== m[3]) return false;
    }
  }
  return any;
}

function queryAll(rootNode, selector) {
  const out = [];
  for (const group of selector.split(",")) {
    const parts = group.trim().split(/\s+/);
    for (const n of rootNode.descendants()) {
      if (!matchCompound(n, parts[parts.length - 1])) continue;
      let ok = true;
      let cur = n.parentNode;
      for (let i = parts.length - 2; i >= 0 && ok; i -= 1) {
        while (cur && !matchCompound(cur, parts[i])) cur = cur.parentNode;
        if (!cur) ok = false; else cur = cur.parentNode;
      }
      if (ok && !out.includes(n)) out.push(n);
    }
  }
  return out;
}

// Builds a window/document pair from the built atlas HTML and runs every
// inline non-JSON <script> in order (iso-kit.js, then atlas-app.js).
//
// With reducedMotion: false the window gets a requestAnimationFrame driven by
// a fake 16 ms clock, so packets really travel frame by frame; settle(n) then
// advances at most n rounds of timers and frames. lang sets <html lang>.
// rects gives elements a size by id ({ iso: { width, height } }); every
// other element measures 0 x 0.
export function bootAtlas(html, { width = 1440, hash = "", reducedMotion = true, lang = "en", rects = {} } = {}) {
  const errors = [];
  const doc = { _ids: new Map(), _rects: rects, listeners: {}, activeElement: null, title: "" };
  const make = (tag) => new Node(doc, tag);
  doc.createElement = make;
  doc.createElementNS = (ns, tag) => make(tag);
  doc.createTextNode = (t) => new Node(doc, null, String(t));
  doc.documentElement = make("html");
  doc.documentElement.setAttribute("lang", lang);
  doc.documentElement.setAttribute("dir", "ltr");
  doc.body = make("body");
  doc.documentElement.appendChild(doc.body);
  // Every element with an id in the template exists, nested under body.
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (m) => (/id="atlas-data"/.test(m) ? m.replace(/>[\s\S]*<\/script>$/, "></script>") : ""))
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
  for (const m of markup.matchAll(/<([a-z0-9]+)\b([^>]*)>/g)) {
    const id = m[2].match(/\bid="([^"]+)"/);
    if (!id) continue;
    const n = make(m[1]);
    n.id = id[1];
    const cls = m[2].match(/class="([^"]*)"/);
    if (cls) n.className = cls[1];
    if (/(^|\s)hidden(\s|$|=)/.test(m[2])) { n.hidden = true; n.setAttribute("hidden", ""); }
    doc.body.appendChild(n);
  }
  doc.getElementById = (id) => doc._ids.get(id) || null;
  const data = html.match(/<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/);
  doc.getElementById("atlas-data").textContent = data ? data[1] : "{}";
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.addEventListener = (type, fn) => { (doc.listeners[type] = doc.listeners[type] || []).push(fn); };
  doc.dispatchKey = (key, opts = {}) => {
    const ev = { type: "keydown", key, target: opts.target || doc.body, metaKey: !!opts.meta, ctrlKey: !!opts.ctrl, altKey: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    for (const fn of doc.listeners.keydown || []) fn(ev);
    return ev;
  };

  const winListeners = {};
  const storage = new Map();
  let currentHash = hash;
  const timers = [];
  const win = {
    document: doc,
    navigator: { platform: "MacIntel", userAgent: "node" },
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    matchMedia: (q) => ({ matches: /max-width:\s*900px/.test(q) ? width <= 900 : /prefers-reduced-motion/.test(q) ? reducedMotion : false }),
    addEventListener: (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    JSON, Math, Object, Array, String, Number, RegExp, Date, Boolean, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN,
    console: { log() {}, warn: (...a) => errors.push(`console.warn: ${a.join(" ")}`), error: (...a) => errors.push(`console.error: ${a.join(" ")}`) },
  };
  win.location = {
    get hash() { return currentHash; },
    set hash(v) {
      const next = String(v).startsWith("#") ? String(v) : `#${v}`;
      if (next === currentHash) return;
      currentHash = next;
      for (const fn of winListeners.hashchange || []) fn({ type: "hashchange" });
    },
  };
  let clock = 0;
  if (!reducedMotion) win.requestAnimationFrame = (fn) => { timers.push(() => fn((clock += 16))); return timers.length; };
  win.window = win;
  const context = vm.createContext(win);
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, attrs]) => !/application\/json/.test(attrs));
  scripts.forEach(([, , body], i) => {
    try {
      new vm.Script(body, { filename: `inline-script-${i + 1}.js` }).runInContext(context);
    } catch (err) {
      errors.push(`boot script ${i + 1}: ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`);
    }
  });
  const run = (label, fn) => {
    try { fn(); } catch (err) { errors.push(`${label}: ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`); }
  };
  // Runs queued timers (and animation frames) round by round, letting promise
  // chains such as packet sequences settle in between. A paused stage keeps
  // re-queueing its frame, so the number of rounds is capped.
  const settle = async (maxRounds = 2000) => {
    for (let round = 0; round < maxRounds; round += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      if (!timers.length) break;
      const batch = timers.splice(0, timers.length);
      for (const fn of batch) run("timer", fn);
    }
  };
  return { win, doc, errors, run, storage, settle, pending: () => timers.length, scripts: scripts.length };
}
