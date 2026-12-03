# scale-ui

scale-ui is the shared visual kit behind the `design-system-atlas` and `logic-atlas` skills. It implements the "designed to scale" visual language: a warm, paper-colored "engineering notebook" set entirely in monospace, with chunky buttons that cast a hard offset "pop" shadow and isometric 3D diagrams with pastel gradient faces and an ink outline. The full specification is in `designed-to-scale-style.md`, which ends with an implementation map from every recipe to the class or function that implements it.

The kit has three runtime files:

| File | What it is |
|---|---|
| `scale-ui.css` | Design tokens (light, dark and the OS dark preference), the page layout shell, every component recipe, the iso-kit SVG styles and the motion rules. |
| `iso-kit.js` | A plain browser script (no module syntax, no dependencies) that exposes `window.IsoKit` and draws isometric system diagrams in SVG. |
| `shell.html` | A kitchen-sink demo page that shows every recipe and every iso-kit feature in the full layout shell. Open it straight from disk. |

## Single source of truth

The kit lives once, in `shared/scale-ui/` at the root of the repository. Each skill gets a generated copy:

- `shared/scale-ui/{scale-ui.css, iso-kit.js, shell.html, README.md}` is copied to `skills/<skill>/assets/scale-ui/`.
- `shared/scale-ui/designed-to-scale-style.md` is copied to `skills/<skill>/references/designed-to-scale-style.md`.

Never edit the copies by hand. Edit `shared/scale-ui/` and run the sync script from the repository root:

```bash
node scripts/sync-scale-ui.mjs           # copy the kit into both skills
node scripts/sync-scale-ui.mjs --check   # exit 1 if any copy is missing or stale
node scripts/sync-scale-ui.mjs --help
```

## Self-containment rule

An atlas is a single HTML file that must work when it is opened with `file://` and must never make a network request. The builders therefore read `scale-ui.css` and `iso-kit.js` and inline them into the page, the CSS in a `<style>` element and the JavaScript in a `<script>` element. Nothing is loaded from a CDN: there is no `@import`, no remote `url()`, no web font download and no icon font. The font stack is `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`, so JetBrains Mono is used when it is installed locally and the system monospace font is used otherwise. `iso-kit.js` uses no `import` or `export`, so it can be pasted into a classic `<script>` element as it is. `shell.html` is the only file that references its siblings (with relative paths), because it is a development page.

## Theming and direction

- Set `data-theme="light"` or `data-theme="dark"` on `<html>` to choose a theme. When the attribute is absent, the operating system's dark preference applies. An explicit attribute always wins.
- Set `dir="rtl"` on `<html>` to mirror the layout. All direction-sensitive rules use CSS logical properties (`margin-inline-start`, `inset-inline-end`, `border-inline-start` and so on). The iso stage itself never mirrors: a diagram is spatial, so `svg.iso-stage` always renders left to right (`direction: ltr; unicode-bidi: isolate`, set both in the CSS and inline by `IsoKit.create`). Only the HTML chrome around it flips. After changing `dir` at runtime, call `stage.fit(padding)` again with the padding you normally use, so the requirements card moves to the new start corner (`stage.fit()` with no argument uses 40).
- `prefers-reduced-motion: reduce` disables every animation and transition, and iso-kit places packets at their final position at once.

## Shell composition

`shell.html` is the reference structure that the atlas pages copy:

```text
.app (100dvh on desktop)
├─ header.topbar     .hamburger · .brand (.brand-mark, "Word <span.brand-hl>Word</span>") · .topnav (.nav-pill + icon)
│                    · .spacer · .search (⌘K .kbd) · .btn-ghost.btn-icon (theme) · .btn-ghost.btn-icon (dir)
├─ aside.sidebar     .sidebar-head ("Course" · "40 lessons") · .sidebar-scroll > ul.tree · a.progress-card (pinned)
│                    folder row: .folder-chev · .folder-icon · .folder-name "01. Name" · .folder-count "x/y"
│                    child: a.tree-item > .tree-icon + name; the active one has the pop style
├─ main.sheet        .crumb · header.lesson-head (.lesson-title: h1 + .lesson-sub | .lesson-tags)
│                    · section.stage (.stage-top: .hud | .stage-tools  ·  svg  ·  .stage-legend)
│                    · .demo-toolbar (optional) · section.timeline-card (.timeline-head · ol.timeline)
└─ aside.guide       section.guide-card (.step-head · .step-title · p · .step-section "What changed"
                     · .callout · .step-actions [Back | Next: {title} →] · .key-hints) · section.learn-card
```

