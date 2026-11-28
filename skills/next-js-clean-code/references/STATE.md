# State rules

Client state answers "what has the user chosen or typed?". Server state answers "what does the backend say
is true?". Most state bugs in React apps come from mixing them, or from one fact having two owners that drift
apart. These rules assume zustand, but they apply to any store (Redux Toolkit, Jotai, Context + reducer).

Rules marked *configurator-only* apply only to multi-step builders, wizards, and configurators.

## state/single-source: one owner per fact

Each piece of selection or domain state lives in exactly one place. Components read it from there. They don't
keep a `useState` copy "for convenience" and sync it with an effect.

```tsx
// Two owners: local copy drifts when another component updates the store.
const stored = useBookingStore((s) => s.selection.slot_id);
const [slot, setSlot] = useState(stored);
useEffect(() => setSlot(stored), [stored]);

// One owner.
const slot = useBookingStore((s) => s.selection.slot_id);
const setOption = useBookingStore((s) => s.setOption);
```

Look for: `useState(store.x)`, `useState(props.item.status)` that never re-syncs, quantity counters kept
locally next to a cart store, and draft copies made on modal open without a clear reason. A deliberate draft
(edit, then Save or Cancel) is fine when it's named as a draft and discarded on cancel.

## state/server-data-in-query: server data stays in the query cache

Fetched lists, prices, availability, and profiles belong in TanStack Query (or SWR). Copying them into a
store creates a second cache with no staleness, no refetch, and no invalidation.

Red flags:

- `useEffect(() => setItems(data), [data])`.
- A `queryFn` that calls a store setter as a side effect.
- A persisted store that saves server records (rates, flags, display names) and later reads them as truth.
- `fetchQuery(...).then((r) => store.set(r))` where the component could read the query.

Storing an **id** the user picked is client state. Storing the **record** behind it is a copy of server state.

## state/payload-shape: the store mirrors the request (configurator-only)

When a builder ends in one API call, make the store's selection exactly the request body, using the API's
field names and casing. A selector derives the payload. Then the price call, the add-to-cart call, and the
persisted draft all agree, and there is no mapping layer to get wrong.

```ts
interface BookingSelection {
  service_id: number | null;
  slot_id: number | null;
  extra_ids: number[];
  note: string | null;
}
export const selectPayload = (s: BookingState) => ({ booking: s.selection });
```

Use `null` for "not chosen", not a preselected default plus a separate `touched` map.

## state/middleware-order: one order everywhere, mutations inside set

Both `persist(immer(...))` and `immer(persist(...))` behave the same at runtime: immer turns a recipe into a
plain state before calling the `set` it received, and persist writes whatever state reaches it. Prefer the
order the zustand docs show, `create()(persist(immer((set) => ({ ... })), options))`, and use one order in
every store so store types and wrappers stay interchangeable. A different or mixed order is a Low
consistency note, never a bug.

The real bug in this area: with immer, mutate only inside `set((state) => { ... })`. A mutation outside `set`
changes nothing and notifies nobody.

## state/persist-hygiene: partialize, version, migrate

- `partialize` persists data only: no functions, no transient UI flags (open/closed, hover, animation
  counters).
- Set `version` from the first release. Whenever the persisted shape changes (a renamed key, a new
  required field, ids replacing slugs), bump `version` and add `migrate`. In zustand 5, `migrate` runs only
  when the stored version differs from the configured one. A store with `migrate` but no `version` writes and
  compares `0`, so data saved by the current code never migrates. It does still migrate data saved under an
  older non-zero version, for example by a build that had `version: 2` before someone deleted it. Run
  `git log -S "version:" -- <store file>` before writing "never runs", and say which users are affected.
- Deleting `version` or `migrate` is worse than never having them. zustand 5 finds stored data at the old
  version, has no `migrate`, logs an error, and restores nothing: every returning user loses that state (an
  empty cart). Treat it as data loss.
- A proposed `migrate` must accept every shape that can sit under the old version, including data already in
  the new shape: `service_id: old.service_id ?? old.serviceId ?? null`, never `service_id: old.serviceId ??
  null`, which wipes the field for current users. Check test seeds and fixtures that write the old shape.
- Take the storage name from the project's constants (for example a `STORAGE_KEYS` map). Test harnesses and
  older apps often seed these keys, so keep them stable.
- With SSR, prefer `skipHydration: true` and rehydrate once on the client from a provider.

## state/slice-selectors: select the smallest slice

`useStore()` with no selector re-renders on every change. A selector returning a new object
(`(s) => ({ a: s.a, b: s.b })`) does too, unless it's wrapped in `useShallow`. Select primitives, or use
`useShallow` for small object picks. Keep derived getters as selectors or pure functions, not as store methods
that run inside other selectors.

## state/reset-after-commit

After the terminal action succeeds (submit, add to cart, place order), reset the builder state, including
the current step, so the next visit starts clean. Reset only on success, so a failed request keeps the user's
work.

## state/hydration-gate: don't render persisted values before hydration

Persisted state exists only in the browser. Rendering it during SSR, or on the first client paint before
rehydration, either mismatches or flashes defaults (an empty cart badge, then the real count). Gate it:

```ts
const hydrated = useSyncExternalStore(
  (cb) => useBookingStore.persist.onFinishHydration(cb),
  () => useBookingStore.persist.hasHydrated(),
  () => false,
);
```

A persisted store created without `skipHydration` reads synchronous storage (localStorage) as soon as its
module loads in the browser, before React hydrates. Any server-rendered component that reads it then renders
different markup on the client than the server sent: a hydration mismatch, not just a flash. Either set
`skipHydration: true` and call `persist.rehydrate()` once in a client provider effect, or gate every read.

Reuse the project's existing hydration hook if it has one. Two hooks for the same job is a hygiene finding.
`store.getState()` called during render is both an ungated read and a non-reactive one.

## Pitfalls to check every time

- Whole-store selection inside a frequently re-rendered leaf.
- Mutating a draft outside `set`.
- Fetched data duplicated into the store.
- Persisted state read during SSR.
- A shape change shipped without a `version` bump.
- A count or flag added to state but left out of `partialize` and `reset`/`clear`.
