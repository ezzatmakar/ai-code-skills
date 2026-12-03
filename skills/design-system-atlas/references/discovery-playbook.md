# Discovery playbook

The scripts do the counting. This playbook covers the reading: how to find what the scanner cannot see,
how to confirm what it did see, and how to turn both into an inventory and a drift report that a
developer can act on. Work through the sections in order. Keep notes as `file:line`, because every
finding you write needs that evidence.

## 1. Where tokens hide

Start with the files the stack detector names (`scan.json` → `stack.files`). Then look in the places
below. The section for each stack in [stack-adapters.md](stack-adapters.md) has the details.

| Kind of project | Look here first | Then here |
|---|---|---|
| Tailwind (any framework) | `tailwind.config.*` (`theme.extend`), the `@theme` block in the main CSS file | `:root` and `.dark` blocks in `globals.css`; `cva()` variant tables; plugins in the config |
| CSS custom properties | `:root` in the global stylesheet | Dark blocks (`.dark`, `[data-theme="dark"]`, `@media (prefers-color-scheme: dark)`), per-component `:host` or scoped blocks |
| SCSS / Less | `_variables.scss`, `abstracts/`, `settings/` | Sass maps (`$colors: (…)`) and the functions that read them; `@use … with (…)` overrides of a library |
| CSS-in-JS | `theme.ts`, `tokens.ts`, the object passed to `ThemeProvider` | `createGlobalStyle`; per-component fallbacks (`theme.colors.x ?? '#…'`) |
| Component libraries | The library's theme override (MUI `createTheme`, Chakra `extendTheme`, Mantine `createTheme`, Vuetify `createVuetify`) | The library's defaults, which apply wherever the override is silent |
| WordPress | `theme.json` (`settings`, `styles`), `style.css` | `functions.php` (`add_theme_support`), `styles/*.json` variations, block templates |
| Filament | `->colors([...])` in the panel provider | `resources/css/filament/*/theme.css`, `FilamentColor::register()` |
| Flutter | The `ThemeData` and `ColorScheme` builder, `ThemeExtension` classes | `AppColors`-style constant classes; `TextTheme`; widgets that pass `Color(0x…)` directly |
| Anything | Design files and documents in the repository (`docs/design*`, `*.tokens.json`, Style Dictionary configs, Storybook `*.stories.*` with a "Colors" page) | Figma links in README files. You cannot open them, but they tell you that the code may not be the source of truth |

Two warnings:

- **Two sources of truth are a finding in themselves.** A `theme.ts` and a `:root` block that both
  define `primary` with different values is drift, even when each one is internally consistent.
  Record it as a `hard-coded` or `near-duplicate` finding with both locations.
- **Library defaults count as tokens in use.** A project that never overrides MUI's `palette.error`
  still ships `#d32f2f`. Note the default and where it shows up. Do not report it as "hard-coded"
  in project code.

## 2. Confirm every scanner lead

Every number in `scan.json` and `drift.json` is a lead until you have opened the evidence. Follow this
order for each engine finding:

1. **Open the first two evidence locations.** Read five lines around each one.
2. **Ask whether the value is what the scanner thinks it is.**
   - A `#fff` inside an SVG `fill` in an icon component is not a design decision.
   - A spacing value inside a `@keyframes` transform is not layout.
   - Values in a vendored or generated file (a copied `bootstrap.css`, a Storybook build, a
     `*.generated.css`) are not project code. Dismiss them with that reason.
3. **Ask whether the value is reachable.** Dead code, a commented-out branch, or a file nothing imports
   gives a technically correct but worthless finding. Search for imports of the file before you keep
   the finding.
4. **Ask whether the severity is right.**
   - A contrast failure on a disabled button's label is expected by WCAG (disabled controls are
     exempt). Dismiss it with that reason.
   - A contrast failure on a price or an error message deserves the `high` it already has.
   - A hard-coded color that appears once in a print stylesheet does not need a token.
5. **Decide.** Keep the finding, adjust it, or dismiss it with a reason. Count how many of each you
   did; the summary reports it.

   To adjust a finding, add a sharper version as an agent finding, then dismiss the engine one. Give
   the agent finding its own explicit `key`, such as `"key": "agent|placeholder-contrast|components/Input.tsx:12"`.
   Without one, its key is computed from the same rule, subject and first evidence as the engine
   finding, so the dismissal removes it too, and before that it is dropped as a duplicate.

Never delete an engine finding from `drift.json` by hand. Deleted findings come back on the next
`--rescan`, while dismissed ones stay gone and keep their reason.

## 3. Build the component inventory

The scanner finds three kinds of component candidates, listed in `scan.json` → `components`:

