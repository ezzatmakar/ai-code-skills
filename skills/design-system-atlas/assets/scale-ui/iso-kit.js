/* scale-ui iso-kit: isometric diagrams in the "designed to scale" look. A plain browser script
 * (no module syntax) that builders inline into one HTML file; it exposes window.IsoKit (see
 * README.md). KIND_MAP, PACKET_COLORS, GRADIENTS and autoLayout never touch the DOM. */
(function (root) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var COS = Math.cos(Math.PI / 6), SIN = Math.sin(Math.PI / 6), TAN = SIN / COS;
  var FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  // Text and icons on the pastel faces stay dark in both themes, because the faces stay pastel.
  var FACE_INK = '#1d1b18', FACE_INK_2 = '#34302b', FACE_MUTED = '#5f5951';
  var EDGE = 'stroke:var(--edge,#46413b)', INK = 'var(--ink,#1d1b18)', MUTED = 'var(--muted,#6f6961)';
  var MAX_SCALE = 1.25; // fit() never zooms past 1.25 CSS px per SVG unit
  var uid = 0;

  // Top and side gradient stops, verbatim from the style guide (section 3.6).
  var GRADIENTS = {
    orange: { top: ['#fee6cc', '#fcd4ad'], side: ['#f9c697', '#f3b47f'] },
    green: { top: ['#e2f2d7', '#d1e9c2'], side: ['#c3e1b2', '#b3d79f'] },
    blue: { top: ['#dfebf9', '#cde0f5'], side: ['#bcd3ef', '#a9c5e8'] },
    yellow: { top: ['#fff3d6', '#fee7b8'], side: ['#fcdb9c', '#f6cd82'] },
    purple: { top: ['#f2eaf9', '#e6dbf4'], side: ['#d9cbef', '#cbbae6'] },
    slab: { top: ['#f7f0e7', '#f0e7dc'], side: ['#ece2d5', '#e3d7c8'] },
    store: { top: ['#f6f1fa', '#ece4f4'], side: ['#e2d8ee', '#d6c9e6'] }
  };

  // Packet and legend colors from the style guide (section 3.2).
  var PACKET_COLORS = {
    request: '#efb041', message: '#efb041', write: '#5d5466', lookup: '#f3b47f',
    response: '#9fd28f', event: '#9fd28f', push: '#9fd28f',
    heartbeat: '#f4fbef', failed: '#e5534b', handshake: '#7fc278'
  };

  // Line icons on a 16 x 16 grid, stroked at 1.8px.
  var ICONS = {
    server: 'M3 2.5h10v4.5H3zM3 9h10v4.5H3zM5.5 4.75h.01M5.5 11.25h.01M8 4.75h3M8 11.25h3',
    hierarchy: 'M6.5 1.5h3v3h-3zM1.5 11.5h3v3h-3zM11.5 11.5h3v3h-3zM8 4.5v3M3 7.5h10M3 7.5v4M13 7.5v4',
    bolt: 'M9.5 1.5 3.5 9H8l-1.5 5.5L12.5 7H8z',
    signpost: 'M8 1.5v13M3 3.5h8l2 2-2 2H3zM13 9.5H6l-2 2 2 2h7',
    list: 'M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01',
    clock: 'M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2zM8 4.8v3.4l2.3 1.4',
    bell: 'M4 11V7a4 4 0 0 1 8 0v4l1.3 1.5H2.7zM6.5 14.5h3',
    globe: 'M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2zM2 8h12M8 2c2.2 2.2 2.2 9.8 0 12M8 2c-2.2 2.2-2.2 9.8 0 12',
    card: 'M1.5 3.5h13v9h-13zM1.5 6.5h13M4 10h3',
    db: 'M3 3.8C3 2.8 5.2 2 8 2s5 .8 5 1.8-2.2 1.8-5 1.8-5-.8-5-1.8zM3 3.8v8.4C3 13.2 5.2 14 8 14s5-.8 5-1.8V3.8M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8'
  };

  function kind(shape, color, icon, layer, device) { return { shape: shape, color: color, icon: icon, layer: layer, device: device || null }; }

  // Entity kind -> shape, gradient, icon and auto-layout layer (spec section 2.4).
  var KIND_MAP = {
    client: kind('slab', 'slab', null, 1, 'laptop'), web: kind('slab', 'slab', null, 1, 'laptop'),
    browser: kind('slab', 'slab', null, 1, 'laptop'), mobile: kind('slab', 'slab', null, 1, 'phone'),
    admin: kind('slab', 'slab', null, 1, 'laptop-admin'), actor: kind('pill', null, null, 1),
    gateway: kind('cube', 'orange', 'hierarchy', 2), 'load-balancer': kind('cube', 'orange', 'hierarchy', 2),
    router: kind('cube', 'orange', 'hierarchy', 2), middleware: kind('cube', 'orange', 'hierarchy', 2),
    service: kind('cube', 'blue', 'server', 3), api: kind('cube', 'blue', 'server', 3),
    server: kind('cube', 'blue', 'server', 3),
    cache: kind('cube', 'green', 'bolt', 4), session: kind('cube', 'green', 'signpost', 4),
    kv: kind('cube', 'green', 'bolt', 4),
    database: kind('cylinder', 'purple', 'db', 4), store: kind('cylinder', 'purple', 'db', 4),
    queue: kind('cube', 'store', 'list', 4), job: kind('cube', 'store', 'clock', 4),
    cron: kind('cube', 'store', 'clock', 4),
    external: kind('cube', 'yellow', 'globe', 5), '3rd-party': kind('cube', 'yellow', 'globe', 5),
    dns: kind('cube', 'yellow', 'globe', 5), push: kind('cube', 'yellow', 'bell', 5),
    payment: kind('cube', 'yellow', 'card', 5)
  };
  var FALLBACK_KIND = kind('cube', 'blue', 'server', 3);

  // Id-keyed tables have no prototype, so ids such as "constructor" never hit inherited members.
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); } function dict() { return Object.create(null); }
  function kindSpec(k) { return own(KIND_MAP, k) ? KIND_MAP[k] : FALLBACK_KIND; } function byId(a, b) { var x = String(a.id), y = String(b.id); return x < y ? -1 : x > y ? 1 : 0; }

  // Deterministic layout. Layers run left to right (actors, gateways, services, data, externals);
  // an empty layer takes no column. In a layer, entities go in id order, except that ones linked
  // inside the layer stay adjacent (depth-first walk in id order). At most five per column, ROW
  // units apart (210px at scale 1); columns COL units apart on both axes (about 291px across).
  function autoLayout(entities, links) {
    var layers = dict(), layerOf = dict(), near = dict(), out = dict(), column = 0, PER_COLUMN = 5, COL = 6, ROW = 7.5;
    (entities || []).forEach(function (e) { var k = layerOf[e.id] = kindSpec(e.kind).layer; (layers[k] = layers[k] || []).push(e); });
    (links || []).forEach(function (l) {
      if (!l || l.from === l.to || !layerOf[l.from] || layerOf[l.from] !== layerOf[l.to]) return;
      (near[l.from] = near[l.from] || []).push(String(l.to));
      (near[l.to] = near[l.to] || []).push(String(l.from));
    });
    [1, 2, 3, 4, 5].forEach(function (layer) {
      var sorted = (layers[layer] || []).slice().sort(byId), byKey = dict(), list = [];
      sorted.forEach(function (e) { byKey[e.id] = e; });
      var walk = function (e) { if (e && list.indexOf(e) < 0) { list.push(e); (near[e.id] || []).slice().sort().forEach(function (id) { walk(byKey[id]); }); } };
      sorted.forEach(walk);
      for (var start = 0; start < list.length; start += PER_COLUMN, column += 1) {
        var chunk = list.slice(start, start + PER_COLUMN);
        chunk.forEach(function (e, i) {
          var offset = (i - (chunk.length - 1) / 2) * ROW;
          out[e.id] = { gx: column * COL + offset, gy: -column * COL + offset };
        });
      }
    });
    return out;
  }

  // ---------------------------------------------------------------- DOM helpers

  function round(v) { return Math.round(v * 10) / 10; }
  function xy(p) { return round(p.x) + ' ' + round(p.y); }
  function glyphs(s) { return Array.from(String(s)).length; }
  function textWidth(s, size) { return glyphs(s) * size * 0.62; }
  function reducedMotion() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function raf(fn) { return root.requestAnimationFrame ? root.requestAnimationFrame(fn) : setTimeout(function () { fn(Date.now()); }, 16); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function toSet(ids) { return new Set([].concat(ids || []).map(String)); }
  function union(a, b) {
    return b ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : a;
  }

  function el(tag, attrs, parent) {
    var node = root.document.createElementNS(NS, tag);
    for (var key in attrs) if (attrs[key] !== null && attrs[key] !== undefined) node.setAttribute(key, attrs[key]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function text(parent, x, y, value, size, weight, style, anchor) {
    var t = el('text', { x: round(x), y: round(y), 'font-size': size, 'font-weight': weight, 'text-anchor': anchor || 'middle', style: style }, parent);
    t.textContent = value;
    return t;
  }

  // Rendered text width when the SVG is on screen, otherwise a monospace estimate.
  function measure(t, value, size) {
    var w = 0;
    try { w = t.getComputedTextLength ? t.getComputedTextLength() : 0; } catch (e) { w = 0; }
    return w > 0 ? w : textWidth(value, size);
  }

  function toward(p, q, r) {
    var dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1, k = Math.min(r, len / 2) / len;
    return { x: p.x + dx * k, y: p.y + dy * k };
  }

  // A closed path through the points with every corner softened by radius r.
  function rounded(pts, r) {
    return pts.map(function (p, i) {
      var a = toward(p, pts[(i + pts.length - 1) % pts.length], r), b = toward(p, pts[(i + 1) % pts.length], r);
      return (i ? 'L' : 'M') + xy(a) + 'Q' + xy(p) + ' ' + xy(b);
    }).join('') + 'Z';
  }

  function iconPath(parent, name, transform, color) {
    if (!name || !own(ICONS, name)) return null;
    return el('path', {
      d: ICONS[name], transform: transform, fill: 'none', stroke: color || FACE_INK_2, 'stroke-width': 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke'
    }, parent);
  }

  function splitTwo(s) {
    var words = String(s).split(' '), best = null;
    for (var i = 1; i < words.length; i++) {
      var pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      if (!best || Math.max(glyphs(pair[0]), glyphs(pair[1])) < Math.max(glyphs(best[0]), glyphs(best[1]))) best = pair;
    }
    return best;
  }

  // Fits a bold label and a muted sub-label onto a front face: lines stay within +-maxHW of cx
  // and above bottomAt(halfWidth), the slanted or curved lower edge. The label shrinks, then
  // wraps to two lines; the sub-label shrinks, then is shortened with an ellipsis, then dropped
  // (it stays in the node's aria-label and tooltip). Nothing overflows.
  function frontText(g, cx, top, maxHW, bottomAt, label, sub) {
    var one = [String(label)], two = splitTwo(label), cands = [], f, i, pass, lines = null;
    for (f = 16; f >= 13; f -= 0.5) cands.push([one, f]);
    if (two) for (f = 15; f >= 10; f -= 0.5) cands.push([two, f]);
    for (f = 12.5; f >= 10.5; f -= 0.5) cands.push([one, f]);
    var fits = function (l) { var hw = textWidth(l.s, l.f) / 2; return hw <= maxHW && l.y + l.f * 0.28 <= bottomAt(hw); };
    var shorten = function (l, min) {
      var chars = Array.from(l.s);
      while (chars.length > min && !fits(l)) { chars.pop(); l.s = chars.join('') + '…'; }
      return fits(l);
    };
    var build = function (c) {
      var y = top;
      return c[0].map(function (t, n) { y += c[1] * (n ? 1.15 : 1); return { s: t, f: c[1], y: y, w: 800, c: FACE_INK }; });
    };
    var withSub = function (ls, minKeep) {
      var y = ls[ls.length - 1].y, l;
      for (var size = 11.5; size >= 9.5; size -= 0.5) {
        l = { s: String(sub), f: size, y: y + size * 1.25, w: 600, c: FACE_MUTED };
        if (fits(l)) return ls.concat([l]);
      }
      return shorten(l, minKeep) ? ls.concat([l]) : null;
    };
    var keep = [Math.max(4, Math.ceil(glyphs(sub || '') * 0.6)), 4, -1];
    for (pass = 0; pass < 3 && !lines; pass++) {
      for (i = 0; i < cands.length && !lines; i++) {
        var ls = build(cands[i]);
        if (ls.every(fits)) lines = !sub || keep[pass] < 0 ? ls : withSub(ls, keep[pass]);
      }
    }
    if (!lines) lines = build([two || one, 10]).filter(function (l) { return shorten(l, 1); });
    lines.forEach(function (l) { text(g, cx, l.y, l.s, l.f, l.w, 'fill:' + l.c); });
  }

  function gradient(defs, id, stops, vertical) {
    var g = el('linearGradient', { id: id, x1: 0, y1: 0, x2: vertical ? 0 : 1, y2: 1 }, defs);
    stops.forEach(function (stop, i) {
      var pair = Array.isArray(stop) ? stop : [stop, null];
      el('stop', { offset: i / (stops.length - 1), 'stop-color': pair[0], 'stop-opacity': pair[1] }, g);
    });
    return g;
  }

  function buildDefs(defs, unit) {
    Object.keys(GRADIENTS).forEach(function (name) {
      gradient(defs, 'g-' + name + '-top', GRADIENTS[name].top, false);
      gradient(defs, 'g-' + name + '-side', GRADIENTS[name].side, true);
    });
    gradient(defs, 'ik-screen', ['#efe7f8', '#d9cbef'], true);
    gradient(defs, 'ik-screen-admin', ['#cbbae6', '#9d86d6'], true);
    gradient(defs, 'ik-sheen', [['#ffffff', 0], ['#ffffff', 0.55], ['#ffffff', 0]], false);
    var marker = el('marker', { id: 'ik-arrow', viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 9,
      markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, defs);
    el('path', { d: 'M1 1.2 9 5 1 8.8z', style: 'fill:' + INK }, marker);
    var w = 2 * COS * unit;
    var pattern = el('pattern', { id: 'ik-grid', patternUnits: 'userSpaceOnUse', width: round(w), height: unit }, defs);
    el('path', { d: 'M0 0L' + round(w) + ' ' + unit + 'M' + round(w) + ' 0L0 ' + unit,
      fill: 'none', 'stroke-width': 0.8, style: 'stroke:var(--line,#ddd3c5)' }, pattern);
    var fade = el('radialGradient', { id: 'ik-fade-g', cx: 0.5, cy: 0.5, r: 0.5 }, defs);
    el('stop', { offset: 0.35, 'stop-color': '#fff', 'stop-opacity': 1 }, fade);
    el('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, fade);
    el('rect', { width: 1, height: 1, fill: 'url(#ik-fade-g)' }, el('mask', { id: 'ik-fade', maskContentUnits: 'objectBoundingBox' }, defs));
    el('feGaussianBlur', { stdDeviation: 3 }, el('filter', { id: 'ik-blur', x: '-30%', y: '-30%', width: '160%', height: '160%' }, defs));
  }

  // A pill centered on (cx, cy): card fill, 1.5px ink border, hard 1.5px drop, 12px text.
  // `extra` is appended in muted text; o.bar (0-100) adds a mini progress bar and percentage.
  function pill(parent, cx, cy, main, extra, o) {
    var opts = o || {}, h = 26, size = 12;
    var g = el('g', { class: opts.cls || 'ik-tag' }, parent);
    var drop = el('rect', { y: 1.5, height: h, rx: h / 2, style: 'fill:var(--drop,#1d1b18)' }, g);
    var body = el('rect', { height: h, rx: h / 2, 'stroke-width': 1.5, style: 'fill:' + (opts.fill || 'var(--card,#f8f0e6)') + ';stroke:' + INK }, g);
    var t = el('text', { x: 12, y: 17, 'font-size': size, style: 'fill:' + INK + ';white-space:pre' }, g);
    el('tspan', { 'font-weight': opts.weight || 700 }, t).textContent = main;
    if (extra) el('tspan', { 'font-weight': 500, style: 'fill:' + MUTED }, t).textContent = ' · ' + extra;
    var w = 12 + measure(t, main + (extra ? ' · ' + extra : ''), size);
    if (opts.bar != null) {
      el('rect', { x: round(w + 8), y: 10, width: 36, height: 6, rx: 3, style: 'fill:var(--line,#ddd3c5)' }, g);
      el('rect', { x: round(w + 8), y: 10, width: round(36 * opts.bar / 100), height: 6, rx: 3, style: 'fill:var(--green-3,#7fc278)' }, g);
      var pct = text(g, w + 50, 17, Math.round(opts.bar) + '%', size, 700, 'fill:' + INK, 'start');
      w += 50 + measure(pct, Math.round(opts.bar) + '%', size);
    }
    w += 12;
    drop.setAttribute('width', round(w));
    body.setAttribute('width', round(w));
    var x = cx - w / 2, y = cy - h / 2;
    g.setAttribute('transform', 'translate(' + round(x) + ' ' + round(y) + ')');
    return { g: g, x0: x, x1: x + w, y0: y, y1: y + h + 1.5 };
  }

  // -------------------------------------------------------------------- stage

  function create(svg, options) {
    var unit = (options && options.unit) || 28;
    var st = { nodes: dict(), links: dict(), labels: [], req: null, paused: false, gen: 0, pad: 40, vb: null };
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.classList.add('iso-stage');
    svg.setAttribute('font-family', FONT);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    // A diagram is spatial: it always renders left to right, even inside dir="rtl".
    svg.setAttribute('direction', 'ltr');
    if (svg.style) { svg.style.direction = 'ltr'; svg.style.unicodeBidi = 'isolate'; }
    if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', '-400 -250 800 500');
    buildDefs(el('defs', {}, svg), unit);
    var grid = el('rect', { class: 'stage-grid', fill: 'url(#ik-grid)', mask: 'url(#ik-fade)' }, svg);
    var layers = {};
    ['floor', 'links', 'packets', 'ents', 'over', 'hud'].forEach(function (name) {
      layers[name] = el('g', { class: 'layer-' + name }, svg);
    });
    function project(gx, gy, gz) { return { x: (gx - gy) * COS * unit, y: (gx + gy) * SIN * unit - (gz || 0) * unit }; }
    function edgeAttrs(inferred) {
      return { style: EDGE, 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': inferred ? '4 3' : null };
    }
    function face(g, list, fill) { return el('path', { d: 'M' + list.map(xy).join('L') + 'Z', fill: fill }, g); }
    // A box of half-size a (along gx) and b (along gy), height h, with softly rounded corners.
    function box(g, n, a, b, h, color, edge, r) {
      var P = function (dx, dy, z) { return project(n.gx + dx, n.gy + dy, z); };
      var c = { t0: P(-a, -b, h), t1: P(a, -b, h), t2: P(a, b, h), t3: P(-a, b, h), b1: P(a, -b, 0), b2: P(a, b, 0), b3: P(-a, b, 0) };
      var outline = rounded([c.t0, c.t1, c.b1, c.b2, c.b3, c.t3], r), id = 'ik-clip-' + (++uid);
      el('path', { d: outline }, el('clipPath', { id: id }, g));
      var faces = el('g', { 'clip-path': 'url(#' + id + ')' }, g), right = [c.t2, c.t1, c.b1, c.b2];
      face(faces, [c.t3, c.t2, c.b2, c.b3], 'url(#g-' + color + '-side)');
      face(faces, right, 'url(#g-' + color + '-side)');
      face(faces, right, 'rgba(0,0,0,.06)');
      face(faces, [c.t0, c.t1, c.t2, c.t3], 'url(#g-' + color + '-top)');
      var inner = 'M' + xy(toward(c.t3, c.t2, r / 2)) + 'L' + xy(c.t2) + 'L' + xy(toward(c.t1, c.t2, r / 2)) +
        'M' + xy(c.t2) + 'L' + xy(toward(c.b2, c.t2, r / 2));
      el('path', Object.assign({ d: outline + inner, fill: 'none' }, edge), g);
      return c;
    }
    function drawCube(g, n, spec, color, edge) {
      var a = 1.1, h = 2.1, c = box(g, n, a, a, h, color, edge, 7), at = project(n.gx, n.gy, h), s = 1.6;
      iconPath(g, n.icon || spec.icon, 'matrix(' + [COS * s, SIN * s, -COS * s, SIN * s, at.x, at.y].map(round).join(' ') + ') translate(-8 -8)');
      frontText(g, c.t2.x, c.t2.y + 4, 2 * a * COS * unit - 6, function (hw) { return c.b2.y - 5 - hw * TAN; }, n.label || n.id, n.sub);
      return { x0: c.t3.x, x1: c.t1.x, y0: c.t0.y, y1: c.b2.y };
    }
    function drawCylinder(g, n, spec, color, edge) {
      var base = project(n.gx, n.gy, 0), height = 2.3 * unit, top = base.y - height;
      var rx = 1.45 * Math.SQRT2 * COS * unit, ry = 1.45 * Math.SQRT2 * SIN * unit;
      var d = 'M' + round(base.x - rx) + ' ' + round(top) + 'V' + round(base.y) + 'A' + round(rx) + ' ' + round(ry) +
        ' 0 0 0 ' + round(base.x + rx) + ' ' + round(base.y) + 'V' + round(top) + 'Z';
      el('path', Object.assign({ d: d, fill: 'url(#g-' + color + '-side)' }, edge), g);
      el('rect', { x: round(base.x - rx * 0.78), y: round(top), width: round(rx * 0.42),
        height: round(height + ry * 0.55), fill: 'url(#ik-sheen)', opacity: 0.7 }, g);
      el('ellipse', Object.assign({ cx: round(base.x), cy: round(top), rx: round(rx), ry: round(ry),
        fill: 'url(#g-' + color + '-top)' }, edge), g);
      iconPath(g, n.icon || spec.icon, 'translate(' + round(base.x - 8) + ' ' + round(top + ry + 4) + ')');
      frontText(g, base.x, top + ry + 21, rx - 7, function (hw) {
        return base.y + ry * Math.sqrt(Math.max(0, 1 - (hw / rx) * (hw / rx))) - 4;
      }, n.label || n.id, n.sub);
      return { x0: base.x - rx, x1: base.x + rx, y0: top - ry, y1: base.y + ry };
    }
    // A screen standing in the vertical plane gy = const, drawn with a plane matrix.
    function screen(g, n, x0, x1, gy, z0, z1, fill, edge, bars) {
      var o = project(n.gx + x0, n.gy + gy, z1), w = x1 - x0, h = z1 - z0;
      var plane = el('g', { transform: 'matrix(' + [COS * unit, SIN * unit, 0, unit, o.x, o.y].map(round).join(' ') + ')' }, g);
      el('rect', Object.assign({ width: w, height: h, rx: 0.16, fill: '#f7f0e7', 'vector-effect': 'non-scaling-stroke' }, edge), plane);
      el('rect', { x: 0.1, y: 0.1, width: w - 0.2, height: h - 0.24, rx: 0.1, fill: fill }, plane);
      bars.forEach(function (bar, i) {
        el('rect', { x: 0.24, y: 0.3 + i * (h - 0.5) / 3.4, width: (w - 0.48) * bar, height: 0.13, rx: 0.065, fill: '#fff', opacity: 0.85 }, plane);
      });
      return o;
    }
    function drawSlab(g, n, spec, color, edge) {
      var hs = 0.55, c = box(g, n, 1.5, 1.2, hs, color, edge, 8), device = spec.device || 'laptop', top;
      var P = function (dx, dy) { return project(n.gx + dx, n.gy + dy, hs); };
      if (device === 'phone') {
        top = screen(g, n, -0.5, 0.5, 0, hs, hs + 1.9, 'url(#ik-screen)', edge, [0.8, 0.55, 0.7]).y;
      } else {
        var fill = device === 'laptop-admin' ? 'url(#ik-screen-admin)' : 'url(#ik-screen)';
        top = screen(g, n, -1.2, 1.2, -0.45, hs, hs + 1.5, fill, edge, [0.7, 0.95, 0.5]).y;
        el('path', Object.assign({ d: rounded([P(-1.2, -0.45), P(1.2, -0.45), P(1.2, 0.55), P(-1.2, 0.55)], 4), fill: '#e3d7c8' }, edge), g);
      }
      var tag = pill(g, c.b2.x, c.b2.y + 22, n.label || n.id, n.sub);
      return { x0: c.t3.x, x1: c.t1.x, y0: Math.min(top, c.t0.y), y1: c.b2.y, extra: tag };
    }
    function drawPill(g, n) {
      var p = project(n.gx, n.gy, 0.6);
      var tag = pill(g, p.x, p.y, '👤 ' + (n.label || n.id), n.sub);
      if (n.inferred) tag.g.childNodes[1].setAttribute('stroke-dasharray', '4 3');
      return { x0: tag.x0, x1: tag.x1, y0: tag.y0, y1: tag.y1 };
    }
    function depthInsert(g, depth) {
      var parent = layers.ents;
      var next = Array.prototype.find.call(parent.childNodes, function (c) { return Number(c.getAttribute('data-depth')) > depth; });
      parent.insertBefore(g, next || null);
    }
    function node(o) {
      var n = Object.assign({ gx: 0, gy: 0 }, o);
      var spec = kindSpec(n.kind), color = own(GRADIENTS, String(n.color)) ? n.color : spec.color;
      if (st.nodes[n.id]) st.nodes[n.id].g.remove();
      var label = n.label || n.id, aria = label + (n.sub ? ' — ' + n.sub : '') + ' (' + (n.kind || 'unknown') + ')';
      var g = el('g', { class: 'ik-node ik-' + spec.shape + (n.inferred ? ' is-inferred' : ''), 'data-id': n.id,
        'data-kind': n.kind || 'unknown', 'data-depth': n.gx + n.gy, role: 'img', 'aria-label': aria });
      el('title', {}, g).textContent = aria;
      depthInsert(g, n.gx + n.gy);
      var base = project(n.gx, n.gy, 0), edge = edgeAttrs(n.inferred);
      var glowR = { slab: 2.0, pill: 1.2, cylinder: 1.7 }[spec.shape] || 1.6;
      var glow = el('ellipse', { class: 'ik-glow', cx: round(base.x), cy: round(base.y), rx: round(glowR * Math.SQRT2 * COS * unit),
        ry: round(glowR * Math.SQRT2 * SIN * unit), fill: 'none', 'stroke-width': 7, filter: 'url(#ik-blur)', style: 'stroke:var(--green-3,#7fc278);opacity:0' }, g);
      var shape = spec.shape === 'cylinder' ? drawCylinder(g, n, spec, color, edge) : spec.shape === 'slab' ? drawSlab(g, n, spec, color, edge)
        : spec.shape === 'pill' ? drawPill(g, n) : drawCube(g, n, spec, color, edge);
      st.nodes[n.id] = { id: n.id, kind: n.kind, g: g, glow: glow, gx: n.gx, gy: n.gy, shape: shape, seen: false,
        cx: (shape.x0 + shape.x1) / 2, cy: (shape.y0 + shape.y1) / 2, rx: (shape.x1 - shape.x0) / 2, ry: (shape.y1 - shape.y0) / 2,
        box: union({ x0: shape.x0, x1: shape.x1, y0: shape.y0, y1: shape.y1 }, shape.extra) };
      return g;
    }
    function edgePoint(a, b, gap) {
      var dx = b.cx - a.cx, dy = b.cy - a.cy, len = Math.hypot(dx, dy) || 1;
      var ux = dx / len, uy = dy / len;
      var t = 1 / Math.sqrt((ux * ux) / (a.rx * a.rx) + (uy * uy) / (a.ry * a.ry));
      return { x: a.cx + ux * (t + gap), y: a.cy + uy * (t + gap) };
    }
    function link(o) {
      var a = st.nodes[o.from], b = st.nodes[o.to];
      if (!a || !b) throw new Error('IsoKit.link: unknown node "' + (a ? o.to : o.from) + '"');
      var id = o.id || o.from + '->' + o.to;
      if (st.links[id]) st.links[id].g.remove();
      var p1 = edgePoint(a, b, 3), p2 = edgePoint(b, a, 5);
      var dx = p2.x - p1.x, dy = p2.y - p1.y, horizontal = Math.abs(dx) >= Math.abs(dy);
      var c1 = horizontal ? { x: p1.x + dx / 2, y: p1.y } : { x: p1.x, y: p1.y + dy / 2 };
      var c2 = horizontal ? { x: p2.x - dx / 2, y: p2.y } : { x: p2.x, y: p2.y - dy / 2 };
      var d = 'M' + xy(p1) + 'C' + xy(c1) + ' ' + xy(c2) + ' ' + xy(p2);
      var g = el('g', { class: 'ik-link' + (o.dashed ? ' is-dashed' : ''), 'data-id': id, 'data-kind': o.kind || null }, layers.links);
      var path = el('path', { class: 'ik-line', d: d, fill: 'none', 'stroke-width': 1.8, 'stroke-linecap': 'round',
        'stroke-dasharray': o.dashed ? '4 4' : null, 'marker-end': 'url(#ik-arrow)', style: 'stroke:' + INK }, g);
      if (o.label) {
        // A paper chip at the curve's midpoint, pushed off the path (upper side) far enough to clear it.
        var mx = (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, my = (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8;
        var tx = p2.x + c2.x - c1.x - p1.x, ty = p2.y + c2.y - c1.y - p1.y, tl = Math.hypot(tx, ty) || 1, nx = -ty / tl, ny = tx / tl;
        if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
        var lg = el('g', { class: 'ik-link-label' }, g), lt = text(lg, 0, 0, o.label, 10.5, 600, 'fill:' + MUTED);
        var lw = measure(lt, o.label, 10.5) + 12, off = Math.abs(nx) * lw / 2 + Math.abs(ny) * 8.5 + 4, lx = mx + nx * off, ly = my + ny * off;
        lt.setAttribute('x', round(lx));
        lt.setAttribute('y', round(ly + 3.6));
        lg.insertBefore(el('rect', { x: round(lx - lw / 2), y: round(ly - 8.5), width: round(lw), height: 17, rx: 5,
          'stroke-width': 1, style: 'fill:var(--paper,#f4ebe0);stroke:var(--line,#ddd3c5)' }), lt);
      }
      st.links[id] = { id: id, g: g, path: path, from: o.from, to: o.to, seen: false };
      return g;
    }
    function animate(duration, onFrame) {
      var gen = st.gen;
      return new Promise(function (resolve) {
        var elapsed = 0, last = null;
        function tick(ts) {
          if (gen !== st.gen) return resolve();
          if (last !== null && !st.paused) elapsed += ts - last;
          last = ts;
          var t = Math.min(1, elapsed / duration);
          onFrame(easeInOut(t));
          if (t < 1) raf(tick); else resolve();
        }
        raf(tick);
      });
    }
    function packet(linkId, options) {
      var o = options || {}, type = o.type || 'request', ln = st.links[linkId];
      if (!ln) return Promise.reject(new Error('IsoKit.packet: unknown link "' + linkId + '"'));
      var failed = type === 'failed', color = own(PACKET_COLORS, type) ? PACKET_COLORS[type] : PACKET_COLORS.request, dot;
      var g = el('g', { class: 'ik-packet ik-packet-' + type }, layers.packets);
      if (type === 'handshake') {
        el('circle', { r: 6, fill: 'none', 'stroke-width': 1, style: EDGE }, g);
        dot = el('circle', { r: 4.2, fill: 'none', stroke: color, 'stroke-width': 2.4 }, g);
      } else if (type === 'write') {
        dot = el('rect', { x: -4, y: -4, width: 8, height: 8, rx: 2, fill: color, 'stroke-width': 1, style: EDGE }, g);
      } else {
        dot = el('circle', { r: 4, fill: failed ? PACKET_COLORS.request : color, 'stroke-width': 1, style: EDGE }, g);
      }
      if (o.label) text(g, 0, -10, o.label, 10, 700, 'fill:' + INK + ';stroke:var(--sheet,#f9f2e8);stroke-width:3px;paint-order:stroke');
      var total = ln.path.getTotalLength(), stop = failed ? 0.5 : 1;
      var place = function (t) {
        var p = ln.path.getPointAtLength(total * stop * t);
        g.setAttribute('transform', 'translate(' + round(p.x) + ' ' + round(p.y) + ')');
      };
      var finish = function () {
        if (!failed) return g.remove();
        dot.setAttribute('fill', PACKET_COLORS.failed);
        g.classList.add('is-failed');
        text(g, 0, 3.2, '✕', 7, 800, 'fill:#fff');
      };
      if (reducedMotion()) {
        place(1);
        if (failed) finish(); else setTimeout(finish, 900);
        return Promise.resolve();
      }
      place(0);
      var duration = Math.max(700, Math.min(1100, 600 + total * 1.5)) * (failed ? 0.6 : 1);
      return animate(duration, place).then(finish);
    }
    function label(o) {
      var variant = o.variant || 'plain', at = typeof o.at === 'string' ? st.nodes[o.at] : null;
      var x = at ? at.cx : (o.at && o.at.x) || 0, y = at ? at.shape.y0 - 24 : (o.at && o.at.y) || 0;
      var lead = variant === 'success' ? '✓' : o.icon || (variant === 'progress' ? '◉' : '');
      var p = pill(layers.over, x, y, (lead ? lead + ' ' : '') + (o.text || ''), null, {
        cls: 'ik-label ik-label-' + variant, weight: 600, fill: variant === 'success' ? 'var(--green,#cfe3b2)' : null,
        bar: variant === 'progress' ? Math.max(0, Math.min(100, Number(o.progress) || 0)) : null
      });
      st.labels.push({ g: p.g, box: p });
      return p.g;
    }
    function svgSize() {
      var r = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
      return r && r.width > 0 && r.height > 0 ? { w: r.width, h: r.height } : null;
    }
    // Keeps the requirements card at constant CSS size in the visible bottom-start corner.
    function isRtl() { return !!(svgSize() && root.getComputedStyle && root.getComputedStyle(svg.parentNode || svg).direction === 'rtl'); }
    // The visible user-space rectangle (viewBox plus letterbox) and the scale k in CSS px per unit.
    function visible(vb) {
      var size = svgSize(), k = size ? Math.min(size.w / vb.width, size.h / vb.height) : 1;
      var vw = size ? size.w / k : vb.width, vh = size ? size.h / k : vb.height, x0 = vb.x - (vw - vb.width) / 2, y0 = vb.y - (vh - vb.height) / 2;
      return { k: k, x0: x0, y0: y0, x1: x0 + vw, y1: y0 + vh };
    }
    function placeReq() {
      if (!st.req || !st.vb) return;
      var v = visible(st.vb), m = 12 / v.k, y = v.y1 - m - (st.req.h + 2.5) / v.k;
      var x = isRtl() ? v.x1 - m - st.req.w / v.k : v.x0 + m;
      st.req.g.setAttribute('transform', 'translate(' + round(x) + ' ' + round(y) + ') scale(' + (1 / v.k).toFixed(4) + ')');
    }
    function requirements(o) {
      var opts = o || {}, title = opts.title || 'REQUIREMENTS', rows = opts.rows || [];
      if (st.req) st.req.g.remove();
      var kw = Math.max.apply(null, [4].concat(rows.map(function (r) { return textWidth(r[0], 11.5); })));
      var vw = Math.max.apply(null, [4].concat(rows.map(function (r) { return textWidth(r[1], 11.5); })));
      var w = Math.max(textWidth('▤ ' + title, 10.5) + 28, kw + vw + 46), h = 40 + rows.length * 22;
      var g = el('g', { class: 'ik-req', role: 'note', 'aria-label': title }, layers.hud);
      el('rect', { x: 1.5, y: 2.5, width: round(w), height: h, rx: 10, style: 'fill:var(--drop,#1d1b18)' }, g);
      el('rect', { width: round(w), height: h, rx: 10, 'stroke-width': 1.2, style: 'fill:var(--card,#f8f0e6);stroke:' + INK }, g);
      text(g, 14, 22, '▤ ' + title, 10.5, 700, 'fill:' + MUTED + ';letter-spacing:.02em', 'start');
      rows.forEach(function (r, i) {
        var ry = 33 + i * 22;
        if (r[2]) el('rect', { x: 6, y: ry, width: round(w - 12), height: 20, rx: 5, 'stroke-width': 1,
          style: 'fill:var(--green-tile,#e8efd9);stroke:var(--green-tile-line,#c9d6b3)' }, g);
        text(g, 14, ry + 14.5, r[0], 11.5, 600, 'fill:' + MUTED, 'start');
        text(g, 14 + kw + 18, ry + 14.5, r[1], 11.5, 700, 'fill:' + INK, 'start');
      });
      st.req = { g: g, w: w, h: h };
      fit();
      return g;
    }
    function setActive(ids) {
      var set = toSet(ids), any = set.size > 0;
      Object.keys(st.nodes).forEach(function (id) {
        var n = st.nodes[id], on = set.has(String(id));
        n.g.classList.toggle('is-active', on);
        n.g.classList.toggle('is-muted', any && !on);
        n.g.style.opacity = any && !on ? '0.38' : '';
        n.glow.style.opacity = on ? '0.75' : '0';
      });
      Object.keys(st.links).forEach(function (id) {
        var l = st.links[id], on = set.has(String(id)) || (set.has(String(l.from)) && set.has(String(l.to)));
        l.g.classList.toggle('is-active', on);
        l.g.classList.toggle('is-muted', any && !on);
        l.g.style.opacity = any && !on ? '0.25' : '';
      });
    }
    function enter(g) {
      g.classList.remove('ent-enter');
      void g.getBoundingClientRect();
      g.classList.add('ent-enter');
      g.addEventListener('animationend', function done() { g.classList.remove('ent-enter'); g.removeEventListener('animationend', done); });
    }
    function show(ids) {
      var set = ids == null ? null : toSet(ids);
      var apply = function (item, visible) {
        var wasHidden = item.g.style.display === 'none';
        item.g.style.display = visible ? '' : 'none';
        if (visible && (wasHidden || !item.seen)) enter(item.g);
        if (visible) item.seen = true;
      };
      Object.keys(st.nodes).forEach(function (id) { apply(st.nodes[id], !set || set.has(String(id))); });
      Object.keys(st.links).forEach(function (id) {
        var l = st.links[id];
        apply(l, !set || set.has(String(id)) || (set.has(String(l.from)) && set.has(String(l.to))));
      });
    }
    function contentBounds() {
      var boxes = Object.keys(st.nodes).map(function (id) { return st.nodes[id].box; })
        .concat(st.labels.map(function (l) { return l.box; }));
      return boxes.length ? boxes.reduce(function (b, x) { return union(b, x); }) : { x0: -200, y0: -120, x1: 200, y1: 120 };
    }
    // Fits the viewBox to nodes and labels (the requirements card is an overlay and does not
    // count), widens it so the drawing is never scaled past MAX_SCALE, then slides the content
    // away from the card's corner within the free space (scale and size stay the same).
    function fit(padding) {
      var pad = st.pad = padding == null ? st.pad : padding, b = contentBounds(), size = svgSize();
      var vb = { x: b.x0 - pad, y: b.y0 - pad, width: b.x1 - b.x0 + pad * 2, height: b.y1 - b.y0 + pad * 2 };
      if (size && Math.min(size.w / vb.width, size.h / vb.height) > MAX_SCALE) {
        var w = size.w / MAX_SCALE, h = size.h / MAX_SCALE;
        vb = { x: vb.x - (w - vb.width) / 2, y: vb.y - (h - vb.height) / 2, width: w, height: h };
      }
      if (st.req && size) {
        var v = visible(vb), rtl = isRtl(), needW = (24 + st.req.w) / v.k, needH = (26.5 + st.req.h) / v.k;
        var near = rtl ? v.x1 - b.x1 : b.x0 - v.x0, far = rtl ? b.x0 - v.x0 : v.x1 - b.x1;
        var sx = Math.max(0, Math.min(needW - near, far - pad));
        vb.x += rtl ? sx : -sx;
        if (near + sx < needW) vb.y += Math.max(0, Math.min(needH - (v.y1 - b.y1), b.y0 - v.y0 - pad));
      }
      svg.setAttribute('viewBox', [vb.x, vb.y, vb.width, vb.height].map(round).join(' '));
      grid.setAttribute('x', round(vb.x - vb.width * 0.35));
      grid.setAttribute('y', round(vb.y - vb.height * 0.35));
      grid.setAttribute('width', round(vb.width * 1.7));
      grid.setAttribute('height', round(vb.height * 1.7));
      st.vb = vb;
      placeReq();
      return vb;
    }
    function clear() {
      st.gen += 1;
      Object.keys(layers).forEach(function (name) { while (layers[name].firstChild) layers[name].removeChild(layers[name].firstChild); });
      [st.nodes, st.links].forEach(function (map) { Object.keys(map).forEach(function (id) { delete map[id]; }); });
      st.labels.length = 0;
      st.req = null;
    }
    fit(40);
    // Re-fit when the stage changes size, so the scale cap and the card overlay stay right.
    if (root.ResizeObserver) new root.ResizeObserver(function () { fit(); }).observe(svg);
    return {
      svg: svg, unit: unit, layers: layers, nodes: st.nodes, links: st.links, project: project, node: node, link: link,
      packet: packet, label: label, requirements: requirements, setActive: setActive, show: show, clear: clear,
      fit: function (padding) { return fit(padding == null ? 40 : padding); },
      pause: function () { st.paused = true; }, resume: function () { st.paused = false; }, isPaused: function () { return st.paused; }
    };
  }

  root.IsoKit = {
    version: '1.0.0', create: create, autoLayout: autoLayout,
    KIND_MAP: KIND_MAP, PACKET_COLORS: PACKET_COLORS, GRADIENTS: GRADIENTS, ICONS: ICONS
  };
})(typeof window !== 'undefined' ? window : this);
