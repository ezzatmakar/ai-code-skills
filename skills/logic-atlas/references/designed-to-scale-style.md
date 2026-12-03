## 3. THE "DESIGNED TO SCALE" VISUAL LANGUAGE (shared `scale-ui`)

Write this whole section into `references/designed-to-scale-style.md` in **both** skills, and implement it in `shared/scale-ui/`.

Reference site: https://designed-to-scale.vercel.app (the spec below wins if the two disagree).

### 3.1 Character

The look is a warm paper/cream "engineering notebook". Everything is set in **monospace**. Shapes are soft and chunky. **Buttons and tags have a hard offset "pop" shadow**, like a sticker; it is not a blur. Diagrams are isometric 3D with pastel gradient faces and a dark ink outline. Colors are calm and few, and each color carries a meaning. Copy is short and friendly in a teaching tone.

### 3.2 Tokens (verbatim from the site)

```css
:root {
  --font: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --radius: 12px;

  /* surfaces */
  --paper:#f4ebe0; --paper-2:#f7efe4; --sheet:#f9f2e8; --card:#f8f0e6; --card-2:#f6eee3;
  /* lines */
  --line:#ddd3c5; --line-soft:#e6ddd0; --line-strong:#c6bbac; --edge:#46413b;
  /* text */
  --ink:#1d1b18; --ink-2:#34302b; --muted:#6f6961; --muted-2:#8b847a;
  /* accents */
  --green:#cfe3b2; --green-2:#b2d491; --green-3:#7fc278;
  --green-tile:#e8efd9; --green-tile-line:#c9d6b3;
  --violet:#e7ddf5; --violet-tile:#ebe3f1; --violet-tile-line:#d5c8e2;
  --orange:#fcdcbd; --mint:#dff0de; --rust:#d0683a; --rust-2:#d97a4f;
  /* tag fills (sampled) */
  --tag-time:#f6e6c9; --tag-level:#dff0de; --tag-steps:#e7ddf5;
  /* depth */
  --drop:var(--ink); --drop-2:var(--ink-2);
  --pop-shadow:1.5px 2.5px 0 var(--drop);
  --card-shadow: inset 0 1px 0 rgba(255,255,255,.6), 0 1px 0 rgba(0,0,0,.04), 0 10px 22px -16px rgba(0,0,0,.25);
}
:root[data-theme="dark"] {
  --paper:#211e1a; --paper-2:#25211c; --sheet:#28241f; --card:#26231e; --card-2:#24201c;
  --line:#342f28; --line-soft:#29251f; --line-strong:#4f473d; --edge:#c6bfb7;
  --ink:#efe6d6; --ink-2:#ddd3c2; --muted:#a3998b; --muted-2:#8d7f6c;
  --green:#3f4c2b; --green-2:#2e3b22; --green-3:#7fc278;
  --green-tile:#505c38; --green-tile-line:#3b422e;
  --violet:#493563; --violet-tile:#4f3e5c; --violet-tile-line:#41354e;
  --orange:#5a4531; --mint:#3c5c3a; --rust:#d0683a; --rust-2:#d97a4f;
  --tag-time:#5d4d32;
  --drop:#050403; --drop-2:#0b0907;
  --card-shadow: inset 0 1px 0 rgba(255,240,220,.04), 0 1px 0 rgba(0,0,0,.11), 0 10px 22px -16px rgba(0,0,0,.63);
}
```

**Chapter folder palette** (sidebar icons, in order): sand `#d9b98c`, green `#5fae57`, violet `#7c63d0`, orange `#e8853f`, blue `#2f86ce`, teal `#2a9d8f`, pink `#d9506a`, olive `#8c9a3c`, slate `#64728a`.

**Packet / legend colors**:

| Packet | Color |
|---|---|
| message / request | `#efb041` |
| store write | `#5d5466` (square) |
| lookup | `#f3b47f` |
| push / response / event | `#9fd28f` |
| heartbeat | `#f4fbef` with ink outline |
| failed | `#e5534b` with ✕ |
| handshake | green ring |

### 3.3 Typography

