# Token schema

This file describes the exact shape of the files in `./design-system-atlas/`:

- `tokens.json` and `tokens.css`, which `find-drift.mjs` writes;
- `drift.json`, which `find-drift.mjs` writes and you extend;
- `inventory.json`, which `build-atlas.mjs` seeds once and you then own;
- `scan.json`, briefly, because every other file is derived from it.

The scripts are the source of truth. When this file and a script disagree, the
script wins, and this file has a bug.

All JSON files are written with sorted keys and a trailing newline, so the same input always gives
byte-identical files. When you read `tokens.json` back, do not rely on key order: the keys are sorted
by code point, and `JSON.parse` also moves integer-like keys (such as `space.4`) in front of the others.

## 1. `tokens.json` (W3C DTCG)

`tokens.json` follows the W3C Design Tokens Community Group format. Each token is an object with a
`$type`, a `$value` and an `$extensions` block. Groups are plain objects without a `$value`.

### 1.1 Groups and `$type` values

| Path | `$type` | `$value` | Notes |
|---|---|---|---|
| `color.primitive.<name>` | `color` | hex string, `#rrggbb` or `#rrggbbaa` | One per color cluster. |
| `color.semantic.<role>` | `color` | a reference, such as `{color.primitive.blue-600}` | Roles are listed in section 2. |
| `font.family.<key>` | `fontFamily` | array of family names, without quotes | |
| `font.size.<key>` | `dimension` | `"14px"` | Only sizes from 10px to 96px. |
| `font.weight.<key>` | `fontWeight` | number, such as `600` | |
| `font.lineHeight.<key>` | `number` or `dimension` | `1.5` or `"24px"` | Unitless values are numbers. |
| `space.<key>` | `dimension` | `"16px"` | Only on-scale cluster canonicals. |
| `radius.<key>` | `dimension` | `"8px"` | `radius.full` is `"9999px"`. |
| `shadow.<key>` | `shadow` | one layer object, or an array of layers | A layer has `color`, `offsetX`, `offsetY`, `blur` and `spread`, plus `inset: true` when the shadow is inset. |
| `duration.<key>` | `duration` | `"150ms"` | |
| `easing.<key>` | `cubicBezier` | `[x1, y1, x2, y2]` | Only keywords and `cubic-bezier()`; `steps()` is left out. |
| `breakpoint.<key>` | `dimension` | `"768px"` | |
| `zIndex.<key>` | `number` | `10` | |

The type scale ratio and the spacing base are **not** in `tokens.json`. They live in
`drift.json` → `analysis.typeScale` and `analysis.spacing` (section 4).

### 1.2 Reference syntax

A reference is a token path in braces: `{color.primitive.blue-600}`. The engine only writes references
from `color.semantic.*` (both `$value` and `modes.dark`) to `color.primitive.*`. When you edit
`tokens.json` by hand, a semantic token may also hold a literal hex value; the atlas, `tokens.css`
and every `emit-tokens.mjs` format accept both.

### 1.3 Key naming