The kitchen sink places its recipe gallery in a `.page-section` after `.app`, so the shell itself stays exactly as an atlas page would look.

## CSS classes

### Layout shell

| Class | Description |
|---|---|
| `.app` | The page grid: sidebar 220px, main column, guide 280px, a 42px top bar row and 12px gutters. On desktop it fills the viewport (`100dvh`) and the sidebar, sheet and guide scroll on their own. Below 900px it becomes one stacked, scrolling column. Add `.drawer-open` to open the sidebar drawer below 900px. |
| `.topbar` | The transparent top bar with a soft bottom shadow: brand, nav pills, a wide search toward the end and square icon buttons. |
| `.brand`, `.brand-mark` | The product name and its small green pop square. |
| `.brand-hl` | The highlighter underline on the brand's second word: a `--green` band behind the lower ~45% of the glyphs. |
| `.topnav` | The row of `.nav-pill` links (each with a small line icon) in the top bar; hidden below 900px. |
| `.spacer` | A flexible gap that pushes the following top-bar items to the end. |
| `.hide-narrow` | Hides a top-bar item below 900px. |
| `.hamburger` | The menu button that opens the sidebar drawer; visible only below 900px. |
| `.drawer-backdrop` | The dimmed backdrop behind the open drawer; clicking it should close the drawer. |
| `.sidebar` | The course column: `.sidebar-head`, a scrolling `.sidebar-scroll` with the `.tree`, and the `.progress-card` pinned to the bottom. An off-canvas drawer below 900px. |
| `.sidebar-head`, `.sidebar-title` | The header row: folder icon and "Course" on the start side, a muted lesson count on the end side. |
| `.sidebar-scroll` | The scrolling area that holds the tree. |
| `.sheet` | The main card: crumb, lesson head, stage and timeline card. It scrolls on its own on desktop. |
| `.crumb` | The breadcrumb line (12.5px / 500); use `.sep` for separators. |
| `.lesson-head` | The page header row: `.lesson-title` on the start side and `.lesson-tags` at the end; the tags wrap under the title on narrow screens. `.row` is a wrapping row for extra chips. |
| `.lesson-title`, `.lesson-sub` | The `h1` and its muted subtitle. |
| `.lesson-tags` | The row of tags at the end of the title row. |
| `.hud` | The row of `.metric` boxes; it scrolls horizontally below 900px. |
| `.stage` | The stage card (12px radius, `--line` border, iso grid). A flex column: `.stage-top` on top, the diagram `<svg>` filling the middle and `.stage-legend` at the bottom start. On desktop it grows to fill the sheet (min 360px). |
| `.stage-top` | The stage's top row: the `.hud` on the start side and `.stage-tools` on the end side. |
| `.stage-tools` | The stage's own controls (Replay and Pause ghost buttons) at the top end. |
| `.stage-legend`, `.legend-dot` | The packet color legend at the bottom start of the stage (`.legend-dot.is-square` for writes). |
| `.demo-toolbar` | A small toolbar row under the stage for extra (demo or debug) controls. |
| `.timeline-card`, `.timeline-head` | The bordered card under the stage that holds the `.timeline`; its head shows "IN THIS FLOW" on the start side and a muted "Step n of N" on the end side. |
| `.guide` | The right-hand column; it stacks under the sheet below 900px. |
| `.guide-card` | The step card in the guide; it grows to fill the column. |
| `.step-head` | The step card header: `STEP n / N` on the start side, the step's `.badge` on the end side. |
| `.step-section` | A labelled block inside the step card, such as WHAT CHANGED. |
| `.step-actions` | Back (ghost) and `Next: {title} →` (pop, `flex: 1`) pinned to the bottom of the step card. |
| `.key-hints` | The muted key-hint row with `.kbd` caps under the step actions. |
| `.learn-card` | The "You'll learn" card in the guide. |
| `.page-section` | A padded section placed after the app (the kitchen sink puts its recipe gallery there). |
| `.panel` | A generic card for sections inside the sheet. |
| `.cluster` | A wrapping row of inline items with a 10px gap. |

