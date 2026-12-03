<!-- Generated file: build-atlas.mjs rewrites it from drift.json on every build. Do not edit it; edit drift.json (findings, dismissed) and rebuild. -->

# Design drift report: acme-shop

> Generated from drift.json by design-system-atlas 1.0.0. Edits to this file are lost on the next build: change drift.json instead (add findings, or move a false positive to `dismissed` with a reason).

Stack: Next.js · Tailwind v3. This is a draft: review every finding, dismiss false positives and add what the scripts cannot see.

| Metric | Value |
|---|---|
| Declared tokens | 23 |
| Hard-coded occurrences | 53 |
| Near-duplicates | 5 |
| Contrast failures | 2 |
| Token coverage | 69% |
| RTL readiness | 18% |

Type scale: median step 1.083, closest to 1.067 (minor second), base 14px.
Spacing base: 4px (80% of spacing values are multiples of 4, 66% of 8).

## High severity (2)

### D-01 · contrast · Text #6b7280 on #fff4e5 is 4.45:1 (AA needs 4.5:1)

- **Evidence:** `components/PromoBanner.tsx:13`
- **Before:** color #6b7280 on #fff4e5 — 4.45:1
- **After:** color #6a717f on #fff4e5 — 4.51:1
- **Fix:** Change the text color to #6a717f (same hue, adjusted lightness) or darken the background, so the pair reaches 4.5:1 (WCAG 2.x SC 1.4.3).

### D-02 · contrast · Text #9ca3af on #f3f4f6 is 2.31:1 (AA needs 4.5:1)

- **Evidence:** `styles/legacy.css:11`
- **Before:** color #9ca3af on #f3f4f6 — 2.31:1
- **After:** color #69707b on #f3f4f6 — 4.54:1
- **Fix:** Change the text color to #69707b (same hue, adjusted lightness) or darken the background, so the pair reaches 4.5:1 (WCAG 2.x SC 1.4.3).

## Medium severity (10)

### D-03 · dark-gap · 4 color tokens have no dark value: --brand-ink, --danger, --success, --warning

- **Evidence:** `app/globals.css:12`, `app/globals.css:13`, `app/globals.css:14`, `app/globals.css:15`
- **Before:** --brand-ink: #ffffff (light only) · --danger: #dc2626 (light only) · --success: #16a34a (light only) · --warning: #d97706 (light only)
- **After:** --brand-ink: light + dark · --danger: light + dark · --success: light + dark · --warning: light + dark
- **Fix:** Give each token a dark value in the dark theme block, checked against the dark surfaces for contrast.

### D-04 · hard-coded · #6b7280 is hard-coded 1× although --muted has the same value

- **Evidence:** `components/PromoBanner.tsx:13`
- **Before:** #6b7280 (1× literal)
- **After:** --muted
- **Fix:** Replace the literal with --muted (var(--muted)), or tw.colors.muted if that role fits the usage better.

### D-05 · hard-coded · #ffffff is hard-coded 2× although --brand-ink has the same value

- **Evidence:** `styles/legacy.css:5`, `styles/legacy.css:21`
- **Before:** #ffffff (2× literal)
- **After:** --brand-ink
- **Fix:** Replace the literal with --brand-ink (var(--brand-ink)), or --paper / tw.colors.paper if that role fits the usage better.

### D-06 · hard-coded · #1d4ed8 is hard-coded 1× although tw.colors.brand-700 has the same value

- **Evidence:** `styles/legacy.css:30`
- **Before:** #1d4ed8 (1× literal)
- **After:** tw.colors.brand-700
- **Fix:** Replace the literal with tw.colors.brand-700.

### D-07 · hard-coded · #dc2626 is hard-coded 1× although --danger has the same value

- **Evidence:** `styles/legacy.css:43`
- **Before:** #dc2626 (1× literal)
- **After:** --danger
- **Fix:** Replace the literal with --danger (var(--danger)).

### D-08 · missing-focus · <button> copy-paste has no focus style

- **Evidence:** `app/checkout/page.tsx:17`, `app/page.tsx:34`
- **Before:** <button> copy-paste: no states
- **After:** <button> copy-paste: focus-visible
- **Fix:** Add focus-visible styles (for example focus-visible:ring-2 focus-visible:ring-offset-2) so keyboard users can see where they are (WCAG 2.4.7).

### D-09 · missing-focus · .btn-legacy, .btn-legacy-outline have no focus style