| Group | How the key is chosen |
|---|---|
| `color.primitive` | The Tailwind default palette name when the hex matches it exactly (`blue-600`). Otherwise a hue family (`red`, `orange`, `amber`, `yellow`, `lime`, `green`, `teal`, `cyan`, `sky`, `blue`, `indigo`, `violet`, `purple`, `fuchsia`, `pink`) plus a lightness step from 50 to 950. Colors with CIE LCh chroma below 6 become `gray-<step>`, `white` or `black`. A translucent color gets `-a<percent>` (`black-a10`). A name that is already taken gets `-2`, `-3` and so on. |
| `font.family` | The declared token name without `--`, `tw.fontFamily.` or `font-`/`font-family-` (`--font-sans` becomes `sans`). An undeclared stack uses its first family in lower case. |
| `font.size` | `base` is the most-used size between 14px and 18px (a tie goes to the size closest to 16px); if there is none, the smallest size is the base. Smaller sizes are `sm`, `xs`, `2xs`, `3xs`; larger sizes are `lg`, `xl`, `2xl` up to `9xl`. Anything beyond is `s<px>`. |
| `font.weight` | `thin`, `extralight`, `light`, `regular`, `medium`, `semibold`, `bold`, `extrabold`, `black`, or `w<number>`. |
| `font.lineHeight` | The value with `.` replaced by `-` (`1.5` becomes `1-5`). |
| `space` | The pixel value divided by 4, with `.` replaced by `-` (`2px` is `0-5`, `16px` is `4`). A value is on the scale when it is a multiple of 4px, an even value below 16px, or 1px. Off-scale values are reported as `off-scale` findings and left out. |
| `radius` | With up to eight distinct radii, in pixel order: `xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl`, `4xl`. With three or fewer radii the list starts at `sm`. With more than eight radii every key is `r<px>`. A radius of 9999px or more, or `50%`, becomes `full`. |
| `shadow` | Ordered by the largest blur: `sm`, `md`, `lg`, `xl`, `2xl`, then `s6`, `s7` and so on. |
| `duration` | The value in milliseconds (`150`). |
| `easing` | The CSS keyword (`ease-in-out`), or `custom-1`, `custom-2` and so on for `cubic-bezier()` values. |
| `breakpoint` | The Tailwind screen name when the value matches a default screen (`sm` 640px, `md` 768px, `lg` 1024px, `xl` 1280px, `2xl` 1536px), otherwise `bp-<px>`. |
| `zIndex` | The value, with a leading `-` written as `n` (`-1` is `n1`). |

### 1.4 `$extensions["design-system-atlas"]`

Every token carries one extension block under the key `design-system-atlas`. It always has a `usage`
object. Semantic tokens with a dark value also have `modes.dark`.

| Group | `usage` fields | Other fields |
|---|---|---|
| `color.primitive` | `count` (occurrences of every member), `tokenized` (how many of them went through a token or a framework class), `members` (`[{ value, count, deltaE }]`, the merged near-duplicates, with the canonical first at `deltaE` 0), `declaredAs` (the declared token names with this value) | |
| `color.semantic` | `source` (`"declared"` or `"heuristic"`), `token` (the declared token name, or `null`), `reason` (one sentence that says why this role was chosen), `evidence` (`file:line` list) | `modes.dark`: a reference to the dark primitive |
| `font.family` | `count`, `evidence` (up to five `file:line` entries) | |
| `font.size` | `count`, `evidence` (up to five `file:line` entries) | |
| `space` | `count`, `tokenized` | |
| `shadow`, `easing` | `count`, `css` (the normalized CSS text that `tokens.css` uses) | |
| all other groups | `count` | |

Evidence is only stored where it helps the atlas guide. For every other group, the occurrences are in
`scan.json` under `values.<category>[].occurrences`.

## 2. The semantic layer

The engine fills these roles, in this order. The two-level roles are nested objects in `tokens.json`
(`color.semantic.surface.paper`) and joined with `-` in CSS (`--color-surface-paper`).

| Role | Declared token names that match (after stripping `--`, `$`, `@`, `tw.colors.`, `--wp--preset--color--`, `filament.`, `colorScheme.`, a leading class name such as `AppColors.`, and `color-`) | Heuristic when no token matches |
|---|---|---|
| `surface.paper` | `background`, `bg`, `paper`, `surface`, `canvas`, `page`, `base`, `body`, `body-bg`, `bg-default`, `surface-default`, `scaffoldbackgroundcolor`, `base-100`, `white`; or a name that starts with `bg`, `background`, `surface`, `paper`, `canvas` or `page` | The most-used background color with lightness 90 or more. |
| `surface.card` | `card`, `surface-2`, `panel`, `popover`, `elevated`, `sheet`, `surface-raised`, `cardcolor`, `surfacecontainer`, `bg-subtle`, `bg-muted`, `base-200`; or a name with `card`, `panel`, `raised`, `elevated`, `container` or `popover` | The next light background color, lightness 85 or more. |
| `ink` | `foreground`, `fg`, `text`, `ink`, `body-text`, `text-primary`, `text-default`, `onsurface`, `onbackground`, `content`, `base-content` | The most-used text color with lightness below 35. |
| `muted` | `muted-foreground`, `text-muted`, `muted`, `text-secondary`, `subtle`, `onsurfacevariant`, `secondary-text`, `text-subtle`, `fg-muted` | The most-used grey text color, lightness 35 to 72 and chroma below 15. |
| `line` | `border`, `line`, `divider`, `outline`, `input`, `stroke`, `outlinevariant`, `dividercolor`, `border-default` | The most-used border color. |
| `accent.primary` | `primary`, `brand`, `accent`, `seed`, `primarycolor` | The most-used saturated color (chroma 30 or more). |
| `accent.secondary` | `secondary`, `tertiary` | None. |
| `success` | `success`, `positive`, `valid` | The most-used green hue (120° to 175°, chroma 25 or more). |
| `warning` | `warning`, `warn`, `caution`, `attention` | The most-used amber or orange hue (60° to 100°). |
| `danger` | `danger`, `destructive`, `error`, `critical`, `negative`, `invalid` | The most-used red hue (below 50° or from 350°). |
| `info` | `info`, `notice`, `informative` | The most-used blue hue (220° to 300°) that is more than 15° away from the accent hue. |

