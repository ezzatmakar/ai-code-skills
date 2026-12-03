# Stack adapters

Load the section for each stack that step 1 of the procedure detects. A project often matches more
than one section: a Laravel app with Filament and a Blade front end needs both of those sections, and
a headless WordPress site needs its front-end section as well. Every section answers the same five
questions:

1. **Where the tokens live.** The files to open first.
2. **What the scanner reads.** What `scan-tokens.mjs` picks up without help.
3. **Known blind spots.** What you must read by hand, and what nobody can see statically.
4. **What `codify` writes.** The files and the `emit-tokens.mjs` formats.
5. **What `restyle` touches.** The files you would edit, after the mapping table is confirmed.

## Common to every stack

**What the scanner always does.** It walks the project and reads text files; it never executes them.
It skips dependency, build and cache folders (`node_modules`, `vendor`, `Pods`, `.git`, `dist`,
`build`, `.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.vercel`, `.dart_tool`, `.cache`, `.output`,
`coverage`, `storage`, `public/build`, `public/hot`). It also skips editor and agent folders
(`.claude`, `.agents`, `.opencode`, `.cursor`, `.idea`, `.vscode`), its own `design-system-atlas/`
output folder, minified files, lockfiles, binary files and files over 1 MB.

**How it reads styles.**

- CSS, SCSS, Sass, Less and PostCSS files are parsed for declarations.
- Custom properties (`--x`), SCSS variables (`$x`) and Less variables (`@x`) become declared tokens.
- `var()`, `$x`, `@x` and Tailwind `theme('a.b')` references are resolved, up to eight levels deep,
  before a value is normalized.

**What counts as dark mode.** A declaration is dark when its selector contains one of these:

- `.dark`
- `[data-theme="dark"]`
- `[data-mode="dark"]`
- `[data-color-scheme="dark"]`
- `[data-bs-theme="dark"]`
- `.theme-dark`
- `.dark-mode`
- `[class~="dark"]`

It is also dark when it sits inside `@media (prefers-color-scheme: dark)`. `dark:` utility classes
are counted as well. Any other dark-mode mechanism is invisible to the scanner.

**How contrast pairs are found.** A pair is recorded when one rule, one class list, one inline style
or one Flutter widget sets both a text color and a single solid background. A pair whose tokens
change in dark mode is checked in both modes. Text on an inherited background is never paired, so
see section 5 of [discovery-playbook.md](discovery-playbook.md) for how to find those pairs.

**Where `codify` writes.** Unless the user names another place, `codify` writes to a
`design-system/` folder at the project root. Each file comes from one command:

```bash
node <skill-directory>/scripts/emit-tokens.mjs design-system-atlas/tokens.json --format <format> --out design-system/<file>
```

Write only new files. `codify` never edits an existing file. Wiring a new file into the build (an
import line, a `presets` entry) is a one-line change that you **propose** in the summary. Apply it only
when the user says yes.

**What `restyle` touches.** It follows the rules in `SKILL.md`: a confirmed mapping table, a new git
branch, and one commit per step. The lists below are the candidate files. Confirm each one with the
user before you edit it.

---

## Next.js + Tailwind (v3 config and v4 `@theme`)

**Where the tokens live**

- **Tailwind v3:** `tailwind.config.{js,cjs,mjs,ts}`, under `theme` and `theme.extend` (`colors`,
  `spacing`, `borderRadius`, `fontSize`, `fontFamily`, `boxShadow`, `screens`).
- **Tailwind v4:** an `@theme { … }` (or `@theme inline { … }`) block in the main CSS file, usually
  `app/globals.css` next to `@import "tailwindcss";`.
- **shadcn/ui-style projects:** custom properties in `:root` and `.dark` in `app/globals.css`, mapped
  into Tailwind colors as `hsl(var(--primary))` or `var(--primary)`.
- **Fonts:** `next/font` calls in `app/layout.tsx`. They usually expose a variable, such as
  `variable: "--font-sans"`.

**What the scanner reads**