- **Evidence:** `styles/legacy.css:18`, `styles/legacy.css:29`, `styles/legacy.css:33`
- **Before:** .btn-legacy, .btn-legacy-outline: hover
- **After:** .btn-legacy, .btn-legacy-outline: hover, focus-visible
- **Fix:** Add a .btn-legacy:focus-visible, .btn-legacy-outline:focus-visible rule with a visible outline (for example 2px solid with a 2px offset).

### D-10 · near-duplicate · 2 near-identical colors should be one: #f9fafb

- **Evidence:** `components/Badge.tsx:13`, `styles/legacy.css:12`
- **Before:** #f9fafb (3×) · #f3f4f6 (2×)
- **After:** #f9fafb via --card (color.primitive.gray-50)
- **Fix:** Replace #f3f4f6 with the --card token (#f9fafb). The difference is below ΔE2000 3, which people cannot reliably tell apart.

### D-11 · near-duplicate · 2 near-identical colors should be one: #2563eb

- **Evidence:** `components/PromoBanner.tsx:7`, `styles/legacy.css:4`, `styles/legacy.css:20`, `styles/legacy.css:34`, `styles/legacy.css:35`
- **Before:** #2563eb (8×) · #2e67e0 (5×)
- **After:** #2563eb via --brand (color.primitive.blue-600)
- **Fix:** Replace #2e67e0 with the --brand token (#2563eb). The difference is below ΔE2000 3, which people cannot reliably tell apart.

### D-12 · rtl · RTL readiness 18%: 9 physical vs 2 logical properties

- **Evidence:** `components/PromoBanner.tsx:5`, `components/PromoBanner.tsx:7`, `components/PromoBanner.tsx:12`, `styles/legacy.css:7`, `styles/legacy.css:40`, `styles/legacy.css:41`
- **Before:** pl-6 · pr-4 · ml-4 · ml-auto
- **After:** ps-6 · pe-4 · ms-4 · ms-auto
- **Fix:** Swap physical properties and utilities for logical ones (ms-/me-/ps-/pe-, text-start, margin-inline-start, EdgeInsetsDirectional) so the layout mirrors under dir="rtl".

## Low severity (19)

### D-13 · hard-coded · 7 hard-coded fontSize values (6 distinct)

- **Evidence:** `app/globals.css:35`, `app/globals.css:40`, `app/globals.css:46`, `components/PromoBanner.tsx:6`, `styles/legacy.css:13`, `styles/legacy.css:24`, `styles/legacy.css:42`
- **Before:** 14px (1×) · 15px (2×) · 30px (1×) · 13px (1×) · 16px (1×) · 24px (1×)
- **After:** fontSize tokens from tokens.json
- **Fix:** Reference the fontSize tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-14 · hard-coded · 3 hard-coded lineHeight values (3 distinct)

- **Evidence:** `app/globals.css:36`, `app/globals.css:41`, `app/globals.css:47`
- **Before:** 1.2 (1×) · 1.25 (1×) · 1.5 (1×)
- **After:** lineHeight tokens from tokens.json
- **Fix:** Reference the lineHeight tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-15 · hard-coded · 1 hard-coded letterSpacing value (1 distinct)

- **Evidence:** `app/globals.css:42`
- **Before:** -0.025em (1×)
- **After:** letterSpacing tokens from tokens.json
- **Fix:** Reference the letterSpacing tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-16 · hard-coded · 14 hard-coded spacing values (12 distinct)

- **Evidence:** `app/globals.css:51`, `app/globals.css:52`, `app/globals.css:61`, `app/globals.css:77`, `components/PromoBanner.tsx:13`, `styles/legacy.css:6`, `styles/legacy.css:7`, `styles/legacy.css:14`, `styles/legacy.css:22`
- **Before:** 16px (1×) · 24px (1×) · 32px (2×) · 10px (2×) · 13px (1×) · 14px (1×)
- **After:** spacing tokens from tokens.json
- **Fix:** Reference the spacing tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-17 · hard-coded · 3 hard-coded border values (2 distinct)

- **Evidence:** `app/globals.css:58`, `app/globals.css:72`, `styles/legacy.css:34`
- **Before:** 1px (2×) · 2px (1×)
- **After:** border tokens from tokens.json
- **Fix:** Reference the border tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-18 · hard-coded · 2 hard-coded duration values (2 distinct)