How a declared token wins a role:

1. An exact name match scores 10. A name with a shade suffix scores 8 when the shade is 500 or 600, and
   4 otherwise (`brand-600` beats `brand-50`). A pattern match scores 3. The bare name `muted` scores
   6 for the `muted` role, so `muted-foreground` wins when both exist.
2. Tokens whose source is `css`, `theme.json` or `flutter` get one extra point. Tokens from the
   Tailwind config, a v4 `@theme` block, SCSS, Less and Filament do not.
3. Accent and status roles never take a token whose name reads as a text-on color (`foreground`,
   `on-…`, `…-ink`, `…-text`, `contrast`). `--primary-foreground` therefore never becomes
   `accent.primary`.
4. Ties go to the shorter name, then to code-point order. A token, and every token that aliases the same
   variable, can win only one role.
5. The dark value is the dark-mode declaration with the same name (or of the variable it references).
   Dark declarations come from dark selectors and `prefers-color-scheme: dark` in CSS, and from dark
   `ColorScheme` or `ThemeData` in Flutter.

The inference above runs only for roles that `tokens.json` does not already define.
`tokens.json` → `color.semantic` is the single source of truth for the roles:

- **Derived copies.** `drift.json` → `analysis.semantic` (section 4) and the semantic block of
  `tokens.css` are derived from it on every build. A plain `build-atlas.mjs` run rewrites both, so a
  role corrected in `tokens.json` reaches the atlas swatches, the guide, the component references
  and the CSS after one edit and one build.
- **Rescans keep mappings.** When `find-drift.mjs` (or `build-atlas.mjs --rescan`) finds an older
  `tokens.json` in the output folder, it keeps each existing `color.semantic` mapping, whether it is
  a correction or an earlier inference. The kept mapping wins over the fresh inference, together with
  its `$extensions` (`usage` and `modes.dark`).
- **Matching by value.** A reference such as `{color.primitive.gray-700}` is matched by the color it
  pointed at, looked up in the older `tokens.json`. It is rewritten to whichever new primitive has
  that value, or has merged it as a near-duplicate, so a renamed primitive is followed.
- **Dropped mappings.** When no new primitive carries the color, the mapping is dropped and the role
  is inferred again. The same applies to a dark value. Each drop prints a one-line `note:` on
  stderr that names the role and the color.
- **Re-inferring.** To re-infer a role on purpose, delete it from `tokens.json` and rescan.

The steps for a correction are in [discovery-playbook.md](discovery-playbook.md), section 4.

A heuristic role has `usage.source: "heuristic"`, `usage.token: null` and never has a dark value.
Treat every heuristic role as a guess until you have read its evidence (see
[discovery-playbook.md](discovery-playbook.md), section 4).

## 3. `tokens.css`

`tokens.css` is rendered from the token object by `renderTokensCss()` in `find-drift.mjs`.
`emit-tokens.mjs --format css` uses the same function, so the two outputs are identical.