- **Tailwind config.** The config is read as text, never executed, through these sections:
  `colors`, `spacing`, `borderRadius`, `fontSize`, `fontFamily`, `fontWeight`, `lineHeight`,
  `letterSpacing`, `boxShadow`, `screens`, `transitionDuration`, `transitionTimingFunction`,
  `zIndex` and `borderWidth`. Its tokens are named `tw.<section>.<key>`.
- **v4 `@theme` blocks.** These become `tailwind-v4` tokens.
- **Class lists.** Classes are read from `className`, `class`, `cn()`, `clsx()`, `cva()`,
  `twMerge()`, `twJoin()`, `classNames()`, `cx()`, `` tw`…` `` and `@apply`. They are resolved
  against the default v3 theme plus the project theme.
- **Hard-coded values.** Arbitrary values such as `text-[#2e67e0]` and `p-[13px]` count as
  hard-coded. Inline `style={{ … }}` objects in JSX are read as well.
- **Components.** A PascalCase export in a `.tsx` or `.jsx` file becomes a component candidate when
  its name reads as a component kind (button, input, card, badge, nav, table, modal, toast, tabs) or
  when the file is under `components/`, `ui/` or `widgets/`. `cva` variants and
  `variant`/`size`/`tone`/`intent`/`color` union types become its variants. Candidates whose name
  matches no kind get the kind `other`. They stay in `scan.json` → `components` but are not seeded
  into `inventory.json`.

**Known blind spots**

- **Computed config.** A config that builds values with function calls, imports, spreads of imported
  objects or plugins (`require("@tailwindcss/forms")`, daisyUI themes) gives only its literal parts.
  Read the plugin's theme by hand.
- **Built class names.** Class names assembled at run time (`` `bg-${tone}-500` ``) cannot be resolved.
  Read the lookup tables instead.
- **`next/font` metrics.** The weights a font loads are not values in the scan. Read the `next/font`
  call.
- **CSS that only exists after the build.** Tailwind's preflight is one example. It is not in the
  repository.

**What `codify` writes**

- `design-system/tokens.css` with `--format css`, imported once from the global stylesheet.
- `design-system/tailwind-preset.cjs` with `--format tailwind`:
  - **v3:** add it with `presets: [require("./design-system/tailwind-preset.cjs")]`.
  - **v4:** load it with `@config "./design-system/tailwind-preset.cjs";`, or copy the values into
    `@theme` by hand.
- Use the `.cjs` extension, because the preset uses `module.exports` and many projects set
  `"type": "module"`.

**What `restyle` touches**

- The custom-property blocks in `app/globals.css`.
- The `theme.extend` colors in the config, or the `@theme` block.
- The shared components under `components/ui/` (button, input, card, badge, tabs, dialog, toast):
  their class lists and `cva` variants.
- Leave page files alone except where a finding names them, for example a copy-pasted button that
  should become the shared component.

---

## React with CSS Modules, SCSS or CSS-in-JS (styled-components, emotion)

**Where the tokens live**

- **CSS Modules:** a `variables.css` or `tokens.css` imported by `_app`/`main`, plus local values in
  each `*.module.css`.
- **SCSS:** `_variables.scss`, `_tokens.scss` or `abstracts/` partials full of `$vars`, maps
  (`$colors: (…)`) and mixins.
- **CSS-in-JS:** a `theme.ts` object passed to `<ThemeProvider theme={…}>`, a `createGlobalStyle`
  block, or a `tokens.ts` file.

**What the scanner reads**

- **CSS Modules and SCSS.** Every `*.module.css` and `*.scss` file is read, including `$vars`, and
  `$x` references are resolved.
- **styled-components and emotion templates.** These are read: `` styled.div`…` ``,
  `` styled(Comp)`…` ``, `` css`…` ``, `createGlobalStyle` and `injectGlobal`.
- **Inline styles.** JSX `style={{ … }}` objects are read. Numeric spacing in them is taken as px.

**Known blind spots**

- **SCSS logic.** Maps, functions (`map-get`, `darken`, `lighten`, `mix`, `math.div`), `@each` loops
  and mixins are not evaluated. A value computed by Sass is not seen.
- **Theme objects.** Interpolations such as `${({ theme }) => theme.colors.primary}` are not resolved,
  and neither are `theme.ts` objects, so CSS-in-JS tokens show up as hard-coded or not at all. Open
  `theme.ts` and map its keys by hand.