| Role | Size / weight | Notes |
|---|---|---|
| Page title (h1) | 30px / 800 | letter-spacing −0.45px |
| Step title | 17–18px / 800 | |
| Body | 13px / 400 | line-height ~1.55 |
| Eyebrow / micro-labels | 10–11px / 700 | UPPERCASE, letter-spacing +0.02em, `--muted` |
| HUD values | 15–16px / 700 | |
| Crumb | 12.5px / 500 | `--ink-2` |
| Tags | 11.5px / 600 | |

Use JetBrains Mono for everything. Self-host it or embed it as base64 woff2 subset if the repo's guidance allows. Otherwise fall back to the system monospace stack. Never load it from a CDN.

### 3.4 Layout shell

Desktop is a 3-column grid: `sidebar 220px | main 1fr | guide 280px`, plus a top bar of ~42px. There is a 12px gutter between panels.

| Region | Style |
|---|---|
| Top bar | transparent over `--paper`; shadow `0 1px 0 var(--line-soft), 0 8px 18px -16px rgba(0,0,0,.3)` |
| Main `.sheet` | `--sheet` background, 1px `--line` border, radius 14px, soft card shadow; holds crumb → header → HUD → stage → timeline |
| `.stage` | radius 12px, 1px `--line` border, iso grid background |
| Guide panel | `--paper-2` card, radius 12px, padding 15/16px; split into a top step card and a bottom "You'll learn" card |
| Sidebar | no background; tree with indent guides; footer card `PROGRESS 1 / 40 ›` |

Below 900px: sidebar becomes a drawer with a backdrop and a hamburger button, the guide stacks under the stage, and the HUD scrolls horizontally.

### 3.5 Component recipes

| Component | Recipe |
|---|---|
| **Pop button / active nav** | `bg var(--green)`, `1px solid var(--ink)` on primary (transparent border on nav), `radius 8px`, `padding 0 14–24px`, height ~30px, `600–700` weight, `box-shadow: inset 0 1px 0 rgba(255,255,255,.4), var(--pop-shadow)`. On press it moves `translate(1.5px,2.5px)` and the shadow goes to none. |
| **Ghost button** | `bg var(--card)`, `1px solid var(--line-strong)` (dark: `#ddd3c2`), `radius 8px`, `box-shadow 0 1.5px 0 var(--drop-2)`, icon + label. |
| **Tag / chip** | pill `radius 13px`, `1px solid var(--ink)` at ~80% opacity, `box-shadow 0 1.5px 0 var(--drop-2)`, icon + text, fill from `--tag-*`. |
| **Badge (step type)** | tiny uppercase pill, 10px/700, 1px ink border. |
| **HUD metric box** | `bg rgba(251,247,241,.92)` (dark: card), 1px `--line`, radius 8px, micro-label with an icon on top and the value below. When healthy, a 3px `--green-3` left border; when warning, `--rust`. |
| **Search** | `bg` paper at 70%, `1px solid var(--line-strong)`, radius 9px, a `⌘K` key cap on the right. |
| **Key-cap** | 1px line border, radius 4px, 10px text, small bottom shadow. |
| **Callout (KEY IDEA / COMING UP)** | violet-tile or card background, 1px tile-line border, radius 10px, small icon square on the left, uppercase micro-label. |
| **Toast** | card background, 1px ink border, radius 12px, `box-shadow 2px 3px 0 var(--drop), 0 18px 36px -18px rgba(0,0,0,.5)`, appears top-center under the nav. |
| **Changes list** | `+` chip green, `~` chip orange, `−` chip rust; 12px text. |
| **Checklist** | square checkboxes; checked = `--green-3` fill with an ink tick. |
| **Timeline** | 22px circles, 1px ink border, numbers inside; a 1.5px ink connector line; labels 11px under each circle; passed = `--green` fill; current = bold label + `--green-2` fill. |
| **Tables (recap)** | no outer border, 1px `--line-soft` row dividers, 11px uppercase header with violet/green tints per column. |

### 3.6 Isometric diagram kit (`iso-kit.js`)