### Typography and utilities

| Class | Description |
|---|---|
| `h1`, `.h1` | Page title: 30px / 800, letter-spacing −0.45px. |
| `.step-title` | Step title: 17.5px / 800. |
| `.body` | Body text: 13px / 400, line-height 1.55. |
| `.eyebrow`, `.micro` | Uppercase micro-label: 10.5px / 700, `--muted`. |
| `.muted` | Muted text color. |
| `.visually-hidden` | Hides content visually but keeps it for screen readers. |
| `.flip-rtl` | Mirrors a directional glyph (such as `→`) under `dir="rtl"`. |

### Component recipes

| Class | Description |
|---|---|
| `.btn-pop` | The primary pop button: green fill, ink border, hard offset shadow; it sinks on press. `.is-wide` widens the padding, and `.is-pressed` shows the pressed state permanently. |
| `.nav-pill` | A navigation pill; `.is-active` or `aria-current="page"` turns it into a pop button with a transparent border. |
| `.btn-ghost` | The secondary button on a card background with a thin drop; `aria-pressed="true"` tints it green. |
| `.btn-icon` | Add to `.btn-ghost` for a square 30px icon-only button (give it an `aria-label`). |
| `.tag` | A pill chip with an ink border and a small drop. |
| `.tag-time`, `.tag-level`, `.tag-steps` | Tag fills for duration, level and step count. |
| `.badge` | A tiny uppercase step-type pill (10px / 700). |
| `.badge-setup` | Beige setup badge. |
| `.badge-flow`, `.badge-solution` | Green flow and solution badges. |
| `.badge-edge` | Violet edge-case badge. |
| `.badge-finding` | Rust-tinted finding badge. |
| `.badge-recap` | Ink-filled recap badge with paper text. |
| `.metric` | A HUD metric box; holds `.metric-label` (micro-label with an icon) and `.metric-value` (15.5px / 700). |
| `.metric.is-ok`, `.metric.is-warn` | A 3px `--green-3` or `--rust` inline-start border. |
| `.flash` | Flashes a green tile background for 600ms (use it when a HUD value changes). |
| `.search` | The search field wrapper with a paper background; put an `<input>` and a `.kbd` inside. |
| `.kbd` | A key cap such as `⌘K`. |
| `.callout` | A KEY IDEA / COMING UP note; holds `.callout-icon` and `.callout-label`. |
| `.callout-violet` | The violet-tile variant of the callout. |
| `.toast` | A status toast at the top center under the nav; toggle `hidden` and add `.is-visible` to animate it in. |
| `.changes` | A changes list; each item starts with a `.chg-add` (+, green), `.chg-mod` (~, orange) or `.chg-del` (−, rust) chip. |
| `.checklist` | A list of `<label>`s, each with an `<input type="checkbox">`, a `.check-box` and a `.check-text`. |
| `.timeline` | A full-width step timeline of `<li>`s, each with a `.tl-dot` button (22px circle) and a `.tl-label`; mark items `.is-passed` or `.is-current`. Connectors up to the current step are inked; later ones stay muted. |
| `.recap-table` | A borderless table with row dividers and violet and green header tints (alternating, or `th.is-violet` / `th.is-green`). |
| `.tree` | The sidebar tree; each top-level `<li class="folder">` takes the next chapter color. |
| `.folder`, `.folder-row`, `.folder-icon`, `.folder-name` | A chapter folder, its toggle button, its colored folder icon and its name (`01. Name`). `.folder.is-collapsed` hides its children. |
| `.folder-chev` | The chevron at the start of a folder row; it turns down when the folder is open and mirrors under RTL. |
| `.folder-count` | The plain muted `x/y` counter at the end of a folder row. |
| `.tree-children` | The nested list with a vertical indent guide. |
| `.tree-item` | A lesson link; `.is-active` or `aria-current="page"` gives it the pop style (`--green`, 1px ink border, pop shadow). Wrap a done mark such as ✓ in `.is-done` to color it green. |
| `.tree-icon` | The small page icon at the start of a `.tree-item`. |
| `.count-badge` | A small round count pill, for places other than folder rows. |
| `.progress-card`, `.progress-bar` | The `PROGRESS 1 / 40 ›` card at the foot of the sidebar and its thin bar. Inside the card, `.row` lays out the line, `.value` is the `1 / 40` count and `.chev` is the trailing chevron. |