- **Object styles.** Emotion's `css({ … })` and `sx` props are not read.

**What `codify` writes**

- `design-system/tokens.css` (`--format css`). There is no emitter for a JS theme object.
- For CSS-in-JS projects, propose a hand-written `theme.ts` whose values are `var(--color-ink)` and
  the other variables. The theme then follows `tokens.css`, and dark mode works without a second
  theme object.
- For SCSS projects, propose `$ink: var(--color-ink);` aliases in the variables partial. Show it as a
  proposal, because Sass color functions cannot work on a `var()`.

**What `restyle` touches**

- The variables partial or `theme.ts`.
- `createGlobalStyle`.
- The shared component files and their modules or styled blocks.

---

## Vue / Svelte

**Where the tokens live**

- **Global stylesheet:** `src/assets/main.css` or `src/app.css` (SvelteKit), imported by the entry
  file.
- **Component styles:** `<style>` and `<style scoped>` blocks in `.vue` and `.svelte` files.
- **Nuxt:** `assets/css/` and `app.config.ts`; Nuxt UI keeps its colors there.
- **Tailwind:** the config or `@theme`, as in the Next.js section.

**What the scanner reads**

- **`<style>` blocks** in `.vue`, `.svelte` and `.astro` files. Each block is parsed as CSS, with
  its line numbers mapped back to the file.
- **`style=""` attributes.**
- **Class lists:** `class`, `:class` and `v-bind:class`.
- **Components.** `.vue` and `.svelte` files become component candidates by file name. As in the
  Next.js section, a name must read as a component kind, or the file must be under `components/`,
  `ui/` or `widgets/`. Names that match no kind are kept in `scan.json` only. Kebab-case tags such as
  `<base-button>` count as uses of `BaseButton`.

**Known blind spots**

- **Bound styles.** `:style="{ … }"` objects and Svelte `style:prop={…}` directives are not read.
- **Runtime design systems.** `app.config.ts` themes (Nuxt UI) and Vuetify or Quasar themes are
  JavaScript objects; read them by hand.
- **Preprocessors.** In `<style lang="scss">`, `$vars` are read, but SCSS functions are not
  evaluated. Stylus is not read at all: `.styl` files are skipped, and the indented syntax of a
  `<style lang="stylus">` block yields nothing.

**What `codify` writes**

- `design-system/tokens.css` (`--format css`), imported from the entry file.
- `--format tailwind` as well, when the project uses Tailwind.

**What `restyle` touches**

- The global stylesheet.
- The `<style>` blocks of the shared components (`components/ui/`, `lib/components/`).
- The Tailwind theme, when there is one.

---

## Laravel Blade + Tailwind

**Where the tokens live**

- **CSS:** `resources/css/app.css` (Tailwind v3 directives or v4 `@import "tailwindcss"` and
  `@theme`).
- **Tailwind config:** `tailwind.config.js` at the root.
- **Blade components:** `resources/views/components/` holds the anonymous Blade components
  (`<x-button>`).
- **Class-based components:** `app/View/Components/`.

**What the scanner reads**

- **Blade templates.** `.blade.php` files are read as markup: `<style>` blocks, `style=""`
  attributes and `class="…"` lists.
- **Class arrays.** `'class' => '…'` arrays, as in `$attributes->merge(['class' => '…'])`, are read.
- **Component usage.** `<x-button>` and other `x-` tags count as uses of the component name
  (`Button`).

**Known blind spots**

- **Blade directives and PHP.** `@class([...])` is not read at all, and neither is
  `{{ $attributes->class(...) }}` or any class built in PHP. Only `class="…"` attributes and
  `'class' => '…'` array entries are read. Read the component class or view by hand.
- **Livewire and Alpine.** Livewire and Alpine `:class` bindings that use JavaScript expressions are
  read as literals only.
- **Component sources.** Blade component files are not component candidates by file name: only
  `.tsx`, `.jsx`, `.vue`, `.svelte` and Flutter widgets are. Build the inventory of
  `resources/views/components/` yourself.

**What `codify` writes**