- **`file`:** a `.tsx`, `.jsx`, `.vue` or `.svelte` file, or a Flutter widget class. An exported
  PascalCase name is kept when the name reads as a component kind (button, input, card, badge, nav,
  table, modal, toast, tabs) or when the file is under `components/`, `ui/` or `widgets/`. Names that
  match no kind get the kind `other`.
- **`selector`:** a CSS class family whose base name reads as a component (`.btn`, `.card`,
  `.badge`, `.nav`, `.modal`, `.toast`, `.tab`, `.table`, form controls).
- **`copy-paste`:** a raw `<button>`, `<a>`, `<input>`, `<select>`, `<textarea>` or `<table>` whose
  class list (four or more classes, in any order) appears in two or more places.

`build-atlas.mjs` seeds `inventory.json` from these candidates, but it leaves out every candidate of
kind `other` unless it is a copy-paste candidate. A `PromoBanner.tsx` under `components/` is
therefore in `scan.json` (and may have a `one-off` finding) but not in the seeded inventory. Seeded
entries have `"seeded": true` and empty `style` objects. Turn each one into a real entry, and check
the `other` candidates in `scan.json` for anything worth adding.

### 3.1 Pick the components

Cover at least these kinds when the project has them: buttons, inputs (text, select, checkbox,
switch), cards, badges and tags, navigation, tables, modals and drawers, toasts and alerts, and tabs.

- **Merge candidates that are one component.** `Button.tsx` and `.btn` in a legacy stylesheet are two
  implementations of one idea. Keep them as separate entries, because they are separate code. Say in
  the second one's `name` that it is the legacy version, and add a finding.
- **Drop candidates that are not components.** A `components/` file that only exports a constant is
  one example.
- **Add what the scanner missed.** Blade components, Flutter widgets in unusual places, and
  components built with a library's `styled()` helper are common misses.

### 3.2 Variants

A variant is a visual option the API exposes:

- a `variant` or `size` prop;
- a `cva` variant;
- a modifier class such as `.btn--ghost`;
- a named constructor such as `Button.outlined`.

For each variant, fill `style` with the values it really renders. Read them from the class list or the
CSS rule, and resolve them to tokens where you can:

```json
{ "name": "primary", "style": { "background": "{color.semantic.accent.primary}", "color": "#ffffff", "radius": "8px", "paddingInline": "16px", "paddingBlock": "8px", "fontSize": "14px", "fontWeight": "600" } }
```

Use a reference when the code uses the token, and a literal when the code hard-codes the value. The
atlas turns literals into "replace with a token" proposals, so a literal where the code really uses a
token creates a false proposal.

### 3.3 States

Record a state in `states` only when the code styles it:

- **hover:** `hover:`, `:hover`, `onHover`, `MaterialState.hovered`.
- **focus:** `focus:`, `focus-visible:`, `:focus`, `:focus-visible`, a `focusColor`.
- **disabled:** `disabled:`, `:disabled`, `[aria-disabled]`, `onPressed: null` styling.
- **active:** `active:`, `:active`, `MaterialState.pressed`.

Record a state in `missingStates` when it should exist and does not:

- every interactive component (button, input, nav, tabs) needs `focus`;
- buttons and inputs need `disabled` when they are ever disabled;
- buttons need `active` when the design uses press feedback anywhere.

A global `:focus-visible` rule covers focus for every component it matches. Check the selector before
you mark focus as missing.

### 3.4 Usages and copy-paste counting

- **`usages`:** count the places that import and render the component. Search for the import path and
  for the JSX, Blade (`<x-name>`) or widget name. The scanner's count is a starting point: it counts every `<Name`
  tag, including those in stories, tests and examples.
- **`copies`:** count the places that rebuild the component instead of using it. Look for the same
  class list, the same set of three or more style values, or a raw element styled like the component.
  Search for the component's most distinctive class (`rounded-lg bg-blue-600 px-4`) across the
  project. Every hit outside the component file is a copy.
- A component with `usages` 0 and `copies` 2 or more is the strongest kind of drift. Write a finding
  for it (`one-off`, `med`) with every copy's location.

### 3.5 Patterns

Patterns are recurring arrangements of components: a product grid, a settings form, an empty state, a
page header with actions. Add one to `patterns` when it appears in two or more places, or when it is the
main layout of the product. Give it a one- or two-sentence description that says which components it
uses and whether it reuses them or copies them.

## 4. Judge the semantic-layer guesses

Open `tokens.json` → `color.semantic`. Every role has `usage.source`:

- **`declared`:** a token name matched the role. Check that the name means what the role means. A
  `--background` used only for a hero banner is not `surface.paper`.
- **`heuristic`:** no token matched, so the engine picked the most-used color that fits the role's
  lightness and hue rule. Treat it as a guess. Open the `usage.evidence` locations and confirm the
  color is used in that role.

Check each role:

