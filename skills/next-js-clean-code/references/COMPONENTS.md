# Component rules

A clean feature has one **container** that owns data and navigation and many **leaves** that render one
concern. Leaves are easy to test, reuse, and translate. Containers are where loading, errors, and
orchestration live. Most "this component is too big" problems are really this split missing.

Rules marked *configurator-only* apply only to multi-step builders, wizards, and configurators.

## comp/dumb-leaves

A leaf receives the options it shows as props, reads its current value from the store with a slice
selector, and calls one store action on change. It doesn't fetch, it doesn't know about other steps, and it
doesn't hold its own copy of the selected value.

```tsx
export function ServiceStep({ options }: StepProps) {
  const serviceId = useBookingStore((s) => s.selection.service_id);
  const setOption = useBookingStore((s) => s.setOption);
  return (
    <ChoiceGroup title={t("service.title")}>
      {options.services.map((o) => (
        <ChoiceCard key={o.id} option={o} selected={o.id === serviceId}
          onSelect={() => setOption("service_id", o.id)} />
      ))}
    </ChoiceGroup>
  );
}
```

## comp/container-owns-async

The container calls the query hooks and renders the skeleton (`isPending`) and the retry state (`isError`).
Leaves never see a loading flag. Pass the resolved data down. The page-level total or quote result is
fetched once in the outermost component that needs it and passed to the preview and the action bar, so both
show the same settled value.

## comp/config-driven-steps (configurator-only)

Describe steps as data, not as branches:

```ts
type StepDef = { key: StepKey; label: string; isValid: (s: Selection, o: Options) => boolean };
const STEP_COMPONENTS: Record<StepKey, ComponentType<StepProps>> = { service: ServiceStep, slot: SlotStep };
```

- `label` is an i18n key.
- `isValid` is pure and unit-tested.
- Next is disabled until the current step is valid.
- The stepper allows jumping only to steps whose predecessors are all valid.
- The last step's action is enabled only when every step is valid and the quote has settled.

An if/else or `{step === "a" && <A/>}` chain over six steps inside one 250-line component is the classic
finding.

## comp/shared-primitive

When every step renders the same selectable card (image, title, subtitle, check mark, disabled note), that
card is one component. Copy-pasted markup per step drifts in spacing, states, and accessibility.

## comp/read-only-preview

A preview or summary reads the store and the props it is given. It never fetches and never writes. Formatting
helpers it uses (a title builder that joins localized names) are pure functions in `utils/`.

## comp/no-drilling

Don't pass a selected value through three or more components that don't use it. The leaf that needs it reads
it from the store. Large `labels` bags passed down several levels are the i18n version of the same smell:
let the leaf call the translation hook.

## comp/derived-not-stored

Compute values derived from props or state during render, or with `useMemo` when it's measurably expensive.
Don't store them in state and sync them with an effect. Effects are for synchronizing with things outside
React (DOM APIs, subscriptions, timers). An effect that reacts to "the modal just closed" by calling a
handler is an event handler in disguise. Call it where the close happens.

## comp/responsibilities

File length is a signal, not the rule. A 400-line form that validates, submits, formats, and lays out three
sections mixes responsibilities: split it into a schema file, a hook, and section components. More than one
exported component per file is a finding only when the project forbids it or the second component is
reused elsewhere. Nested ternaries that pick between four or more UI states read better as a lookup or an
early return.

## i18n/keys-not-text

Labels, step names, errors, and button text are translation keys, never display strings, and that includes
text built outside TSX: date month names, "Used/Expired" prefixes, and errors thrown and later shown. Use
ICU placeholders, not `.replace("{amount}", ...)`. When the API returns `{ en, ar }` records, render
`record[locale]`. Check that layouts use logical properties (start/end) so RTL works.

## a11y/choice-groups

- A single-choice group behaves as a radio group: `role="radiogroup"` or native radios, arrow-key movement,
  and `aria-checked`.
- A multi-choice group behaves as checkboxes.
- Every option is reachable by keyboard and has a visible focus ring.
- A disabled option says why ("coming soon"), and that note is announced.

## ux/dependent-choices (configurator-only)

- Each step offers only the choices that are valid for earlier picks.
- An option that exists but isn't available yet renders disabled with a note instead of disappearing, so
  the layout doesn't jump when data changes.
- When exactly one valid option exists, select it automatically and show it as fixed.
- Limits come from the API (max themes, max message length). Enforce them in the store action and in the
  input (`maxLength`), show a live counter, and disable extra choices at the limit.
- If a saved step becomes invalid after the data changes, send the user to the first invalid step on load.