- `resources/css/design-system/tokens.css` (`--format css`), imported from `resources/css/app.css`.
  The Vite build already processes that folder.
- `--format tailwind` saved as `tailwind-preset.cjs` next to the config (v3), or loaded with
  `@config` (v4).

**What `restyle` touches**

- `resources/css/app.css`.
- The Tailwind theme.
- The Blade components in `resources/views/components/`.
- Leave page views alone unless a finding names them.

---

## Laravel Filament (panel provider `->colors()`, custom theme CSS)

**Where the tokens live**

- **Panel colors:** `app/Providers/Filament/*PanelProvider.php`, in `->colors([...])` with
  `Color::Amber`, `Color::hex('#…')` or `Color::rgb('rgb(…)')`.
- **Custom theme:** `resources/css/filament/<panel>/theme.css`, registered with `->viteTheme(...)`,
  with its own `tailwind.config.js` in v3.
- **Other colors:** `FilamentColor::register()` calls in a service provider, and the font set with
  `->font('Inter')`.

**What the scanner reads**

- **Panel colors.** Every `->colors([...])` call in any `.php` file is read:
  - a `Color::<Name>` palette is recorded as that palette's 500 shade;
  - `Color::hex()` and `Color::rgb()` keep their values;
  - plain strings are read as colors.
- **Token names.** These tokens are named `filament.<key>` (`filament.primary`, `filament.gray`).
- **Detection.** Filament is detected from `filament/filament` in `composer.json`, an `app/Filament/`
  folder, or a provider with `->colors(`.

**Known blind spots**

- **Generated shades.** Filament generates the 50–950 shades at run time, so only the one color per key
  is known.
- **Other registrations.** `FilamentColor::register()`, `->font()`, render hooks and custom CSS that
  overrides Filament classes (`.fi-btn`) are not read as tokens. Read them by hand.
- **Dark mode.** Filament switches it with a class on `<html>`. Filament tokens are never checked for
  dark-mode gaps, because only CSS, Tailwind v4 and Flutter tokens are.
- **Vendor views.** `vendor/` is skipped, so Filament's own Blade views are not scanned. This is
  intended.

**What `codify` writes**

- `design-system/filament-colors.php` (`--format filament`). It is a snippet: the `->colors([...])`
  call with `Color::hex()` for `primary`, `danger`, `warning`, `success`, `info` and `gray`. These
  are mapped from the semantic roles `accent.primary`, `danger`, `warning`, `success`, `info` and
  `muted`. A missing role is written as a comment, and Filament keeps its default for it. The user
  pastes the call into the provider. Do not edit the provider in `codify` mode.
- `design-system/tokens.css` (`--format css`), for the custom theme to import.

**What `restyle` touches**

- The `->colors([...])` call in the panel provider.
- The custom theme CSS, created with `php artisan make:filament-theme` when it does not exist yet.
- Leave Filament's vendor views and published views alone; restyle through the theme.

---

## Headless WordPress (a JS front end plus WP)

**Where the tokens live**

- **Front end:** the front end's own stack. Load its section too (Next.js, Vue or Svelte).
- **WordPress side:** the WP theme or plugin that serves the editor may have a `theme.json` with a
  palette. Editors pick from that palette, and the values end up in post content.
- **Block styles:** Gutenberg block content arrives as HTML with classes such as
  `has-primary-color` and `has-large-font-size`, and inline styles. The front end styles it, usually
  in a `wp-blocks.css` or `prose` layer.

**What the scanner reads**

- **The front end**, as in its own section.
- **Detection.** Headless WordPress is detected from `@wordpress/api-fetch` or Faust.js, or from code
  that calls `wp-json/` or WPGraphQL.
- **`theme.json`.** When it is in the same repository, its presets become `--wp--preset--…` tokens.

**Known blind spots**

- **Post content.** Content lives in the WordPress database, not in the repository. Inline colors that
  editors chose, block-level styles and classic-editor HTML are not visible. Say so in the report and
  ask for a content export if it matters.
- **The other repository.** When the WP theme is in a separate repository, its palette is not seen.

**What `codify` writes**