| Role | Confirm by reading | Common mistakes |
|---|---|---|
| `surface.paper` | The `body` or root layout background | A marketing section's background wins on usage count |
| `surface.card` | The card component's background | A hover background or a table stripe |
| `ink` | The `body` text color | A heading-only color, or a dark button background |
| `muted` | Secondary text, captions, placeholders | A disabled color, or a border color used on text once |
| `line` | Borders of inputs, cards and dividers | A focus ring color |
| `accent.primary` | The primary button background and links | A badge or chart color that happens to be used most |
| `success` / `warning` / `danger` / `info` | Alerts, badges, validation messages | A brand color that happens to be green or red |

When a guess is wrong, **edit `tokens.json`, then build**. `tokens.json` → `color.semantic` is the
single source of truth for the roles:

1. Point the role's `$value` (and `modes.dark`, if any) at the right primitive, for example
   `"{color.primitive.gray-700}"`. Set `usage.source` to `"declared"`, and make `usage.reason` say
   what you read, with a `file:line`.
2. Run `build-atlas.mjs`. Every build rewrites `tokens.css` from `tokens.json` and derives
   `drift.json` → `analysis.semantic` from it, so the swatches, the guide and the CSS all follow the
   edit.

A later `--rescan` keeps the correction while the color it points at still exists in the project.
If the color disappears, the build prints a `note:` line naming the role and the color, drops the
mapping and infers the role again. Say in the summary which roles you corrected.

A missing role is fine. Do not invent an `info` color for a project that has none; write
"no info role" in the summary instead.

## 5. Contrast pairs beyond the scanner

First, know what the atlas already shows. Each primitive swatch in the Color chapter carries an AA
chip, chosen by this rule:

1. **The worst real pair.** If the color is the text or the background of any pair in
   `drift.json` → `analysis.contrastPairs`, the chip shows the pair with the smallest margin over its
   requirement, as `AA ✓ 4.83` or `AA ✗ 2.31`. Its label names the other color and the first
   `file:line`.
2. **Otherwise, contrast on paper.** For a color with a text role (`ink`, `muted`, `accent.*`,
   `success`, `warning`, `danger`, `info`), or one used as a text color anywhere, the chip shows its
   contrast on `surface.paper` against 4.5:1.
3. **Otherwise, nothing to judge.** A surface, border or fill gets the neutral chip "— no text pair".

The chips come from the engine's pairs only. Pairs you add as agent findings appear in the Drift
chapter and the Fix list, but they do not change any chip. A green chip is therefore not proof that a
color passes everywhere.

The scanner only pairs a text color and a background set in the same rule, class list, inline style or
widget. Most real text sits on an inherited background, so look for these combinations by hand:

- **Inherited backgrounds.** Text color set on a child, background on an ancestor: a `muted` caption
  inside a card, or a link inside a colored banner. Walk the layout components, list each
  surface, and check each text color used inside it.
- **Hover and focus states.** `hover:text-…` on `hover:bg-…`, or a focus ring against the surface it
  sits on. Non-text contrast (WCAG 1.4.11) needs 3:1 for focus indicators and input borders.
- **Placeholder text.** `placeholder:text-…` or `::placeholder` against the input background. It is
  normal text and needs 4.5:1.
- **Disabled text.** Disabled controls are exempt from 1.4.3. Disabled text that is not a control (a
  "sold out" price) is not exempt.
- **Text on images and gradients.** These cannot be computed. List them as a finding with the evidence
  and the advice to add an overlay or a solid backdrop, and say they were not measured.
- **Dark mode.** Repeat the check with every semantic token's dark value. A pair that passes in light
  mode often fails in dark mode, when only one of the two colors has a dark value.
- **Alpha colors.** Translucent text or backgrounds depend on what is behind them. The engine
  composites them on white. Recheck them against the real surface.

To measure a pair by hand, compute the WCAG 2.x ratio from the two hex values (relative luminance,
`(L1 + 0.05) / (L2 + 0.05)`). Use the same thresholds as the engine: 4.5:1 for normal text, 3:1 for
large text (24px, or 18.66px at weight 700). Add each failing pair to `drift.json` as an agent
finding with `rule: "contrast"`. Fill `data` with `fg`, `bg`, `ratio`, `required`, `mode` and `large`,
so the atlas can show the before and after colors.

## 6. Dark-mode gaps and RTL readiness

### Dark mode

The engine reports a `dark-gap` when the project has some dark declarations and some color tokens lack
a dark value. It only checks plain CSS custom properties, Tailwind v4 `@theme` colors and Flutter
colors. Check the rest by hand:

1. **Find the mechanism:** `darkMode` in the Tailwind config, a `.dark` class toggle, `data-theme`,
   `prefers-color-scheme`, `ThemeMode` in Flutter, or Filament's dark mode switch.