### iso-kit and motion

| Class | Description |
|---|---|
| `.iso-stage` | Added by `IsoKit.create` to its `<svg>`; always renders left to right. |
| `.stage-grid` | The faded isometric grid rectangle inside the SVG. |
| `.layer-floor`, `.layer-links`, `.layer-packets`, `.layer-ents`, `.layer-over`, `.layer-hud` | The SVG layers, in drawing order. |
| `.ik-node`, `.ik-cube`, `.ik-cylinder`, `.ik-slab`, `.ik-pill` | A node group and its shape. `.is-inferred`, `.is-active` and `.is-muted` reflect its state. |
| `.ik-glow` | The green glow ring at a node's base, shown while it is active. |
| `.ik-link`, `.ik-line` | A link group and its path. `.is-dashed`, `.is-active` and `.is-muted` reflect its state. |
| `.ik-packet`, `.ik-packet-{type}` | A packet in flight; `.is-failed` marks a failed packet. |
| `.ik-label`, `.ik-label-{plain,progress,success}` | A floating label pill. |
| `.ik-tag` | The name pill under a client slab and the actor pill. |
| `.ik-link-label` | A link caption on its paper chip. |
| `.ik-req` | The requirements card overlay. |
| `.ent-enter` | The entrance animation: scale 0.92 to 1 plus opacity over 240ms. |

## iso-kit API

```text
IsoKit.create(svgElement, { unit = 28 } = {}) -> stage
IsoKit.autoLayout(entities, links) -> { [id]: { gx, gy } }
IsoKit.KIND_MAP        kind -> { shape, color, icon, layer, device }
IsoKit.PACKET_COLORS   packet type -> hex color
IsoKit.GRADIENTS       color -> { top: [from, to], side: [from, to] }
IsoKit.ICONS           icon name -> 16x16 SVG path data
IsoKit.version         "1.0.0"

stage.project(gx, gy, gz = 0) -> { x, y }
stage.node({ id, kind, color, label, sub, gx, gy, inferred, icon }) -> <g>
stage.link({ id, from, to, dashed, label, kind }) -> <g>
stage.packet(linkId, { type = 'request', label } = {}) -> Promise<void>
stage.label({ at: nodeId | { x, y }, text, variant = 'plain', icon, progress }) -> <g>
stage.requirements({ title = 'REQUIREMENTS', rows: [[key, value, highlighted?], ...] }) -> <g>
stage.setActive(ids)
stage.show(ids)
stage.fit(padding = 40) -> { x, y, width, height }
stage.clear()
stage.pause()
stage.resume()
stage.isPaused() -> boolean
stage.svg, stage.unit, stage.layers, stage.nodes, stage.links
```

### `IsoKit.create(svgElement, { unit })`

Empties the `<svg>`, adds the `iso-stage` class and builds the layers in this exact order: `defs`, `rect.stage-grid`, `g.layer-floor`, `g.layer-links`, `g.layer-packets`, `g.layer-ents`, `g.layer-over`, `g.layer-hud`. The `defs` hold the gradients `g-{color}-top` and `g-{color}-side` for orange, green, blue, yellow, purple, slab and store (verbatim stops from the spec), the screen gradients, the arrowhead marker, the grid pattern and its fade mask. `unit` is the length of one grid unit in SVG units (28 by default). It also forces the SVG to render left to right and, when `ResizeObserver` exists, re-fits the stage whenever the SVG changes size.

### `stage.project(gx, gy, gz)`

The 2:1 isometric projection: `x = (gx − gy)·cos30°·unit` and `y = (gx + gy)·sin30°·unit − gz·unit`.

### `stage.node(options)`

Draws one entity, centered on the grid cell `(gx, gy)`, and returns its `<g>`. The shape, gradient and icon come from `IsoKit.KIND_MAP`:

