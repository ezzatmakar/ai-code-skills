/*
 * atlas-app.js: the interactive Design System Atlas.
 *
 * A plain browser script (no modules, no dependencies) that build-atlas.mjs
 * inlines into atlas.html. It reads the inlined JSON in #atlas-data and
 * renders the scale-ui shell: top bar with search, chapter sidebar, HUD,
 * stage views, the "In this chapter" timeline, the guide panel and the fix
 * list. Every value from the scanned project is written with textContent or
 * applied with style.setProperty after validation, never through innerHTML.
 * The page makes no network requests.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------------
   * Strings. All UI text lives here; "ar" is an empty stub for translators.
   * --------------------------------------------------------------------- */
  var I18N = {
    en: {
      'app.course': 'Atlas',
      'app.sections': '{n} sections',
      'app.extracted': 'extracted by design-system-atlas · {date}',
      'app.searchLabel': 'Search the atlas',
      'app.searchPlaceholder': 'Search tokens, components, findings',
      'app.searchEmpty': 'Nothing matches “{q}”.',
      'app.menu': 'Open chapters',
      'app.themeToDark': 'Switch to dark theme',
      'app.themeToLight': 'Switch to light theme',
      'app.dirToRtl': 'Switch to right-to-left layout',
      'app.dirToLtr': 'Switch to left-to-right layout',
      'app.progress': 'Progress',
      'app.inChapter': 'In this chapter',
      'app.sectionOf': 'Section {i} of {n}',
      'app.stepCount': 'Section {i} / {n}',
      'app.back': 'Back',
      'app.next': 'Next: {title}',
      'app.finish': 'Back to start',
      'app.keys': 'section · {k} search',
      'app.where': 'Where it’s used',
      'app.changed': 'What changed',
      'app.fixList': 'Fix list',
      'app.fixCount': '{done} / {n} fixed',
      'app.fixedToast': '{id} marked as fixed',
      'app.unfixedToast': '{id} marked as open',
      'app.noEvidence': 'No usages recorded.',
      'app.noChanges': 'Nothing to change.',
      'app.tokensUsed': 'Tokens used',
      'chg.compState': 'add {s} style',
      'chg.compToken': '{v} → {t}',
      'chg.compNewToken': '{v} → a new {c} token',
      'chg.compMerge': 'merge {n} copies into {name}',
      'callout.compCopies': '{n} copies of the same {kind} markup — extract one component.',
      'callout.compHealthy': '{u} usages, 0 copies — reuse is healthy.',
      'callout.compOnce': 'Used {u} time(s) and never copied — check that a shared component does not already cover it.',
      'callout.compLiterals': '{h} hard-coded value(s) in its files — route them through tokens so theme changes reach it.',
      'callout.pattern': 'Seen in {n} place(s) — document it once so new screens reuse it instead of copying it.',
      'app.noFindings': 'No findings. Nothing to fix.',
      'app.uses': '{n} uses',
      'app.usesTok': '{n} uses · {t} via tokens',
      'app.chapterLabel': 'Chapters',
      'app.sidebarLabel': 'Atlas chapters',
      'app.crumbLabel': 'Breadcrumb',
      'app.navLabel': 'Sections',
      'app.hudLabel': 'Design system health',
      'app.toolsLabel': 'View controls',
      'app.legendLabel': 'Legend',
      'app.guideLabel': 'Guide',
      'nav.tokens': 'Tokens',
      'nav.components': 'Components',
      'nav.patterns': 'Patterns',
      'nav.drift': 'Drift',
      'ch.color': 'Color',
      'ch.type': 'Typography',
      'ch.spacing': 'Spacing & Layout',
      'ch.elevation': 'Radius & Elevation',
      'ch.motion': 'Motion',
      'ch.components': 'Components',
      'ch.patterns': 'Patterns',
      'ch.drift': 'Drift',
      'count.tokens': '{n} tokens',
      'count.components': '{n} components',
      'count.patterns': '{n} patterns',
      'count.issues': '{done}/{n} issues',
      'hud.tokens': 'Tokens',
      'hud.hardCoded': 'Hard-coded',
      'hud.nearDupes': 'Near-dupes',
      'hud.contrast': 'Contrast fails',
      'hud.coverage': 'Token coverage',
      'hud.rtl': 'RTL ready',
      'sec.primitives': 'Primitives',
      'sec.semantic': 'Semantic',
      'sec.dark': 'Dark pairs',
      'sec.contrast': 'Contrast',
      'sec.families': 'Families',
      'sec.scale': 'Scale',
      'sec.weights': 'Weights & leading',
      'sec.offscale': 'Off-scale',
      'sec.breakpoints': 'Breakpoints & layers',
      'sec.radii': 'Radii',
      'sec.shadows': 'Shadows',
      'sec.durations': 'Durations',
      'sec.easings': 'Easings',
      'sec.none': 'Nothing yet',
      'sec.high': 'High severity',
      'sec.med': 'Medium severity',
      'sec.low': 'Low severity',
      'sec.clean': 'All clear',
      'sub.primitives': 'Every distinct color, with near-duplicates (ΔE2000 < 3) merged into the most-used member.',
      'sub.semantic': 'What each color is for: surfaces, ink, lines, accent and status colors, taken from declared tokens first.',
      'sub.dark': 'Each semantic color next to its dark-mode value. Missing pairs are dark-mode gaps.',
      'sub.contrast': 'Every text and background pair the code actually uses, checked against WCAG AA.',
      'sub.families': 'The font stacks in use.',
      'sub.scale': 'The type ramp from smallest to largest, with the step between sizes.',
      'sub.weights': 'Font weights and line heights.',
      'sub.spacingScale': 'Every spacing value, as a ruler. Rust bars are off the scale or within 1px of a neighbor.',
      'sub.offscale': 'Spacing and radius values to snap onto the scale.',
      'sub.breakpoints': 'Responsive breakpoints and z-index layers.',
      'sub.radii': 'Corner radii from small to full.',
      'sub.shadows': 'Elevation levels, each on a sample card.',
      'sub.durations': 'Transition and animation durations, each played on a track.',
      'sub.easings': 'Timing functions, each played over the same distance.',
      'sub.component': 'Rendered from inventory.json. Switch variants and simulate states with the controls.',
      'sub.pattern': 'A recurring layout or interaction pattern.',
      'sub.drift': 'Findings with evidence and a concrete fix. Tick them off in the fix list.',
      'sub.none': 'The inventory has no entries here yet. Add them to inventory.json and rebuild.',
      'sub.clean': 'The audit found nothing to fix.',
      'view.primitivesNote': '{n} primitives. Click a swatch to see where it is used and what the normalization changes.',
      'view.semanticNote': '{n} semantic roles. Declared tokens win; the rest is inferred from usage, lightness and hue.',
      'view.contrastNote': '{n} pairs, {f} failing. Failing pairs are listed first.',
      'view.typeNote': 'Median step {m}, closest to {r} ({name}). Base size {base}.',
      'view.spacingNote': 'Spacing base {base}px. {s}% of spacing values are multiples of 4.',
      'view.empty': 'Nothing was found for this section.',
      'view.lightOnly': 'light only',
      'view.darkOk': 'has dark',
      'view.vs': 'vs {bg}',
      'view.sampleText': 'The quick brown fox jumps over the lazy dog',
      'view.rampText': 'Design system atlas',
      'view.declared': 'declared',
      'view.inferred': 'inferred',
      'view.light': 'light',
      'view.dark': 'dark',
      'view.offScale': 'off-scale',
      'view.near': '≈ {v}',
      'view.variant': 'Variant',
      'view.state': 'State',
      'view.default': 'default',
      'view.usages': '{n} usages',
      'view.copies': '{n} copies',
      'view.missingState': 'No {s} style found in the code.',
      'view.fixed': 'fixed',
      'view.zIndex': 'z-index layers',
      'legend.color': 'AA ✓ / ✗ = the worst real text pair this color is in; text colors with no pair are measured on paper · “— no text pair” = a surface, border or fill with nothing to judge · corner square = dark-mode pair',
      'legend.semantic': 'Declared = taken from a project token · inferred = guessed from usage, lightness and hue',
      'legend.dark': 'Each role next to its dark value; “light only” marks a dark-mode gap',
      'view.chipPair': '{fg} on {bg} is {r}:1 (needs {q}:1) at {where}; the other color in the pair is {other}',
      'view.chipPaper': 'No real pair found; {fg} measured as text on paper {bg}: {r}:1',
      'view.noTextPair': '— no text pair',
      'view.noTextPairTitle': 'Used only as a surface, border or fill, so there is no text contrast to judge',
      'legend.contrast': 'Normal text needs 4.5:1, large text 3:1 (WCAG 2.x AA)',
      'legend.spacing': 'green = on scale · rust = off scale or within 1px of a neighbor',
      'legend.motion': 'Dots stay still when reduced motion is on',
      'legend.component': 'States are simulated; the dashed rust ring marks a state the code does not style',
      'legend.drift': 'high = blocks AA or users · med = visible drift · low = cleanup',
      'guide.primitive': '{hex} is used {n} times. {roles}',
      'guide.roles': 'Semantic roles: {r}.',
      'guide.noRoles': 'No semantic role points at it.',
      'guide.semantic': '{reason}.',
      'guide.pairPass': 'Passes AA at {r}:1 (needs {q}:1).',
      'guide.pairFail': 'Fails AA at {r}:1 (needs {q}:1).',
      'guide.token': '{path} = {value}. Used {n} times.',
      'guide.component': '{kind} component with {v} variant(s). {u}',
      'guide.pattern': '{d}',
      'chg.addToken': 'Add {t}',
      'chg.mapToken': 'Map {from} to {to}',
      'chg.merge': 'Merge {from} into {to}',
      'chg.remove': 'Remove literal {v}',
      'chg.darkAdd': 'Dark value {v}',
      'chg.darkMissing': 'Add a dark value',
      'chg.suggest': 'Use {v} ({r}:1)',
      'chg.addState': 'Add a {s} style',
      'chg.reuse': 'Replace {n} copies with the component',
      'chg.before': 'Before: {v}',
      'chg.after': 'After: {v}',
      'callout.key': 'Key idea',
      'callout.primitives': 'Primitives are raw values; components should reach them through semantic tokens.',
      'callout.contrast': 'Ratios below 4.5:1 make body text hard to read for many people.',
      'callout.drift': 'Fix high severity first: they block accessibility.',
      'callout.missingDark': 'This role has no dark value, so dark mode falls back to the light color.',
      'search.token': 'token',
      'search.component': 'component',
      'search.pattern': 'pattern',
      'search.finding': 'finding',
      'search.section': 'section'
    },
    ar: {}
  };

  var root = document.documentElement;
  var LANG = (root.getAttribute('lang') || 'en').slice(0, 2);
  function t(key, vars) {
    var dict = I18N[LANG] || {};
    var s = dict[key] !== undefined ? dict[key] : I18N.en[key] !== undefined ? I18N.en[key] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m; });
    return s;
  }

  /* ------------------------------------------------------------------------
   * Data and helpers
   * --------------------------------------------------------------------- */
  var DATA = JSON.parse(document.getElementById('atlas-data').textContent);
  var META = DATA.meta || {};
  var TOKENS = DATA.tokens || {};
  var VALUES = DATA.values || {};
  var DRIFT = DATA.drift || { metrics: {}, findings: [], analysis: {} };
  var ANALYSIS = DRIFT.analysis || {};
  var INVENTORY = DATA.inventory || { components: [], patterns: [] };
  var FINDINGS = DRIFT.findings || [];
  var PAIRS = DATA.pairs || [];
  var SEMANTIC = ANALYSIS.semantic || [];
  var PROJECT = String(META.project || 'project');
  var KEY_THEME = 'dsa:' + PROJECT + ':theme';
  var KEY_FIXED = 'dsa:' + PROJECT + ':fixed';

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
  // HTML escaping for the rare string that must go through innerHTML.
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function load(key, fallback) {
    try { var v = window.localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage may be blocked on file:// */ }
  }
  function entries(obj) {
    return obj && typeof obj === 'object' ? Object.keys(obj).filter(function (k) { return k.charAt(0) !== '$'; }).map(function (k) { return [k, obj[k]]; }) : [];
  }
  function extOf(tok) { return (tok && tok.$extensions && tok.$extensions['design-system-atlas']) || {}; }
  function px(v) { var m = String(v).match(/^(-?\d*\.?\d+)px$/); return m ? parseFloat(m[1]) : null; }

  // Colors: validation, WCAG contrast.
  function isHex(v) { return typeof v === 'string' && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v); }
  function rgba(hex) {
    var h = hex.slice(1);
    if (h.length <= 4) h = h.split('').map(function (c) { return c + c; }).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  function lin(c) { var v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function lum(c) { return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b); }
  function over(top, bottom) { return { r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 }; }
  function contrast(fg, bg) {
    if (!isHex(fg) || !isHex(bg)) return null;
    var b = over(rgba(bg), { r: 255, g: 255, b: 255, a: 1 });
    var f = over(rgba(fg), b);
    var l1 = lum(f), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function fmtRatio(r) { return r === null || r === undefined ? '?' : (Math.round(r * 100) / 100).toFixed(2); }

  // CSS values from the project are applied only after this check.
  function safeCss(v) {
    if (v === null || v === undefined) return null;
    v = String(v).trim();
    if (!v || v.length > 160 || /url\s*\(|image-set|expression|javascript:|[;{}<>\\]|@/i.test(v)) return null;
    return v;
  }
  function setStyle(node, prop, value) {
    var v = safeCss(value);
    if (v !== null) node.style.setProperty(prop, v);
  }
  function swatch(node, hex) { if (isHex(hex)) node.style.setProperty('background', hex); return node; }

  // DTCG reference resolution: "{color.semantic.ink}" -> "#111827".
  function tokenAt(path) {
    var node = TOKENS;
    var parts = String(path).split('.');
    for (var i = 0; i < parts.length; i++) {
      if (!node || typeof node !== 'object') return null;
      node = node[parts[i]];
    }
    return node && node.$value !== undefined ? node : null;
  }
  function resolve(v, mode, depth) {
    depth = depth || 0;
    if (typeof v === 'string') {
      var m = v.match(/^\{([^{}]+)\}$/);
      if (m && depth < 8) {
        var tok = tokenAt(m[1]);
        if (!tok) return null;
        var val = tok.$value;
        if (mode === 'dark' && extOf(tok).modes && extOf(tok).modes.dark) val = extOf(tok).modes.dark;
        return resolve(val, mode, depth + 1);
      }
    }
    return v;
  }

  var semByRole = {};
  SEMANTIC.forEach(function (s) { semByRole[s.role] = s; });
  var PAPER = (semByRole['surface.paper'] && semByRole['surface.paper'].value) || '#ffffff';
  var INK = (semByRole.ink && semByRole.ink.value) || '#111111';
  var ACCENT = (semByRole['accent.primary'] && semByRole['accent.primary'].value) || INK;

  function valueEntry(category, normalized) {
    var list = VALUES[category] || [];
    for (var i = 0; i < list.length; i++) if (list[i].normalized === normalized) return list[i];
    return null;
  }
  function occurrencesOf(category, normalized) {
    var e = valueEntry(category, normalized);
    return e ? e.occurrences.map(function (o) { return { text: o.file + ':' + o.line, sub: o.property + (o.tokenized ? '' : ' · literal') }; }) : [];
  }

  /* ------------------------------------------------------------------------
   * Fix list state
   * --------------------------------------------------------------------- */
  var fixed = load(KEY_FIXED, []);
  if (!Array.isArray(fixed)) fixed = [];
  // Ticks are stored by the finding's stable key, so renumbering (after a
  // dismissal or a rescan) does not move a tick to another finding.
  function fixKey(f) { return String(f.key || f.id); }
  function isFixed(id) { return fixed.indexOf(id) !== -1; }
  function setFixed(id, on) {
    fixed = fixed.filter(function (x) { return x !== id; });
    if (on) fixed.push(id);
    fixed.sort();
    save(KEY_FIXED, fixed);
  }

  /* ------------------------------------------------------------------------
   * Collections derived from the tokens
   * --------------------------------------------------------------------- */
  var PRIMS = entries(TOKENS.color && TOKENS.color.primitive).map(function (e) {
    var u = extOf(e[1]).usage || {};
    return { name: e[0], value: e[1].$value, count: u.count || 0, tokenized: u.tokenized || 0, members: u.members || [], declaredAs: u.declaredAs || [] };
  }).sort(function (a, b) { return b.count - a.count || (a.name < b.name ? -1 : 1); });

  function darkOfPrimitive(name) {
    for (var i = 0; i < SEMANTIC.length; i++) if (SEMANTIC[i].primitive === name && SEMANTIC[i].dark) return SEMANTIC[i].dark.value;
    return null;
  }
  function rolesOf(name) { return SEMANTIC.filter(function (s) { return s.primitive === name; }).map(function (s) { return s.role; }); }
  function group(name) {
    return entries(TOKENS[name]).map(function (e) { var u = extOf(e[1]).usage || {}; return { key: e[0], tok: e[1], value: e[1].$value, usage: u }; });
  }
  var FONT = TOKENS.font || {};
  var FAMILIES = entries(FONT.family).map(function (e) { return { key: e[0], tok: e[1], value: e[1].$value, usage: extOf(e[1]).usage || {} }; });
  var SIZES = entries(FONT.size).map(function (e) { return { key: e[0], tok: e[1], value: e[1].$value, usage: extOf(e[1]).usage || {} }; })
    .sort(function (a, b) { return px(a.value) - px(b.value); });
  // The embedded JSON has sorted keys, so every group is ordered by value here.
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function byNum(a, b) { return num(a.value) - num(b.value) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); }
  var WEIGHTS = entries(FONT.weight).map(function (e) { return { key: e[0], tok: e[1], value: e[1].$value, usage: extOf(e[1]).usage || {} }; }).sort(byNum);
  var LEADINGS = entries(FONT.lineHeight).map(function (e) { return { key: e[0], tok: e[1], value: e[1].$value, usage: extOf(e[1]).usage || {} }; }).sort(byNum);
  var SPACE = group('space').sort(byNum);
  var RADII = group('radius').sort(function (a, b) { return (px(a.value) || 0) - (px(b.value) || 0); });
  var SIZE_RANK = ['none', '2xs', 'xs', 'sm', 'DEFAULT', 'base', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', 'inner'];
  function bySizeKey(a, b) {
    var ra = SIZE_RANK.indexOf(a.key), rb = SIZE_RANK.indexOf(b.key);
    if (ra === -1) ra = 99;
    if (rb === -1) rb = 99;
    return ra - rb || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  }
  var SHADOWS = group('shadow').sort(bySizeKey);
  var DURATIONS = group('duration').sort(byNum);
  var EASINGS = group('easing');
  var BREAKPOINTS = group('breakpoint').sort(function (a, b) { return px(a.value) - px(b.value); });
  var ZINDEX = group('zIndex').sort(byNum);
  var COMPONENTS = (INVENTORY.components || []).filter(function (c) { return c && c.id; });
  var PATTERNS = (INVENTORY.patterns || []).filter(function (p) { return p && p.id; });
  var SEVERITIES = ['high', 'med', 'low'].filter(function (s) { return FINDINGS.some(function (f) { return f.severity === s; }); });

  /* ------------------------------------------------------------------------
   * Chapters and sections
   * --------------------------------------------------------------------- */
  var CHAPTERS = [
    { id: 'color', badge: 'flow', count: function () { return t('count.tokens', { n: PRIMS.length + SEMANTIC.length }); },
      sections: [['primitives', t('sec.primitives'), t('sub.primitives')], ['semantic', t('sec.semantic'), t('sub.semantic')], ['dark', t('sec.dark'), t('sub.dark')], ['contrast', t('sec.contrast'), t('sub.contrast')]] },
    { id: 'type', badge: 'setup', count: function () { return t('count.tokens', { n: FAMILIES.length + SIZES.length + WEIGHTS.length + LEADINGS.length }); },
      sections: [['families', t('sec.families'), t('sub.families')], ['scale', t('sec.scale'), t('sub.scale')], ['weights', t('sec.weights'), t('sub.weights')]] },
    { id: 'spacing', badge: 'setup', count: function () { return t('count.tokens', { n: SPACE.length + BREAKPOINTS.length + ZINDEX.length }); },
      sections: [['scale', t('sec.scale'), t('sub.spacingScale')], ['offscale', t('sec.offscale'), t('sub.offscale')], ['breakpoints', t('sec.breakpoints'), t('sub.breakpoints')]] },
    { id: 'elevation', badge: 'edge', count: function () { return t('count.tokens', { n: RADII.length + SHADOWS.length }); },
      sections: [['radii', t('sec.radii'), t('sub.radii')], ['shadows', t('sec.shadows'), t('sub.shadows')]] },
    { id: 'motion', badge: 'edge', count: function () { return t('count.tokens', { n: DURATIONS.length + EASINGS.length }); },
      sections: [['durations', t('sec.durations'), t('sub.durations')], ['easings', t('sec.easings'), t('sub.easings')]] },
    { id: 'components', badge: 'solution', count: function () { return t('count.components', { n: COMPONENTS.length }); },
      sections: COMPONENTS.length ? COMPONENTS.map(function (c) { return [String(c.id), String(c.name || c.id), t('sub.component')]; }) : [['none', t('sec.none'), t('sub.none')]] },
    { id: 'patterns', badge: 'recap', count: function () { return t('count.patterns', { n: PATTERNS.length }); },
      sections: PATTERNS.length ? PATTERNS.map(function (p) { return [String(p.id), String(p.name || p.id), t('sub.pattern')]; }) : [['none', t('sec.none'), t('sub.none')]] },
    { id: 'drift', badge: 'finding', count: function () { return t('count.issues', { done: FINDINGS.filter(function (f) { return isFixed(fixKey(f)); }).length, n: FINDINGS.length }); },
      sections: SEVERITIES.length ? SEVERITIES.map(function (s) { return [s, t('sec.' + s), t('sub.drift')]; }) : [['clean', t('sec.clean'), t('sub.clean')]] }
  ];
  CHAPTERS.forEach(function (c) { c.name = t('ch.' + c.id); });
  var FLAT = [];
  CHAPTERS.forEach(function (c, ci) { c.sections.forEach(function (s, si) { FLAT.push({ ci: ci, si: si }); }); });

  var state = { ci: 0, si: 0, sel: null, variant: 0, simState: 'default' };
  function chapter() { return CHAPTERS[state.ci]; }
  function section() { return chapter().sections[state.si]; }
  function flatIndex() { for (var i = 0; i < FLAT.length; i++) if (FLAT[i].ci === state.ci && FLAT[i].si === state.si) return i; return 0; }
  function routeOf(ci, si) { return '#/' + encodeURIComponent(CHAPTERS[ci].id) + '/' + encodeURIComponent(CHAPTERS[ci].sections[si][0]); }

  function parseHash() {
    var m = String(location.hash || '').match(/^#\/([^/]+)(?:\/(.+))?$/);
    if (!m) return { ci: 0, si: 0 };
    var cid = decodeURIComponent(m[1]);
    var sid = m[2] ? decodeURIComponent(m[2]) : null;
    for (var ci = 0; ci < CHAPTERS.length; ci++) {
      if (CHAPTERS[ci].id !== cid) continue;
      var secs = CHAPTERS[ci].sections;
      for (var si = 0; si < secs.length; si++) if (secs[si][0] === sid) return { ci: ci, si: si };
      return { ci: ci, si: 0 };
    }
    return { ci: 0, si: 0 };
  }
  function go(ci, si, sel) {
    var target = routeOf(ci, si);
    state.pendingSel = sel || null;
    if (location.hash === target) onRoute();
    else location.hash = target;
  }
  function step(delta) {
    var i = Math.max(0, Math.min(FLAT.length - 1, flatIndex() + delta));
    go(FLAT[i].ci, FLAT[i].si);
  }
  function onRoute() {
    var r = parseHash();
    var changed = r.ci !== state.ci || r.si !== state.si;
    state.ci = r.ci;
    state.si = r.si;
    if (changed || !state.pendingSel) { state.variant = 0; state.simState = 'default'; }
    state.sel = state.pendingSel || null;
    state.pendingSel = null;
    setDrawer(false);
    render();
    var main = $('main');
    if (changed && main && main.scrollTo) main.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------------------
   * Static chrome: brand, nav pills, theme, direction, HUD
   * --------------------------------------------------------------------- */
  var ICONS = {
    tokens: '<path d="M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z"/>',
    components: '<path d="M8 1.8 14 5v6l-6 3.2L2 11V5zM2 5l6 3.2L14 5M8 8.2v6"/>',
    patterns: '<path d="M2 3.5h12M2 8h12M2 12.5h7"/>',
    drift: '<path d="M8 2 14.5 13.5h-13zM8 6.5v3M8 11.5h.01"/>',
    hard: '<path d="M5 2.5 3 13.5M11 2.5l-2 11M2.5 6h11M2 10h11"/>',
    dupes: '<circle cx="6" cy="8" r="4"/><circle cx="10" cy="8" r="4"/>',
    contrast: '<circle cx="8" cy="8" r="6"/><path d="M8 2v12A6 6 0 0 0 8 2z" fill="currentColor"/>',
    coverage: '<path d="M2.5 8.5 6 12l7.5-8"/>',
    rtl: '<path d="M2.5 5h11l-3-3M13.5 11h-11l3 3"/>'
  };
  var PAGE_ICON = '<svg class="tree-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h5.5L12.5 5v9.2H4zM9.5 1.8V5h3"/></svg>';
  var CHEV = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 2 6.5 5 3.5 8"/></svg>';
  function icon(name, size) {
    var s = size || 14;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  function initChrome() {
    document.title = PROJECT + ' · Design System Atlas';
    var words = PROJECT.split(/[\s_\-]+/).filter(Boolean);
    var brand = clear($('brand-name'));
    if (words.length > 1) {
      add(brand, document.createTextNode(words[0].charAt(0).toUpperCase() + words[0].slice(1) + ' '));
      add(brand, el('span', 'brand-hl', words.slice(1).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ')));
    } else {
      add(brand, el('span', 'brand-hl', PROJECT));
    }
    $('hamburger').setAttribute('aria-label', t('app.menu'));
    $('extracted').textContent = t('app.extracted', { date: META.date || '' });
    $('search-label').textContent = t('app.searchLabel');
    $('search').setAttribute('placeholder', t('app.searchPlaceholder'));
    $('search-kbd').textContent = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '') ? '⌘K' : 'Ctrl K';
    $('sidebar').setAttribute('aria-label', t('app.sidebarLabel'));
    $('sidebar-nav').setAttribute('aria-label', t('app.chapterLabel'));
    $('sidebar-title').textContent = t('app.course');
    $('section-total').textContent = t('app.sections', { n: FLAT.length });
    $('progress-label').textContent = t('app.progress');
    $('crumb').setAttribute('aria-label', t('app.crumbLabel'));
    $('topnav').setAttribute('aria-label', t('app.navLabel'));
    $('hud').setAttribute('aria-label', t('app.hudLabel'));
    $('tools').setAttribute('aria-label', t('app.toolsLabel'));
    $('legend').setAttribute('aria-label', t('app.legendLabel'));
    $('guide').setAttribute('aria-label', t('app.guideLabel'));
    $('tl-title').textContent = t('app.inChapter');
    $('where-title').textContent = t('app.where');
    $('changes-title').textContent = t('app.changed');
    $('tokens-title').textContent = t('app.tokensUsed');
    $('prev-label').textContent = t('app.back');
    $('fix-title').textContent = t('app.fixList');
    $('callout-label').textContent = t('callout.key');
    var hints = clear($('key-hints'));
    add(hints, el('kbd', 'kbd', '←'), el('kbd', 'kbd', '→'), document.createTextNode(' ' + t('app.keys', { k: $('search-kbd').textContent })));

    var pills = [['tokens', 0, t('nav.tokens')], ['components', 5, t('nav.components')], ['patterns', 6, t('nav.patterns')], ['drift', 7, t('nav.drift')]];
    var nav = clear($('topnav'));
    pills.forEach(function (p) {
      var a = el('a', 'nav-pill');
      a.href = routeOf(p[1], 0);
      a.setAttribute('data-ci', String(p[1]));
      a.innerHTML = icon(p[0]);
      add(a, document.createTextNode(p[2]));
      nav.appendChild(a);
    });

    var savedTheme = load(KEY_THEME, null);
    if (savedTheme === 'dark' || savedTheme === 'light') root.setAttribute('data-theme', savedTheme);
    $('theme-toggle').addEventListener('click', function () {
      var next = effectiveTheme() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      save(KEY_THEME, next);
      syncToggles();
    });
    $('dir-toggle').addEventListener('click', function () {
      root.setAttribute('dir', root.getAttribute('dir') === 'rtl' ? 'ltr' : 'rtl');
      syncToggles();
    });
    syncToggles();
    buildHud();
  }
  function effectiveTheme() {
    var th = root.getAttribute('data-theme');
    if (th) return th;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function syncToggles() {
    var dark = effectiveTheme() === 'dark';
    $('theme-toggle').setAttribute('aria-label', dark ? t('app.themeToLight') : t('app.themeToDark'));
    $('theme-toggle').setAttribute('title', dark ? t('app.themeToLight') : t('app.themeToDark'));
    var rtl = root.getAttribute('dir') === 'rtl';
    $('dir-toggle').setAttribute('aria-label', rtl ? t('app.dirToLtr') : t('app.dirToRtl'));
    $('dir-toggle').setAttribute('title', rtl ? t('app.dirToLtr') : t('app.dirToRtl'));
    $('dir-toggle').setAttribute('aria-pressed', String(rtl));
  }

  function buildHud() {
    var m = DRIFT.metrics || {};
    var coverageOk = (m.coverage || 0) >= 80;
    var list = [
      ['tokens', t('hud.tokens'), String(m.tokens || 0), (m.tokens || 0) > 0],
      ['hard', t('hud.hardCoded'), String(m.hardCoded || 0), coverageOk],
      ['dupes', t('hud.nearDupes'), String(m.nearDupes || 0), (m.nearDupes || 0) === 0],
      ['contrast', t('hud.contrast'), String(m.contrastFails || 0), (m.contrastFails || 0) === 0],
      ['coverage', t('hud.coverage'), (m.coverage || 0) + '%', coverageOk]
    ];
    if (m.rtlScore !== null && m.rtlScore !== undefined) list.push(['rtl', t('hud.rtl'), m.rtlScore + '%', m.rtlScore >= 80]);
    var hud = clear($('hud'));
    list.forEach(function (x) {
      var box = el('div', 'metric ' + (x[3] ? 'is-ok' : 'is-warn'));
      var label = el('span', 'metric-label');
      label.innerHTML = icon(x[0], 12);
      add(label, document.createTextNode(x[1]));
      add(box, label, el('span', 'metric-value', x[2]));
      hud.appendChild(box);
    });
  }

  /* ------------------------------------------------------------------------
   * Sidebar tree, crumb, head, timeline, progress
   * --------------------------------------------------------------------- */
  var collapsed = {};
  function renderTree() {
    var tree = clear($('tree'));
    CHAPTERS.forEach(function (c, ci) {
      var li = el('li', 'folder' + (ci !== state.ci && collapsed[ci] !== false ? ' is-collapsed' : ''));
      if (ci === state.ci && collapsed[ci] === true) li.classList.add('is-collapsed');
      var row = el('button', 'folder-row');
      row.type = 'button';
      row.setAttribute('aria-expanded', String(!li.classList.contains('is-collapsed')));
      row.innerHTML = '<span class="folder-chev" aria-hidden="true">' + CHEV + '</span><span class="folder-icon" aria-hidden="true"></span>';
      var fname = (ci < 9 ? '0' : '') + (ci + 1) + '. ' + c.name;
      var nameEl = el('span', 'folder-name', fname);
      nameEl.title = fname;
      add(row, nameEl, el('span', 'folder-count', c.count()));
      row.addEventListener('click', function () {
        var now = li.classList.toggle('is-collapsed');
        collapsed[ci] = now;
        row.setAttribute('aria-expanded', String(!now));
      });
      var ul = el('ul', 'tree-children');
      c.sections.forEach(function (s, si) {
        var item = el('li');
        var a = el('a', 'tree-item');
        a.href = routeOf(ci, si);
        a.innerHTML = PAGE_ICON;
        var label = el('span', null, s[1]);
        label.title = s[1];
        add(a, label);
        if (ci === state.ci && si === state.si) { a.classList.add('is-active'); a.setAttribute('aria-current', 'page'); }
        item.appendChild(a);
        ul.appendChild(item);
      });
      add(li, row, ul);
      tree.appendChild(li);
    });
  }

  function renderFrame() {
    var c = chapter(), s = section();
    var crumb = clear($('crumb'));
    var home = el('a', null, t('app.course'));
    home.href = routeOf(0, 0);
    var chapLink = el('a', null, (state.ci < 9 ? '0' : '') + (state.ci + 1) + '. ' + c.name);
    chapLink.href = routeOf(state.ci, 0);
    var here = el('span', null, s[1]);
    here.setAttribute('aria-current', 'page');
    add(crumb, home, sep(), chapLink, sep(), here);

    $('title').textContent = s[1];
    $('subtitle').textContent = s[2];
    var tags = clear($('tags'));
    add(tags, tag('tag tag-level', '◆', META.stack || ''), tag('tag tag-steps', '☰', c.count()), tag('tag tag-time', '⏱', META.date || ''));

    var pills = $('topnav').querySelectorAll('.nav-pill');
    for (var i = 0; i < pills.length; i++) {
      var ci = Number(pills[i].getAttribute('data-ci'));
      var active = ci === state.ci || (ci === 0 && state.ci < 5);
      pills[i].classList.toggle('is-active', active);
      if (active) pills[i].setAttribute('aria-current', 'page'); else pills[i].removeAttribute('aria-current');
    }

    var ol = clear($('timeline'));
    c.sections.forEach(function (sec, si) {
      var li = el('li', si < state.si ? 'is-passed' : si === state.si ? 'is-current' : '');
      var b = el('button', 'tl-dot', si + 1);
      b.type = 'button';
      b.setAttribute('aria-label', t('app.sectionOf', { i: si + 1, n: c.sections.length }) + ': ' + sec[1]);
      if (si === state.si) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', function () { go(state.ci, si); });
      add(li, b, el('span', 'tl-label', sec[1]));
      ol.appendChild(li);
    });
    $('tl-count').textContent = t('app.sectionOf', { i: state.si + 1, n: c.sections.length });

    var idx = flatIndex();
    $('progress-value').textContent = (idx + 1) + ' / ' + FLAT.length;
    $('progress-bar').style.inlineSize = Math.round(((idx + 1) / FLAT.length) * 100) + '%';
    var nxt = FLAT[Math.min(FLAT.length - 1, idx + 1)];
    $('progress').href = routeOf(nxt.ci, nxt.si);
  }
  function sep() { var s = el('span', 'sep', '/'); s.setAttribute('aria-hidden', 'true'); return s; }
  function tag(cls, glyph, text) {
    var s = el('span', cls);
    var g = el('span', null, glyph);
    g.setAttribute('aria-hidden', 'true');
    return add(s, g, document.createTextNode(text));
  }

  /* ------------------------------------------------------------------------
   * Selection and the guide panel
   * --------------------------------------------------------------------- */
  function select(sel) {
    state.sel = sel;
    var picks = $('view').querySelectorAll('[data-sel]');
    for (var i = 0; i < picks.length; i++) picks[i].setAttribute('aria-pressed', String(picks[i].getAttribute('data-sel') === sel.key));
    renderGuide();
  }
  function pick(cls, sel, label) {
    var b = el('button', 'pick' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.setAttribute('data-sel', sel.key);
    b.setAttribute('aria-pressed', String(!!(state.sel && state.sel.key === sel.key)));
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', function () { select(sel); });
    return b;
  }

  function changeItem(kind, text) {
    var li = el('li');
    var chip = el('span', kind === 'add' ? 'chg-add' : kind === 'del' ? 'chg-del' : 'chg-mod', kind === 'add' ? '+' : kind === 'del' ? '−' : '~');
    chip.setAttribute('aria-label', kind === 'add' ? 'added' : kind === 'del' ? 'removed' : 'modified');
    return add(li, chip, el('span', null, text));
  }

  function renderGuide() {
    var d = state.sel ? describe(state.sel) : sectionGuide();
    var c = chapter();
    var idx = flatIndex();
    $('step-count').textContent = t('app.stepCount', { i: state.si + 1, n: c.sections.length });
    var badge = $('step-badge');
    badge.className = 'badge badge-' + (d.badge || c.badge);
    badge.textContent = d.badgeText || c.name;
    $('step-title').textContent = d.title || '';
    $('step-body').textContent = d.body || '';
    var where = clear($('where-list'));
    var w = d.where || [];
    if (!w.length) where.appendChild(el('li', 'muted', t('app.noEvidence')));
    w.slice(0, 40).forEach(function (x) {
      var li = el('li');
      add(li, el('code', null, x.text));
      if (x.sub) add(li, document.createTextNode(' '), el('span', 'muted', x.sub));
      where.appendChild(li);
    });
    var ch = clear($('changes'));
    var cs = d.changes || [];
    if (!cs.length) ch.appendChild(el('li', 'muted', t('app.noChanges')));
    cs.forEach(function (x) { ch.appendChild(changeItem(x[0], x[1])); });
    var tl = clear($('token-list'));
    var toks = d.tokens || [];
    toks.forEach(function (tk) { tl.appendChild(add(el('li'), el('code', null, String(tk)))); });
    $('tokens-section').hidden = !toks.length;
    var callout = $('callout');
    callout.hidden = !d.callout;
    $('callout-text').textContent = d.callout || '';
    $('prev').disabled = idx === 0;
    var nxt = FLAT[idx + 1];
    $('next-label').textContent = nxt ? t('app.next', { title: CHAPTERS[nxt.ci].sections[nxt.si][1] }) : t('app.finish');
  }

  function sectionGuide() {
    var c = chapter(), s = section();
    var g = { title: s[1], body: s[2], where: [], changes: [] };
    if (c.id === 'color' && s[0] === 'primitives') g.callout = t('callout.primitives');
    if (c.id === 'color' && s[0] === 'contrast') {
      g.callout = t('callout.contrast');
      PAIRS.filter(function (p) { return !p.pass; }).forEach(function (p) {
        (p.evidence || []).forEach(function (e) { g.where.push({ text: e, sub: p.fg + ' on ' + p.bg + ' · ' + fmtRatio(p.ratio) + ':1' }); });
      });
    }
    if (c.id === 'components' && COMPONENTS[state.si]) return describe({ type: 'component', key: 'component:' + COMPONENTS[state.si].id, item: COMPONENTS[state.si] });
    if (c.id === 'patterns' && PATTERNS[state.si]) return describe({ type: 'pattern', key: 'pattern:' + PATTERNS[state.si].id, item: PATTERNS[state.si] });
    if (c.id === 'drift') {
      g.callout = t('callout.drift');
      FINDINGS.filter(function (f) { return f.severity === s[0]; }).forEach(function (f) {
        g.where.push({ text: f.id + ' · ' + (f.evidence[0] || ''), sub: f.rule });
      });
    }
    return g;
  }

  // Builds the guide content for one selected item.
  function describe(sel) {
    var it = sel.item;
    if (sel.type === 'primitive') {
      var roles = rolesOf(it.name);
      var changes = [];
      if (!it.declaredAs.length) changes.push(['add', t('chg.addToken', { t: 'color.primitive.' + it.name + ' = ' + it.value })]);
      it.declaredAs.slice(0, 4).forEach(function (n) { changes.push(['mod', t('chg.mapToken', { from: n, to: '{color.primitive.' + it.name + '}' })]); });
      it.members.forEach(function (mb) {
        if (mb.value === it.value) return;
        changes.push(['mod', t('chg.merge', { from: mb.value + ' (ΔE ' + mb.deltaE + ')', to: it.value })]);
        changes.push(['del', t('chg.remove', { v: mb.value })]);
      });
      var where = occurrencesOf('color', it.value);
      it.members.forEach(function (mb) { if (mb.value !== it.value) where = where.concat(occurrencesOf('color', mb.value).map(function (o) { o.sub = mb.value + ' · ' + o.sub; return o; })); });
      return { title: 'color.primitive.' + it.name, body: t('guide.primitive', { hex: it.value, n: it.count, roles: roles.length ? t('guide.roles', { r: roles.join(', ') }) : t('guide.noRoles') }), where: where, changes: changes, badgeText: it.value };
    }
    if (sel.type === 'semantic') {
      var ch2 = [['add', t('chg.addToken', { t: 'color.semantic.' + it.role + ' → {color.primitive.' + it.primitive + '}' })]];
      if (it.dark) ch2.push(['add', t('chg.darkAdd', { v: '{color.primitive.' + it.dark.primitive + '} ' + it.dark.value })]);
      else ch2.push(['mod', t('chg.darkMissing')]);
      if (it.token) ch2.push(['mod', t('chg.mapToken', { from: it.token, to: 'color.semantic.' + it.role })]);
      return { title: 'color.semantic.' + it.role, body: t('guide.semantic', { reason: it.reason }), where: (it.evidence || []).map(function (e) { return { text: e, sub: it.token || '' }; }).concat(occurrencesOf('color', it.value)), changes: ch2, callout: it.dark ? null : t('callout.missingDark'), badge: it.source === 'declared' ? 'flow' : 'edge', badgeText: it.source === 'declared' ? t('view.declared') : t('view.inferred') };
    }
    if (sel.type === 'pair') {
      var f = findingFor('contrast', function (x) { return x.data && x.data.fg === it.fg && x.data.bg === it.bg && x.data.mode === it.mode; });
      var ch3 = f ? [['mod', t('chg.suggest', { v: f.data.suggestion, r: fmtRatio(f.data.suggestionRatio) })]] : [];
      return { title: it.fg + ' on ' + it.bg, body: (it.pass ? t('guide.pairPass', { r: fmtRatio(it.ratio), q: it.required }) : t('guide.pairFail', { r: fmtRatio(it.ratio), q: it.required })) + (f ? ' ' + f.fix : ''), where: (it.evidence || []).map(function (e) { return { text: e, sub: it.mode }; }), changes: ch3, badge: it.pass ? 'flow' : 'finding', badgeText: (it.pass ? 'AA ✓ ' : 'AA ✗ ') + fmtRatio(it.ratio) };
    }
    if (sel.type === 'token') {
      return { title: it.path, body: t('guide.token', { path: it.path, value: it.display, n: it.count || 0 }), where: it.where || [], changes: it.changes || [['add', t('chg.addToken', { t: it.path + ' = ' + it.display })]], badgeText: it.display };
    }
    if (sel.type === 'component') {
      var literals = componentLiterals(it);
      var chc = [];
      (it.missingStates || []).forEach(function (s) { chc.push(['add', t('chg.compState', { s: s === 'focus' ? 'focus-visible' : String(s) })]); });
      literals.slice(0, 12).forEach(function (lv) {
        chc.push(['mod', lv.token ? t('chg.compToken', { v: lv.value, t: lv.token }) : t('chg.compNewToken', { v: lv.value, c: lv.category })]);
      });
      var copies = Number(it.copies) || 0;
      var usages = Number(it.usages) || 0;
      if (copies > 0) chc.push(['del', t('chg.compMerge', { n: copies, name: String(it.name || it.id) })]);
      var u = [t('view.usages', { n: usages }), t('view.copies', { n: copies })].join(' · ');
      var key = copies > 0 ? t('callout.compCopies', { n: copies, kind: String(it.kind || 'component') })
        : literals.length >= 3 ? t('callout.compLiterals', { h: literals.length })
        : usages >= 2 ? t('callout.compHealthy', { u: usages })
        : t('callout.compOnce', { u: usages });
      return { title: String(it.name || it.id), body: t('guide.component', { kind: String(it.kind || 'other'), v: (it.variants || []).length, u: u }), where: (it.evidence || []).map(function (e) { return { text: String(e) }; }), changes: chc, tokens: (it.tokens || []).map(String), callout: key, badge: 'solution', badgeText: String(it.kind || 'other') };
    }
    if (sel.type === 'pattern') {
      var ev = it.evidence || [];
      return { title: String(it.name || it.id), body: t('guide.pattern', { d: String(it.description || '') }), where: ev.map(function (e) { return { text: String(e) }; }), changes: [], callout: ev.length ? t('callout.pattern', { n: ev.length }) : null, badge: 'recap', badgeText: t('search.pattern') };
    }
    if (sel.type === 'finding') {
      var chf = [];
      var data = it.data || {};
      if (it.rule === 'near-duplicate' && data.members) {
        data.members.forEach(function (mb) { if (mb.value !== data.canonical) chf.push(['del', mb.value + ' (' + mb.count + '×)']); });
        chf.push(['add', String(data.canonical)]);
      } else if (it.rule === 'contrast' && data.suggestion) {
        chf.push(['mod', data.fg + ' → ' + data.suggestion + ' (' + fmtRatio(data.suggestionRatio) + ':1)']);
      } else {
        if (it.before) chf.push(['del', t('chg.before', { v: it.before })]);
        if (it.after) chf.push(['add', t('chg.after', { v: it.after })]);
      }
      return { title: it.id + ' · ' + it.title, body: it.fix, where: (it.evidence || []).map(function (e) { return { text: String(e), sub: it.rule }; }), changes: chf, badge: 'finding', badgeText: it.severity + ' · ' + it.rule };
    }
    return { title: '', body: '' };
  }
  // The token a literal value should become: an exact token first, then the
  // canonical value of a near-duplicate or off-scale finding, then nothing.
  var TOKEN_GROUP = { spacing: 'space', radius: 'radius', fontSize: 'font.size', fontWeight: 'font.weight', lineHeight: 'font.lineHeight', shadow: 'shadow', duration: 'duration', easing: 'easing', zIndex: 'zIndex', breakpoint: 'breakpoint' };
  function exactToken(category, value) {
    if (category === 'color') {
      for (var i = 0; i < SEMANTIC.length; i++) if (SEMANTIC[i].value === value) return 'color.semantic.' + SEMANTIC[i].role;
      for (var j = 0; j < PRIMS.length; j++) if (PRIMS[j].value === value) return 'color.primitive.' + PRIMS[j].name;
      return null;
    }
    var path = TOKEN_GROUP[category];
    if (!path) return null;
    var node = path.split('.').reduce(function (n, k) { return n && n[k]; }, TOKENS);
    var hit = null;
    entries(node).forEach(function (e) { if (!hit && e[1] && String(e[1].$value) === String(value)) hit = path + '.' + e[0]; });
    return hit;
  }
  function tokenForLiteral(category, value) {
    var direct = exactToken(category, value);
    if (direct) return direct;
    for (var i = 0; i < FINDINGS.length; i++) {
      var d = FINDINGS[i].data || {};
      if (d.category !== category) continue;
      var target = null;
      if (FINDINGS[i].rule === 'near-duplicate' && (d.members || []).some(function (m) { return m.value === value; })) target = d.canonical;
      if (FINDINGS[i].rule === 'off-scale' && d.value === value) target = d.suggestion;
      if (target && target !== value) {
        var tk = exactToken(category, target);
        if (tk) return tk;
      }
    }
    return null;
  }
  // Hard-coded values that occur in the files named by a component's evidence.
  function componentLiterals(comp) {
    var files = {};
    (comp.evidence || []).forEach(function (e) { files[String(e).replace(/:\d+$/, '')] = 1; });
    var out = [];
    var seen = {};
    Object.keys(VALUES).sort().forEach(function (category) {
      (VALUES[category] || []).forEach(function (v) {
        var hit = (v.occurrences || []).some(function (o) { return files[o.file] && !o.tokenized; });
        if (!hit || seen[category + v.normalized]) return;
        seen[category + v.normalized] = 1;
        out.push({ category: category, value: v.normalized, token: tokenForLiteral(category, v.normalized) });
      });
    });
    return out;
  }
  function findingFor(rule, test) {
    for (var i = 0; i < FINDINGS.length; i++) if (FINDINGS[i].rule === rule && test(FINDINGS[i])) return FINDINGS[i];
    return null;
  }

  /* ------------------------------------------------------------------------
   * Stage views
   * --------------------------------------------------------------------- */
  // The chip on a primitive swatch. A color only gets a pass or fail verdict
  // when there is text to judge:
  //   1. it appears in real text/background pairs (as fg or bg): show the
  //      worst of those pairs. Near-duplicates merged into it do not count;
  //      their pairs are shown on their own findings;
  //   2. otherwise, if it is a text-role color (ink, muted, accent, status, or
  //      used as a text color): measure it against surface.paper;
  //   3. otherwise it is a surface, border or fill: show a neutral chip.
  var TEXT_ROLE = /^(ink|muted|accent(\.|$)|danger|success|warning|info|error)/;
  function primitiveChip(p) {
    var values = [p.value];
    var worst = null;
    PAIRS.forEach(function (pr) {
      if (values.indexOf(pr.fg) === -1 && values.indexOf(pr.bg) === -1) return;
      var margin = pr.ratio - (pr.required || 4.5);
      if (!worst || margin < worst.margin) worst = { pair: pr, margin: margin };
    });
    var chip;
    if (worst) {
      var pr = worst.pair;
      var pass = pr.ratio >= (pr.required || 4.5);
      var other = values.indexOf(pr.fg) !== -1 ? pr.bg : pr.fg;
      var where = (pr.evidence && pr.evidence[0]) || '';
      chip = el('span', 'aa-chip ' + (pass ? 'is-pass' : 'is-fail'), (pass ? 'AA ✓ ' : 'AA ✗ ') + fmtRatio(pr.ratio));
      var label = t('view.chipPair', { fg: pr.fg, bg: pr.bg, r: fmtRatio(pr.ratio), q: pr.required || 4.5, where: where, other: other });
      chip.title = label;
      chip.setAttribute('aria-label', label);
      return chip;
    }
    var entry = valueEntry('color', p.value);
    var textUse = entry && entry.roles && entry.roles.text > 0;
    var textRole = rolesOf(p.name).some(function (r) { return TEXT_ROLE.test(r); });
    if (textRole || textUse) {
      var r = contrast(p.value, PAPER);
      var ok = r !== null && r >= 4.5;
      chip = el('span', 'aa-chip ' + (ok ? 'is-pass' : 'is-fail'), (ok ? 'AA ✓ ' : 'AA ✗ ') + fmtRatio(r));
      var lbl = t('view.chipPaper', { fg: p.value, bg: PAPER, r: fmtRatio(r) });
      chip.title = lbl;
      chip.setAttribute('aria-label', lbl);
      return chip;
    }
    chip = el('span', 'aa-chip is-neutral', t('view.noTextPair'));
    chip.title = t('view.noTextPairTitle');
    chip.setAttribute('aria-label', t('view.noTextPairTitle'));
    return chip;
  }
  function note(view, text) { view.appendChild(el('p', 'view-note', text)); }
  function empty(view) { view.appendChild(el('div', 'empty-note', t('view.empty'))); }
  function legend(text) { clear($('legend')).appendChild(el('span', null, text)); }

  function tokenSel(path, display, count, where, changes) {
    return { type: 'token', key: 'token:' + path, item: { path: path, display: display, count: count, where: where, changes: changes } };
  }

  var VIEWS = {
    'color/primitives': function (view) {
      note(view, t('view.primitivesNote', { n: PRIMS.length }));
      if (!PRIMS.length) return empty(view);
      var grid = el('div', 'swatch-grid');
      PRIMS.forEach(function (p) {
        var sel = { type: 'primitive', key: 'primitive:' + p.name, item: p };
        var card = pick('', sel, p.name + ' ' + p.value);
        var block = swatch(el('span', 'chip-block'), p.value);
        var dk = darkOfPrimitive(p.name);
        if (dk) { var d = swatch(el('span', 'dark-pair'), dk); d.title = t('view.dark') + ' ' + dk; block.appendChild(d); }
        var chip = primitiveChip(p);
        // The card is a button with its own label, so the chip's label is
        // folded into it for screen readers.
        card.setAttribute('aria-label', p.name + ' ' + p.value + ' — ' + chip.textContent + ': ' + chip.getAttribute('aria-label'));
        var row = add(el('span', 'row-between'), el('span', 'mono-sm', p.value), chip);
        add(card, block, el('span', 'title', p.name), row);
        var roles = rolesOf(p.name);
        if (roles.length) { var rr = el('span', 'cluster'); roles.forEach(function (r) { rr.appendChild(el('span', 'role-tag', r)); }); card.appendChild(rr); }
        card.appendChild(el('span', 'mono-sm', t('app.usesTok', { n: p.count, t: p.tokenized })));
        grid.appendChild(card);
      });
      view.appendChild(grid);
      legend(t('legend.color'));
    },
    'color/semantic': function (view) {
      note(view, t('view.semanticNote', { n: SEMANTIC.length }));
      if (!SEMANTIC.length) return empty(view);
      var grid = el('div', 'sem-grid');
      SEMANTIC.forEach(function (s) {
        var card = pick('', { type: 'semantic', key: 'semantic:' + s.role, item: s }, s.role);
        var sw = el('span', 'sem-swatches');
        var l = add(el('span'), swatch(el('span', 'chip-block'), s.value), el('span', 'label', t('view.light') + ' ' + s.value));
        var dkv = s.dark ? s.dark.value : null;
        var dblock = el('span', 'chip-block');
        if (dkv) swatch(dblock, dkv); else dblock.style.setProperty('background', 'repeating-linear-gradient(45deg, transparent 0 6px, var(--line) 6px 8px)');
        var dd = add(el('span'), dblock, el('span', 'label', t('view.dark') + ' ' + (dkv || '—')));
        add(sw, l, dd);
        var head = add(el('span', 'row-between'), el('span', 'title', s.role), el('span', 'badge ' + (s.source === 'declared' ? 'badge-flow' : 'badge-edge'), s.source === 'declared' ? t('view.declared') : t('view.inferred')));
        add(card, head, sw, el('span', 'mono-sm', s.token || s.reason));
        grid.appendChild(card);
      });
      view.appendChild(grid);
      legend(t('legend.semantic'));
    },
    'color/dark': function (view) {
      if (!SEMANTIC.length) return empty(view);
      var list = el('div', 'pair-list');
      SEMANTIC.forEach(function (s) {
        var card = pick('pair-row', { type: 'semantic', key: 'semantic:' + s.role, item: s }, s.role);
        var lightS = el('span', 'pair-sample', 'Aa · ' + s.value);
        swatch(lightS, s.value);
        lightS.style.setProperty('color', contrast('#ffffff', s.value) > contrast('#000000', s.value) ? '#ffffff' : '#000000');
        var darkS = el('span', 'pair-sample', s.dark ? 'Aa · ' + s.dark.value : t('view.lightOnly'));
        if (s.dark) { swatch(darkS, s.dark.value); darkS.style.setProperty('color', contrast('#ffffff', s.dark.value) > contrast('#000000', s.dark.value) ? '#ffffff' : '#000000'); }
        var status = el('span', 'aa-chip ' + (s.dark ? 'is-pass' : 'is-fail'), s.dark ? t('view.darkOk') : t('view.lightOnly'));
        add(card, add(el('span'), el('span', 'title', s.role), lightS), darkS, status);
        list.appendChild(card);
      });
      view.appendChild(list);
      legend(t('legend.dark'));
    },
    'color/contrast': function (view) {
      var fails = PAIRS.filter(function (p) { return !p.pass; }).length;
      note(view, t('view.contrastNote', { n: PAIRS.length, f: fails }));
      if (!PAIRS.length) return empty(view);
      var list = el('div', 'pair-list');
      PAIRS.slice().sort(function (a, b) { return (a.pass === b.pass ? 0 : a.pass ? 1 : -1) || a.ratio - b.ratio; }).forEach(function (p, i) {
        var card = pick('pair-row', { type: 'pair', key: 'pair:' + i + ':' + p.fg + p.bg + p.mode, item: p }, p.fg + ' on ' + p.bg);
        var sample = el('span', 'pair-sample', 'Aa · ' + t('view.sampleText'));
        swatch(sample, p.bg);
        if (isHex(p.fg)) sample.style.setProperty('color', p.fg);
        var chip = el('span', 'aa-chip ' + (p.pass ? 'is-pass' : 'is-fail'), (p.pass ? 'AA ✓ ' : 'AA ✗ ') + fmtRatio(p.ratio));
        add(card, sample, el('span', 'mono-sm', p.fg + ' / ' + p.bg + ' · ' + p.mode + (p.large ? ' · large' : '')), chip);
        list.appendChild(card);
      });
      view.appendChild(list);
      legend(t('legend.contrast'));
    },
    'type/families': function (view) {
      if (!FAMILIES.length) return empty(view);
      var list = el('div', 'pair-list');
      FAMILIES.forEach(function (f) {
        var stack = Array.isArray(f.value) ? f.value.map(function (x) { return /\s/.test(x) ? '"' + x + '"' : x; }).join(', ') : String(f.value);
        var card = pick('', tokenSel('font.family.' + f.key, stack, f.usage.count, (f.usage.evidence || []).map(function (e) { return { text: e }; })), f.key);
        var sample = el('span', 'family-sample', t('view.sampleText'));
        setStyle(sample, 'font-family', stack);
        add(card, add(el('span', 'row-between'), el('span', 'title', 'font.family.' + f.key), el('span', 'mono-sm', t('app.uses', { n: f.usage.count || 0 }))), sample, el('span', 'mono-sm', stack));
        list.appendChild(card);
      });
      view.appendChild(list);
    },
    'type/scale': function (view) {
      var ts = ANALYSIS.typeScale;
      if (ts) note(view, t('view.typeNote', { m: ts.medianRatio, r: ts.ratio, name: ts.name, base: ts.base }));
      if (!SIZES.length) return empty(view);
      var ramp = el('div', 'ramp');
      SIZES.slice().reverse().forEach(function (s, i, arr) {
        var smaller = arr[i + 1];
        var ratio = smaller ? '×' + (px(s.value) / px(smaller.value)).toFixed(3) : '';
        var card = pick('ramp-row', tokenSel('font.size.' + s.key, s.value, s.usage.count, (s.usage.evidence || []).map(function (e) { return { text: e }; })), s.key + ' ' + s.value);
        var label = add(el('span'), el('span', 'title', s.key + ' · ' + s.value), document.createElement('br'), el('span', 'mono-sm', [ratio, t('app.uses', { n: s.usage.count || 0 })].filter(Boolean).join(' · ')));
        var sample = el('span', 'sample', t('view.rampText'));
        sample.style.setProperty('font-size', Math.min(px(s.value) || 16, 72) + 'px');
        add(card, label, sample);
        ramp.appendChild(card);
      });
      view.appendChild(ramp);
    },
    'type/weights': function (view) {
      if (!WEIGHTS.length && !LEADINGS.length) return empty(view);
      var grid = el('div', 'weight-grid');
      WEIGHTS.forEach(function (w) {
        var card = pick('', tokenSel('font.weight.' + w.key, String(w.value), w.usage.count), w.key);
        var s = el('span', 'family-sample', 'Aa Bb 123');
        setStyle(s, 'font-weight', String(w.value));
        add(card, s, el('span', 'title', w.key + ' · ' + w.value), el('span', 'mono-sm', t('app.uses', { n: w.usage.count || 0 })));
        grid.appendChild(card);
      });
      LEADINGS.forEach(function (l) {
        var card = pick('', tokenSel('font.lineHeight.' + l.key, String(l.value), l.usage.count), l.key);
        var s = el('span', 'leading-sample', t('view.sampleText') + '. ' + t('view.sampleText') + '.');
        setStyle(s, 'line-height', String(l.value));
        setStyle(s, '--lh', /^\d*\.?\d+$/.test(String(l.value)) ? String(l.value) : '1.5');
        add(card, s, el('span', 'title', 'line-height ' + l.value), el('span', 'mono-sm', t('app.uses', { n: l.usage.count || 0 })));
        grid.appendChild(card);
      });
      view.appendChild(grid);
    },
    'spacing/scale': function (view) {
      var sp = ANALYSIS.spacing || {};
      note(view, t('view.spacingNote', { base: sp.base || 4, s: Math.round((sp.share4 || 0) * 100) }));
      var list = (VALUES.spacing || []).slice().sort(function (a, b) { return px(a.normalized) - px(b.normalized); });
      if (!list.length) return empty(view);
      var off = {};
      (sp.offScale || []).forEach(function (o) { off[o.value] = o.suggestion; });
      var near = {};
      ((ANALYSIS.clusters || {}).spacing || []).forEach(function (c) { c.members.forEach(function (m) { if (m !== c.canonical) near[m] = c.canonical; }); });
      var tokenFor = {};
      SPACE.forEach(function (s) { tokenFor[s.value] = 'space.' + s.key; });
      var max = Math.max.apply(null, list.map(function (v) { return px(v.normalized) || 0; }).concat([1]));
      var ruler = el('div', 'ruler');
      list.forEach(function (v) {
        var bad = off[v.normalized] || near[v.normalized];
        var where = v.occurrences.map(function (o) { return { text: o.file + ':' + o.line, sub: o.property }; });
        var changes = off[v.normalized] ? [['mod', v.normalized + ' → ' + off[v.normalized]]] : near[v.normalized] ? [['mod', v.normalized + ' → ' + near[v.normalized]]] : [];
        var card = pick('ruler-row' + (bad ? ' is-off' : ''), tokenSel(tokenFor[v.normalized] || 'spacing ' + v.normalized, v.normalized, v.count, where, changes.length ? changes : null), v.normalized);
        var bar = el('span', 'ruler-bar');
        bar.style.inlineSize = Math.max(1, Math.round((px(v.normalized) / max) * 100)) + '%';
        var label = add(el('span'), el('span', 'title', v.normalized), document.createElement('br'), el('span', 'mono-sm flag', off[v.normalized] ? t('view.offScale') : near[v.normalized] ? t('view.near', { v: near[v.normalized] }) : tokenFor[v.normalized] || ''));
        add(card, label, add(el('span'), bar), el('span', 'mono-sm', t('app.uses', { n: v.count })));
        ruler.appendChild(card);
      });
      view.appendChild(ruler);
      legend(t('legend.spacing'));
    },
    'spacing/offscale': function (view) {
      var list = FINDINGS.filter(function (f) { return f.rule === 'off-scale' || (f.rule === 'near-duplicate' && f.data && (f.data.category === 'spacing' || f.data.category === 'radius')); });
      if (!list.length) return empty(view);
      var cards = el('div', 'card-list');
      list.forEach(function (f) { cards.appendChild(findingCard(f)); });
      view.appendChild(cards);
      legend(t('legend.spacing'));
    },
    'spacing/breakpoints': function (view) {
      if (!BREAKPOINTS.length && !ZINDEX.length) return empty(view);
      if (BREAKPOINTS.length) {
        var max = px(BREAKPOINTS[BREAKPOINTS.length - 1].value) * 1.1;
        var track = el('div', 'bp-track');
        BREAKPOINTS.forEach(function (b) {
          var mark = pick('bp-mark', tokenSel('breakpoint.' + b.key, b.value, b.usage.count), b.key);
          mark.style.insetInlineStart = Math.round((px(b.value) / max) * 100) + '%';
          add(mark, el('span', 'title', b.key), el('span', 'mono-sm', b.value));
          track.appendChild(mark);
        });
        view.appendChild(track);
      }
      if (ZINDEX.length) {
        view.appendChild(el('p', 'eyebrow', t('view.zIndex')));
        var row = el('div', 'cluster');
        ZINDEX.forEach(function (z) {
          var card = pick('', tokenSel('zIndex.' + z.key, String(z.value), z.usage.count), 'z ' + z.value);
          add(card, el('span', 'title', 'z-index ' + z.value), el('span', 'mono-sm', t('app.uses', { n: z.usage.count || 0 })));
          row.appendChild(card);
        });
        view.appendChild(row);
      }
    },
    'elevation/radii': function (view) {
      if (!RADII.length) return empty(view);
      var grid = el('div', 'sample-grid');
      RADII.forEach(function (r) {
        var card = pick('', tokenSel('radius.' + r.key, r.value, r.usage.count, occurrencesOf('radius', r.value)), r.key);
        var box = el('span', 'radius-box');
        setStyle(box, 'border-radius', px(r.value) >= 9999 ? '999px' : r.value);
        add(card, box, el('span', 'title', 'radius.' + r.key + ' · ' + r.value), el('span', 'mono-sm', t('app.uses', { n: r.usage.count || 0 })));
        grid.appendChild(card);
      });
      view.appendChild(grid);
    },
    'elevation/shadows': function (view) {
      if (!SHADOWS.length) return empty(view);
      var stage = el('div', 'shadow-stage');
      var grid = el('div', 'sample-grid');
      SHADOWS.forEach(function (s) {
        var css = String(s.usage.css || '');
        var card = pick('', tokenSel('shadow.' + s.key, css, s.usage.count, occurrencesOf('shadow', css)), s.key);
        var box = el('span', 'shadow-box', 'shadow.' + s.key);
        setStyle(box, 'box-shadow', css);
        add(card, box, el('span', 'mono-sm', css), el('span', 'mono-sm', t('app.uses', { n: s.usage.count || 0 })));
        grid.appendChild(card);
      });
      stage.appendChild(grid);
      view.appendChild(stage);
    },
    'motion/durations': function (view) {
      if (!DURATIONS.length) return empty(view);
      var list = el('div', 'motion-list');
      DURATIONS.forEach(function (d) {
        var card = pick('', tokenSel('duration.' + d.key, d.value, d.usage.count, occurrencesOf('duration', d.value)), d.key);
        var track = el('span', 'motion-track');
        var dot = el('span', 'motion-dot');
        setStyle(dot, '--dur', String(Math.max(px(String(d.value).replace('ms', 'px')) || 300, 80) * 3) + 'ms');
        track.appendChild(dot);
        add(card, add(el('span', 'row-between'), el('span', 'title', d.value), el('span', 'mono-sm', t('app.uses', { n: d.usage.count || 0 }))), track);
        list.appendChild(card);
      });
      view.appendChild(list);
      legend(t('legend.motion'));
    },
    'motion/easings': function (view) {
      if (!EASINGS.length) return empty(view);
      var list = el('div', 'motion-list');
      EASINGS.forEach(function (e) {
        var css = String(e.usage.css || (Array.isArray(e.value) ? 'cubic-bezier(' + e.value.join(', ') + ')' : e.value));
        var card = pick('', tokenSel('easing.' + e.key, css, e.usage.count, occurrencesOf('easing', css)), e.key);
        var track = el('span', 'motion-track');
        var dot = el('span', 'motion-dot');
        setStyle(dot, '--dur', '1400ms');
        setStyle(dot, '--ease', css);
        track.appendChild(dot);
        add(card, add(el('span', 'row-between'), el('span', 'title', e.key), el('span', 'mono-sm', css)), track);
        list.appendChild(card);
      });
      view.appendChild(list);
      legend(t('legend.motion'));
    }
  };

  function findingCard(f) {
    var card = pick('finding-card' + (isFixed(fixKey(f)) ? ' is-fixed' : ''), { type: 'finding', key: 'finding:' + f.id, item: f }, f.id + ' ' + f.title);
    var row = add(el('span', 'row'), el('span', 'badge badge-finding', f.id), el('span', 'badge', f.rule), el('span', 'badge ' + (f.severity === 'high' ? 'badge-recap' : f.severity === 'med' ? 'badge-setup' : 'badge-flow'), f.severity));
    if (isFixed(fixKey(f))) row.appendChild(el('span', 'badge badge-solution', '✓ ' + t('view.fixed')));
    add(card, row, el('span', 'title', f.title));
    var data = f.data || {};
    if (f.rule === 'near-duplicate' && data.category === 'color' && data.members) {
      var merge = el('span', 'merge-row');
      data.members.forEach(function (m) {
        if (m.value === data.canonical) return;
        var s = swatch(el('span', 'mini-swatch is-member'), m.value);
        s.title = m.value + ' · ' + m.count + '× · ΔE ' + m.deltaE;
        merge.appendChild(s);
      });
      var arrow = el('span', 'merge-arrow flip-rtl', '→');
      arrow.setAttribute('aria-hidden', 'true');
      var canon = swatch(el('span', 'mini-swatch is-canonical'), data.canonical);
      canon.title = data.canonical;
      add(merge, arrow, canon, el('span', 'mono-sm', data.canonical));
      card.appendChild(merge);
    } else if (f.rule === 'contrast' && data.fg && data.bg) {
      var ba = el('span', 'ba-grid');
      var before = swatch(el('span', 'pair-sample', 'Aa ' + fmtRatio(data.ratio) + ':1'), data.bg);
      if (isHex(data.fg)) before.style.setProperty('color', data.fg);
      var after = swatch(el('span', 'pair-sample', 'Aa ' + fmtRatio(data.suggestionRatio) + ':1'), data.bg);
      if (isHex(data.suggestion)) after.style.setProperty('color', data.suggestion);
      var ar = el('span', 'merge-arrow flip-rtl', '→');
      ar.setAttribute('aria-hidden', 'true');
      add(ba, before, ar, after);
      add(card, ba, el('span', 'mono-sm', data.fg + ' → ' + data.suggestion + ' on ' + data.bg));
    } else if (f.before || f.after) {
      var g = el('span', 'ba-grid');
      var a2 = el('span', 'merge-arrow flip-rtl', '→');
      a2.setAttribute('aria-hidden', 'true');
      add(g, el('span', 'code-chip', f.before || '—'), a2, el('span', 'code-chip', f.after || '—'));
      card.appendChild(g);
    }
    if (f.evidence && f.evidence.length) card.appendChild(el('span', 'mono-sm', f.evidence[0] + (f.evidence.length > 1 ? ' +' + (f.evidence.length - 1) : '')));
    return card;
  }

  // Default look of each component kind, built from the semantic tokens.
  function defaultsFor(kind) {
    var card = (semByRole['surface.card'] && semByRole['surface.card'].value) || PAPER;
    var line = (semByRole.line && semByRole.line.value) || '#d4d4d4';
    var base = { background: card, color: INK, borderColor: line, radius: '8px', paddingInline: '14px', paddingBlock: '8px', fontSize: '14px', fontWeight: '500', shadow: 'none' };
    if (kind === 'button') return Object.assign(base, { background: ACCENT, color: '#ffffff', borderColor: ACCENT, fontWeight: '600' });
    if (kind === 'input') return Object.assign(base, { background: PAPER, radius: '6px', paddingInline: '12px' });
    if (kind === 'badge') return Object.assign(base, { radius: '999px', paddingInline: '10px', paddingBlock: '2px', fontSize: '12px' });
    if (kind === 'card' || kind === 'modal') return Object.assign(base, { radius: '12px', paddingInline: '16px', paddingBlock: '16px' });
    return base;
  }
  function applyStyle(node, style, mode) {
    var map = { background: 'background', color: 'color', radius: 'border-radius', paddingInline: 'padding-inline', paddingBlock: 'padding-block', fontSize: 'font-size', fontWeight: 'font-weight', shadow: 'box-shadow' };
    Object.keys(map).forEach(function (k) { if (style[k] !== undefined && style[k] !== null && style[k] !== '') setStyle(node, map[k], resolve(style[k], mode)); });
    var bc = resolve(style.borderColor, mode);
    if (safeCss(bc)) { node.style.setProperty('border', '1px solid'); setStyle(node, 'border-color', bc); }
  }
  function renderComponent(view, tools, c) {
    var variants = Array.isArray(c.variants) && c.variants.length ? c.variants : [{ name: t('view.default'), style: {} }];
    if (state.variant >= variants.length) state.variant = 0;
    var vg = add(el('span', 'tool-group'), el('span', 'eyebrow', t('view.variant')));
    variants.forEach(function (v, i) {
      var b = el('button', 'btn-ghost', String(v.name || i + 1));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === state.variant));
      b.addEventListener('click', function () { state.variant = i; renderView(); });
      vg.appendChild(b);
    });
    var sg = add(el('span', 'tool-group'), el('span', 'eyebrow', t('view.state')));
    ['default', 'hover', 'focus', 'disabled', 'active'].forEach(function (s) {
      var b = el('button', 'btn-ghost', s === 'default' ? t('view.default') : s);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(s === state.simState));
      b.addEventListener('click', function () { state.simState = s; renderView(); });
      sg.appendChild(b);
    });
    add(tools, vg, sg);

    var variant = variants[state.variant];
    var style = Object.assign({}, defaultsFor(c.kind), variant.style || {});
    var mode = effectiveTheme();
    var stageBox = el('div', 'comp-stage');
    var wrap = el('div');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', String(c.name || c.id) + ' · ' + String(variant.name || '') + ' · ' + state.simState);
    var sample = buildSample(c.kind, String(c.name || c.id), String(variant.name || ''));
    sample.classList.add('sim');
    applyStyle(sample, style, mode);
    var missing = (c.missingStates || []).map(String);
    if (state.simState !== 'default') {
      if (state.simState === 'focus' && missing.indexOf('focus') !== -1) sample.classList.add('sim-focus-missing');
      else sample.classList.add('sim-' + state.simState);
    }
    wrap.appendChild(sample);
    stageBox.appendChild(wrap);
    if (state.simState !== 'default' && missing.indexOf(state.simState) !== -1) stageBox.appendChild(el('span', 'missing-note', t('view.missingState', { s: state.simState })));
    view.appendChild(stageBox);
    var meta = el('div', 'comp-meta');
    add(meta, el('span', 'badge badge-solution', String(c.kind || 'other')), tag('tag', '↻', t('view.usages', { n: c.usages || 0 })), tag('tag', '⧉', t('view.copies', { n: c.copies || 0 })));
    (c.tokens || []).forEach(function (tk) { meta.appendChild(el('span', 'role-tag', String(tk))); });
    view.appendChild(meta);
    legend(t('legend.component'));
  }
  function buildSample(kind, name, variantName) {
    var label = variantName && variantName !== t('view.default') ? variantName : name;
    var n;
    if (kind === 'button') { n = el('span', null, label); n.style.display = 'inline-flex'; return n; }
    if (kind === 'input') { n = el('span', null, 'you@example.com'); n.style.display = 'inline-block'; n.style.inlineSize = '240px'; n.style.opacity = '.85'; return n; }
    if (kind === 'badge') { n = el('span', null, label); n.style.display = 'inline-flex'; return n; }
    if (kind === 'card' || kind === 'modal') {
      n = el('div');
      n.style.inlineSize = '260px';
      add(n, el('strong', null, name), el('p', null, t('view.sampleText') + '.'));
      if (kind === 'modal') { var f = el('div', 'cluster'); add(f, el('span', 'tag', 'Cancel'), el('span', 'tag tag-level', 'OK')); n.appendChild(f); }
      return n;
    }
    if (kind === 'nav' || kind === 'tabs') {
      n = el('div', 'sample-nav');
      ['One', 'Two', 'Three'].forEach(function (x, i) {
        var s = el('span', null, x);
        if (i === 0) { s.style.fontWeight = '800'; if (kind === 'tabs') s.style.borderBlockEnd = '2px solid currentColor'; }
        n.appendChild(s);
      });
      return n;
    }
    if (kind === 'table') {
      n = el('table', 'sample-table');
      var tr = el('tr');
      add(tr, el('th', null, 'Item'), el('th', null, 'Qty'));
      var tr2 = el('tr');
      add(tr2, el('td', null, name), el('td', null, '1'));
      add(n, tr, tr2);
      return n;
    }
    if (kind === 'toast') { n = el('div', null, '✓ ' + label); n.style.display = 'inline-flex'; return n; }
    n = el('div', null, label);
    n.style.display = 'inline-block';
    return n;
  }

  function renderView() {
    var view = clear($('view'));
    var tools = clear($('tools'));
    clear($('legend'));
    var c = chapter(), s = section();
    var fn = VIEWS[c.id + '/' + s[0]];
    if (fn) fn(view);
    else if (c.id === 'components') {
      var comp = COMPONENTS[state.si];
      if (comp) renderComponent(view, tools, comp); else view.appendChild(el('div', 'empty-note', t('sub.none')));
    } else if (c.id === 'patterns') {
      var p = PATTERNS[state.si];
      if (!p) view.appendChild(el('div', 'empty-note', t('sub.none')));
      else {
        var card = pick('finding-card', { type: 'pattern', key: 'pattern:' + p.id, item: p }, String(p.name || p.id));
        add(card, el('span', 'title', String(p.name || p.id)), el('p', null, String(p.description || '')));
        (p.evidence || []).slice(0, 8).forEach(function (e) { card.appendChild(el('code', 'mono-sm', String(e))); });
        view.appendChild(card);
      }
    } else if (c.id === 'drift') {
      var list = FINDINGS.filter(function (f) { return f.severity === s[0]; });
      if (!list.length) view.appendChild(el('div', 'empty-note', t('app.noFindings')));
      else {
        var cards = el('div', 'card-list');
        list.forEach(function (f) { cards.appendChild(findingCard(f)); });
        view.appendChild(cards);
      }
      legend(t('legend.drift'));
    }
    $('legend').hidden = !$('legend').firstChild;
    $('tools').hidden = !$('tools').firstChild;
  }

  /* ------------------------------------------------------------------------
   * Fix list
   * --------------------------------------------------------------------- */
  function renderFixList() {
    var ul = clear($('fixlist'));
    if (!FINDINGS.length) ul.appendChild(el('li', 'muted', t('app.noFindings')));
    FINDINGS.forEach(function (f) {
      var li = el('li');
      var label = el('label');
      var box = el('input');
      box.type = 'checkbox';
      box.checked = isFixed(fixKey(f));
      box.addEventListener('change', function () {
        setFixed(fixKey(f), box.checked);
        toast(t(box.checked ? 'app.fixedToast' : 'app.unfixedToast', { id: f.id }));
        updateFixCounts();
        if (chapter().id === 'drift' || chapter().id === 'spacing') renderView();
        renderTree();
      });
      var mark = el('span', 'check-box');
      mark.setAttribute('aria-hidden', 'true');
      var text = el('span', 'check-text', f.id + ' ');
      add(text, el('small', null, f.severity + ' · ' + f.rule), document.createElement('br'), document.createTextNode(f.title));
      add(label, box, mark, text);
      li.appendChild(label);
      ul.appendChild(li);
    });
    updateFixCounts();
  }
  function updateFixCounts() {
    var done = FINDINGS.filter(function (f) { return isFixed(fixKey(f)); }).length;
    $('fix-count').textContent = t('app.fixCount', { done: done, n: FINDINGS.length });
  }

  var toastTimer;
  function toast(message) {
    var node = $('toast');
    $('toast-text').textContent = message;
    node.hidden = false;
    node.classList.remove('is-visible');
    void node.offsetWidth;
    node.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.hidden = true; }, 2200);
  }

  /* ------------------------------------------------------------------------
   * Search (⌘K / Ctrl+K)
   * --------------------------------------------------------------------- */
  var INDEX = [];
  function buildIndex() {
    var push = function (kind, label, sub, ci, si, sel) { INDEX.push({ kind: kind, label: label, sub: sub, ci: ci, si: si, sel: sel, hay: (label + ' ' + sub).toLowerCase() }); };
    CHAPTERS.forEach(function (c, ci) { c.sections.forEach(function (s, si) { push('section', s[1], c.name, ci, si, null); }); });
    PRIMS.forEach(function (p) { push('token', 'color.primitive.' + p.name, p.value + ' ' + p.declaredAs.join(' ') + ' ' + rolesOf(p.name).join(' '), 0, 0, { type: 'primitive', key: 'primitive:' + p.name, item: p }); });
    SEMANTIC.forEach(function (s) { push('token', 'color.semantic.' + s.role, s.value + ' ' + (s.token || ''), 0, 1, { type: 'semantic', key: 'semantic:' + s.role, item: s }); });
    FAMILIES.forEach(function (f) { push('token', 'font.family.' + f.key, String(f.value), 1, 0, null); });
    SIZES.forEach(function (s) { push('token', 'font.size.' + s.key, s.value, 1, 1, tokenSel('font.size.' + s.key, s.value, s.usage.count, (s.usage.evidence || []).map(function (e) { return { text: e }; }))); });
    WEIGHTS.forEach(function (w) { push('token', 'font.weight.' + w.key, String(w.value), 1, 2, null); });
    SPACE.forEach(function (s) { push('token', 'space.' + s.key, s.value, 2, 0, null); });
    RADII.forEach(function (r) { push('token', 'radius.' + r.key, r.value, 3, 0, tokenSel('radius.' + r.key, r.value, r.usage.count, occurrencesOf('radius', r.value))); });
    SHADOWS.forEach(function (s) { push('token', 'shadow.' + s.key, String(s.usage.css || ''), 3, 1, null); });
    DURATIONS.forEach(function (d) { push('token', 'duration.' + d.key, d.value, 4, 0, null); });
    EASINGS.forEach(function (e) { push('token', 'easing.' + e.key, String(e.usage.css || ''), 4, 1, null); });
    COMPONENTS.forEach(function (c, i) { push('component', String(c.name || c.id), String(c.kind || '') + ' ' + (c.evidence || []).join(' '), 5, i, null); });
    PATTERNS.forEach(function (p, i) { push('pattern', String(p.name || p.id), String(p.description || ''), 6, i, null); });
    FINDINGS.forEach(function (f) {
      var si = SEVERITIES.indexOf(f.severity);
      push('finding', f.id + ' · ' + f.title, f.rule + ' ' + f.severity + ' ' + (f.evidence || []).join(' '), 7, Math.max(0, si), { type: 'finding', key: 'finding:' + f.id, item: f });
    });
  }
  var results = [];
  var active = 0;
  function openResults(q) {
    var box = $('search-results');
    clear(box);
    var query = q.trim().toLowerCase();
    if (!query) { closeResults(); return; }
    var terms = query.split(/\s+/);
    results = INDEX.filter(function (x) { return terms.every(function (term) { return x.hay.indexOf(term) !== -1; }); }).slice(0, 30);
    active = 0;
    if (!results.length) box.appendChild(el('div', 'search-empty', t('app.searchEmpty', { q: q.trim() })));
    var badgeFor = { token: 'badge-flow', component: 'badge-solution', pattern: 'badge-recap', finding: 'badge-finding', section: 'badge-setup' };
    results.forEach(function (r, i) {
      var b = el('button', 'search-item' + (i === 0 ? ' is-active' : ''));
      b.type = 'button';
      b.id = 'sr-' + i;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === 0));
      add(b, el('span', 'badge ' + badgeFor[r.kind], t('search.' + r.kind)), el('span', null, r.label), el('span', 'sub', r.sub));
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () { choose(i); });
      box.appendChild(b);
    });
    box.hidden = false;
    $('search').setAttribute('aria-expanded', 'true');
    $('search').setAttribute('aria-activedescendant', results.length ? 'sr-0' : '');
  }
  function closeResults() {
    $('search-results').hidden = true;
    $('search').setAttribute('aria-expanded', 'false');
    $('search').removeAttribute('aria-activedescendant');
  }
  function moveActive(delta) {
    if (!results.length) return;
    active = (active + delta + results.length) % results.length;
    var items = $('search-results').querySelectorAll('.search-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('is-active', i === active);
      items[i].setAttribute('aria-selected', String(i === active));
    }
    $('search').setAttribute('aria-activedescendant', 'sr-' + active);
    if (items[active] && items[active].scrollIntoView) items[active].scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    var r = results[i];
    if (!r) return;
    closeResults();
    $('search').value = '';
    $('search').blur();
    go(r.ci, r.si, r.sel);
  }
  function initSearch() {
    buildIndex();
    var input = $('search');
    input.addEventListener('input', function () { openResults(input.value); });
    input.addEventListener('focus', function () { if (input.value) openResults(input.value); });
    input.addEventListener('blur', function () { setTimeout(closeResults, 120); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
      else if (e.key === 'Escape') { e.preventDefault(); input.value = ''; closeResults(); input.blur(); }
    });
  }

  /* ------------------------------------------------------------------------
   * Drawer and keyboard
   * --------------------------------------------------------------------- */
  var app = $('app');
  function setDrawer(open) {
    app.classList.toggle('drawer-open', open);
    $('hamburger').setAttribute('aria-expanded', String(open));
    if (open) { var first = document.querySelector('#tree .tree-item.is-active') || document.querySelector('#tree .folder-row'); if (first) first.focus(); }
  }
  function initKeys() {
    $('hamburger').addEventListener('click', function () { setDrawer(!app.classList.contains('drawer-open')); });
    $('backdrop').addEventListener('click', function () { setDrawer(false); });
    $('prev').addEventListener('click', function () { step(-1); });
    $('next').addEventListener('click', function () { if (flatIndex() === FLAT.length - 1) go(0, 0); else step(1); });
    document.addEventListener('keydown', function (e) {
      var tagName = (e.target && e.target.tagName) || '';
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tagName) && e.target.type !== 'checkbox';
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) setDrawer(true);
        else { $('search').focus(); $('search').select(); }
      } else if (e.key === 'Escape') {
        closeResults();
        setDrawer(false);
      } else if (typing || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        var forward = (e.key === 'ArrowRight') !== (root.getAttribute('dir') === 'rtl');
        e.preventDefault();
        step(forward ? 1 : -1);
      }
    });
    window.addEventListener('hashchange', onRoute);
  }

  /* ------------------------------------------------------------------------
   * Boot
   * --------------------------------------------------------------------- */
  function render() {
    renderTree();
    renderFrame();
    renderView();
    renderGuide();
  }

  initChrome();
  initSearch();
  initKeys();
  renderFixList();
  var first = parseHash();
  state.ci = first.ci;
  state.si = first.si;
  render();
})();
