/*
 * atlas-app.js: the interactive Logic Atlas.
 *
 * A plain browser script (no modules, no dependencies) that build-atlas.mjs
 * inlines into atlas.html, after iso-kit.js. It reads the inlined JSON in
 * #atlas-data ({ meta, map, layout }) and renders the scale-ui shell: the
 * chapter sidebar, the lesson header, the HUD, the isometric stage, the
 * "In this flow" timeline, the guide panel and the "You'll learn" card, plus
 * the four Whole System views.
 *
 * The file has two parts:
 *   1. Core: pure helpers with no DOM access (routing, step flattening, HUD
 *      carry-forward, goal coverage, the search index and the markdown
 *      subset). They are exposed as window.LogicAtlasCore so the selftest
 *      can run them in a vm context without a browser.
 *   2. App: the DOM code. It only runs when the page has #atlas-data.
 *
 * Every value from the map is written with textContent. The only innerHTML
 * use is the step body, which is escaped first and then given a few safe
 * tags by the markdown subset. The page makes no network requests.
 */
(function (root) {
  'use strict';

  /* ========================================================================
   * 1. Core: pure helpers, no DOM
   * ===================================================================== */
  var SYSTEM_VIEWS = ['overview', 'data', 'integrations', 'findings'];
  var SEVERITIES = ['critical', 'high', 'med', 'low'];
  var INTEGRATION_KINDS = ['external', '3rd-party', 'payment', 'push', 'dns'];
  var STORE_KINDS = ['database', 'store'];
  var PALETTE = ['sand', 'green', 'violet', 'orange', 'blue', 'teal', 'pink', 'olive', 'slate'];

  function arr(v) { return Array.isArray(v) ? v : []; }
  function own(o, k) { return !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k); }
  function str(v) { return v === null || v === undefined ? '' : String(v); }
  // Every table keyed by a map id or a HUD key has no prototype, so an id such
  // as "constructor" never finds an inherited member.
  function dict() { return Object.create(null); }
  // A link is drawn dashed when it is async, inferred or marked dashed.
  function isDashed(l) { return !!l && (l.dashed === true || l.inferred === true || l.kind === 'async'); }
  function stepKey(featureId, flowId, n) { return featureId + '/' + flowId + '/' + n; }

  // Flattens the map into features (in chapter order) and steps (in reading
  // order). Routes are { kind: 'step', fi, li, si } (feature index, flow
  // index, zero-based step index) or { kind: 'system', view }.
  function buildModel(map) {
    map = map || {};
    var model = {
      map: map, chapters: [], features: [], featureById: dict(), steps: [], stepIndexByKey: dict(),
      entities: arr(map.entities), links: arr(map.links), findings: arr(map.findings),
      entityById: dict(), linkById: dict(), findingById: dict()
    };
    model.entities.forEach(function (e) { if (e && e.id) model.entityById[e.id] = e; });
    model.links.forEach(function (l) { if (l && l.id) model.linkById[l.id] = l; });
    model.findings.forEach(function (f) { if (f && f.id) model.findingById[f.id] = f; });
    arr(map.chapters).forEach(function (c, ci) {
      var ch = { chapter: c, ci: ci, features: [] };
      model.chapters.push(ch);
      arr(c.features).forEach(function (f) {
        var steps = 0;
        arr(f.flows).forEach(function (fl) { steps += arr(fl.steps).length; });
        if (!steps) return;
        var fe = { feature: f, chapter: c, ci: ci, fi: model.features.length, stepCount: steps };
        model.features.push(fe);
        ch.features.push(fe);
        model.featureById[f.id] = fe;
        arr(f.flows).forEach(function (fl, li) {
          arr(fl.steps).forEach(function (s, si) {
            var key = stepKey(f.id, fl.id, si + 1);
            model.stepIndexByKey[key] = model.steps.length;
            model.steps.push({ kind: 'step', fi: fe.fi, li: li, si: si, key: key });
          });
        });
      });
    });
    return model;
  }

  // The feature, flow and step a step route points at, or null.
  function stepAt(model, route) {
    if (!route || route.kind !== 'step') return null;
    var fe = model.features[route.fi];
    var flow = fe && arr(fe.feature.flows)[route.li];
    var step = flow && arr(flow.steps)[route.si];
    return step ? { fe: fe, feature: fe.feature, flow: flow, step: step, steps: arr(flow.steps) } : null;
  }
  function routeKey(model, route) {
    var at = stepAt(model, route);
    return at ? stepKey(at.feature.id, at.flow.id, route.si + 1) : null;
  }
  function firstRoute(model) { return model.steps.length ? model.steps[0] : { kind: 'system', view: 'overview' }; }
  function sequenceLength(model) { return model.steps.length + SYSTEM_VIEWS.length; }
  function routeIndex(model, route) {
    if (!route) return -1;
    if (route.kind === 'system') return model.steps.length + SYSTEM_VIEWS.indexOf(route.view);
    var key = routeKey(model, route);
    return key !== null && own(model.stepIndexByKey, key) ? model.stepIndexByKey[key] : -1;
  }
  function routeAt(model, i) {
    if (i < 0 || i >= sequenceLength(model)) return null;
    return i < model.steps.length ? model.steps[i] : { kind: 'system', view: SYSTEM_VIEWS[i - model.steps.length] };
  }
  // The route delta places away in reading order: every step of every flow
  // of every feature, then the four Whole System views. null past either end.
  function neighbor(model, route, delta) {
    var i = routeIndex(model, route);
    return i < 0 ? null : routeAt(model, i + delta);
  }

  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

  // Hash routes: #/{featureId}/{flowId}/{step}, #/{featureId}/{step} (first
  // flow), #/{featureId}, and #/system/{overview|data|integrations|findings}.
  // A second segment made only of digits is a step number. Returns null when
  // the hash names nothing in the map.
  function parseHash(model, hash) {
    var h = str(hash).replace(/^#/, '');
    if (h.charAt(0) !== '/') return null;
    var seg = h.slice(1).split('/').filter(function (x) { return x !== ''; }).map(safeDecode);
    if (!seg.length) return null;
    if (seg[0] === 'system') return { kind: 'system', view: SYSTEM_VIEWS.indexOf(seg[1]) >= 0 ? seg[1] : 'overview' };
    if (!own(model.featureById, seg[0])) return null;
    var fe = model.featureById[seg[0]];
    var flows = arr(fe.feature.flows);
    var flowIndex = function (id) {
      for (var i = 0; i < flows.length; i++) if (flows[i] && flows[i].id === id) return i;
      return -1;
    };
    var li = 0, n = 1;
    if (seg.length === 2) {
      if (/^\d+$/.test(seg[1])) n = parseInt(seg[1], 10);
      else li = flowIndex(seg[1]);
    } else if (seg.length >= 3) {
      li = flowIndex(seg[1]);
      n = /^\d+$/.test(seg[2]) ? parseInt(seg[2], 10) : 1;
    }
    if (li < 0) li = 0;
    var steps = arr(flows[li] && flows[li].steps);
    if (!steps.length) return null;
    n = Math.max(1, Math.min(steps.length, n || 1));
    return { kind: 'step', fi: fe.fi, li: li, si: n - 1 };
  }
  function formatHash(model, route) {
    if (route && route.kind === 'system') return '#/system/' + (SYSTEM_VIEWS.indexOf(route.view) >= 0 ? route.view : 'overview');
    var at = stepAt(model, route);
    if (!at) return '#/';
    return '#/' + encodeURIComponent(at.feature.id) + '/' + encodeURIComponent(at.flow.id) + '/' + (route.si + 1);
  }

  // What is on stage at step si: the union of show over steps 0..si of the
  // flow, in order of first appearance. A missing show counts as [].
  function cumulativeShow(flow, si) {
    var out = [], seen = dict();
    arr(flow && flow.steps).slice(0, si + 1).forEach(function (s) {
      arr(s && s.show).forEach(function (id) { if (!own(seen, id)) { seen[id] = true; out.push(id); } });
    });
    return out;
  }
  // Every entity a feature shows in any of its flows, in order of first appearance.
  function featureEntities(feature) {
    var out = [], seen = dict();
    arr(feature && feature.flows).forEach(function (fl) {
      cumulativeShow(fl, arr(fl.steps).length - 1).forEach(function (id) { if (!own(seen, id)) { seen[id] = true; out.push(id); } });
    });
    return out;
  }

  function hasXY(e) { return !!e && typeof e.gx === 'number' && typeof e.gy === 'number'; }
  // A per-feature layout over only the entities the feature shows (empty
  // layers take no column), with the entity's own gx/gy winning. The links
  // between those entities let autoLayout keep linked neighbours adjacent.
  // kit is window.IsoKit; its autoLayout is deterministic.
  function featureLayoutOf(model, feature, kit) {
    var ents = featureEntities(feature).map(function (id) { return model.entityById[id]; }).filter(Boolean);
    var inSet = dict();
    ents.forEach(function (e) { inSet[e.id] = true; });
    var links = model.links.filter(function (l) { return inSet[l.from] && inSet[l.to]; })
      .map(function (l) { return { id: l.id, from: l.from, to: l.to }; });
    var auto = kit ? kit.autoLayout(ents.map(function (e) { return { id: e.id, kind: e.kind }; }), links) : dict();
    var out = dict();
    ents.forEach(function (e, i) { out[e.id] = hasXY(e) ? { gx: e.gx, gy: e.gy } : (own(auto, e.id) && auto[e.id]) || { gx: i * 6, gy: -i * 6 }; });
    return out;
  }

  // HUD values at step si, carried forward from earlier steps of the same
  // flow. values and prev (the step before) hold strings or undefined; finals
  // holds the values at the last step of the flow. A key that is never set
  // stays undefined, so it can never count as final.
  function hudState(feature, flow, si) {
    var keys = arr(feature && feature.hud).map(function (h) { return h && h.key; }).filter(Boolean);
    var running = dict(), values = dict(), prev = dict();
    var snap = function () { var o = dict(); keys.forEach(function (k) { if (own(running, k)) o[k] = running[k]; }); return o; };
    arr(flow && flow.steps).forEach(function (s, i) {
      keys.forEach(function (k) { if (s && own(s.hud, k) && s.hud[k] !== null && s.hud[k] !== undefined) running[k] = str(s.hud[k]); });
      if (i === si - 1) prev = snap();
      if (i === si) values = snap();
    });
    var finals = snap();
    var ok = dict(), changed = dict();
    keys.forEach(function (k) {
      ok[k] = values[k] !== undefined && values[k] === finals[k];
      changed[k] = si > 0 && values[k] !== undefined && values[k] !== prev[k];
    });
    return { keys: keys, values: values, prev: prev, finals: finals, ok: ok, changed: changed };
  }

  // One boolean per goal: true once a visited step of the feature covers it.
  function goalCoverage(feature, isVisited) {
    var goals = arr(feature && feature.goals), done = goals.map(function () { return false; });
    arr(feature && feature.flows).forEach(function (fl) {
      arr(fl.steps).forEach(function (s, si) {
        if (!isVisited(stepKey(feature.id, fl.id, si + 1))) return;
        arr(s.covers).forEach(function (g) { if (g >= 0 && g < done.length) done[g] = true; });
      });
    });
    return done;
  }
  // A feature counts as reviewed once its last step (the last step of its
  // last flow) has been reached.
  function lastStepKey(feature) {
    var flows = arr(feature && feature.flows), fl = flows[flows.length - 1];
    return fl ? stepKey(feature.id, fl.id, arr(fl.steps).length) : null;
  }

  // Every step route that lists the finding; FINDING-badged steps first.
  function findingSteps(model, id) {
    var hits = model.steps.filter(function (r) {
      var at = stepAt(model, r);
      return at && arr(at.step.findings).indexOf(id) >= 0;
    });
    var primary = hits.filter(function (r) { return stepAt(model, r).step.badge === 'FINDING'; });
    return primary.concat(hits.filter(function (r) { return primary.indexOf(r) < 0; }));
  }
  // The features whose steps show an entity, each with the first such step.
  function entityFeatures(model, id) {
    var out = [];
    model.features.forEach(function (fe) {
      for (var i = 0; i < model.steps.length; i++) {
        var r = model.steps[i];
        if (r.fi !== fe.fi) continue;
        if (arr(stepAt(model, r).step.show).indexOf(id) >= 0) { out.push({ fe: fe, route: r }); return; }
      }
    });
    return out;
  }
  function severityRank(s) { var i = SEVERITIES.indexOf(s); return i < 0 ? SEVERITIES.length : i; }
  function findingNumber(id) { var m = str(id).match(/(\d+)$/); return m ? parseInt(m[1], 10) : 0; }
  function sortFindings(list) {
    return arr(list).slice().sort(function (a, b) {
      return severityRank(a.severity) - severityRank(b.severity) || findingNumber(a.id) - findingNumber(b.id) || (str(a.id) < str(b.id) ? -1 : str(a.id) > str(b.id) ? 1 : 0);
    });
  }

  // The search index: features, entities, rules (text and evidence) and findings.
  function buildSearchIndex(model) {
    var out = [];
    var push = function (kind, label, sub, route, focus) {
      out.push({ kind: kind, label: label, sub: sub, route: route, focus: focus || null, hay: (label + ' ' + sub).toLowerCase() });
    };
    model.features.forEach(function (fe) {
      var f = fe.feature;
      push('feature', str(f.title), [fe.chapter.id + '. ' + str(fe.chapter.title), str(f.subtitle), str(f.id)].join(' · '), model.steps.filter(function (r) { return r.fi === fe.fi; })[0]);
    });
    model.entities.forEach(function (e) {
      push('entity', str(e.label), [str(e.kind), str(e.sub), str(e.id), str(e.repo)].concat(arr(e.evidence)).filter(Boolean).join(' · '), { kind: 'system', view: 'overview' }, e.id);
    });
    model.steps.forEach(function (r) {
      var at = stepAt(model, r);
      arr(at.step.rules).forEach(function (rule) {
        push('rule', str(rule.text), [str(rule.evidence), at.feature.title + ' / ' + at.flow.title + ' / ' + (r.si + 1)].filter(Boolean).join(' · '), r);
      });
    });
    sortFindings(model.findings).forEach(function (f) {
      var at = findingSteps(model, f.id)[0];
      push('finding', str(f.id) + ' · ' + str(f.title), [str(f.severity), str(f.category)].concat(arr(f.evidence)).join(' · '), at || { kind: 'system', view: 'findings' });
    });
    return out;
  }
  function search(index, query, limit) {
    var terms = str(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return index.filter(function (x) { return terms.every(function (term) { return x.hay.indexOf(term) !== -1; }); }).slice(0, limit || 30);
  }

  function escapeHtml(s) {
    return str(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  // Inline markdown on already-escaped text: `code` first (its content is
  // left alone), then links shown as their text, **bold** and *em*.
  function inlineMd(escaped) {
    var parts = escaped.split('`');
    if (parts.length % 2 === 0) parts[parts.length - 2] += '`' + parts.pop();
    return parts.map(function (p, i) {
      if (i % 2) return '<code>' + p + '</code>';
      return p
        .replace(/\[([^\]]+)\]\(([^)\s]*)\)/g, '$1')
        .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*([^*\s](?:[^*]*?[^*\s])?)\*(?!\w)/g, '$1<em>$2</em>');
    }).join('');
  }
  // A small, safe markdown subset: paragraphs, - / * / 1. lists, **bold**,
  // *em*, `code`, and links rendered as plain text. Everything is escaped
  // before any tag is added, so no HTML from the data ever reaches the page.
  function markdown(src) {
    var lines = escapeHtml(src).replace(/\r\n?/g, '\n').split('\n');
    var html = [], para = [], list = null;
    var flushPara = function () { if (para.length) { html.push('<p>' + inlineMd(para.join(' ')) + '</p>'); para = []; } };
    var flushList = function () { if (list) { html.push('<' + list.tag + '>' + list.items.map(function (x) { return '<li>' + inlineMd(x) + '</li>'; }).join('') + '</' + list.tag + '>'); list = null; } };
    lines.forEach(function (line) {
      var m = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/);
      if (!line.trim()) { flushPara(); flushList(); return; }
      if (m) {
        var tag = /\d/.test(m[1]) ? 'ol' : 'ul';
        flushPara();
        if (list && list.tag !== tag) flushList();
        if (!list) list = { tag: tag, items: [] };
        list.items.push(m[2]);
        return;
      }
      if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += ' ' + line.trim(); return; }
      flushList();
      para.push(line.trim());
    });
    flushPara();
    flushList();
    return html.join('');
  }

  var Core = {
    SYSTEM_VIEWS: SYSTEM_VIEWS, SEVERITIES: SEVERITIES, INTEGRATION_KINDS: INTEGRATION_KINDS, STORE_KINDS: STORE_KINDS, PALETTE: PALETTE,
    buildModel: buildModel, stepAt: stepAt, stepKey: stepKey, routeKey: routeKey, firstRoute: firstRoute,
    sequenceLength: sequenceLength, routeIndex: routeIndex, routeAt: routeAt, neighbor: neighbor,
    parseHash: parseHash, formatHash: formatHash, cumulativeShow: cumulativeShow, featureEntities: featureEntities, featureLayout: featureLayoutOf,
    hudState: hudState, goalCoverage: goalCoverage, lastStepKey: lastStepKey, findingSteps: findingSteps,
    entityFeatures: entityFeatures, isDashed: isDashed, sortFindings: sortFindings, buildSearchIndex: buildSearchIndex, search: search,
    escapeHtml: escapeHtml, markdown: markdown
  };
  root.LogicAtlasCore = Core;

  var doc = root.document;
  if (!doc || typeof doc.getElementById !== 'function' || !doc.getElementById('atlas-data')) return;

  /* ========================================================================
   * 2. App
   * ===================================================================== */

  /* ------------------------------------------------------------------------
   * Strings. All UI text lives here; "ar" is an empty stub for translators
   * and falls back to "en" key by key.
   * --------------------------------------------------------------------- */
  var I18N = {
    en: {
      'app.title': 'Logic Atlas',
      'app.features': { one: '{n} feature', other: '{n} features' },
      'app.extracted': '{generator} · {date}',
      'app.searchLabel': 'Search the atlas',
      'app.searchPlaceholder': 'Search features, entities, rules, findings',
      'app.searchEmpty': 'Nothing matches “{q}”.',
      'app.searchOpen': 'Open search',
      'app.menu': 'Open navigation',
      'app.themeToDark': 'Switch to dark theme',
      'app.themeToLight': 'Switch to light theme',
      'app.dirToRtl': 'Switch to right-to-left layout',
      'app.dirToLtr': 'Switch to left-to-right layout',
      'app.progress': 'Progress',
      'app.progressTitle': { one: '{done} of {n} step reached', other: '{done} of {n} steps reached' },
      'app.sidebarLabel': 'Atlas chapters',
      'app.chapterLabel': 'Chapters and features',
      'app.crumbLabel': 'Breadcrumb',
      'app.navLabel': 'Sections',
      'app.hudLabel': 'Live metrics',
      'app.toolsLabel': 'Diagram controls',
      'app.legendLabel': 'Legend',
      'app.guideLabel': 'Guide',
      'app.stageLabel': 'System diagram',
      'app.svgLabel': 'Isometric diagram: {title}',
      'app.noData': 'This atlas has no features yet.',
      'nav.features': 'Features',
      'nav.map': 'System map',
      'nav.findings': 'Findings',
      'crumb.feature': 'Feature {i} of {n}',
      'crumb.view': 'View {i} of {n}',
      'tag.minutes': { one: '{n} min', other: '{n} min' },
      'tag.steps': { one: '{n} step', other: '{n} steps' },
      'tag.entities': { one: '{n} entity', other: '{n} entities' },
      'tag.links': { one: '{n} link', other: '{n} links' },
      'stage.replay': 'Replay',
      'stage.pause': 'Pause',
      'stage.resume': 'Resume',
      'stage.requirements': 'Requirements',
      'legend.request': 'request',
      'legend.write': 'write',
      'legend.lookup': 'lookup',
      'legend.response': 'response · event · push',
      'legend.heartbeat': 'heartbeat',
      'legend.handshake': 'handshake',
      'legend.failed': 'failed',
      'legend.dashed': 'dashed = async or inferred',
      'legend.overview': 'Click a node, or focus it and press Enter, to see the features it takes part in.',
      'legend.inferred': 'dashed outline = inferred',
      'tl.flow': 'In this flow',
      'tl.system': 'Whole System',
      'tl.stepOf': 'Step {i} of {n}',
      'tl.viewOf': 'View {i} of {n}',
      'tl.flowTabs': 'Flows in this feature',
      'tl.stepLabel': 'Step {i} of {n}: {title}',
      'step.count': 'Step {i} / {n}',
      'view.count': 'View {i} / {n}',
      'badge.SETUP': 'Setup',
      'badge.FLOW': 'Flow',
      'badge.SOLUTION': 'Solution',
      'badge.EDGE': 'Edge',
      'badge.FINDING': 'Finding',
      'badge.RECAP': 'Recap',
      'badge.overview': 'Map',
      'badge.data': 'Data',
      'badge.integrations': 'Integrations',
      'badge.findings': 'Audit',
      'guide.changed': 'What changed',
      'guide.rules': 'Rules',
      'guide.findings': 'Findings',
      'guide.evidence': 'Evidence',
      'guide.entities': 'Entities',
      'guide.entitiesLabel': 'Every entity on the map',
      'pop.open': '{name}: show the features it takes part in',
      'guide.keyIdea': 'Key idea',
      'guide.back': 'Back',
      'guide.next': 'Next: {title}',
      'guide.restart': 'Back to start',
      'chg.add': 'added',
      'chg.mod': 'changed',
      'chg.del': 'removed',
      'keys.label': 'Keyboard shortcuts',
      'keys.step': 'step',
      'keys.replay': 'replay',
      'keys.pause': 'pause',
      'keys.space': 'Space',
      'ev.copy': 'Copy {v}',
      'ev.copied': 'Copied {v}',
      'ev.selected': 'Selected {v}. Press Ctrl+C or ⌘C to copy it.',
      'finding.impact': 'Impact',
      'finding.fix': 'Fix',
      'finding.where': 'Where',
      'finding.open': 'Open the step',
      'learn.title': 'You’ll learn',
      'learn.count': '{done} / {n}',
      'recap.title': 'Recap',
      'recap.question': 'Question',
      'recap.decision': 'Decision',
      'recap.because': 'Because',
      'recap.finding': 'Finding',
      'recap.where': 'Where',
      'recap.fix': 'Fix',
      'announce.step': 'Step {i} of {n}: {title}',
      'announce.view': 'View {i} of {n}: {title}',
      'sys.chapter': 'Whole System',
      'sys.overview': 'Overview map',
      'sys.data': 'Data & state machines',
      'sys.integrations': 'Integrations',
      'sys.findings': 'Audit findings',
      'sys.overview.sub': 'Every entity and link in one isometric map.',
      'sys.data.sub': 'State machines with every transition and the code that triggers it, and the data stores they live in.',
      'sys.integrations.sub': 'Every outside service, with the links and features that touch it.',
      'sys.findings.sub': 'Every audit finding, sorted by severity, with where it happens and how to fix it.',
      'sys.overview.body': 'The whole system at once: {entities} and {links} across {repos}. Dashed outlines and dashed links are inferred or async. Select a node to see the features it takes part in.',
      'sys.data.body': '{machines} with {transitions}, and {stores}.',
      'sys.integrations.body': '{integrations}: external services, payment providers, push channels and DNS.',
      'sys.findings.body': '{findings}: {counts}. Each row links to the step where the finding happens.',
      // Counted nouns. Each has a form per plural category of the language
      // (Intl.PluralRules); a missing category falls back to "other".
      'n.entity': { one: '{n} entity', other: '{n} entities' },
      'n.link': { one: '{n} link', other: '{n} links' },
      'n.repo': { one: '{n} repo', other: '{n} repos' },
      'n.machine': { one: '{n} state machine', other: '{n} state machines' },
      'n.transition': { one: '{n} transition', other: '{n} transitions' },
      'n.store': { one: '{n} data store', other: '{n} data stores' },
      'n.integration': { one: '{n} integration', other: '{n} integrations' },
      'n.finding': { one: '{n} finding', other: '{n} findings' },
      'sys.overview.key': 'A feature shows only the part of the system it needs. This map is the sum of all of them.',
      'sys.data.key': 'A state with no way out is terminal. A state that code never sets is a missing transition.',
      'sys.integrations.key': 'Every call that leaves the system can fail, time out or arrive twice. The flows show how each one is handled.',
      'sys.findings.key': 'Fix critical and high findings first: they change money, data or access.',
      'hud.entities': 'Entities',
      'hud.links': 'Links',
      'hud.features': 'Features',
      'hud.findings': 'Findings',
      'hud.steps': 'Steps',
      'pop.close': 'Close',
      'pop.features': 'Appears in',
      'pop.none': 'No feature shows this entity yet.',
      'pop.label': 'Features for {name}',
      'kind.inferred': 'inferred',
      'sm.title': '{field} on {entity}',
      'sm.initial': 'Starts as {s}.',
      'sm.diagram': 'State diagram for {field}',
      'sm.num': '#',
      'sm.transition': 'Transition',
      'sm.trigger': 'Trigger',
      'sm.evidence': 'Evidence',
      'sm.inferred': 'inferred: no code site found',
      'data.machines': 'State machines',
      'data.stores': 'Data stores',
      'data.noMachines': 'No state machines were mapped.',
      'data.noStores': 'No database or store entities were mapped.',
      'data.links': 'Reads and writes',
      'data.machinesOn': 'State machines',
      'int.none': 'No integrations were mapped.',
      'int.links': 'Links',
      'int.features': 'Features',
      'int.noFeatures': 'No feature shows it yet.',
      'find.summary': 'Summary',
      'find.total': { one: '{n} finding', other: '{n} findings' },
      'find.none': 'The audit found no problems.',
      'find.unattached': 'not attached to a step yet',
      'search.feature': 'feature',
      'search.entity': 'entity',
      'search.rule': 'rule',
      'search.finding': 'finding',
      'sev.critical': 'critical',
      'sev.high': 'high',
      'sev.med': 'med',
      'sev.low': 'low'
    },
    ar: {}
  };

  var html = doc.documentElement;
  var LANG = (html.getAttribute('lang') || 'en').slice(0, 2);
  // The plural category of n under the rules of lang ("one", "few", "other"...).
  function pluralCategory(lang, n) {
    try { return new Intl.PluralRules(lang).select(Number(n)); } catch (e) { return Number(n) === 1 ? 'one' : 'other'; }
  }
  // Looks key up in the page language, then in English. A counted entry is
  // an object of plural forms, picked by vars.n under the rules of the
  // language that supplied it; a missing form falls back to "other".
  function t(key, vars) {
    var dict = I18N[LANG] || {}, lang = LANG;
    var s = dict[key];
    if (s === undefined) { s = I18N.en[key]; lang = 'en'; }
    if (s === undefined) s = key;
    if (s && typeof s === 'object') {
      var n = vars && vars.n !== undefined ? vars.n : 0, cat = pluralCategory(lang, n);
      s = s[cat] !== undefined ? s[cat] : s.other;
    }
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m; });
    return s;
  }
  function count(noun, n) { return t('n.' + noun, { n: n }); }

  /* ------------------------------------------------------------------------
   * Data and DOM helpers
   * --------------------------------------------------------------------- */
  var DATA = {};
  try { DATA = JSON.parse(doc.getElementById('atlas-data').textContent) || {}; } catch (e) { DATA = {}; }
  var META = DATA.meta || {};
  var MAP = DATA.map || {};
  var LAYOUT = DATA.layout || {};
  function layoutOf(id) { return own(LAYOUT, id) ? LAYOUT[id] : null; }
  var M = buildModel(MAP);
  var PROJECT = str(META.project || (MAP.system && MAP.system.name) || 'project');
  var KEY_THEME = 'la:' + PROJECT + ':theme';
  var KEY_PROGRESS = 'la:' + PROJECT + ':progress';
  var Kit = root.IsoKit || null;

  function $(id) { return doc.getElementById(id); }
  function el(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
  function setHidden(node, hidden) {
    if (!node) return;
    node.hidden = !!hidden;
    if (hidden) node.setAttribute('hidden', ''); else node.removeAttribute('hidden');
  }
  function load(key, fallback) {
    try { var v = root.localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage may be blocked on file:// */ }
  }
  function media(q) { try { return !!(root.matchMedia && root.matchMedia(q).matches); } catch (e) { return false; } }
  function link(route, text, cls) {
    var a = el('a', cls || null, text);
    a.href = formatHash(M, route);
    return a;
  }
  function kbd(text) { return el('kbd', 'kbd', text); }
  function chapterLabel(c) { return str(c.id) + '. ' + str(c.title); }
  function paletteVar(color) {
    var i = PALETTE.indexOf(color);
    return 'var(--ch-' + (i < 0 ? 1 : i + 1) + ')';
  }
  function sevChip(s) { return el('span', 'sev sev-' + (SEVERITIES.indexOf(s) >= 0 ? s : 'low'), t('sev.' + s)); }
  function looksLikeEvidence(s) { return /^(?:(?:route|migration|job|webhook|cron|event|config):\S|\S+:\d+(?:-\d+)?$)/.test(str(s)); }

  // Evidence chip: a monospace button; clicking copies the evidence, or
  // selects it when the clipboard API is missing or refuses.
  function evChip(text) {
    var b = el('button', 'ev-chip', text);
    b.type = 'button';
    b.title = t('ev.copy', { v: text });
    b.setAttribute('aria-label', t('ev.copy', { v: text }));
    b.addEventListener('click', function () { copyText(str(text), b); });
    return b;
  }
  function selectNode(node) {
    try {
      var range = doc.createRange();
      range.selectNodeContents(node);
      var sel = root.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { /* nothing to select in this environment */ }
  }
  function copyText(text, node) {
    var fallback = function () { selectNode(node); toast(t('ev.selected', { v: text })); };
    try {
      var clip = root.navigator && root.navigator.clipboard;
      if (clip && typeof clip.writeText === 'function') {
        clip.writeText(text).then(function () { toast(t('ev.copied', { v: text })); }, fallback);
        return;
      }
    } catch (e) { /* fall through to selection */ }
    fallback();
  }
  function evList(list, max) {
    var wrap = el('div', 'ev-list');
    arr(list).slice(0, max || 99).forEach(function (e) { wrap.appendChild(evChip(e)); });
    return wrap;
  }

  /* ------------------------------------------------------------------------
   * Progress (visited steps and views), saved under la:<project>:progress
   * --------------------------------------------------------------------- */
  var progress = load(KEY_PROGRESS, null);
  if (!progress || typeof progress !== 'object') progress = {};
  progress = { steps: arr(progress.steps).filter(function (k) { return own(M.stepIndexByKey, k); }), system: arr(progress.system).filter(function (v) { return SYSTEM_VIEWS.indexOf(v) >= 0; }) };
  var visited = dict();
  progress.steps.forEach(function (k) { visited[k] = true; });
  function isVisited(key) { return own(visited, key); }
  function markVisited(route) {
    var changed = false;
    if (route.kind === 'system') {
      if (progress.system.indexOf(route.view) < 0) { progress.system.push(route.view); progress.system.sort(); changed = true; }
    } else {
      var key = routeKey(M, route);
      if (key && !isVisited(key)) { visited[key] = true; progress.steps.push(key); progress.steps.sort(); changed = true; }
    }
    if (changed) save(KEY_PROGRESS, progress);
  }
  function reviewed(fe) { var k = lastStepKey(fe.feature); return !!k && isVisited(k); }

  /* ------------------------------------------------------------------------
   * State and routing
   * --------------------------------------------------------------------- */
  var state = { route: firstRoute(M), drawnFor: null, visible: [], runToken: 0, pad: 48, pendingFocus: null, popReturn: null };
  var collapsed = dict();
  var stage = null;
  var layoutCache = dict();

  function isStep() { return state.route.kind === 'step'; }
  function current() { return stepAt(M, state.route); }
  function viewTitle(view) { return t('sys.' + view); }
  function routeTitle(route) {
    if (!route) return '';
    if (route.kind === 'system') return viewTitle(route.view);
    var at = stepAt(M, route);
    return at ? str(at.step.title) : '';
  }
  function go(route, focus) {
    if (!route) return;
    state.pendingFocus = focus || null;
    var target = formatHash(M, route);
    if (root.location.hash === target) onRoute();
    else root.location.hash = target;
  }
  function step(delta) {
    var next = neighbor(M, state.route, delta);
    if (next) go(next);
    else if (delta > 0) go(firstRoute(M));
  }
  function onRoute() {
    var parsed = parseHash(M, root.location.hash);
    var prev = state.route;
    state.route = parsed || firstRoute(M);
    var moved = !prev || prev.kind !== state.route.kind || prev.fi !== state.route.fi || prev.view !== state.route.view;
    closePopover(false);
    closeResults();
    setDrawer(false);
    render();
    var main = $('main');
    if (moved && main && main.scrollTo) main.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------------------
   * Static chrome: brand, nav, toggles, legend glyphs, key hints
   * --------------------------------------------------------------------- */
  var NAV_ICONS = {
    features: '<path d="M2 3.5h4.5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 0-1.5-1.5H2zM14 3.5H9.5A1.5 1.5 0 0 0 8 5v8a1.5 1.5 0 0 1 1.5-1.5H14z"/>',
    map: '<circle cx="3.5" cy="12.5" r="1.5"/><circle cx="12.5" cy="3.5" r="1.5"/><path d="M5 12.5h4.5a2.5 2.5 0 0 0 0-5h-3a2.5 2.5 0 0 1 0-5H11"/>',
    findings: '<path d="M8 2 14.5 13.5h-13zM8 6.5v3M8 11.5h.01"/>'
  };
  var PAGE_ICON = '<svg class="tree-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h5.5L12.5 5v9.2H4zM9.5 1.8V5h3"/></svg>';
  var MAP_ICON = '<svg class="tree-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8 14 5v6l-6 3.2L2 11V5zM2 5l6 3.2L14 5M8 8.2v6"/></svg>';
  var CHEV = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 2 6.5 5 3.5 8"/></svg>';
  function navIcon(name) {
    return '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + NAV_ICONS[name] + '</svg>';
  }

  function initChrome() {
    doc.title = PROJECT + ' · ' + t('app.title');
    var words = PROJECT.split(/[\s_\-]+/).filter(Boolean);
    var brand = clear($('brand-name'));
    if (words.length > 1) {
      add(brand, doc.createTextNode(words[0] + ' '));
      add(brand, el('span', 'brand-hl', words.slice(1).join(' ')));
    } else {
      add(brand, el('span', 'brand-hl', PROJECT));
    }
    $('brand').href = formatHash(M, firstRoute(M));
    $('hamburger').setAttribute('aria-label', t('app.menu'));
    $('extracted').textContent = t('app.extracted', { generator: str(META.generator || 'logic-atlas'), date: str(META.date) });
    $('search-label').textContent = t('app.searchLabel');
    $('search').setAttribute('placeholder', t('app.searchPlaceholder'));
    var mac = /Mac|iPhone|iPad/.test(str(root.navigator && (root.navigator.platform || root.navigator.userAgent)));
    $('search-kbd').textContent = mac ? '⌘K' : 'Ctrl K';
    $('search-open').setAttribute('aria-label', t('app.searchOpen'));
    $('search-open').setAttribute('title', t('app.searchOpen'));
    $('sidebar').setAttribute('aria-label', t('app.sidebarLabel'));
    $('sidebar-nav').setAttribute('aria-label', t('app.chapterLabel'));
    $('sidebar-title').textContent = t('app.title');
    $('feature-total').textContent = t('app.features', { n: M.features.length });
    $('progress-label').textContent = t('app.progress');
    $('crumb').setAttribute('aria-label', t('app.crumbLabel'));
    $('topnav').setAttribute('aria-label', t('app.navLabel'));
    $('hud').setAttribute('aria-label', t('app.hudLabel'));
    $('tools').setAttribute('aria-label', t('app.toolsLabel'));
    $('legend').setAttribute('aria-label', t('app.legendLabel'));
    $('guide').setAttribute('aria-label', t('app.guideLabel'));
    $('stage').setAttribute('aria-label', t('app.stageLabel'));
    $('replay-label').textContent = t('stage.replay');
    $('pause-label').textContent = t('stage.pause');
    $('changes-title').textContent = t('guide.changed');
    $('rules-title').textContent = t('guide.rules');
    $('findings-title').textContent = t('guide.findings');
    $('evidence-title').textContent = t('guide.evidence');
    $('entities-title').textContent = t('guide.entities');
    $('entity-index').setAttribute('aria-label', t('guide.entitiesLabel'));
    $('callout-label').textContent = t('guide.keyIdea');
    $('prev-label').textContent = t('guide.back');
    $('learn-title').textContent = t('learn.title');
    $('flow-tabs').setAttribute('aria-label', t('tl.flowTabs'));
    $('popover').setAttribute('aria-label', t('pop.features'));
    var hints = clear($('key-hints'));
    hints.setAttribute('aria-label', t('keys.label'));
    add(hints, kbd('←'), kbd('→'), doc.createTextNode(t('keys.step') + ' ·'), kbd('R'), doc.createTextNode(t('keys.replay') + ' ·'), kbd(t('keys.space')), doc.createTextNode(t('keys.pause')));

    var nav = clear($('topnav'));
    [['features', firstRoute(M), t('nav.features')], ['map', { kind: 'system', view: 'overview' }, t('nav.map')], ['findings', { kind: 'system', view: 'findings' }, t('nav.findings')]].forEach(function (p) {
      var a = el('a', 'nav-pill');
      a.href = formatHash(M, p[1]);
      a.setAttribute('data-nav', p[0]);
      a.innerHTML = navIcon(p[0]);
      add(a, doc.createTextNode(p[2]));
      nav.appendChild(a);
    });

    var savedTheme = load(KEY_THEME, null);
    if (savedTheme === 'dark' || savedTheme === 'light') html.setAttribute('data-theme', savedTheme);
    $('theme-toggle').addEventListener('click', function () {
      var next = effectiveTheme() === 'dark' ? 'light' : 'dark';
      html.setAttribute('data-theme', next);
      save(KEY_THEME, next);
      syncToggles();
    });
    $('dir-toggle').addEventListener('click', function () {
      html.setAttribute('dir', html.getAttribute('dir') === 'rtl' ? 'ltr' : 'rtl');
      syncToggles();
      // The requirements card moves to the new start corner on the next fit.
      if (stage) stage.fit(state.pad);
    });
    syncToggles();
  }
  function effectiveTheme() {
    var th = html.getAttribute('data-theme');
    if (th) return th;
    return media('(prefers-color-scheme: dark)') ? 'dark' : 'light';
  }
  function syncToggles() {
    var dark = effectiveTheme() === 'dark';
    $('theme-toggle').setAttribute('aria-label', dark ? t('app.themeToLight') : t('app.themeToDark'));
    $('theme-toggle').setAttribute('title', dark ? t('app.themeToLight') : t('app.themeToDark'));
    var rtl = html.getAttribute('dir') === 'rtl';
    $('dir-toggle').setAttribute('aria-label', rtl ? t('app.dirToLtr') : t('app.dirToRtl'));
    $('dir-toggle').setAttribute('title', rtl ? t('app.dirToLtr') : t('app.dirToRtl'));
    $('dir-toggle').setAttribute('aria-pressed', String(rtl));
  }

  /* ------------------------------------------------------------------------
   * Sidebar tree and progress card
   * --------------------------------------------------------------------- */
  function folder(name, count, key, active, color) {
    var li = el('li', 'folder');
    li.style.setProperty('--folder', color);
    var isCollapsed = collapsed[key] !== undefined ? collapsed[key] : !active;
    if (isCollapsed) li.classList.add('is-collapsed');
    var row = el('button', 'folder-row');
    row.type = 'button';
    row.setAttribute('aria-expanded', String(!isCollapsed));
    row.innerHTML = '<span class="folder-chev" aria-hidden="true">' + CHEV + '</span><span class="folder-icon" aria-hidden="true"></span>';
    var nameEl = el('span', 'folder-name', name);
    nameEl.title = name;
    add(row, nameEl, el('span', 'folder-count', count));
    row.addEventListener('click', function () {
      var now = li.classList.toggle('is-collapsed');
      collapsed[key] = now;
      row.setAttribute('aria-expanded', String(!now));
    });
    var ul = el('ul', 'tree-children');
    add(li, row, ul);
    return { li: li, ul: ul };
  }
  function treeItem(route, label, active, done, icon) {
    var item = el('li');
    var a = el('a', 'tree-item');
    a.href = formatHash(M, route);
    a.innerHTML = icon;
    var span = el('span', 'label', label);
    span.title = label;
    a.appendChild(span);
    if (done) {
      var mark = el('span', 'is-done', '✓');
      mark.setAttribute('aria-hidden', 'true');
      a.appendChild(mark);
    }
    if (active) { a.classList.add('is-active'); a.setAttribute('aria-current', 'page'); }
    item.appendChild(a);
    return item;
  }
  function renderTree() {
    var tree = clear($('tree'));
    var cur = state.route;
    M.chapters.forEach(function (ch) {
      if (!ch.features.length) return;
      var active = cur.kind === 'step' && M.features[cur.fi].ci === ch.ci;
      var done = ch.features.filter(reviewed).length;
      var f = folder(chapterLabel(ch.chapter), done + '/' + ch.features.length, 'c' + ch.ci, active, paletteVar(ch.chapter.color));
      ch.features.forEach(function (fe) {
        f.ul.appendChild(treeItem(firstStepOf(fe), str(fe.feature.title), cur.kind === 'step' && cur.fi === fe.fi, reviewed(fe), PAGE_ICON));
      });
      tree.appendChild(f.li);
    });
    var sysActive = cur.kind === 'system';
    var sys = folder(t('sys.chapter'), progress.system.length + '/' + SYSTEM_VIEWS.length, 'system', sysActive, 'var(--ch-9)');
    SYSTEM_VIEWS.forEach(function (v) {
      sys.ul.appendChild(treeItem({ kind: 'system', view: v }, viewTitle(v), sysActive && cur.view === v, progress.system.indexOf(v) >= 0, MAP_ICON));
    });
    tree.appendChild(sys.li);

    var total = M.steps.length, n = progress.steps.length;
    $('progress-value').textContent = n + ' / ' + total;
    $('progress-bar').style.inlineSize = (total ? Math.round((n / total) * 100) : 0) + '%';
    var nextUnseen = null;
    for (var i = 0; i < M.steps.length && !nextUnseen; i++) if (!isVisited(M.steps[i].key)) nextUnseen = M.steps[i];
    $('progress').href = formatHash(M, nextUnseen || { kind: 'system', view: 'findings' });
    $('progress').setAttribute('title', t('app.progressTitle', { done: n, n: total }));
  }
  function firstStepOf(fe) {
    for (var i = 0; i < M.steps.length; i++) if (M.steps[i].fi === fe.fi) return M.steps[i];
    return firstRoute(M);
  }

  /* ------------------------------------------------------------------------
   * Lesson header, HUD, tags
   * --------------------------------------------------------------------- */
  function sep() { var s = el('span', 'sep', '/'); s.setAttribute('aria-hidden', 'true'); return s; }
  function tag(cls, glyph, text) {
    var s = el('span', 'tag ' + cls);
    if (glyph) { var g = el('span', null, glyph); g.setAttribute('aria-hidden', 'true'); s.appendChild(g); }
    s.appendChild(doc.createTextNode(text));
    return s;
  }
  function renderHead() {
    var crumb = clear($('crumb'));
    var tags = clear($('tags'));
    var pills = $('topnav').querySelectorAll('.nav-pill');
    var navActive = isStep() ? 'features' : state.route.view === 'findings' ? 'findings' : 'map';
    for (var i = 0; i < pills.length; i++) {
      var on = pills[i].getAttribute('data-nav') === navActive;
      pills[i].classList.toggle('is-active', on);
      if (on) pills[i].setAttribute('aria-current', 'page'); else pills[i].removeAttribute('aria-current');
    }
    if (isStep()) {
      var at = current(), fe = at.fe;
      var siblings = M.chapters[fe.ci].features;
      var chapLink = link(firstStepOf(siblings[0]), chapterLabel(fe.chapter));
      var here = el('span', null, t('crumb.feature', { i: siblings.indexOf(fe) + 1, n: siblings.length }));
      here.setAttribute('aria-current', 'page');
      add(crumb, chapLink, sep(), here);
      $('title').textContent = str(at.feature.title);
      $('subtitle').textContent = str(at.feature.subtitle);
      setHidden($('subtitle'), !at.feature.subtitle);
      add(tags,
        tag('tag-time', '⏱', t('tag.minutes', { n: at.feature.minutes })),
        tag('tag-level', null, str(at.feature.level)),
        tag('tag-steps', '☰', t('tag.steps', { n: fe.stepCount })));
    } else {
      var v = state.route.view, vi = SYSTEM_VIEWS.indexOf(v);
      var sysLink = link({ kind: 'system', view: 'overview' }, t('sys.chapter'));
      var hereV = el('span', null, t('crumb.view', { i: vi + 1, n: SYSTEM_VIEWS.length }));
      hereV.setAttribute('aria-current', 'page');
      add(crumb, sysLink, sep(), hereV);
      $('title').textContent = viewTitle(v);
      $('subtitle').textContent = t('sys.' + v + '.sub');
      setHidden($('subtitle'), false);
      add(tags,
        tag('tag-time', '⏱', str(META.date)),
        tag('tag-level', null, t('tag.entities', { n: M.entities.length })),
        tag('tag-steps', '☰', t('tag.links', { n: M.links.length })));
    }
  }

  function metric(label, value, cls, glyph) {
    var box = el('div', 'metric' + (cls ? ' ' + cls : ''));
    var lab = el('span', 'metric-label');
    if (glyph) { var g = el('span', null, glyph); g.setAttribute('aria-hidden', 'true'); lab.appendChild(g); }
    lab.appendChild(doc.createTextNode(label));
    add(box, lab, el('span', 'metric-value', value));
    return box;
  }
  function renderHud() {
    var hud = clear($('hud'));
    if (isStep()) {
      var at = current();
      var hs = hudState(at.feature, at.flow, state.route.si);
      arr(at.feature.hud).forEach(function (h) {
        var v = hs.values[h.key];
        var box = metric(str(h.label), v === undefined ? '—' : v, hs.ok[h.key] ? 'is-ok' : '', h.icon ? str(h.icon) : null);
        hud.appendChild(box);
        if (hs.changed[h.key]) {
          box.classList.remove('flash');
          void box.offsetWidth;
          box.classList.add('flash');
        }
      });
      setHidden(hud, !arr(at.feature.hud).length);
    } else {
      var counts = severityCounts();
      add(hud,
        metric(t('hud.entities'), String(M.entities.length), 'is-ok'),
        metric(t('hud.links'), String(M.links.length), 'is-ok'),
        metric(t('hud.features'), String(M.features.length), 'is-ok'),
        metric(t('hud.steps'), String(M.steps.length), 'is-ok'),
        metric(t('hud.findings'), String(M.findings.length), counts.critical + counts.high > 0 ? 'is-warn' : 'is-ok'));
      setHidden(hud, false);
    }
  }
  function severityCounts() {
    var c = { critical: 0, high: 0, med: 0, low: 0 };
    M.findings.forEach(function (f) { if (own(c, f.severity)) c[f.severity] += 1; });
    return c;
  }

  /* ------------------------------------------------------------------------
   * Stage: per-step drawing, overview map and popover
   * --------------------------------------------------------------------- */
  function featureLayout(f) {
    if (!own(layoutCache, f.id)) layoutCache[f.id] = featureLayoutOf(M, f, Kit);
    return layoutCache[f.id];
  }
  function drawNode(e, p) {
    return stage.node({ id: e.id, kind: e.kind, color: e.color, label: e.label, sub: e.sub, gx: p.gx, gy: p.gy, inferred: e.inferred === true });
  }
  // Draws the links between drawn entities, without captions: iso-kit would
  // put every caption at its curve's middle, on top of whatever is there, so
  // the app places them itself (placeCaptions).
  function drawLinks(set) {
    M.links.forEach(function (l) {
      if (!set[l.from] || !set[l.to] || !stage.nodes[l.from] || !stage.nodes[l.to]) return;
      try {
        stage.link({ id: l.id, from: l.from, to: l.to, dashed: isDashed(l), label: null, kind: l.kind });
      } catch (e) { /* an endpoint is missing; the validator reports it */ }
    });
  }

  /* ------------------------------------------------------------------------
   * Stage annotations: link captions, the failed-packet marker and the
   * finding note, each placed clear of every visible node.
   * --------------------------------------------------------------------- */
  var NARROW = '(max-width: 900px)';
  var CAPTION_TS = [0.5, 0.4, 0.6, 0.32, 0.68, 0.25, 0.75];
  var CAPTION_H = 17, MARKER_R = 7.5;
  function r1(v) { return Math.round(v * 10) / 10; }
  function hit(a, b, margin) {
    var m = margin || 0;
    return a.x0 - m < b.x1 && b.x0 - m < a.x1 && a.y0 - m < b.y1 && b.y0 - m < a.y1;
  }
  // The cubic iso-kit draws for a link ("M p1 C c1 c2 p2"). Its curves are
  // point-symmetric, so t = 0.5 is also the arc-length midpoint, where a
  // failed packet stops.
  function linkCurve(id) {
    var l = stage.links[id];
    var n = l ? str(l.path.getAttribute('d')).match(/-?\d+(?:\.\d+)?/g) : null;
    if (!n || n.length < 8) return null;
    n = n.slice(0, 8).map(Number);
    var f = function (t, a, b, c, d) { var u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
    var df = function (t, a, b, c, d) { var u = 1 - t; return 3 * u * u * (b - a) + 6 * u * t * (c - b) + 3 * t * t * (d - c); };
    return {
      at: function (t) { return { x: f(t, n[0], n[2], n[4], n[6]), y: f(t, n[1], n[3], n[5], n[7]) }; },
      tangent: function (t) { return { x: df(t, n[0], n[2], n[4], n[6]), y: df(t, n[1], n[3], n[5], n[7]) }; }
    };
  }
  function shown(item) { return !!item && item.g.style.display !== 'none'; }
  function visibleNodeBoxes() {
    return Object.keys(stage.nodes).filter(function (id) { return shown(stage.nodes[id]); }).map(function (id) { return stage.nodes[id].box; });
  }
  // The box of a pill drawn by stage.label (a translated group: drop rect,
  // body rect, text; 26px tall plus a 1.5px drop).
  function pillBox(g) {
    var m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(str(g.getAttribute('transform')));
    var rect = g.querySelector('rect');
    var w = rect ? Number(rect.getAttribute('width')) || 0 : 0;
    var x = m ? Number(m[1]) : 0, y = m ? Number(m[2]) : 0;
    return { x0: x, y0: y, x1: x + w, y1: y + 27.5 };
  }
  // What fit() frames (every node, shown or not, and every floating label),
  // grown by margin. With margin = padding - 6, a caption kept inside it is
  // never clipped by the edge of the view.
  function frameBox(margin) {
    var b = null;
    var boxes = Object.keys(stage.nodes).map(function (id) { return stage.nodes[id].box; });
    Array.prototype.forEach.call(stage.layers.over.childNodes, function (g) {
      if (g.classList && g.classList.contains('ik-label')) boxes.push(pillBox(g));
    });
    boxes.forEach(function (x) {
      b = b ? { x0: Math.min(b.x0, x.x0), y0: Math.min(b.y0, x.y0), x1: Math.max(b.x1, x.x1), y1: Math.max(b.y1, x.y1) } : { x0: x.x0, y0: x.y0, x1: x.x1, y1: x.y1 };
    });
    var m = margin === undefined ? Math.max(0, state.pad - 6) : margin;
    return b ? { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m } : null;
  }
  function textWidth(textEl, s, size) {
    var w = 0;
    try { w = textEl && textEl.getComputedTextLength ? textEl.getComputedTextLength() : 0; } catch (e) { w = 0; }
    return w > 0 ? w : Array.from(str(s)).length * size * 0.62;
  }
  // A paper pill with a link's caption, at the first spot along the curve
  // (middle first, then outward) and on the first side of it (upper side
  // first) where blocked(box) is false; if the whole curve is blocked, the
  // same again 14px and then 28px further from it. The pill sits inside the link's
  // group, so it hides and mutes with the link. Returns null, drawing
  // nothing, when no spot is free.
  function placeCaption(linkId, text, blocked) {
    var curve = linkCurve(linkId);
    if (!curve || !text) return null;
    var lg = svgEl('g', { class: 'ik-link-label', 'data-link': linkId }, stage.links[linkId].g);
    var tx = svgEl('text', { 'font-size': 10.5, 'font-weight': 600, 'text-anchor': 'middle', style: 'fill:var(--muted,#6f6961)' }, lg);
    tx.textContent = text;
    var w = textWidth(tx, text, 10.5) + 14, h = CAPTION_H;
    for (var k = 0; k < CAPTION_TS.length * 3; k++) {
      var ti = CAPTION_TS[k % CAPTION_TS.length], extra = Math.floor(k / CAPTION_TS.length) * 14;
      var p = curve.at(ti), d = curve.tangent(ti), len = Math.hypot(d.x, d.y) || 1;
      var nx = -d.y / len, ny = d.x / len;
      if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; }
      var off = Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2 + 5 + extra;
      for (var side = 1; side >= -1; side -= 2) {
        var cx = p.x + nx * off * side, cy = p.y + ny * off * side;
        var box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
        if (blocked(box)) continue;
        tx.setAttribute('x', r1(cx));
        tx.setAttribute('y', r1(cy + 3.6));
        lg.insertBefore(svgEl('rect', { x: r1(box.x0), y: r1(box.y0), width: r1(w), height: h, rx: h / 2, 'stroke-width': 1,
          style: 'fill:var(--paper,#f4ebe0);stroke:var(--line-strong,#cfc3b3)' }), tx);
        return { g: lg, box: box, link: linkId };
      }
    }
    lg.parentNode.removeChild(lg);
    return null;
  }
  // The captions to draw, one per pair of nodes (a request and its response
  // share a pair and would otherwise stack). On a step: the step's active,
  // shown links, the first active one of each pair. On the overview: every
  // pair, on its first link, with the pair's labels joined by ⇄.
  function captionList(active, overview) {
    var source = overview ? M.links : active.map(function (id) { return M.linkById[id]; });
    var groups = dict(), order = [];
    source.forEach(function (l) {
      if (!l || !stage.links[l.id] || !str(l.label) || (!overview && !shown(stage.links[l.id]))) return;
      var key = l.from < l.to ? l.from + '|' + l.to : l.to + '|' + l.from;
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(l);
    });
    return order.map(function (key) {
      var g = groups[key];
      return { link: g[0], text: overview ? g.map(function (l) { return str(l.label); }).join(' ⇄ ') : str(g[0].label) };
    });
  }
  // Places captions avoiding the visible nodes, the reserved boxes (labels,
  // the failed-packet marker) and each other. On the overview, captions are
  // shown only around one node at a time, so a caption only has to avoid
  // the captions of links that share a node with it.
  function placeCaptions(list, reserved, overview) {
    var nodes = visibleNodeBoxes(), frame = frameBox(), placed = [];
    list.forEach(function (c) {
      var l = c.link;
      var blocked = function (box) {
        if (frame && (box.x0 < frame.x0 || box.x1 > frame.x1 || box.y0 < frame.y0 || box.y1 > frame.y1)) return true;
        if (nodes.some(function (b) { return hit(box, b, 4); })) return true;
        if (reserved.some(function (b) { return hit(box, b, 3); })) return true;
        return placed.some(function (p) {
          var o = M.linkById[p.link];
          var near = !overview || o.from === l.from || o.from === l.to || o.to === l.from || o.to === l.to;
          return near && hit(box, p.box, 3);
        });
      };
      var p = placeCaption(l.id, c.text, blocked);
      if (p) placed.push(p);
    });
    return placed;
  }
  // Where a step's failed packet will stop: the midpoint of its link.
  function failedSpot(queue) {
    var p = queue.filter(function (x) { return x.type === 'failed'; })[0];
    var curve = p && linkCurve(p.link);
    if (!curve) return null;
    var at = curve.at(0.5), lw = p.label ? Array.from(str(p.label)).length * 10 * 0.62 + 8 : 0;
    var boxes = [{ x0: at.x - MARKER_R - 2, y0: at.y - MARKER_R - 2, x1: at.x + MARKER_R + 2, y1: at.y + MARKER_R + 2 }];
    if (lw) boxes.push({ x0: at.x - lw / 2, y0: at.y - MARKER_R - 20, x1: at.x + lw / 2, y1: at.y - MARKER_R - 4 });
    return { x: at.x, y: at.y, link: p.link, boxes: boxes };
  }
  // Where the finding note goes beside the failed-packet marker: to its
  // right or left, else below it (centered, then hanging to either side),
  // then above it, stepping away until the pill covers no node, label or
  // marker. Returns the pill's center, or null to leave the note above its
  // node.
  function noteSpot(g, spot, reserved) {
    var b = pillBox(g), w = b.x1 - b.x0, gap = MARKER_R + 8, spots = [];
    spots.push({ x: spot.x + gap + w / 2, y: spot.y + 2 }, { x: spot.x - gap - w / 2, y: spot.y + 2 });
    [0, 16, 32, 48, 64].forEach(function (d) {
      [1, -1].forEach(function (dir) {
        var y = dir > 0 ? spot.y + gap + 14 + d : spot.y - gap - 34 - d;
        spots.push({ x: spot.x, y: y }, { x: spot.x - 14 + w / 2, y: y }, { x: spot.x + 14 - w / 2, y: y });
      });
    });
    var nodes = visibleNodeBoxes();
    for (var i = 0; i < spots.length; i++) {
      var box = { x0: spots[i].x - w / 2, y0: spots[i].y - 13, x1: spots[i].x + w / 2, y1: spots[i].y + 14.5 };
      if (nodes.some(function (n) { return hit(box, n, 4); }) || reserved.some(function (r) { return hit(box, r, 3); })) continue;
      return spots[i];
    }
    return null;
  }
  // A failed packet has landed: grow its marker to a 15px disc with a white
  // ✕, pinned to the link's midpoint, its label lifted above the disc.
  function growFailedMarker(spot) {
    var list = stage.layers.packets.querySelectorAll('.is-failed');
    var g = list[list.length - 1];
    if (!g) return;
    g.classList.add('la-failed');
    if (spot) g.setAttribute('transform', 'translate(' + r1(spot.x) + ' ' + r1(spot.y) + ')');
    var dot = g.querySelector('circle');
    if (dot) { dot.setAttribute('r', MARKER_R); dot.setAttribute('stroke-width', 1.4); }
    Array.prototype.forEach.call(g.querySelectorAll('text'), function (tx) {
      if (tx.textContent === '✕') { tx.setAttribute('font-size', 11); tx.setAttribute('y', 3.9); }
      else tx.setAttribute('y', -MARKER_R - 6);
    });
  }

  /* Mobile: below 900px the requirements card is an HTML block under the
     diagram, and the diagram's height follows its content. */
  function narrow() { return media(NARROW); }
  function renderReqCard(rows) {
    var box = $('req-card');
    if (!box) return;
    clear(box);
    setHidden(box, !rows.length);
    if (!rows.length) return;
    box.appendChild(el('span', 'eyebrow', '▤ ' + t('stage.requirements')));
    var dl = el('dl');
    rows.forEach(function (r) {
      var row = el('div', r.highlight === true ? 'is-hl' : null);
      add(row, el('dt', null, str(r.key)), el('dd', null, str(r.value)));
      dl.appendChild(row);
    });
    box.appendChild(dl);
  }
  // Sizes the diagram to its content below 900px: as wide as the stage,
  // as tall as the content at that scale (at most 1.25x, at least 260px).
  function sizeStage() {
    var svg = $('iso');
    if (!stage || !svg) return;
    if (!narrow() || svg.hidden) { svg.style.height = ''; return; }
    var rect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
    var frame = frameBox(state.pad);
    if (!rect || !(rect.width > 0) || !frame) return;
    var w = frame.x1 - frame.x0, h = frame.y1 - frame.y0;
    var k = Math.min(1.25, rect.width / w);
    svg.style.height = Math.max(260, Math.round(h * k)) + 'px';
    stage.fit(state.pad);
  }
  function resetPause() {
    if (stage) stage.resume();
    $('pause').setAttribute('aria-pressed', 'false');
    $('pause-label').textContent = t('stage.pause');
  }
  function togglePause() {
    if (!stage || !isStep()) return;
    var paused = !stage.isPaused();
    if (paused) stage.pause(); else stage.resume();
    $('pause').setAttribute('aria-pressed', String(paused));
    $('pause-label').textContent = paused ? t('stage.resume') : t('stage.pause');
  }
  function linkShown(id) {
    var l = stage.links[id];
    return !!l && l.g.style.display !== 'none';
  }

  // Draws the current step from scratch: every entity of the feature (so the
  // view does not jump between steps), the links between them, the
  // requirements card, the cumulative show, the active links, the labels and
  // then the packets in order. Entities that were already on stage do not
  // replay their entrance.
  function drawStep(replay) {
    if (!stage) return;
    var at = current(), f = at.feature, fl = at.flow, s = at.step, si = state.route.si;
    var flowKey = f.id + '/' + fl.id;
    var before = replay || state.drawnFor === flowKey ? state.visible : [];
    state.runToken += 1;
    var token = state.runToken;
    resetPause();
    stage.clear();
    var pos = featureLayout(f);
    var set = dict();
    featureEntities(f).forEach(function (id) {
      var e = M.entityById[id];
      if (!e || !pos[id]) return;
      drawNode(e, pos[id]);
      set[id] = true;
    });
    drawLinks(set);
    $('iso').classList.remove('la-overview');
    // Below 900px the requirements card is HTML under the diagram (it would
    // cover too much of a small diagram as an overlay).
    var req = arr(f.requirements), small = narrow();
    if (req.length && !small) stage.requirements({ title: t('stage.requirements').toUpperCase(), rows: req.map(function (r) { return [str(r.key), str(r.value), r.highlight === true]; }) });
    renderReqCard(small ? req : []);
    state.pad = small ? 24 : 48;
    stage.fit(state.pad);
    var vis = cumulativeShow(fl, si).filter(function (id) { return set[id]; });
    stage.show(vis);
    var had = dict();
    before.forEach(function (id) { had[id] = true; });
    Object.keys(stage.nodes).forEach(function (id) { if (had[id]) stage.nodes[id].g.classList.remove('ent-enter'); });
    Object.keys(stage.links).forEach(function (id) { var l = stage.links[id]; if (had[l.from] && had[l.to]) l.g.classList.remove('ent-enter'); });
    state.drawnFor = flowKey;
    state.visible = vis;
    var shownSet = dict();
    vis.forEach(function (id) { shownSet[id] = true; });

    var active = [];
    arr(s.active).forEach(function (id) {
      var l = M.linkById[id];
      if (!l || !stage.links[id]) return;
      active.push(id, l.from, l.to);
    });
    stage.setActive(active);

    // Floating labels. A ✕ note on a step with findings is the finding note
    // and is drawn rust; a FINDING step without one gets one at the target
    // of its failed packet.
    var findings = arr(s.findings);
    var note = null, noteSpec = null;
    var labelGroups = [];
    arr(s.labels).forEach(function (lb) {
      if (!shownSet[lb.at]) return;
      var spec = { text: str(lb.text), variant: lb.variant || 'plain', icon: lb.icon || null, progress: lb.progress };
      var g = stage.label(Object.assign({ at: lb.at }, spec));
      labelGroups.push(g);
      if (findings.length && lb.icon === '✕') { g.classList.add('la-note-finding'); if (!note) { note = g; noteSpec = spec; } }
    });
    var queue = arr(s.packets).filter(function (p) { return p && stage.links[p.link] && linkShown(p.link); });
    if (s.badge === 'FINDING' && findings.length && !note) {
      var failed = queue.filter(function (p) { return p.type === 'failed' && M.linkById[p.link]; })[0];
      var target = failed && M.linkById[failed.link].to;
      var first = M.findingById[findings[0]];
      if (target && shownSet[target]) {
        noteSpec = { text: first ? str(first.title) : str(findings[0]), icon: '✕' };
        note = stage.label(Object.assign({ at: target }, noteSpec));
        note.classList.add('la-note-finding');
        labelGroups.push(note);
      }
    }

    // Reserve the failed packet's marker, put the finding note beside it
    // (drawn again there, so fit() frames it), then caption the active
    // links around both.
    var spot = failedSpot(queue);
    var reserved = spot ? spot.boxes.slice() : [];
    labelGroups.forEach(function (g) { if (g !== note || !spot) reserved.push(pillBox(g)); });
    var beside = note && spot ? noteSpot(note, spot, reserved) : null;
    if (beside) {
      note.parentNode.removeChild(note);
      note = stage.label(Object.assign({}, noteSpec, { at: { x: beside.x, y: beside.y } }));
      note.classList.add('la-note-finding');
      stage.fit(state.pad);
    }
    if (note && spot) reserved.push(pillBox(note));
    placeCaptions(captionList(arr(s.active), false), reserved, false);
    sizeStage();

    // Packets, one after another. A newer draw cancels the chain. A failed
    // packet's marker grows once it lands.
    var i = 0;
    var nextPacket = function () {
      if (token !== state.runToken || i >= queue.length) return;
      var p = queue[i++];
      var run;
      try { run = stage.packet(p.link, { type: p.type, label: p.label || null }); } catch (e) { run = null; }
      var done = function () {
        if (token !== state.runToken) return;
        if (p.type === 'failed') growFailedMarker(spot && spot.link === p.link ? spot : null);
        nextPacket();
      };
      if (run && typeof run.then === 'function') run.then(done, done);
      else nextPacket();
    };
    nextPacket();
    $('iso').setAttribute('aria-label', t('app.svgLabel', { title: str(f.title) + ' · ' + str(fl.title) + ' · ' + str(s.title) }));
  }

  // On the overview, captions show only on the links that touch the
  // hovered, focused or selected node (the one whose popover is open).
  var captionFocus = { hover: null, focus: null, selected: null };
  function syncCaptions() {
    if (!stage || state.drawnFor !== 'system') return;
    var ids = [captionFocus.hover, captionFocus.focus, captionFocus.selected].filter(Boolean);
    Object.keys(stage.links).forEach(function (id) {
      var l = stage.links[id];
      l.g.classList.toggle('show-label', ids.indexOf(l.from) >= 0 || ids.indexOf(l.to) >= 0);
    });
  }
  function drawOverview() {
    if (!stage) return;
    state.runToken += 1;
    resetPause();
    stage.clear();
    state.drawnFor = 'system';
    state.visible = [];
    var set = dict();
    M.entities.forEach(function (e, i) {
      var p = layoutOf(e.id) || (hasXY(e) ? { gx: e.gx, gy: e.gy } : { gx: i * 4, gy: 0 });
      var g = drawNode(e, p);
      set[e.id] = true;
      // Overview nodes are interactive: announce them as buttons that open
      // a dialog. Nodes everywhere else keep the kit's role="img".
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute('aria-haspopup', 'dialog');
      g.setAttribute('aria-label', t('pop.open', { name: str(e.label || e.id) }));
      g.addEventListener('click', function () { openPopover(e.id, g); });
      g.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPopover(e.id, g); }
      });
      g.addEventListener('mouseenter', function () { captionFocus.hover = e.id; syncCaptions(); });
      g.addEventListener('mouseleave', function () { if (captionFocus.hover === e.id) captionFocus.hover = null; syncCaptions(); });
      g.addEventListener('focus', function () { captionFocus.focus = e.id; syncCaptions(); });
      g.addEventListener('blur', function () { if (captionFocus.focus === e.id) captionFocus.focus = null; syncCaptions(); });
    });
    drawLinks(set);
    $('iso').classList.add('la-overview');
    renderReqCard([]);
    captionFocus = { hover: null, focus: null, selected: null };
    state.pad = narrow() ? 20 : 40;
    stage.fit(state.pad);
    stage.show(null);
    stage.setActive([]);
    placeCaptions(captionList([], true), [], true);
    syncCaptions();
    sizeStage();
    $('iso').setAttribute('aria-label', t('app.svgLabel', { title: t('sys.overview') }));
  }

  // g is the map node the popover points at; returnTo (the node itself by
  // default, or an entity index button) gets focus back when it closes.
  function openPopover(id, g, returnTo) {
    var e = M.entityById[id], pop = $('popover');
    if (!e || !pop) return;
    clear(pop);
    var head = el('div', 'pop-head');
    var close = el('button', 'btn-ghost pop-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', t('pop.close'));
    close.addEventListener('click', function () { closePopover(true); });
    add(head, el('div', 'pop-title', str(e.label)), close);
    var meta = [str(e.kind), str(e.sub), e.repo ? str(e.repo) : '', e.inferred ? t('kind.inferred') : ''].filter(Boolean).join(' · ');
    add(pop, head, el('div', 'muted', meta));
    if (arr(e.evidence).length) pop.appendChild(evList(e.evidence, 4));
    pop.appendChild(el('span', 'eyebrow', t('pop.features')));
    var feats = entityFeatures(M, id);
    if (feats.length) {
      var ul = el('ul');
      feats.forEach(function (x) {
        var li = el('li');
        add(li, link(x.route, str(x.fe.feature.title)), el('span', 'muted', ' · ' + chapterLabel(x.fe.chapter)));
        ul.appendChild(li);
      });
      pop.appendChild(ul);
    } else {
      pop.appendChild(el('p', 'muted', t('pop.none')));
    }
    pop.setAttribute('aria-label', t('pop.label', { name: str(e.label) }));
    setHidden(pop, false);
    captionFocus.selected = id;
    syncCaptions();
    state.popReturn = returnTo || g || null;
    positionPopover(pop, g);
    var focusTarget = pop.querySelector('a') || close;
    if (focusTarget && focusTarget.focus) focusTarget.focus();
  }
  function positionPopover(pop, g) {
    try {
      var sr = $('stage').getBoundingClientRect();
      var r = g && g.getBoundingClientRect ? g.getBoundingClientRect() : null;
      var w = pop.offsetWidth || 280, h = pop.offsetHeight || 160;
      var left = r ? r.left - sr.left + r.width / 2 - w / 2 : 12;
      var top = r ? r.bottom - sr.top + 8 : 12;
      if (r && top + h > sr.height - 12) top = r.top - sr.top - h - 8;
      left = Math.max(12, Math.min(left, sr.width - w - 12));
      top = Math.max(12, Math.min(top, Math.max(12, sr.height - h - 12)));
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
    } catch (e) { /* keep the default position */ }
  }
  function closePopover(restoreFocus) {
    var pop = $('popover');
    if (!pop || pop.hidden) return;
    setHidden(pop, true);
    captionFocus.selected = null;
    syncCaptions();
    if (restoreFocus && state.popReturn && state.popReturn.focus) state.popReturn.focus();
    state.popReturn = null;
  }

  /* ------------------------------------------------------------------------
   * Whole System HTML views
   * --------------------------------------------------------------------- */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, parent) {
    var n = doc.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, String(attrs[k])); });
    if (parent) parent.appendChild(n);
    return n;
  }
  function svgText(parent, x, y, text, anchor) {
    var n = svgEl('text', { x: x, y: y, 'text-anchor': anchor || 'middle' }, parent);
    n.textContent = text;
    return n;
  }
  // A recap-style table; with target, the existing <table> is refilled.
  function table(heads, rows, cls, target) {
    var tbl = target ? clear(target) : el('table');
    tbl.className = 'recap-table' + (cls ? ' ' + cls : '');
    var thead = el('thead'), tr = el('tr');
    heads.forEach(function (h, i) {
      var th = el('th', i % 2 ? 'is-green' : 'is-violet', h);
      th.setAttribute('scope', 'col');
      tr.appendChild(th);
    });
    add(tbl, add(thead, tr));
    var tbody = el('tbody');
    rows.forEach(function (cells) {
      var row = el('tr');
      cells.forEach(function (c) {
        var td = el('td');
        if (c && typeof c === 'object' && c.tagName) td.appendChild(c);
        else td.textContent = str(c);
        row.appendChild(td);
      });
      tbody.appendChild(row);
    });
    tbl.appendChild(tbody);
    return tbl;
  }
  function frag() { return el('span'); }

  // The row order of a state machine: a depth-first walk from the initial
  // state along the transitions in their listed order, then any state the
  // walk never reaches, in listed order. Most transitions then point forward.
  function stateOrder(sm) {
    var listed = arr(sm.states).map(str), out = [];
    var walk = function (s) {
      if (listed.indexOf(s) < 0 || out.indexOf(s) >= 0) return;
      out.push(s);
      arr(sm.transitions).forEach(function (tr) { if (str(tr.from) === s) walk(str(tr.to)); });
    };
    walk(str(sm.initial));
    listed.forEach(function (s) { if (out.indexOf(s) < 0) out.push(s); });
    return out;
  }
  // One state machine as pills in a row with numbered arcs, followed by a
  // table of its transitions. Forward arcs run above the row and backward
  // arcs below it. An arc's apex rises with its span (22px for neighbours,
  // 26px more per extra state, 14px more per repeated pair), so a longer arc
  // always clears a shorter one, and each number badge sits on its own apex.
  function stateMachineCard(sm, index) {
    var card = el('section', 'panel sys-card');
    var ent = M.entityById[sm.entity];
    add(card, el('h3', null, t('sm.title', { field: str(sm.field), entity: ent ? str(ent.label) : str(sm.entity) })), el('p', 'meta', t('sm.initial', { s: str(sm.initial) })));
    var states = stateOrder(sm);
    var outgoing = dict();
    arr(sm.transitions).forEach(function (tr) { outgoing[tr.from] = true; });
    var widths = states.map(function (s) { return Math.max(64, str(s).length * 7.4 + 26); });
    var gap = 46, x = 30, centers = [];
    widths.forEach(function (w) { centers.push(x + w / 2); x += w + gap; });
    var width = x - gap + 16;
    var pairs = dict(), arcs = [];
    arr(sm.transitions).forEach(function (tr, k) {
      var a = states.indexOf(str(tr.from)), b = states.indexOf(str(tr.to));
      if (a < 0 || b < 0) return;
      var key = a + '>' + b;
      pairs[key] = (pairs[key] || 0) + 1;
      var span = Math.max(1, Math.abs(b - a));
      arcs.push({ a: a, b: b, k: k + 1, h: 22 + 26 * (span - 1) + 14 * (pairs[key] - 1), up: b >= a, tr: tr });
    });
    var upMax = 0, downMax = 0;
    arcs.forEach(function (c) { if (c.up) upMax = Math.max(upMax, c.h); else downMax = Math.max(downMax, c.h); });
    var pillH = 28, rowY = 14 + upMax + pillH / 2, height = rowY + pillH / 2 + downMax + 16;
    var svg = svgEl('svg', { class: 'sm-svg', width: Math.round(width), height: Math.round(height), viewBox: '0 0 ' + Math.round(width) + ' ' + Math.round(height), role: 'img', 'aria-label': t('sm.diagram', { field: str(sm.field) }) });
    var defs = svgEl('defs', {}, svg);
    var markerId = 'la-sm-arrow-' + index;
    var marker = svgEl('marker', { id: markerId, viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, defs);
    svgEl('path', { d: 'M1 1.2 9 5 1 8.8z', class: 'sm-arrow' }, marker);
    // Start marker before the initial state.
    svgEl('circle', { cx: 12, cy: rowY, r: 4.5, class: 'sm-start' }, svg);
    svgEl('path', { d: 'M17 ' + rowY + 'H' + (centers[0] - widths[0] / 2 - 3), class: 'sm-arc', 'marker-end': 'url(#' + markerId + ')' }, svg);
    // Arcs first, badges after, so no arc is ever drawn over a badge.
    var badges = [];
    arcs.forEach(function (c) {
      var x1 = centers[c.a], x2 = centers[c.b];
      var y0 = c.up ? rowY - pillH / 2 : rowY + pillH / 2;
      var apex = c.up ? y0 - c.h : y0 + c.h;
      var d;
      if (c.a === c.b) {
        // A cubic loop reaches 3/4 of the way to its control points.
        var cy = y0 + (apex - y0) * 4 / 3;
        d = 'M' + (x1 - 10) + ' ' + y0 + 'C' + (x1 - 26) + ' ' + cy + ' ' + (x1 + 26) + ' ' + cy + ' ' + (x1 + 10) + ' ' + y0;
      } else {
        // A quadratic arc reaches half way to its control point.
        d = 'M' + (x1 + (x2 > x1 ? 8 : -8)) + ' ' + y0 + 'Q' + ((x1 + x2) / 2) + ' ' + (2 * apex - y0) + ' ' + (x2 + (x2 > x1 ? -8 : 8)) + ' ' + y0;
      }
      svgEl('path', { d: d, class: 'sm-arc' + (c.tr.inferred ? ' is-inferred' : ''), 'data-k': c.k, 'marker-end': 'url(#' + markerId + ')' }, svg);
      badges.push({ x: (x1 + x2) / 2, y: apex, k: c.k });
    });
    badges.forEach(function (b) {
      var num = svgEl('g', { class: 'sm-num', 'data-k': b.k }, svg);
      svgEl('circle', { cx: b.x, cy: b.y, r: 9 }, num);
      svgText(num, b.x, b.y + 3.5, String(b.k));
    });
    states.forEach(function (s, i) {
      var g = svgEl('g', { class: 'sm-state' + (s === sm.initial ? ' is-initial' : '') + (!outgoing[s] ? ' is-terminal' : '') }, svg);
      svgEl('rect', { x: centers[i] - widths[i] / 2, y: rowY - pillH / 2, width: widths[i], height: pillH, rx: pillH / 2 }, g);
      svgText(g, centers[i], rowY + 4, str(s));
    });
    var scroll = el('div', 'sm-scroll');
    scroll.appendChild(svg);
    card.appendChild(scroll);
    var rows = arr(sm.transitions).map(function (tr, k) {
      var ev = tr.evidence ? evChip(tr.evidence) : el('span', 'muted', tr.inferred ? t('sm.inferred') : '—');
      return [String(k + 1), str(tr.from) + ' → ' + str(tr.to) + (tr.inferred ? ' (' + t('kind.inferred') + ')' : ''), str(tr.trigger), ev];
    });
    if (rows.length) {
      var wrap = el('div', 'recap-scroll');
      wrap.appendChild(table([t('sm.num'), t('sm.transition'), t('sm.trigger'), t('sm.evidence')], rows));
      card.appendChild(wrap);
    }
    return card;
  }

  function linkLine(l) {
    var from = M.entityById[l.from], to = M.entityById[l.to];
    return (from ? str(from.label) : str(l.from)) + ' → ' + (to ? str(to.label) : str(l.to)) + (l.label ? ' · ' + str(l.label) : '') + (isDashed(l) ? ' (' + (l.inferred === true ? t('kind.inferred') : str(l.kind)) + ')' : '');
  }
  function featureLinks(id) {
    var feats = entityFeatures(M, id);
    if (!feats.length) return el('p', 'muted', t('int.noFeatures'));
    var ul = el('ul');
    feats.forEach(function (x) { ul.appendChild(add(el('li'), link(x.route, str(x.fe.feature.title)))); });
    return ul;
  }
  function entityCard(e, extra) {
    var card = el('section', 'panel sys-card');
    add(card, el('h3', null, str(e.label)), el('p', 'meta', [str(e.kind), str(e.sub), e.repo ? str(e.repo) : '', e.inferred ? t('kind.inferred') : ''].filter(Boolean).join(' · ')));
    if (arr(e.evidence).length) card.appendChild(evList(e.evidence, 6));
    if (extra) extra(card);
    return card;
  }

  var VIEWS = {
    data: function (view) {
      var machines = arr(MAP.stateMachines);
      var sec = el('div', 'sys-section');
      sec.appendChild(el('span', 'eyebrow', t('data.machines')));
      if (machines.length) machines.forEach(function (sm, i) { sec.appendChild(stateMachineCard(sm, i)); });
      else sec.appendChild(el('p', 'empty-note', t('data.noMachines')));
      view.appendChild(sec);
      var stores = M.entities.filter(function (e) { return STORE_KINDS.indexOf(e.kind) >= 0; });
      var sec2 = el('div', 'sys-section');
      sec2.appendChild(el('span', 'eyebrow', t('data.stores')));
      if (stores.length) {
        var grid = el('div', 'card-grid');
        stores.forEach(function (e) {
          grid.appendChild(entityCard(e, function (card) {
            var mine = machines.filter(function (sm) { return sm.entity === e.id; });
            if (mine.length) {
              card.appendChild(el('span', 'eyebrow', t('data.machinesOn')));
              var ul = el('ul');
              mine.forEach(function (sm) { ul.appendChild(el('li', null, str(sm.field) + ': ' + arr(sm.states).join(' · '))); });
              card.appendChild(ul);
            }
            var ls = M.links.filter(function (l) { return l.from === e.id || l.to === e.id; });
            if (ls.length) {
              card.appendChild(el('span', 'eyebrow', t('data.links')));
              var ul2 = el('ul');
              ls.forEach(function (l) { ul2.appendChild(el('li', null, linkLine(l))); });
              card.appendChild(ul2);
            }
          }));
        });
        sec2.appendChild(grid);
      } else {
        sec2.appendChild(el('p', 'empty-note', t('data.noStores')));
      }
      view.appendChild(sec2);
    },
    integrations: function (view) {
      var list = M.entities.filter(function (e) { return INTEGRATION_KINDS.indexOf(e.kind) >= 0; });
      if (!list.length) { view.appendChild(el('p', 'empty-note', t('int.none'))); return; }
      var grid = el('div', 'card-grid');
      list.forEach(function (e) {
        grid.appendChild(entityCard(e, function (card) {
          var ls = M.links.filter(function (l) { return l.from === e.id || l.to === e.id; });
          if (ls.length) {
            card.appendChild(el('span', 'eyebrow', t('int.links')));
            var ul = el('ul');
            ls.forEach(function (l) { ul.appendChild(el('li', null, linkLine(l))); });
            card.appendChild(ul);
          }
          card.appendChild(el('span', 'eyebrow', t('int.features')));
          card.appendChild(featureLinks(e.id));
        }));
      });
      view.appendChild(grid);
    },
    findings: function (view) {
      var counts = severityCounts();
      var summary = el('section', 'panel sys-card');
      var row = el('div', 'summary-row');
      add(row, el('strong', null, t('find.total', { n: M.findings.length })));
      SEVERITIES.forEach(function (s) { add(row, sevChip(s), el('span', null, String(counts[s]))); });
      add(summary, el('span', 'eyebrow', t('find.summary')), row);
      view.appendChild(summary);
      if (!M.findings.length) { view.appendChild(el('p', 'empty-note', t('find.none'))); return; }
      var rows = sortFindings(M.findings).map(function (f) {
        var first = frag();
        add(first, sevChip(f.severity), doc.createTextNode(' '), el('strong', null, str(f.id) + ' · ' + str(f.title)));
        var where = frag();
        if (arr(f.evidence).length) where.appendChild(evChip(f.evidence[0]));
        var at = findingSteps(M, f.id)[0];
        if (at) {
          var a2 = stepAt(M, at);
          var place = link(at, chapterLabel(a2.fe.chapter) + ' / ' + str(a2.feature.title) + ' / ' + str(a2.flow.title) + ' / ' + (at.si + 1), 'place');
          place.setAttribute('title', t('finding.open'));
          where.appendChild(place);
        } else {
          where.appendChild(el('span', 'place muted', t('find.unattached')));
        }
        return [first, where, str(f.fix)];
      });
      var wrap = el('div', 'recap-scroll');
      wrap.appendChild(table([t('recap.finding'), t('recap.where'), t('recap.fix')], rows, 'findings-table'));
      view.appendChild(wrap);
    }
  };

  function renderStage() {
    var view = $('view'), svg = $('iso');
    closePopover(false);
    var stepView = isStep();
    var overview = !stepView && state.route.view === 'overview';
    setHidden(svg, !(stepView || overview));
    setHidden(view, stepView || overview);
    $('stage').classList.toggle('is-diagram', stepView || overview);
    setHidden($('tools'), !stepView);
    if (stepView) drawStep(false);
    else if (overview) drawOverview();
    else {
      if (stage) { state.runToken += 1; stage.clear(); state.drawnFor = null; state.visible = []; }
      renderReqCard([]);
      clear(view);
      VIEWS[state.route.view](view);
    }
    renderLegend(stepView ? 'step' : overview ? 'overview' : null);
    if (overview && state.pendingFocus && stage && stage.nodes[state.pendingFocus]) openPopover(state.pendingFocus, stage.nodes[state.pendingFocus].g);
    state.pendingFocus = null;
  }

  function legendItem(dotCls, style, text) {
    var s = el('span');
    if (dotCls !== null) {
      var d = el('span', dotCls);
      if (style) d.style.setProperty('background', style);
      d.setAttribute('aria-hidden', 'true');
      s.appendChild(d);
    }
    s.appendChild(doc.createTextNode(text));
    return s;
  }
  function renderLegend(kind) {
    var lg = clear($('legend'));
    setHidden(lg, !kind);
    if (kind === 'step') {
      var x = el('span', 'legend-x', '✕');
      x.setAttribute('aria-hidden', 'true');
      add(lg,
        legendItem('legend-dot', 'var(--pk-request)', t('legend.request')),
        legendItem('legend-dot is-square', 'var(--pk-write)', t('legend.write')),
        legendItem('legend-dot', 'var(--pk-lookup)', t('legend.lookup')),
        legendItem('legend-dot', 'var(--pk-response)', t('legend.response')),
        legendItem('legend-dot', 'var(--pk-heartbeat)', t('legend.heartbeat')),
        legendItem('legend-dot legend-ring', null, t('legend.handshake')),
        add(el('span'), x, doc.createTextNode(t('legend.failed'))),
        el('span', 'legend-note', t('legend.dashed')));
    } else if (kind === 'overview') {
      add(lg, el('span', null, t('legend.overview')), el('span', 'legend-note', t('legend.dashed') + ' · ' + t('legend.inferred')));
    }
  }

  /* ------------------------------------------------------------------------
   * Recap panel, timeline and flow tabs
   * --------------------------------------------------------------------- */
  function renderRecap() {
    var panel = $('recap-panel');
    var show = false;
    if (isStep()) {
      var at = current(), s = at.step, fl = at.flow, steps = at.steps;
      var hasRecapStep = steps.some(function (x) { return x.badge === 'RECAP'; });
      var isLast = state.route.si === steps.length - 1;
      show = s.badge === 'RECAP' || (arr(fl.recap).length > 0 && isLast && !hasRecapStep);
      if (show) {
        var audit = arr(s.findings).length > 0;
        var rows = arr(fl.recap).map(function (r) {
          var mid = looksLikeEvidence(r.decision) ? evChip(r.decision) : str(r.decision);
          return [str(r.question), mid, str(r.because)];
        });
        if (!rows.length && audit) {
          rows = arr(s.findings).map(function (id) {
            var f = M.findingById[id] || { id: id };
            return [str(f.id) + (f.title ? ' · ' + str(f.title) : ''), arr(f.evidence).length ? evChip(f.evidence[0]) : '', str(f.fix)];
          });
        }
        show = rows.length > 0;
        if (show) {
          $('recap-title').textContent = str(s.badge === 'RECAP' ? s.title : t('recap.title'));
          var heads = audit ? [t('recap.finding'), t('recap.where'), t('recap.fix')] : [t('recap.question'), t('recap.decision'), t('recap.because')];
          table(heads, rows, null, $('recap-table'));
        }
      }
    }
    setHidden(panel, !show);
    $('main').classList.toggle('has-recap', show);
  }

  function renderTimeline() {
    var tabs = clear($('flow-tabs'));
    var ol = clear($('timeline'));
    if (isStep()) {
      var at = current(), flows = arr(at.feature.flows);
      setHidden(tabs, flows.length < 2);
      flows.forEach(function (fl, li) {
        var b = el('button', 'nav-pill' + (li === state.route.li ? ' is-active' : ''), str(fl.title));
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(li === state.route.li));
        b.addEventListener('click', function () { go({ kind: 'step', fi: state.route.fi, li: li, si: 0 }); });
        tabs.appendChild(b);
      });
      $('tl-title').textContent = t('tl.flow');
      var n = at.steps.length;
      at.steps.forEach(function (s, si) {
        var li = el('li', si < state.route.si ? 'is-passed' : si === state.route.si ? 'is-current' : '');
        var b = el('button', 'tl-dot', si + 1);
        b.type = 'button';
        b.setAttribute('aria-label', t('tl.stepLabel', { i: si + 1, n: n, title: str(s.title) }));
        if (si === state.route.si) b.setAttribute('aria-current', 'step');
        b.addEventListener('click', function () { go({ kind: 'step', fi: state.route.fi, li: state.route.li, si: si }); });
        var lab = el('span', 'tl-label', str(s.title));
        lab.title = str(s.title);
        add(li, b, lab);
        ol.appendChild(li);
      });
      $('tl-count').textContent = t('tl.stepOf', { i: state.route.si + 1, n: n });
    } else {
      setHidden(tabs, true);
      $('tl-title').textContent = t('tl.system');
      var vi = SYSTEM_VIEWS.indexOf(state.route.view);
      SYSTEM_VIEWS.forEach(function (v, i) {
        var li = el('li', i < vi ? 'is-passed' : i === vi ? 'is-current' : '');
        var b = el('button', 'tl-dot', i + 1);
        b.type = 'button';
        b.setAttribute('aria-label', t('tl.stepLabel', { i: i + 1, n: SYSTEM_VIEWS.length, title: viewTitle(v) }));
        if (i === vi) b.setAttribute('aria-current', 'step');
        b.addEventListener('click', function () { go({ kind: 'system', view: v }); });
        add(li, b, el('span', 'tl-label', viewTitle(v)));
        ol.appendChild(li);
      });
      $('tl-count').textContent = t('tl.viewOf', { i: vi + 1, n: SYSTEM_VIEWS.length });
    }
  }

  /* ------------------------------------------------------------------------
   * Guide panel and "You'll learn"
   * --------------------------------------------------------------------- */
  var CHG = { '+': ['chg-add', '+', 'chg.add'], '~': ['chg-mod', '~', 'chg.mod'], '-': ['chg-del', '−', 'chg.del'] };
  function findingCard(f) {
    var card = el('div', 'finding-card');
    var row = el('div', 'row');
    add(row, sevChip(f.severity), el('span', 'ttl', str(f.id) + ' · ' + str(f.title)));
    card.appendChild(row);
    var imp = el('div');
    add(imp, el('span', 'k', t('finding.impact')), doc.createTextNode(str(f.impact)));
    var fix = el('div');
    add(fix, el('span', 'k', t('finding.fix')), doc.createTextNode(str(f.fix)));
    add(card, imp, fix);
    if (arr(f.evidence).length) card.appendChild(evList(f.evidence, 4));
    return card;
  }
  function setCallout(text) {
    $('callout-text').textContent = str(text);
    setHidden($('callout'), !str(text).trim());
  }
  // The overview's entity index: an HTML button per entity that opens the
  // same popover as its map node. It is the accessible path to the popover,
  // and an index of the map.
  function renderEntityIndex(show) {
    var ul = clear($('entity-index'));
    setHidden($('entities-section'), !show || !M.entities.length);
    if (!show) return;
    M.entities.forEach(function (e) {
      var b = el('button', null, str(e.label || e.id));
      b.type = 'button';
      b.setAttribute('aria-haspopup', 'dialog');
      b.setAttribute('data-entity', str(e.id));
      b.setAttribute('aria-label', t('pop.open', { name: str(e.label || e.id) }));
      b.addEventListener('click', function () {
        var n = stage && own(stage.nodes, e.id) ? stage.nodes[e.id] : null;
        openPopover(e.id, n ? n.g : null, b);
      });
      ul.appendChild(add(el('li'), b));
    });
  }
  function renderGuide() {
    var badge = $('step-badge'), body = $('step-body');
    var changes = clear($('changes')), rules = clear($('rules')), cards = clear($('finding-cards'));
    var announce;
    if (isStep()) {
      var at = current(), s = at.step, n = at.steps.length, i = state.route.si + 1;
      $('step-count').textContent = t('step.count', { i: i, n: n });
      var b = str(s.badge);
      badge.className = 'badge badge-' + b.toLowerCase();
      badge.textContent = t('badge.' + b);
      $('step-title').textContent = str(s.title);
      body.innerHTML = markdown(s.body);
      setHidden(body, !str(s.body).trim());
      arr(s.changes).forEach(function (c) {
        var spec = own(CHG, c.op) ? CHG[c.op] : CHG['~'];
        var chip = el('span', spec[0], spec[1]);
        chip.setAttribute('aria-label', t(spec[2]));
        changes.appendChild(add(el('li'), chip, el('span', null, str(c.text))));
      });
      setHidden($('changes-section'), !arr(s.changes).length);
      arr(s.rules).forEach(function (r) {
        var li = add(el('li'), el('span', null, str(r.text)));
        if (r.evidence) li.appendChild(evChip(r.evidence));
        rules.appendChild(li);
      });
      setHidden($('rules-section'), !arr(s.rules).length);
      // The step's own evidence, as the same chips the rules use.
      var stepEv = clear($('step-evidence'));
      arr(s.evidence).forEach(function (x) { stepEv.appendChild(evChip(x)); });
      setHidden($('evidence-section'), !arr(s.evidence).length);
      setHidden($('entities-section'), true);
      var fs = s.badge === 'RECAP' ? [] : arr(s.findings).map(function (id) { return M.findingById[id]; }).filter(Boolean);
      fs.forEach(function (f) { cards.appendChild(findingCard(f)); });
      setHidden($('findings-section'), !fs.length);
      setCallout(s.keyIdea);
      announce = t('announce.step', { i: i, n: n, title: str(s.title) });
    } else {
      var v = state.route.view, vi = SYSTEM_VIEWS.indexOf(v) + 1;
      $('step-count').textContent = t('view.count', { i: vi, n: SYSTEM_VIEWS.length });
      badge.className = 'badge ' + { overview: 'badge-setup', data: 'badge-edge', integrations: 'badge-flow', findings: 'badge-finding' }[v];
      badge.textContent = t('badge.' + v);
      $('step-title').textContent = viewTitle(v);
      var counts = severityCounts();
      var machines = arr(MAP.stateMachines);
      var text = {
        overview: t('sys.overview.body', { entities: count('entity', M.entities.length), links: count('link', M.links.length), repos: count('repo', arr(MAP.system && MAP.system.repos).length) }),
        data: t('sys.data.body', {
          machines: count('machine', machines.length),
          transitions: count('transition', machines.reduce(function (k, sm) { return k + arr(sm.transitions).length; }, 0)),
          stores: count('store', M.entities.filter(function (e) { return STORE_KINDS.indexOf(e.kind) >= 0; }).length)
        }),
        integrations: t('sys.integrations.body', { integrations: count('integration', M.entities.filter(function (e) { return INTEGRATION_KINDS.indexOf(e.kind) >= 0; }).length) }),
        findings: t('sys.findings.body', { findings: count('finding', M.findings.length), counts: SEVERITIES.map(function (s) { return counts[s] + ' ' + t('sev.' + s); }).join(', ') })
      }[v];
      body.innerHTML = markdown(v === 'overview' && MAP.system && MAP.system.summary ? MAP.system.summary + '\n\n' + text : text);
      setHidden(body, false);
      setHidden($('changes-section'), true);
      setHidden($('rules-section'), true);
      setHidden($('evidence-section'), true);
      setHidden($('findings-section'), true);
      renderEntityIndex(v === 'overview');
      setCallout(t('sys.' + v + '.key'));
      announce = t('announce.view', { i: vi, n: SYSTEM_VIEWS.length, title: viewTitle(v) });
    }
    var prev = neighbor(M, state.route, -1), next = neighbor(M, state.route, 1);
    $('prev').disabled = !prev;
    var nextLabel = next ? t('guide.next', { title: routeTitle(next) }) : t('guide.restart');
    $('next-label').textContent = nextLabel;
    $('next').setAttribute('title', nextLabel);
    $('announce').textContent = announce;
  }

  function renderLearn() {
    var card = $('learn-card');
    if (!isStep()) { setHidden(card, true); return; }
    var at = current(), goals = arr(at.feature.goals);
    setHidden(card, !goals.length);
    var done = goalCoverage(at.feature, isVisited);
    var ul = clear($('goals'));
    goals.forEach(function (g, i) {
      var label = el('label');
      var box = el('input');
      box.type = 'checkbox';
      box.checked = done[i];
      box.disabled = true;
      var mark = el('span', 'check-box');
      mark.setAttribute('aria-hidden', 'true');
      add(label, box, mark, el('span', 'check-text', str(g)));
      ul.appendChild(add(el('li'), label));
    });
    $('learn-count').textContent = t('learn.count', { done: done.filter(Boolean).length, n: goals.length });
  }

  /* ------------------------------------------------------------------------
   * Toast
   * --------------------------------------------------------------------- */
  var toastTimer;
  function toast(message) {
    var node = $('toast');
    $('toast-text').textContent = message;
    setHidden(node, false);
    node.classList.remove('is-visible');
    void node.offsetWidth;
    node.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { setHidden(node, true); }, 2200);
  }

  /* ------------------------------------------------------------------------
   * Search (⌘K / Ctrl+K)
   * --------------------------------------------------------------------- */
  var INDEX = buildSearchIndex(M);
  var results = [];
  var activeResult = 0;
  var BADGE_FOR = { feature: 'badge-flow', entity: 'badge-setup', rule: 'badge-edge', finding: 'badge-finding' };
  function openResults(q) {
    var box = clear($('search-results'));
    if (!str(q).trim()) { closeResults(true); return; }
    results = search(INDEX, q, 30);
    activeResult = 0;
    if (!results.length) box.appendChild(el('div', 'search-empty', t('app.searchEmpty', { q: str(q).trim() })));
    results.forEach(function (r, i) {
      var b = el('button', 'search-item' + (i === 0 ? ' is-active' : ''));
      b.type = 'button';
      b.id = 'sr-' + i;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === 0));
      add(b, el('span', 'badge ' + BADGE_FOR[r.kind], t('search.' + r.kind)), el('span', null, r.label), el('span', 'sub', r.sub));
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () { choose(i); });
      box.appendChild(b);
    });
    setHidden(box, false);
    $('search').setAttribute('aria-expanded', 'true');
    if (results.length) $('search').setAttribute('aria-activedescendant', 'sr-0');
    else $('search').removeAttribute('aria-activedescendant');
  }
  // keepOverlay leaves the narrow-screen overlay open (the field is empty
  // but still focused).
  function closeResults(keepOverlay) {
    setHidden($('search-results'), true);
    $('search').setAttribute('aria-expanded', 'false');
    $('search').removeAttribute('aria-activedescendant');
    if (!keepOverlay) $('search-wrap').classList.remove('is-open');
  }
  function moveActive(delta) {
    if (!results.length) return;
    activeResult = (activeResult + delta + results.length) % results.length;
    var items = $('search-results').querySelectorAll('.search-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('is-active', i === activeResult);
      items[i].setAttribute('aria-selected', String(i === activeResult));
    }
    $('search').setAttribute('aria-activedescendant', 'sr-' + activeResult);
    if (items[activeResult] && items[activeResult].scrollIntoView) items[activeResult].scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    var r = results[i];
    if (!r) return;
    closeResults();
    $('search').value = '';
    $('search').blur();
    go(r.route, r.focus);
  }
  function openSearch() {
    if (media('(max-width: 900px)')) $('search-wrap').classList.add('is-open');
    $('search').focus();
    if ($('search').select) $('search').select();
  }
  function initSearch() {
    var input = $('search');
    input.addEventListener('input', function () { openResults(input.value); });
    input.addEventListener('focus', function () { if (input.value) openResults(input.value); });
    input.addEventListener('blur', function () { setTimeout(function () { closeResults(); }, 120); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(activeResult); }
      else if (e.key === 'Escape') { e.preventDefault(); input.value = ''; closeResults(); input.blur(); }
    });
    $('search-open').addEventListener('click', openSearch);
  }

  /* ------------------------------------------------------------------------
   * Drawer and keyboard
   * --------------------------------------------------------------------- */
  var app = $('app');
  function setDrawer(open) {
    if (!app) return;
    var was = app.classList.contains('drawer-open');
    app.classList.toggle('drawer-open', open);
    $('hamburger').setAttribute('aria-expanded', String(open));
    if (open) {
      var first = doc.querySelector('#tree .tree-item.is-active') || doc.querySelector('#tree .folder-row');
      if (first && first.focus) first.focus();
    } else if (was && $('hamburger').focus) {
      $('hamburger').focus();
    }
  }
  function replay() {
    if (!isStep()) return;
    drawStep(true);
  }
  function initKeys() {
    $('hamburger').addEventListener('click', function () { setDrawer(!app.classList.contains('drawer-open')); });
    $('backdrop').addEventListener('click', function () { setDrawer(false); });
    $('prev').addEventListener('click', function () { step(-1); });
    $('next').addEventListener('click', function () { step(1); });
    $('replay').addEventListener('click', replay);
    $('pause').addEventListener('click', togglePause);
    doc.addEventListener('keydown', function (e) {
      if (e.defaultPrevented) return;
      var target = e.target || {};
      var tagName = str(target.tagName).toUpperCase();
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tagName) && target.type !== 'checkbox' || target.isContentEditable === true;
      if ((e.metaKey || e.ctrlKey) && str(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      } else if (e.key === 'Escape') {
        if ($('popover') && !$('popover').hidden) closePopover(true);
        else if ($('search-wrap').classList.contains('is-open') || !$('search-results').hidden) closeResults();
        else setDrawer(false);
      } else if (typing || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        // Under RTL the left arrow points forward, so it means "next".
        var forward = (e.key === 'ArrowRight') !== (html.getAttribute('dir') === 'rtl');
        e.preventDefault();
        step(forward ? 1 : -1);
      } else if (e.key === 'r' || e.key === 'R') {
        replay();
      } else if (e.key === ' ' || e.key === 'Spacebar') {
        if (/^(BUTTON|A|SUMMARY)$/.test(tagName)) return;
        e.preventDefault();
        togglePause();
      }
    });
    doc.addEventListener('mousedown', function (e) {
      var pop = $('popover');
      if (!pop || pop.hidden || typeof pop.contains !== 'function') return;
      var target = e.target;
      if (pop.contains(target)) return;
      var node = target;
      while (node && node !== doc) {
        if (node.classList && node.classList.contains('ik-node')) return;
        node = node.parentNode;
      }
      closePopover(false);
    });
    root.addEventListener('hashchange', onRoute);
    // Crossing the 900px breakpoint moves the requirements card between the
    // SVG and the HTML block, so the stage is redrawn. Below it, a width
    // change only re-sizes the diagram: mobile browsers fire resize while
    // scrolling, and a redraw would restart the packets. Height changes are
    // ignored (the stage's own resize observer re-fits it).
    var wasNarrow = narrow(), lastWidth = 0;
    root.addEventListener('resize', function () {
      var now = narrow();
      if (now !== wasNarrow) { wasNarrow = now; renderStage(); return; }
      var r = now && $('iso').getBoundingClientRect ? $('iso').getBoundingClientRect() : null;
      if (r && r.width > 0 && Math.abs(r.width - lastWidth) > 0.5) { lastWidth = r.width; sizeStage(); }
    });
  }

  /* ------------------------------------------------------------------------
   * Boot
   * --------------------------------------------------------------------- */
  function render() {
    markVisited(state.route);
    renderTree();
    renderHead();
    renderHud();
    renderStage();
    renderRecap();
    renderTimeline();
    renderGuide();
    renderLearn();
  }

  initChrome();
  initSearch();
  initKeys();
  if (Kit && typeof Kit.create === 'function') stage = Kit.create($('iso'), { unit: 28 });
  if (!M.steps.length) $('main').insertBefore(el('p', 'empty-note', t('app.noData')), $('stage'));
  state.route = parseHash(M, root.location.hash) || firstRoute(M);
  render();
})(typeof window !== 'undefined' ? window : this);