- The front-end files, as in its section.
- A `theme.json` fragment (`--format wp-theme-json`) for the WordPress side, so the editor palette
  uses the same names and values as the front end. Use the same `--prefix` choice on both sides.

**What `restyle` touches**

- The front-end files, as in its section.
- The front end's block-content stylesheet (the `has-*-color` classes).
- The WP-side `theme.json`, if it is in this repository.

---

## Classic and block WordPress themes (`style.css`, `theme.json`, `add_theme_support`)

**Where the tokens live**

- **`style.css`:** the stylesheet with the `Theme Name:` header. In classic themes it often holds all
  the styles.
- **`theme.json`:** the main token source in block themes, also optional in classic themes.
  - `settings.color.palette`
  - `settings.typography.fontSizes` and `fontFamilies`
  - `settings.spacing.spacingSizes`
  - `settings.shadow.presets`
  - `settings.custom`
- **Style variations:** `styles/*.json`.
- **Classic theme support:** `functions.php`, with `add_theme_support( 'editor-color-palette', … )`,
  `editor-font-sizes` and `editor-styles`.
- **Block templates:** `templates/*.html` and `parts/*.html`. They hold block markup with inline style
  attributes.

**What the scanner reads**

- **Every `theme.json` in the project.** Its presets become declared tokens named the way WordPress
  names their CSS variables: `--wp--preset--color--<slug>`, `--wp--preset--font-size--<slug>`,
  `--wp--preset--font-family--<slug>`, `--wp--preset--spacing--<slug>` and
  `--wp--preset--shadow--<slug>`. `settings.custom` becomes `--wp--custom--…`.
- **The `styles` section.** It is read as usage.
- **Theme detection.** `style.css` with a `Theme Name:` header marks a classic theme. A `theme.json`
  with `settings`, `styles` or `version` marks a block theme.
- **Markup files.** `.php` and `.html` templates are read as markup.

**Known blind spots**

- **Classic palettes.** `add_theme_support( 'editor-color-palette', … )` arrays in `functions.php` are
  not read. Open `functions.php` and add those colors to your notes by hand.
- **Style variations.** `styles/*.json` files are not merged.
- **Block markup.** Block comment attributes in templates (`<!-- wp:group {"style":{…}} -->`) are not
  parsed as JSON. The `style="…"` HTML they render is read.
- **WordPress defaults.** Core's default palette and global styles are not in the theme.
- **Dark mode.** Block themes rarely have a dark mode, and `theme.json` tokens are never checked for
  dark-mode gaps.

**What `codify` writes**

- `design-system/theme.json` (`--format wp-theme-json`). It is a fragment with `version: 3` and:
  - `settings.color.palette` (the semantic colors, or the primitives when there is no semantic layer);
  - `settings.typography.fontSizes` and `fontFamilies`;
  - `settings.spacing.spacingSizes`;
  - `settings.custom.radius`, `settings.custom.shadow` and, when dark values exist,
    `settings.custom.colorDark`.
- The user merges it into the theme's `theme.json`. Never overwrite the theme's own file.
- `design-system/tokens.css` (`--format css`) for a classic theme, to enqueue with
  `wp_enqueue_style`.
- There is no emitter for `add_theme_support` arrays. Use the `wp-theme-json` palette as the source
  if the user wants them.

**What `restyle` touches**

- `theme.json` (palette, typography, spacing, `styles.elements` and `styles.blocks`).
- `style.css`.
- The block templates and parts that hard-code colors.
- `functions.php` only for the editor palette.

---

## Flutter (`ThemeData`, `ColorScheme`, `ThemeExtension`, `TextTheme`)

**Where the tokens live**

- **Theme:** `lib/theme/`, `lib/core/theme/` or `lib/app_theme.dart`.
  - `ThemeData(...)` and `ThemeData.dark()`;
  - `ColorScheme(...)`, `ColorScheme.fromSeed(...)` and `ColorScheme.dark(...)`;
  - `ThemeExtension<…>` classes;
  - `TextTheme(...)`.
- **Constant classes:** `AppColors`, `AppSpacing`, `AppRadius` and similar.

**What the scanner reads**

