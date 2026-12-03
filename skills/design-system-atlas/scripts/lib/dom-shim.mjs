// A minimal DOM, used only by selftest.mjs to boot atlas-app.js offline and
// walk every section without a browser. It implements just the subset of
// the DOM the atlas uses: elements with ids from the template, class lists,
// attributes, inline styles, text content, events, a simple selector engine
// (tag, #id, .class, [attr], [attr="v"], descendant combinator), location
// hash routing with hashchange, localStorage and matchMedia.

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
  }
  get firstChild() { return this.childNodes[0] || null; }
  get children() { return this.childNodes.filter((c) => c.tagName !== "#text"); }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); c.parentNode = null; return c; }
  get textContent() { return this._text !== null ? this._text : this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v) { this.childNodes = []; this._text = this.tagName === "#text" ? String(v) : null; if (this.tagName !== "#text") this.appendChild(new Node(this.ownerDocument, null, String(v))); }
  set innerHTML(v) { this.childNodes = []; this._html = String(v); }
  get innerHTML() { return this._html || ""; }
  get id() { return this.attrs.id || ""; }
  set id(v) { this.attrs.id = String(v); this.ownerDocument._ids.set(String(v), this); }
  setAttribute(k, v) { if (k === "class") this.className = String(v); else if (k === "id") this.id = v; else this.attrs[k] = String(v); }
  getAttribute(k) { if (k === "class") return this.className; return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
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

// Builds a window/document pair from the atlas HTML and runs the app script.
export function bootAtlas(html, appSource, { width = 1440 } = {}) {
  const errors = [];
  const doc = { _ids: new Map(), listeners: {}, activeElement: null, title: "" };
  const make = (tag) => new Node(doc, tag);
  doc.createElement = make;
  doc.createTextNode = (t) => new Node(doc, null, String(t));
  doc.documentElement = make("html");
  doc.documentElement.setAttribute("lang", "en");
  doc.documentElement.setAttribute("dir", "ltr");
  doc.body = make("body");
  doc.documentElement.appendChild(doc.body);
  // Every element with an id in the template exists, nested under body.
  for (const m of html.matchAll(/<([a-z0-9]+)\b[^>]*\bid="([^"]+)"/g)) {
    const n = make(m[1]);
    n.id = m[2];
    const cls = m[0].match(/class="([^"]*)"/);
    if (cls) n.className = cls[1];
    doc.body.appendChild(n);
  }
  doc.getElementById = (id) => doc._ids.get(id) || null;
  const data = html.match(/<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/);
  doc.getElementById("atlas-data").textContent = data ? data[1] : "{}";
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.addEventListener = (type, fn) => { (doc.listeners[type] = doc.listeners[type] || []).push(fn); };
  doc.dispatchKey = (key, opts = {}) => {
    const ev = { type: "keydown", key, target: opts.target || doc.body, metaKey: !!opts.meta, ctrlKey: !!opts.ctrl, altKey: false, preventDefault() {} };
    for (const fn of doc.listeners.keydown || []) fn(ev);
  };

  const winListeners = {};
  const storage = new Map();
  let hash = "";
  const timers = [];
  const win = {
    document: doc,
    navigator: { platform: "MacIntel", userAgent: "node" },
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    matchMedia: (q) => ({ matches: /max-width:\s*900px/.test(q) ? width <= 900 : false }),
    addEventListener: (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    JSON, Math, Object, Array, String, Number, RegExp, Date, Boolean, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN,
    console: { log() {}, warn() {}, error: (...a) => errors.push(a.join(" ")) },
  };
  win.location = {
    get hash() { return hash; },
    set hash(v) {
      const next = String(v).startsWith("#") ? String(v) : `#${v}`;
      if (next === hash) return;
      hash = next;
      for (const fn of winListeners.hashchange || []) fn({ type: "hashchange" });
    },
  };
  win.window = win;
  const context = vm.createContext(win);
  try {
    new vm.Script(appSource, { filename: "atlas-app.js" }).runInContext(context);
  } catch (err) {
    errors.push(`boot: ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`);
  }
  const run = (label, fn) => {
    try { fn(); } catch (err) { errors.push(`${label}: ${err && err.stack ? err.stack.split("\n").slice(0, 3).join(" | ") : err}`); }
  };
  const flushTimers = () => { while (timers.length) { const fn = timers.shift(); run("timer", fn); } };
  return { win, doc, errors, run, storage, flushTimers };
}