```css
/* Generated by design-system-atlas 1.0.0 for acme-shop. */
/* Light values on :root; dark values for [data-theme="dark"] and the OS dark preference. */

:root {
  --color-blue-600: #2563eb;            /* primitives, by name */
  --color-surface-paper: var(--color-white);   /* semantic, in role order */
  --font-family-sans: Inter, ui-sans-serif, system-ui, sans-serif;
  --font-size-base: 14px;               /* by pixel value */
  --font-weight-semibold: 600;
  --line-height-1-5: 1.5;
  --space-4: 16px;
  --radius-sm: 8px;                     /* radius.full last */
  --shadow-sm: 0px 1px 2px 0px #0000000d;
  --duration-150: 150ms;
  --easing-ease-out: ease-out;
  --breakpoint-md: 768px;
  --z-10: 10;
}

:root[data-theme="dark"] {
  --color-surface-paper: var(--color-blue-950);   /* only semantic tokens with modes.dark */
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --color-surface-paper: var(--color-blue-950);
  }
}
```

The real file has no comments after the two header lines. The header names the project from
`scan.stack.name`; `emit-tokens.mjs` reads it from the `scan.json` next to `tokens.json`, and writes
"the project" when there is none.

Variable names by token path:

| Token path | CSS variable |
|---|---|
| `color.primitive.<name>` | `--color-<name>` |
| `color.semantic.<role>` | `--color-<role with "." as "-">` |
| `font.family.<key>`, `font.size.<key>`, `font.weight.<key>` | `--font-family-<key>`, `--font-size-<key>`, `--font-weight-<key>` |
| `font.lineHeight.<key>` | `--line-height-<key>` |
| `space`, `radius`, `shadow`, `duration`, `easing`, `breakpoint` | `--space-<key>`, `--radius-<key>`, and so on |
| `zIndex.<key>` | `--z-<key>` |

`emit-tokens.mjs --prefix ds` inserts the prefix after the two dashes of every variable and every
`var()` reference: `--ds-color-surface-paper: var(--ds-color-white);`.

The dark blocks only hold semantic colors. A project whose dark theme changes something else (a shadow
or a border width) needs that change added by hand.

## 4. `drift.json`

```text
{
  "tool": "design-system-atlas",
  "version": "1.0.0",
  "metrics": {
    "tokens": 23,          distinct declared token names in scan.json
    "hardCoded": 53,       value occurrences that do not go through a token or a framework class
    "nearDupes": 5,        merged members over all near-duplicate findings (members minus the canonical)
    "contrastFails": 2,    contrast findings
    "coverage": 69,        tokenized occurrences as a percentage of all occurrences
    "rtlScore": 18,        logical / (logical + physical) properties as a percentage, or null
    "findings": 31,
    "bySeverity": { "high": 2, "med": 10, "low": 19 }
  },
  "findings": [ ...finding... ],
  "dismissed": [ { "key": "...", "reason": "...", "rule": "...", "title": "..." } ],
  "analysis": {
    "semantic": [ { role, value, primitive, dark: { value, primitive } | null, source, token, evidence, reason } ],
    "typeScale": { sizes, medianRatio, ratio, name, base } | null,
    "spacing": { base: 4 | 8, share4, share8, offScale: [ { value, count, suggestion } ] },
    "clusters": { color: [ { canonical, members } ], spacing: [...], radius: [...] },
    "contrastPairs": [ { fg, bg, mode, large, ratio, required, pass, evidence, selector } ]
  }
}
```

The metrics count only the current findings. Dismissed findings are not counted.

### 4.1 A finding

| Field | Meaning |
|---|---|
| `id` | `D-01`, `D-02`, … Reassigned on every build after sorting by severity (high, med, low), then rule, then first evidence, then title. Never refer to a finding by its ID across builds. |
| `key` | A stable identity: `rule|subject|first file:line`. The subject is the color pair, component, canonical value, selector or token list the finding is about. Engine keys are recomputed on every build. An agent finding keeps a `key` you give it; otherwise one is computed. |
| `rule` | One of `contrast`, `near-duplicate`, `hard-coded`, `off-scale`, `one-off`, `missing-focus`, `dark-gap`, `rtl`, `suspicious-value`. Any other value is changed to `hard-coded`. `suspicious-value` is a literal that parses but is almost certainly a mistake: a six-digit Flutter `Color(0xRRGGBB)`, which Dart reads as alpha 0. |
| `severity` | `high`, `med` or `low`. Any other value is changed to `low`. |
| `title` | One line. |
| `evidence` | `file:line` strings, relative to the project root. |
| `before`, `after` | What the code does now and what it should do. The atlas shows them as before and after cards. |
| `fix` | A concrete instruction. |
| `data` | Rule-specific data (for contrast: `fg`, `bg`, `ratio`, `required`, `suggestion`, `suggestionRatio`, `mode`, `large`, `selector`). Optional for agent findings. |
| `source` | `"engine"` for script findings. Anything else (use `"agent"`) marks a finding you added. |