2. **Look for one-sided `dark:` utilities.** List every hard-coded color in components and check
   whether it has a `dark:` partner or a dark token. `bg-white` with no `dark:bg-…` renders a white
   card on a dark page.
3. **Check what the variables miss.** Look at images, shadows and borders. A shadow tuned for light
   mode is invisible on dark surfaces. Logos and illustrations may need a dark version.
4. **Report the result.** Write one finding per component family with gaps (`dark-gap`, `med` when a
   semantic surface or text color is affected), not one per class.

If the project has no dark mode at all, say so in the summary. Do not write a finding unless the user
asked for dark mode.

### RTL readiness

The scanner counts physical and logical properties and utilities:

- **Physical:** `margin-left`, `padding-right`, `left:`, `text-align: left`, `ml-`/`pr-`/`left-`
  utilities, `EdgeInsets.only(left:)`.
- **Logical:** `margin-inline-start`, `ms-`/`pe-`/`start-`, `text-start`, `EdgeInsetsDirectional`.

From those counts it reports an `rtl` score. Confirm it by reading:

1. **Ask whether the product needs RTL.** Look for `dir="rtl"`, `rtl:` utilities, an i18n
   configuration with Arabic, Hebrew, Persian or Urdu, or `Directionality` in Flutter. If RTL is not
   needed now, keep the finding at `low` and say so in its fix.
2. **Ignore symmetric values.** `px-4` and `mx-auto` are symmetric and safe; the scanner does not
   count them as physical.
3. **Look for what the counts miss.** Icons that imply direction (chevrons, arrows, "back"),
   absolutely positioned badges (`right-2`), `transform: translateX(…)` animations, and
   `flex-direction: row-reverse` used to fake an order.
4. **Write the fix as a mapping:** `ml-4` → `ms-4`, `text-left` → `text-start`, `right-2` → `end-2`,
   `EdgeInsets.only(left: 8)` → `EdgeInsetsDirectional.only(start: 8)`.

## 7. Write a good drift finding

A good finding lets a developer fix the problem without asking you anything. It has:

- **a specific title** that names the value, the component or the pair, and the size of the problem;
- **evidence** that points at the lines to change, not just the file;
- **a before and after** that a reader can compare at a glance;
- **a fix** that names the exact replacement (the token, the class, the value);
- **a severity** from the rubric in [token-schema.md](token-schema.md) (section 4.2).

### Good

```json
{
  "rule": "contrast",
  "severity": "high",
  "title": "Placeholder text #9ca3af on the input background #ffffff is 2.54:1 (AA needs 4.5:1)",
  "evidence": ["components/Input.tsx:12", "app/checkout/page.tsx:9"],
  "before": "placeholder:text-gray-400 on bg-white — 2.54:1",
  "after": "placeholder:text-gray-500 (#6b7280) on bg-white — 4.83:1",
  "fix": "Change the placeholder color in components/Input.tsx:12 to text-gray-500, the muted token's value, and remove the override in app/checkout/page.tsx:9.",
  "data": { "fg": "#9ca3af", "bg": "#ffffff", "ratio": 2.54, "required": 4.5, "mode": "light", "large": false },
  "source": "agent"
}
```

```json
{
  "rule": "one-off",
  "severity": "med",
  "title": "Checkout rebuilds the primary button by hand in 2 places instead of using Button",
  "evidence": ["app/checkout/page.tsx:17", "app/page.tsx:34"],
  "before": "<button className=\"rounded-lg bg-gray-900 px-4 py-2 text-white\"> (no hover, no focus)",
  "after": "<Button variant=\"primary\">",
  "fix": "Replace both raw buttons with <Button variant=\"primary\"> from components/Button.tsx; this also adds the missing hover and focus-visible states.",
  "source": "agent"
}
```

### Bad, and why

| Finding | What is wrong | Better |
|---|---|---|
| "Colors are inconsistent" | No value, no location, no fix. | "3 near-identical blues: #2563eb (8×), #2e67e0 (5×), #2a65e5 (1×) — use --brand" with every location. |
| "Fix contrast issues" with evidence `app/` | Not one pair, not one line. | One finding per failing pair, with the ratio and the suggested color. |
| "Button has no focus style" with evidence `components/Button.tsx:1` | Line 1 is the import, and the global `:focus-visible` rule in `globals.css:40` already covers it. | Read first. Dismiss the finding if a global rule covers it. |
| "Use design tokens" as the fix | Says what, not how. | "Replace `#6b7280` in PromoBanner.tsx:13 with `text-muted` (the `--muted` token)." |
| "high: 14 hard-coded spacing values" | Hard-coded spacing is `low` in the rubric; inflating it buries the real problems. | Keep it `low`. Raise a finding only when it breaks something a user sees. |
