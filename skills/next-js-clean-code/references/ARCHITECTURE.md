# Architecture rules

A feature folder is a boundary. Outside code sees its public surface through one barrel and nothing else, so
the inside can be reorganized without breaking callers. Adapt file names to the project's own convention
(kebab-case vs camelCase, `types.ts` vs `types/`). The project rule wins.

## arch/feature-folder: target layout

```
features/<feature>/
├── api/          <feature>.api.ts (fetchers, queryOptions) · <feature>.keys.ts (key factory)
├── hooks/        use-<feature>-data.ts · use-<feature>-quote.ts · use-<commit-action>.ts
├── store/        <feature>.store.ts (persisted selection + current step) · <feature>.selectors.ts
├── config/       steps.ts (StepDef[]) and other static config
├── utils/        pure helpers (build-title.ts, validators)
├── components/   Container.tsx · Preview.tsx · Stepper.tsx · steps/*.tsx · shared/ChoiceCard.tsx
├── types/        <feature>.types.ts (selection, options, payloads)
└── index.ts      export { Container } and the few hooks or types other features need
```

Not every feature needs every folder. A read-only listing has no `store/`. Report a missing part only when the
code that belongs there exists somewhere worse: inline in a component, in a shared `types/` dump, or in
`mocks/`.

## arch/barrel-only: one public surface

- Every feature with outside consumers has an `index.ts`.
- Outside code imports `@/features/x`, never `@/features/x/store/x.store`.
- A barrel that exports hooks but not the components pages need forces deep imports. Fix the barrel, not
  the callers.
- Exports that nothing outside the feature uses can leave the barrel.
- Tests may import internals.

Count deep imports per feature and report the total with the worst offenders. Don't file one finding per line.

## arch/cross-feature-method: extend through a typed method

When feature A needs to change feature B's state (a builder adding a configured item to the cart), add a
typed method to B's store or API (`addConfiguredItem(payload)`) and call it through B's barrel. Don't reach
into B's internals or duplicate B's logic in A.

## arch/configured-lines: configured items are never merged (configurator-only)

Two configured products can share a `product_id` and still be different items. Each add creates a new line:

- `line_id` from `crypto.randomUUID()`;
- a `kind` discriminator (`"configured"`) on the line union, so the cart can render a summary instead of a
  product card;
- `structuredClone(payload)` so the cart holds no reference into the builder store.

The usual "same product id means quantity + 1" path skips these lines, and update and remove go by `line_id`.
The line stores the payload only. The server prices it. A counter that increments without storing what was
configured is a lost-order bug, not a placeholder.

## arch/naming-consistency

- One casing convention per kind of file, as the project defines it.
- API field names keep the backend's casing in types, stores, and payloads, when the project says so.
- Barrels shouldn't rename exports into another casing (`foo_keys as fooKeys`).
- Two features with near-identical names (`product` and `products`), or two hooks with the same name doing
  different things, are findings: they cost every reader a lookup.

## arch/layer-rules: the project's import boundaries

Check the boundaries the project states, for example:

- `ui` and `components` must not import `features`;
- `services` must not import `app`;
- routes hold routes only.

Report violations of stated rules as findings. Report a stated rule that is quietly widened (a shared layer
importing server services, a store module importing features) as Medium. Don't invent boundaries the project
doesn't have.

## Hygiene (`HYG-` findings)

Cite these as `hyg/console`, `hyg/lint-suppression`, `hyg/unsafe-cast`, `hyg/magic-value`,
`hyg/duplicate-helper`, `hyg/dead-export`, or `hyg/mock-in-production`.

Low severity unless it's on a hot path or user-visible:

- `console.*` in shipped code.
- `eslint-disable` without a reason in the project's allowed form.
- `as unknown as` and non-null `!` chains on API data.
- Magic timeouts and breakpoints repeated in several files.
- Duplicated helpers: several money formatters, date formatters, or reduced-motion checks.
- Dead exports, and exports used only by tests.
- Mock data imported by production components instead of going through the data layer.

Group duplicates into one finding that lists every copy.

## test/store-and-validators

Each feature with a store has unit tests for its actions (set, toggle with a limit, reset) and its step
validators, plus one end-to-end happy path through the real UI. Tests that depend on a bug (clicking Next
past an invalid step) must change together with the fix. List them in the roadmap step that changes the
behaviour.