### 4.2 Severity rubric (as implemented in `find-drift.mjs`)

| Severity | Engine findings |
|---|---|
| `high` | A WCAG AA contrast failure on normal text: ratio below 4.5:1. |
| `med` | A contrast failure on large text (below 3:1). A near-duplicate color (CIEDE2000 below 3 between a hard-coded color and another color). A hard-coded color that has the same value as a declared token. An interactive component (button, input, nav, tabs) with no focus style and no global `:focus-visible` rule. A dark-mode gap on a semantic token. RTL readiness below 50%. |
| `low` | Near-duplicate spacing or radius (within 1px, inclusive). A hard-coded color with no matching token. Hard-coded values in other categories (one finding per category). Off-scale spacing. A one-off component (three or more hard-coded values, used once at most). A dark-mode gap on non-semantic tokens only. RTL readiness of 50% or more with physical properties left. A missing focus style when a global focus rule exists. A suspicious value (a six-digit Flutter `Color(0xRRGGBB)`, fully transparent), one finding per distinct literal. |

Use the same scale for findings you add. Large text means at least 24px, or at least 18.66px at weight 700.

### 4.3 Agent findings and dismissals

You add findings by appending them to `findings` with `"source": "agent"`. The rules:

1. Use one of the eight rules. A finding that fits none of them (for example, an inconsistent icon
   size) still goes under the closest rule, usually `one-off` or `hard-coded`, with a precise title.
2. Give every finding at least one `file:line` you have opened and read.
3. Leave `id` out or set anything; the build renumbers it.
4. A finding with the same `key` as another finding is dropped. Give each agent finding a distinct
   first evidence or a distinct `key`.
5. Every build keeps agent findings, with or without `--rescan`, and counts them in the metrics. The
   same applies to `find-drift.mjs` when it runs again with the same output folder.

To dismiss a false positive, add `{ "key": "<the finding's key>", "reason": "<why>" }` to the top-level
`dismissed` array. The build removes the finding from `findings`, from the metrics and from the
atlas Fix list, and lists it with the reason at the end of `drift-report.md`. The engine also fills in
the `rule` and `title` of a dismissed entry once. To bring an engine finding back, remove its entry
and rebuild with `--rescan`. A plain build does not re-create engine findings. An agent finding that
you dismissed has to be added again.

Never edit `drift-report.md`. `build-atlas.mjs` rewrites it from `drift.json` on every build.

### 4.4 Example

```json
{
  "dismissed": [
    {
      "key": "contrast|#9ca3af on #f3f4f6 (light)|styles/legacy.css:11",
      "reason": "The legacy checkout note is removed in the next release (ticket SHOP-412)."
    }
  ],
  "findings": [
    {
      "after": "<Button variant=\"primary\"> from components/Button.tsx",
      "before": "raw <button> with copied bg-gray-900 classes and no focus style",
      "evidence": ["app/checkout/page.tsx:17", "app/page.tsx:34"],
      "fix": "Replace both raw buttons with the shared Button component and delete the copied class lists.",
      "rule": "one-off",
      "severity": "med",
      "source": "agent",
      "title": "The submit button is copy-pasted on two pages instead of using Button"
    }
  ]
}
```

## 5. `inventory.json`

`build-atlas.mjs` writes `inventory.json` only when it does not exist. It seeds it from the scan's
component candidates and marks each seeded entry with `"seeded": true`. After that the file is yours:
no build ever overwrites it. Remove `seeded` from an entry once you have reviewed it, so the next
reader can tell checked entries from raw guesses.

```text
{
  "components": [
    {
      "id": "button",                 unique and URL-safe; used in the atlas address (#/components/button)
      "name": "Button",
      "kind": "button" | "input" | "card" | "badge" | "nav" | "table" | "modal" | "toast" | "tabs" | "other",
      "variants": [ { "name": "primary", "style": { ...style keys... } } ],
      "states": ["hover", "focus", "disabled", "active"],     states that exist in the code
      "missingStates": ["active"],                             states that should exist and do not
      "tokens": ["color.semantic.accent.primary", "radius.sm"],   token paths the component uses
      "usages": 3,                    places that reuse the component
      "copies": 0,                    places that copy-paste its markup instead
      "evidence": ["components/Button.tsx:4"]
    }
  ],
  "patterns": [
    { "id": "product-grid", "name": "Product grid", "description": "...", "evidence": ["app/page.tsx:14"] }
  ]
}
```

