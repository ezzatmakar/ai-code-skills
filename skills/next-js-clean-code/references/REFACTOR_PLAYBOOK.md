# Refactor playbook

Use this for the *Feature Conformance* and *Refactor Roadmap* sections. The roadmap's job is to get a feature
from today's shape to the target layout in small steps. After each step the app still works and the step
ships as its own reviewable PR. A big-bang rewrite is not a roadmap.

## The order and why

0. **Safety net, when the feature has no tests.** Before moving anything, pin today's behaviour: a few
   characterization tests and a markup snapshot per step, plus a manual checklist for the page. A refactor
   PR that changes a snapshot is wrong; a fix PR changes it on purpose and says so.
1. **Confirm contracts.** Record real responses for every endpoint the feature uses, as fixtures or a
   Postman collection. Note the HTTP method and which fields each call requires. Everything later depends on
   the real shape, not the one you remember.
2. **Types.** Write the feature's types from those responses: selection, options, payloads, line items.
3. **API and keys.** Add the fetchers and the key factory, going through the project's data path.
4. **Store.** Add the store with `persist(immer(...))`, `partialize`, `version`, and the project's storage
   key. Unit-test every action.
5. **Hooks.** Add the options hook (long `staleTime`) and the quote hook (payload key, `enabled` guard,
   debounce, `keepPreviousData`).
6. **Config and shared primitive.** Add the step config with pure `isValid` functions, and the one shared
   choice card.
7. **Container and stepper.** Move the current step into the store, render one step through a lookup map,
   and gate Back, Next, and stepper jumps on validity.
8. **Migrate leaves one at a time.** In each step, replace local state with store selectors and one action,
   and delete the props that carried selected values. One leaf per PR keeps reviews small.
9. **Preview and total.** Call the quote hook once in the outermost component. The preview reads the store
   and the quote and nothing else.
10. **Commit action.** Add the typed cross-feature method (for example `addConfiguredItem`), the hook that
    builds the payload and resets the builder, and the last-step button.
11. **Cleanup.** Remove old local state, old fetch calls, unused props, mock imports, and dead exports.
    Export only the container (and the types other features need) from `index.ts`.

Keep each PR small enough to review in one sitting, about five files. When a step needs more (providers,
config, a route handler and a store at once), split it. For every PR, list the PRs it depends on, and name
files by the path they will have at that point: a file moved in PR 5 is cited at its new path from PR 6 on,
without a stale line number. A file the plan doesn't create and the project doesn't have is an open question,
not a step.

Skip steps that are already done, and say so in the conformance table. When a later step depends on an
unanswered product question (which steps are optional, which price tier applies), list it under the step as
an open question rather than guessing.

## Worked example: a booking wizard

Today the wizard keeps its picks in a `useReducer` inside a 300-line component. It imports option lists from
a mock file, re-derives a price on the client, and its "Book" button only increments a counter. Conformance:

| Part | Status | Evidence |
|---|---|---|
| api/ + keys | Missing | options imported from `mocks/booking.ts` in 4 client files |
| store/ | Missing | `useReducer` in `BookingWizard.tsx:34`, not persisted |
| hooks/ | Missing | no query hooks; price computed in `Summary.tsx:52` |
| config/steps | Partial | step list exists, no `isValid`; Next always enabled |
| shared primitive | Partial | `Option.tsx` shared, but two steps render their own cards |
| commit action | Missing | `book()` increments a count and stores nothing |
| index.ts | Missing | page deep-imports `features/booking/BookingWizard` |

The roadmap then lists steps 1–11 from above, each with its files, its acceptance check, and the tests that
must change with it.

## Acceptance criteria pattern

Write criteria a reviewer can check without reading code:

- Refreshing the page keeps every selection and the current step.
- The total updates within about 300 ms of the last change and never flashes to zero.
- Each step lists only choices that are valid for earlier picks, and unavailable ones show a note.
- Next is disabled until the current step is valid, and the stepper can't skip an incomplete step.
- The network tab shows one options request per session and one quote request per new combination.
- Committing creates a new line every time, the builder resets, and the line survives a reload.
- The serialized store selection equals the agreed request payload byte for byte.