| kind | Shape | Gradient | Icon |
|---|---|---|---|
| `client`, `web`, `browser` | laptop on a slab | slab | — |
| `mobile` | phone on a slab | slab | — |
| `admin` | laptop with a violet screen on a slab | slab | — |
| `service`, `api`, `server` | cube | blue | server |
| `gateway`, `load-balancer`, `router`, `middleware` | cube | orange | hierarchy |
| `cache`, `kv` / `session` | cube | green | bolt / signpost |
| `database`, `store` | cylinder | purple | db |
| `queue` / `job`, `cron` | cube | store (pale violet) | list / clock |
| `external`, `3rd-party`, `dns` / `push` / `payment` | cube | yellow | globe / bell / card |
| `actor` | `👤 label` pill | — | — |

Unknown kinds fall back to a blue cube with the server icon. `color` overrides the gradient with any `IsoKit.GRADIENTS` name, and `icon` overrides the icon with any `IsoKit.ICONS` name. `inferred: true` draws a dashed outline.

Shapes at scale 1 (unit 28):

- **Cube:** about 107 × 120 px with softly rounded corners, a 1.6px edge outline with round joins, and a 1.8px line icon of about 26px on the top face. The label (800 weight, 16px when it fits) and the sub-label (600 weight, muted, 11.5px when it fits) are centered on the front vertical edge and always fit inside the two front faces. A long label shrinks to 13px on one line, then wraps to two lines (15px down to 10px), then shrinks to 10.5px on one line, and only as a last resort is shortened with an ellipsis. A long sub-label shrinks to 9.5px, then is shortened with an ellipsis, and is dropped only when no label size leaves room for it. The full text always stays in the `aria-label` and the `<title>` tooltip.
- **Cylinder:** about 100 × 122 px, with the db icon, label and sub-label fitted inside the curved body the same way.
- **Slab + device:** a 131px-wide slab with a 15px rounded side, carrying a laptop (the screen spans about 44% of the slab width, about 63% with the keyboard) or a phone. The screen has a violet gradient and rounded content bars. The label and sub-label render as a floating pill (`.ik-tag`) under the slab.
- **Actor:** a `👤 label · sub` pill. Every node gets `role="img"` and `aria-label="{label} — {sub} ({kind})"`. Nodes are stored by `id` (adding the same id again replaces the node) and are drawn back to front by depth (`gx + gy`).

### `stage.link(options)`

Draws a smooth cubic path from the edge of node `from` to the edge of node `to`, with an ink stroke and an arrowhead, and returns its `<g>`. `dashed: true` uses `stroke-dasharray: 4 4` (async, inferred or cached). `label` prints a small muted caption at the midpoint of the curve on a small paper-colored chip (`.ik-link-label`), offset perpendicular to the path on its upper side, far enough that the chip never covers the path. `kind` is stored as `data-kind`. The id defaults to `"{from}->{to}"`. It throws if either node is unknown.

### `stage.packet(linkId, { type, label })`

Animates a packet along the link over 700–1100ms with ease-in-out and returns a Promise that resolves when it finishes. Types: `request` and `message` (amber), `response`, `event` and `push` (green), `lookup` (peach), `write` (a dark square), `heartbeat` (a pale dot with an ink outline), `handshake` (a green ring) and `failed`, which stops at the midpoint, turns `#e5534b`, shows ✕ and stays until `clear()`. Under `prefers-reduced-motion: reduce` the packet is placed at its final position at once and the Promise resolves immediately. The Promise rejects for an unknown link and resolves early if `clear()` is called mid-flight.

### `stage.label({ at, text, variant, icon, progress })`

Draws a floating pill in `g.layer-over`, centered above the node `at` (an id) or at the point `at` (`{ x, y }` in SVG coordinates). Pills use 12px text at scale 1, a card fill, a 1.5px ink border and a hard `0 1.5px 0` drop; their width comes from the rendered text. Variants: `plain` (card fill and an optional leading `icon`), `progress` (`◉ text ▬▬ 30%`, with `progress` from 0 to 100) and `success` (green fill with a leading ✓).

### `stage.requirements({ title, rows })`

Draws the `▤ REQUIREMENTS` note card as an overlay in `g.layer-hud`. Each row is `[key, value]` or `[key, value, true]`; highlighted rows sit on a green tile. Calling it again replaces the card.