The atlas draws each variant live from its `style` object. These keys are honored: `background`,
`color`, `borderColor`, `radius`, `paddingInline`, `paddingBlock`, `fontSize`, `fontWeight` and
`shadow`. Each value is a CSS value, a hex color or a DTCG reference such as
`{color.semantic.accent.primary}`. References switch to their dark value when the atlas is in dark mode.
A key you leave out falls back to a default for the component kind, built from the semantic tokens.
A variant with an empty `style` still renders, but it shows the default look, not the project's.

The guide panel turns the inventory into proposals: each `missingStates` entry becomes an "add …
style" change, `copies` above zero becomes a "merge N copies" change, and literal values (not references) in a
style become "value → token" changes, or "value → a new token" when no token has that value.

### Example

```json
{
  "components": [
    {
      "copies": 0,
      "evidence": ["components/Badge.tsx:8"],
      "id": "badge",
      "kind": "badge",
      "missingStates": [],
      "name": "Badge",
      "states": [],
      "tokens": ["color.semantic.success", "radius.full"],
      "usages": 3,
      "variants": [
        { "name": "success", "style": { "background": "#dcfce7", "color": "#166534", "radius": "9999px", "fontSize": "12px" } },
        { "name": "neutral", "style": { "background": "{color.semantic.surface.card}", "color": "{color.semantic.muted}", "radius": "9999px" } }
      ]
    }
  ],
  "patterns": []
}
```

## 6. `scan.json`, briefly

`scan-tokens.mjs` writes `scan.json` with these top-level keys:

| Key | Content |
|---|---|
| `tool`, `version`, `root` | Always `"."` for `root`; paths are relative to the project root. |
| `stack` | `{ name, summary, frameworks, tailwind: { version, config }, files }` from the stack detector. |
| `fileCount`, `skipped` | Files scanned; binary and oversized files that were skipped. |
| `errors` | `[{ file, error }]`, sorted: files that an extractor could not handle. Each failure is recorded here and the scan goes on, so one bad file never aborts a run. Empty on a clean scan. |
| `suspicious` | `[{ kind, literal, suggestion, file, line }]`: literals that parse but are almost certainly a mistake. `kind` is `flutter-transparent` for a six-digit `Color(0xRRGGBB)`. find-drift turns each distinct literal into a `suspicious-value` finding. A scan.json without this list is read as having none. |
| `declared` | Every declared token: `{ name, category, value, normalized, mode, source, file, line, ref, label, palette }`. `source` is `css`, `scss`, `less`, `tailwind`, `tailwind-v4`, `theme.json`, `filament` or `flutter`. `mode` is `light` or `dark`. |
| `values` | Per category (`color`, `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, `spacing`, `radius`, `shadow`, `border`, `zIndex`, `breakpoint`, `duration`, `easing`): `{ value, normalized, count, tokenizedCount, tokenized, token, declaredAs, occurrences: [{ file, line, property, tokenized }] }`. Colors also have `roles` (`bg`, `text`, `border`, `other` counts). Occurrences are capped at 25 per value. |
| `pairs` | Text and background pairs found in one rule, one class list, one inline style or one Flutter widget: `{ fg, bg, mode, large, file, line, selector, source, fgToken, bgToken }`. |
| `components` | Component candidates: `{ id, name, kind, source: "file" | "selector" | "copy-paste", states, variants, usages, copies, hasFocus, hardCoded, tokenized, evidence, usageEvidence }`. |
| `focus` | `{ global, evidence }`: whether a global `:focus` or `:focus-visible` rule exists. |
| `dark` | `{ declared, classes }`: dark-mode declarations and `dark:` utility classes. |
| `rtl` | `{ physical, logical, score, evidence }`. |
| `unresolvedRefs` | How many `var()`, `$var`, `@var` or `theme()` references could not be resolved. |