**SVG layer order:** `defs` → `rect.stage-grid` → `g.layer-floor` → `g.layer-links` → `g.layer-packets` → `g.layer-ents` → `g.layer-over` (floating labels) → `g.layer-hud`. Use a `viewBox` that is auto-fit to the content with padding.

**Projection:** classic 2:1 isometric. Screen x = (gx − gy)·cos30°·u and screen y = (gx + gy)·sin30°·u − gz·u. Draw the grid as faint lines at ±30° that fade toward the edges.

**Cube node** (~110×110 screen px):
- Three faces. The top uses `g-{color}-top`. The left and right use `g-{color}-side`; the right is ~6% darker.
- 1.6px `--edge`/ink outline with rounded joins.
- An icon (line style, 1.8px stroke) on the top/front face.
- The label in 800 weight and the sub-label in 600 muted, centered on the front.
- A soft `--green` glow ring at the base when "active".

**Gradients (top → side, verbatim):**

| Color | Top | Side |
|---|---|---|
| orange | `#fee6cc → #fcd4ad` | `#f9c697 → #f3b47f` |
| green | `#e2f2d7 → #d1e9c2` | `#c3e1b2 → #b3d79f` |
| blue | `#dfebf9 → #cde0f5` | `#bcd3ef → #a9c5e8` |
| yellow | `#fff3d6 → #fee7b8` | `#fcdb9c → #f6cd82` |
| purple | `#f2eaf9 → #e6dbf4` | `#d9cbef → #cbbae6` |
| slab | `#f7f0e7 → #f0e7dc` | `#ece2d5 → #e3d7c8` |
| store | `#f6f1fa → #ece4f4` | `#e2d8ee → #d6c9e6` |

In dark mode, keep the same pastel faces; they are meant to glow against the dark paper. Do not invert them.

**Other shapes:**
- **Cylinder (database):** ellipse top, purple side gradient, a white sheen overlay, and a db icon on the body.
- **Slab + device (clients):** a wide rounded iso slab with a laptop or phone standing on it. The screen gets a violet gradient with 2–3 rounded content bars.

**Links:** smooth cubic paths between node base anchors, 1.6–2px ink stroke (muted when inactive), with an arrowhead. Dashed `4 4` means async, inferred, or "cached".

**Packets:** 7–8px rounded squares or circles with a 1px ink outline. They animate along the path with `getPointAtLength` over 700–1100ms, ease-in-out. A failed packet stops halfway, turns red, and shows ✕.

**Floating labels:** a pill with a card background, 1.5px ink border, 11–12px mono text, an optional leading icon, and a hard `0 1.5px 0` drop. A **progress pill** variant has a mini bar inside (`◉ ▬▬ 30%`). A **success pill** has a green fill and a ✓ (e.g. `✓ page ready · 155 ms`).

**Requirements card on stage:** a bordered note card in the bottom-left. Its header is `▤ REQUIREMENTS`, followed by 2-column key/value rows, with one highlighted row on a green tile.

**Auto-layout for the overview map:** assign grid coordinates by layer, left to right:
1. actors / clients
2. edge / gateways
3. services
4. data / cache / queues
5. externals on the far right or top

Spread nodes so that every pair of neighbours keeps at least 70px of visible link between their outlines at scale 1, and no node or name pill overlaps another node. `IsoKit.autoLayout` does this with 7.5 grid units between the nodes of a column (210px down the screen) and 6 grid units between columns (about 291px across). Skip empty layers, and keep nodes that link to each other inside a layer next to each other. Keep the layout deterministic (stable sort by id) so re-runs don't shuffle it.

### 3.7 Motion

- Step changes: entities enter with scale 0.92→1 plus opacity over 240ms, using `cubic-bezier(.2,.8,.2,1)`.
- Changed HUD values flash a green tile background for 600ms.
- Everything respects `prefers-reduced-motion`.

---

## Implementation map

This section is not part of the copied spec. It records where each part of the visual language lives in the shared kit (`assets/scale-ui/` inside each skill, generated from `shared/scale-ui/` in the repository).

### Decisions that refine the spec