The card is pinned 12px from the bottom-start corner of the visible SVG area (bottom-left, or bottom-right when the stage's container is `dir="rtl"`), inside the stage and above the legend row. It is scale-compensated, so it keeps a constant CSS size whatever the diagram's zoom. It does not count toward the fitted content bounds, so it never makes the stage taller. When the card exists, `fit()` slides the diagram away from the card's corner (toward the end side, or upward when there is no horizontal room), within the free letterbox space and without changing the scale. When the stage has no free space (for example a short, narrow stage), the card can still cover part of the diagram's bottom-start corner. It is repositioned after every `fit()` and on every resize.

### `stage.setActive(ids)` and `stage.show(ids)`

`setActive(ids)` shows the green glow ring on the listed nodes, keeps listed links (and links whose two ends are both listed) in full ink, and mutes everything else. An empty list clears the highlight. `show(ids)` makes only the listed entities visible, plus the listed links and the links whose two ends are both listed; `show(null)` shows everything. Entities that become visible, or that are shown for the first time, play the `.ent-enter` animation.

### `stage.fit(padding)`, `stage.clear()`, `stage.pause()`, `stage.resume()`

`fit` sets the `viewBox` to the bounds of every node and floating label plus `padding` (40 by default), with `preserveAspectRatio="xMidYMid meet"`, and stretches the grid around it. Hidden nodes still count, so the view does not jump between steps. The requirements card does not count. When the SVG is on screen, `fit` also pads the `viewBox` so the drawing is never scaled above 1.25 CSS px per SVG unit: a small diagram renders at about its natural size instead of being blown up, while a dense overview map may render smaller. The stage re-fits itself on resize with the last padding used. `clear` empties every layer and forgets all nodes, links and labels. `pause` freezes packets in flight and `resume` continues them (bind both to the Space key).

### `IsoKit.autoLayout(entities, links)`

Returns grid coordinates for an overview map or for any subset of it, such as the entities of one feature. Entities are grouped into five layers by kind (1 actors, clients, mobile and admin; 2 gateways and middleware; 3 services; 4 data, caches and queues; 5 externals), and the layers run left to right on screen. A layer with no entities takes no column, so a subset never shows an empty gap. Inside a layer, entities are taken in id order, except that entities linked to each other within the same layer are kept next to each other (a depth-first walk over those links, in id order), so that, where possible, such a link does not pass through a third entity of the layer. Pass every link you will draw; links between different layers do not change the order. Entities are stacked top to bottom, at most five per column, 7.5 grid units apart along both axes (210px down the screen at scale 1). Columns are 6 grid units apart (gx + 6, gy − 6: about 291px across the screen). With these steps every pair of neighbouring entities keeps at least 70px of visible link between their outlines at scale 1 (about 82px between two stacked cubes, the tightest case), and no entity or name pill overlaps another entity. The result depends only on the input, so re-runs never shuffle the map.

### Minimal example

```html
<section class="stage">
  <div class="stage-top"><div class="hud"></div><div class="stage-tools"></div></div>
  <svg id="map"></svg>
  <div class="stage-legend"></div>
</section>
<script>
  var stage = IsoKit.create(document.getElementById('map'));
  var entities = [
    { id: 'web', kind: 'client', label: 'Web app', sub: 'Next.js' },
    { id: 'api', kind: 'api', label: 'Orders API', sub: 'Node' },
    { id: 'db', kind: 'database', label: 'Orders DB', sub: 'Postgres' }
  ];
  var links = [
    { id: 'web-api', from: 'web', to: 'api' },
    { id: 'api-db', from: 'api', to: 'db', dashed: true }
  ];
  var layout = IsoKit.autoLayout(entities, links);
  entities.forEach(function (e) { stage.node(Object.assign({}, e, layout[e.id])); });
  links.forEach(function (l) { stage.link(l); });
  stage.requirements({ rows: [['Peak', '1.2k req/s', true], ['p95', '< 200 ms']] });
  stage.fit(36);
  stage.show(null);
  stage.packet('web-api', { type: 'request' }).then(function () {
    return stage.packet('api-db', { type: 'write' });
  });
</script>
```
