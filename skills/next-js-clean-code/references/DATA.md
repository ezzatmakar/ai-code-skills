# Data rules

Server data flows through a query layer with explicit keys, freshness, and guards. Client components never
talk to private backends directly. Judge every rule here against the project's own data path first: some
apps fetch in Server Components and pass props down, others go through route handlers or Server Actions,
and others call a public API with a shared client.

Rules marked *configurator-only* apply only to multi-step builders, wizards, and configurators.

## data/query-per-resource: one hook per resource, with a fitting staleTime

Wrap each resource in a `queryOptions` factory or a small hook, and colocate it in the feature's `api/`
folder. Choose `staleTime` from how often the data really changes:

- reference data such as option lists and city lists: 30 minutes or more;
- prices and availability: about a minute, or keyed per input;
- user-specific data: short, or invalidated on mutation.

Name the duration constants once (`ONE_MINUTE`, `THIRTY_MINUTES`). Re-declaring them in every api file is
hygiene debt.

## data/key-factory: keys come from a factory

```ts
export const bookingKeys = {
  all: ["booking"] as const,
  options: (locale: string) => [...bookingKeys.all, "options", locale] as const,
  quote: (payload: BookingPayload) => [...bookingKeys.all, "quote", payload] as const,
};
```

No inline `queryKey: ["booking", id]` arrays. They drift from the factory and break invalidation. The key must
contain everything the `queryFn` reads. If the function sends `locale`, the key needs `locale`.

## data/client-path: client code follows the project's data path

Check the project rules first, then confirm:

- Client components and hooks call the sanctioned client (route handlers, Server Actions, or a shared
  `http` wrapper that sets base URL, locale headers, auth, and error mapping), not ad-hoc `fetch` with
  repeated `if (!res.ok) throw`.
- Modules that hold server credentials, internal hosts, or server-only SDKs are not imported, statically or
  through `import()`, from any file a Client Component can reach. A `queryFn` that imports a server service
  module ships that module to the browser. Mark such modules with `import "server-only"` so the build fails
  instead.
- Repeated boilerplate across api files points to a missing shared helper. Report it once, with every
  location.

## data/enabled-guard: don't fire until inputs exist

Use `enabled: canQuote(selection)` or `queryFn: ready ? fn : skipToken` when the request needs inputs the
user hasn't given yet. An unguarded query sends half-empty requests and shows errors the user didn't cause.

## data/debounce-and-placeholder: smooth rapid input

When a key changes on every click or keystroke (toggling extras, typing a quantity), debounce the value that
feeds the key (about 300 ms) so five quick changes send one request. Use `placeholderData: keepPreviousData`
so the old value stays visible while the new one loads, rather than flashing to empty or zero. Show the
in-flight state subtly with `isFetching`, and show errors inline with a retry.

If the project has no debounce hook, the fix is to add one small shared hook, not a dependency.

## data/locale-in-key: include the locale when the server localizes

- If the server returns text in one language selected by a `lang` parameter, the locale belongs in the key.
- If every record carries all languages (`name: { en, ar }`), leave the locale out of the key and pick
  `name[locale]` at render time. One cache entry then serves both languages.

Report a mismatch only when the key and the request disagree.

## data/full-object: the hook returns the whole response (configurator-only)

An options hook returns the full options object. Each step filters what it needs (sizes for the chosen shape,
slots for the chosen day). Then every step reads one cached object, and relation rules stay next to the UI that
shows them.

## data/error-path: failures reach the UI as failures

A failed request must arrive at the query as a thrown error, so `isError` and the retry UI can show:

- A route handler that proxies a backend passes the upstream failure on as a non-2xx status. Returning
  `NextResponse.json(await res.json())` with the default 200 turns a backend error body into "success", and
  the component then maps over an error object.
- The shared client throws on non-2xx instead of returning the body.
- The response is checked at the boundary (zod or a type guard) when the backend can return another shape.
- The container renders the error state with a retry, and keeps the controls the user needs to change the
  input that failed (a category tab, a filter).

Report a broken error path as High when it crashes or hides the failure in production code.

## data/server-totals: the server's number wins

Totals, discounts, fees, and line prices come from the backend: a calculate endpoint, or the quote query.
Client code can format them, but it doesn't compute them. `unit_price * quantity` in a cart row can disagree
with what checkout charges, because of promotions, rounding, or a price change since the item was added.
Persisting display prices and rebuilding totals from them is the same problem one step later.

## Pitfalls to check every time

- A `queryFn` with side effects: it writes to a store, navigates, or toasts.
- `gcTime: 0` used to work around a stale copy that shouldn't exist.
- `staleTime: 0` on data that is read during a blocking decision, so the UI blocks while it refetches.
- Error strings thrown from mutation callbacks and shown to users untranslated.
- Leftover `console.log` in a `queryFn`.