- **Font.** No font file is embedded or downloaded. Every surface uses the stack `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`, which picks JetBrains Mono up when it is installed locally and otherwise falls back to the system monospace font.
- **Dark theme selection.** `data-theme="dark"` or `data-theme="light"` on `<html>` always wins. When the attribute is absent, `prefers-color-scheme: dark` applies the dark tokens.
- **Dark tag fills.** The sampled `--tag-level` and `--tag-steps` fills are light, and the dark block does not redefine them. In dark mode the `.tag-level` and `.tag-steps` classes use `--mint` and `--violet` instead (through the derived `--tag-level-bg` and `--tag-steps-bg` variables), so the light ink keeps AA contrast. The verbatim tokens are unchanged.
- **Text on pastel faces.** Labels and icons drawn on cube, cylinder and screen faces use a fixed dark ink, because the faces stay pastel in dark mode. Only the outlines follow `var(--edge)`.
- **Client screens.** Client and mobile screens use a pale violet gradient; the admin screen uses a deeper violet gradient so it reads as "admin" at a glance.
- **The stage never mirrors.** A diagram is spatial, so `svg.iso-stage` always renders left to right (`direction: ltr; unicode-bidi: isolate`), even under `dir="rtl"`. Only the HTML chrome around it flips; the requirements card moves to the bottom-right corner, which is the start corner in RTL.
- **Readable scale.** `fit()` never zooms a diagram past 1.25 CSS px per SVG unit, so small diagrams render at about their natural size. Dense overview maps may render smaller.
- **Face text.** Cube and cylinder labels (800 weight, up to 16px) and sub-labels (600 weight, muted, up to 11.5px) always fit inside the front faces: a long label shrinks, then wraps to two lines; a long sub-label shrinks, then gets an ellipsis. Client labels render as a pill under the slab, and the actor pill carries its sub-label inside.
- **Requirements card.** It is an overlay pinned to the stage's bottom-start corner, above the legend. It keeps a constant CSS size and never counts toward the fitted bounds.
- **Stage composition.** The HUD and the stage controls sit inside the stage card on its top row, the legend sits inside it at the bottom start, and the diagram fills the space between them. The timeline sits in its own card under the stage.

### Tokens (3.2)

| Spec item | Implementation |
|---|---|
| `:root` and `:root[data-theme="dark"]` tokens | `scale-ui.css` section 1, copied verbatim |
| Chapter folder palette | `--ch-1` … `--ch-9` in `scale-ui.css` section 2 |
| Packet / legend colors | `--pk-request`, `--pk-message`, `--pk-write`, `--pk-lookup`, `--pk-response`, `--pk-event`, `--pk-push`, `--pk-heartbeat`, `--pk-failed`, `--pk-handshake`; `IsoKit.PACKET_COLORS` in `iso-kit.js` |
| OS dark preference | `@media (prefers-color-scheme: dark) { :root:not([data-theme]) { … } }` |

### Typography (3.3)

| Spec item | Implementation |
|---|---|
| Page title | `h1`, `.h1` |
| Step title | `.step-title` |
| Body | `html`, `p`, `.body` |
| Eyebrow / micro-labels | `.eyebrow`, `.micro`, `.metric-label`, `.callout-label` |
| HUD values | `.metric-value` |
| Crumb | `.crumb` |
| Tags | `.tag` |
| Focus rings | `:focus-visible` on every interactive element (2px `--green-3`, offset 2px) |

### Layout shell (3.4)