- **Color expressions:**
  - `Color(0xAARRGGBB)`, `Color.fromARGB`, `Color.fromRGBO`;
  - `Colors.x`, `Colors.x[500]` and `Colors.x.shade500`;
  - `.withOpacity()`, `.withValues(alpha:)` and `.withAlpha()`.
- **Constants.** `const` and `final` color, `double` and `Duration` constants become declared tokens,
  named `<Class>.<name>` (`AppColors.brand`, `AppSpacing.md`).
- **Theme calls.** The named arguments of `ColorScheme`, `ThemeData` and project `ThemeExtension`
  constructors are read. A seed color becomes `colorScheme.seed`.
- **Text styles.** `TextTheme` slots give font size, weight and height.
- **Dark mode.** A declaration is dark when it is inside `ThemeData.dark`, `ColorScheme.dark`, a
  `brightness: Brightness.dark` theme, or a variable whose name contains `dark`.
- **Other values:** `EdgeInsets` (spacing, and RTL evidence for `.only(left:)`), `BorderRadius`,
  `BoxShadow`, `Duration` and `Curves`.
- **Components.** `StatelessWidget` and `StatefulWidget` classes are component candidates.

**Known blind spots**

- **Seed palettes.** `ColorScheme.fromSeed` generates the full palette at run time; only the seed is
  known.
- **Computed colors.** Colors computed in code (`Color.lerp`, `HSLColor`, `.darken()` helpers) are not
  resolved.
- **Platform-adaptive theming** (Cupertino, `MediaQuery`-based) is invisible.
- **Packages.** Themes from packages (`flex_color_scheme`) are not read.
- **Contrast pairs.** Only widgets that set both a text color and a background in one call are paired.

**What `codify` writes**

- `lib/design_system/atlas_tokens.dart` (`--format flutter`). It contains:
  - `AtlasTokens extends ThemeExtension<AtlasTokens>`, with `copyWith` and `lerp`;
  - the `AtlasTokens.light` and `AtlasTokens.dark` instances (a token without a dark value reuses
    its light value, with a comment saying so);
  - `AtlasSpace`, `AtlasRadius` and `AtlasFontSize` constants;
  - an `atlasColorScheme(Brightness)` function. It maps `primary`, `onPrimary`, `secondary`, `error`,
    `onError`, `surface`, `onSurface`, `onSurfaceVariant` and `outline` onto `ColorScheme.light()`
    or `ColorScheme.dark()`. `onPrimary` and `onError` are the candidate colors with the best
    contrast.
- Propose the `MaterialApp` wiring shown in the file header. Do not apply it in `codify` mode.

**What `restyle` touches**

- The theme file: `ThemeData`, `ColorScheme` and `TextTheme`.
- The `AppColors` and other constant classes.
- The shared widgets.
- Replace `EdgeInsets.only(left:)` with `EdgeInsetsDirectional` where a finding names it.

---

## Generic CSS

This section covers static sites, server-rendered apps with plain stylesheets, and anything that
matches no other section.

**Where the tokens live**

- **Stylesheets:** `css/`, `styles/`, `assets/` or `public/`, usually `main.css`, `variables.css`
  or `base.css`.
- **Inline styles:** `<style>` blocks in HTML templates.
- **CSS frameworks:** Bootstrap variables (`--bs-*`), Bulma or Pico custom properties.

**What the scanner reads**

- Every CSS-like file outside the ignored folders.
- `<style>` blocks and `style=""` attributes in `.html`, `.php`, `.astro`, `.vue` and `.svelte` files.
- Bootstrap's `[data-bs-theme="dark"]` counts as dark mode.

**Known blind spots**

- **Vendor CSS.** A framework copied into the repository (an unminified `bootstrap.css`) is scanned
  as if it were project code and floods the counts. Note it and discount it.
- **Styles from JavaScript.** Styles injected by JavaScript (`element.style.color = …`) are not read.
- **External stylesheets.** CDN stylesheets linked from HTML are not fetched, because the scanner has
  no network access.

**What `codify` writes**

- `design-system/tokens.css` (`--format css`). Propose the `<link>` or `@import` line.

**What `restyle` touches**

- The main stylesheet's custom properties.
- The component rules: `.btn`, `.card`, `.badge`, `.nav` and form controls.