- **Evidence:** `app/globals.css:67`, `styles/legacy.css:26`
- **Before:** 150ms (1×) · 180ms (1×)
- **After:** duration tokens from tokens.json
- **Fix:** Reference the duration tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-19 · hard-coded · 2 hard-coded easing values (2 distinct)

- **Evidence:** `app/globals.css:67`, `styles/legacy.css:26`
- **Before:** ease-in-out (1×) · ease-out (1×)
- **After:** easing tokens from tokens.json
- **Fix:** Reference the easing tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-20 · hard-coded · #fff4e5 is hard-coded 2× and has no token

- **Evidence:** `components/PromoBanner.tsx:5`, `components/PromoBanner.tsx:13`
- **Before:** #fff4e5 (2× literal)
- **After:** color.primitive.amber-50
- **Fix:** Add #fff4e5 to the token set as color.primitive.amber-50, or map it to the closest semantic token, then reference the token instead of the literal.

### D-21 · hard-coded · 3 hard-coded radius values (3 distinct)

- **Evidence:** `components/PromoBanner.tsx:5`, `styles/legacy.css:15`, `styles/legacy.css:23`
- **Before:** 6px (1×) · 10px (1×) · 7px (1×)
- **After:** radius tokens from tokens.json
- **Fix:** Reference the radius tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-22 · hard-coded · #b45309 is hard-coded 1× and has no token

- **Evidence:** `components/PromoBanner.tsx:6`
- **Before:** #b45309 (1× literal)
- **After:** color.primitive.amber-700
- **Fix:** Add #b45309 to the token set as color.primitive.amber-700, or map it to the closest semantic token, then reference the token instead of the literal.

### D-23 · hard-coded · #9ca3af is hard-coded 1× and has no token

- **Evidence:** `styles/legacy.css:11`
- **Before:** #9ca3af (1× literal)
- **After:** color.primitive.gray-400
- **Fix:** Add #9ca3af to the token set as color.primitive.gray-400, or map it to the closest semantic token, then reference the token instead of the literal.

### D-24 · hard-coded · 1 hard-coded fontWeight value (1 distinct)

- **Evidence:** `styles/legacy.css:25`
- **Before:** 600 (1×)
- **After:** fontWeight tokens from tokens.json
- **Fix:** Reference the fontWeight tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-25 · hard-coded · 1 hard-coded zIndex value (1 distinct)

- **Evidence:** `styles/legacy.css:44`
- **Before:** 10 (1×)
- **After:** zIndex tokens from tokens.json
- **Fix:** Reference the zIndex tokens in tokens.css (or the Tailwind theme) instead of literal values.

### D-26 · near-duplicate · Spacing 13px is within 1px of 12px

- **Evidence:** `styles/legacy.css:7`
- **Before:** 12px (6×) · 13px (1×)
- **After:** 12px
- **Fix:** Use 12px everywhere 13px appears; a 1px difference reads as a mistake, not a step.

### D-27 · near-duplicate · Spacing 15px is within 1px of 16px

- **Evidence:** `styles/legacy.css:14`
- **Before:** 16px (10×) · 15px (1×)
- **After:** 16px
- **Fix:** Use 16px everywhere 15px appears; a 1px difference reads as a mistake, not a step.

### D-28 · near-duplicate · Radius 7px is within 1px of 6px

- **Evidence:** `styles/legacy.css:15`
- **Before:** 6px (4×) · 7px (1×)
- **After:** 6px
- **Fix:** Use 6px everywhere 7px appears; a 1px difference reads as a mistake, not a step.

### D-29 · off-scale · Spacing 22px is off the 4px scale

- **Evidence:** `styles/legacy.css:6`
- **Before:** 22px
- **After:** 20px
- **Fix:** Snap 22px to 20px, the nearest step of the 4px spacing scale.

### D-30 · off-scale · Spacing 18px is off the 4px scale

- **Evidence:** `styles/legacy.css:22`
- **Before:** 18px
- **After:** 16px
- **Fix:** Snap 18px to 16px, the nearest step of the 4px spacing scale.

### D-31 · one-off · PromoBanner is a one-off with 8 hard-coded values

- **Evidence:** `app/page.tsx:9`, `components/PromoBanner.tsx:3`
- **Before:** PromoBanner: 8 literal values, used 1×
- **After:** PromoBanner built from existing components and tokens
- **Fix:** Rebuild PromoBanner from the shared components and tokens (or promote it to a documented pattern) so it follows the theme, dark mode and RTL.