| Spec item | Implementation |
|---|---|
| 3-column grid with top bar and 12px gutters | `.app` (fills `100dvh` on desktop; panels scroll internally) |
| Top bar | `.topbar` (with `.brand`, `.brand-mark`, `.brand-hl`, `.topnav`, `.spacer`, `.search`, `.btn-icon`) |
| Main sheet | `.sheet`, `.lesson-title`, `.lesson-sub`, `.lesson-tags` |
| Crumb, header | `.crumb`, `.lesson-head` |
| HUD | `.hud` holding `.metric` boxes |
| Stage | `.stage` (CSS iso grid, replaced by the SVG grid when an `svg.iso-stage` is inside), `.stage-top`, `.stage-tools`, `.stage-legend`, `.demo-toolbar` |
| Timeline | `.timeline-card`, `.timeline-head`, `.timeline` |
| Guide panel | `.guide`, `.guide-card`, `.step-head`, `.step-section`, `.step-actions`, `.key-hints`, `.learn-card` |
| Sidebar | `.sidebar`, `.sidebar-head`, `.sidebar-title`, `.sidebar-scroll`, `.tree`, `.progress-card` |
| Below 900px | `.hamburger`, `.drawer-backdrop`, `.app.drawer-open`; the guide stacks under the sheet and `.hud` scrolls horizontally |

### Component recipes (3.5)

| Recipe | Implementation |
|---|---|
| Pop button / active nav | `.btn-pop` (`.is-wide`), `.nav-pill`, `.nav-pill.is-active` or `[aria-current="page"]` |
| Ghost button | `.btn-ghost` (`[aria-pressed="true"]` for toggles) |
| Tag / chip | `.tag`, `.tag-time`, `.tag-level`, `.tag-steps` |
| Badge (step type) | `.badge`, `.badge-setup`, `.badge-flow`, `.badge-solution`, `.badge-edge`, `.badge-finding`, `.badge-recap` |
| HUD metric box | `.metric`, `.metric-label`, `.metric-value`, `.metric.is-ok`, `.metric.is-warn`, `.flash` |
| Search | `.search` |
| Key-cap | `.kbd` |
| Callout | `.callout`, `.callout-violet`, `.callout-icon`, `.callout-label` |
| Toast | `.toast`, `.toast.is-visible` |
| Changes list | `.changes`, `.chg-add`, `.chg-mod`, `.chg-del` |
| Checklist | `.checklist`, `.check-box`, `.check-text` |
| Timeline | `.timeline`, `.tl-dot`, `.tl-label`, `li.is-passed`, `li.is-current` |
| Recap table | `.recap-table` (`th.is-violet`, `th.is-green`; alternating by default) |
| Sidebar tree | `.tree`, `.folder`, `.folder-row`, `.folder-chev`, `.folder-icon`, `.folder-name`, `.folder-count`, `.tree-children`, `.tree-item`, `.tree-icon`, `.folder.is-collapsed` (`.count-badge` for round counters elsewhere) |
| Progress card | `.progress-card`, `.progress-bar` |

### Isometric diagram kit (3.6)

| Spec item | Implementation |
|---|---|
| Layer order and auto-fit `viewBox` | `IsoKit.create(svg)` builds the layers; `stage.fit(padding)` |
| Projection | `stage.project(gx, gy, gz)` |
| Fading iso grid | `rect.stage-grid` filled with the `#ik-grid` pattern and masked by `#ik-fade` |
| Cube, cylinder, slab + laptop / phone, actor pill | `stage.node({ … })`, shape chosen through `IsoKit.KIND_MAP` |
| Gradients | `defs` gradients `g-{orange,green,blue,yellow,purple,slab,store}-{top,side}`; `IsoKit.GRADIENTS` |
| Icons | `IsoKit.ICONS` (server, hierarchy, bolt, signpost, list, clock, bell, globe, card, db) |
| Glow ring when active | `stage.setActive(ids)` |
| Links | `stage.link({ … })`, arrowhead marker `#ik-arrow` |
| Packets | `stage.packet(linkId, { type, label })`, `stage.pause()`, `stage.resume()` |
| Floating labels | `stage.label({ at, text, variant, icon, progress })` |
| Requirements card | `stage.requirements({ title, rows })`, a constant-size overlay at the bottom-start corner |
| Auto-layout | `IsoKit.autoLayout(entities, links)` |

### Motion (3.7)

| Spec item | Implementation |
|---|---|
| Entity entrance | `.ent-enter` (added by `stage.show(ids)`) |
| HUD flash | `.flash` / `.metric.flash` |
| Reduced motion | `@media (prefers-reduced-motion: reduce)` in `scale-ui.css`; `stage.packet()` places packets at their final position at once |
