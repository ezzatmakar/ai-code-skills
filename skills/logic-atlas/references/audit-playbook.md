# Audit playbook

This playbook covers step 5 of the procedure: auditing the logic you traced. It has one section per audit
class, and each heading is the finding `category` slug used in `logic-map.json`. Every section has the
same parts:

- **What it is**: the defect in one paragraph.
- **Why it matters**: the impact, with an example.
- **How to find it**: search patterns and files to read for Next.js and Node, Laravel, WordPress and
  Flutter. The patterns are ripgrep regular expressions (`rg`, or the Grep tool). Two details:
  - In the tables, `\|` is the Markdown escape for a pipe. When you copy a pattern, type `|`.
  - A pattern that matches across lines, such as an empty block `\{\s*\}` or a loop body `[^}]*`, needs
    multiline mode: `rg -U`, or `multiline: true` in the Grep tool. Without it, a `catch` whose closing
    brace is on the next line does not match.
- **How to confirm it**: what must be true before you write the finding, so it is not a false positive.
- **Evidence to cite**: the lines that prove it.
- **Fix template**: the shape of a fix a developer can act on.
- **How to show it in a flow**: which step, which packet and which label.

A search hit is a **lead, not a finding**, and so is every `surface.json` item. Open the file, read the
code around the hit, trace the path that reaches it, and only then write the finding. The severity rubric
is in [SKILL.md](../SKILL.md#severity-rubric), and the finding fields are in
[logic-map-schema.md](logic-map-schema.md#7-findings).

Audit the **hot paths first**: the flows you traced in step 4 (sign-in, checkout, payment webhooks, the
main write path of each feature). A defect on a path no user reaches is worth less than one on the
checkout.

Contents:

- [`missing-server-validation`](#missing-server-validation)
- [`rule-drift`](#rule-drift)
- [`dead-path`](#dead-path)
- [`race-idempotency`](#race-idempotency)
- [`missing-transaction`](#missing-transaction)
- [`n-plus-one`](#n-plus-one)
- [`authorization-gap`](#authorization-gap)
- [`silent-failure`](#silent-failure)
- [`hard-coded-config`](#hard-coded-config)
- [`missing-transition`](#missing-transition)
- [`timezone-currency`](#timezone-currency)
- [`other`](#other)
- [Writing a finding](#writing-a-finding)
- [Worked example 1 (high): the client-sent total](#worked-example-1-high-the-client-sent-total)
- [Worked example 2 (med): the swallowed email failure](#worked-example-2-med-the-swallowed-email-failure)

---

## `missing-server-validation`

**What it is.** The server accepts a value that it should compute or check itself. Either the check exists
only in the client (a form, a mobile validator), or the server checks the type but not the business
meaning: a total that is "numeric" but not recomputed, a quantity that is "an integer" but may be
negative, a coupon that is "a string" but never looked up.

**Why it matters.** Every client is under the attacker's control. A request sent with `curl` skips every
client check. Example: the checkout posts `total: 0.01` and the server stores and charges it, so the
shopper pays one cent for the whole cart.

**How to find it.** List every write route from `surface.json` (`api`, `route`, `server-action`,
`wp-rest`, `wp-ajax` items with a write method), then look for request fields that **look derived**:
`total`, `subtotal`, `price`, `amount`, `discount`, `fee`, `tax`, `role`, `status`, `user_id`,
`owner_id`, `is_admin`.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `req\.body\.(total\|price\|amount\|discount\|role\|status)`, `(await req\.json\(\))`, `formData\.get\(`, `z\.object\(` | Route handlers and server actions. Check that a schema is **parsed on the server** (`schema.parse(body)`), and that derived values are recomputed, not read from the body. |
| Laravel | `'total' =>`, `'price' =>`, `'amount' =>`, `\$request->(input\|get\|all)\(`, `->validate\(\[`, `\$fillable` | Form Requests' `rules()`, controller `validate()` calls, and `$fillable` / `$guarded` on models that are mass-assigned from `$request->all()`. |
| WordPress | `\$_(POST\|GET\|REQUEST)\[`, `get_param\(`, `get_json_params\(`, `sanitize_text_field` | REST callbacks and AJAX handlers. A `sanitize_*` call cleans a string; it does not validate a business rule. |
| Flutter | `validator:`, `TextFormField`, `FormState`, `toJson\(` | Form validators and request bodies. Every validator is a client-only rule: find the matching server rule. |

**How to confirm it.**

1. Find the field in the request.
2. Follow it to the place it is stored, charged or acted on.
3. Check that no server code recomputes it or rejects a bad value on the way.

A value that is recomputed later in a service, an observer or a database trigger is **not** a finding.

**Evidence to cite.** The line where the value is stored or used (first), the validation rule that is too
weak, and the client line that computes the value.

**Fix template.** "Ignore `<field>` from the request. Compute it on the server from `<source of truth>`
(`<file:line>`), and reject the request with 422 when `<condition>`."

**How to show it in a flow.** Put a `FINDING` step on the hop where the value crosses into the server.
Add a `failed` packet on that link, labeled with the forged value (`total: 0.01`), and a `✕` label on the
receiving service (`trusts client total`).

## `rule-drift`

**What it is.** One business rule is implemented in more than one place, and the copies disagree: the web
caps a quantity at 10 and the API at 99; the app hides a "Cancel" button after shipping but the API
allows cancellation; the admin panel can set a status the API forbids.

**Why it matters.** Users see one rule and the system enforces another. Example: the mobile app computes
delivery fees with last year's table, so a shopper is quoted 15 and charged 20.

**How to find it.** For each rule you recorded in a step's `rules`, search every repo for the same
constant, field or condition.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `max\(\|min\(`, `MAX_\w+`, `FEE\|RATE\|LIMIT`, `status === '`, `z\.number\(\)\.(max\|min)` | Client validation schemas next to server schemas; shared packages that only one side imports. |
| Laravel | `'max:\d+'`, `'min:\d+'`, `config\('[a-z_.]+'\)`, `->status ===`, `in:` | Form Requests next to Filament form fields (`->maxValue(`, `->rules(`) and action visibility (`->visible(fn`). |
| WordPress | `apply_filters\(`, `get_option\(`, `woocommerce_.*_(fee\|price\|limit)` | The theme and the plugin often implement the same rule twice; a filter can change a value in one place only. |
| Flutter | `const \w+ = \d`, `maxLength:`, `if \(.*status ==` | Constants and enums that mirror the API. Compare each value with the server's. |

**How to confirm it.** Show the two (or more) copies and an input on which they give different answers. A
rule that is stricter on the client but enforced on the server is not drift; it is a UX choice. It
becomes drift when the server is the looser side, or when the two copies give different values.

**Evidence to cite.** Every copy of the rule, one evidence string per repo, with repo prefixes.

**Fix template.** "Make `<repo>:<file:line>` the single source of `<rule>`. Expose it through
`<endpoint or shared package>` and remove the copies at `<file:line>`, `<file:line>`."

**How to show it in a flow.** Show both layers in the flow. On the step where the second layer applies its
copy, add a `FINDING` step with a `failed` packet on the link into the layer that disagrees, and a `✕`
label on that layer (`max 99 here, 10 on web`). Record both values in the step's `rules`, each with its
evidence.

## `dead-path`

**What it is.** Code that no route, job, hook or caller can reach, or a branch whose condition can never
be true: a handler that no route registers, a `case 'refunded':` when nothing sets `refunded`, a
feature flag that is always off, a status check that compares with a misspelled value.

**Why it matters.** Dead paths mislead readers and auditors, and they rot. A dead path that *looks* live
is worse: a developer fixes a bug there and the real path stays broken. Example: a "retry payment"
handler exists, but no route points at it, so failed orders can never be retried.

**How to find it.** Compare `surface.json` with the code:

- controller methods (`controller` items) that no `route` or `api` item names in `detail`;
- `job` and `listener` items that nothing dispatches or registers;
- state values that `stateCandidates[].observed` shows are set, but that no code reads;
- branches on values that are never set (`neverSet`).

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `export (async )?function \w+` in `lib/` and `server/`, then search for each name; `if \(false\|process\.env\.\w+ === 'true'\)` | Exports with no importer; flags in `.env.example` (names only). |
| Laravel | `::dispatch\(`, `dispatch\(new`, `event\(new`, `Route::` | Jobs and listeners with no dispatch site; controller methods missing from the route list. |
| WordPress | `add_action\('`, then `do_action\('<hook>'` for each custom hook name found | Custom hooks that are listened to but never fired, and the reverse. |
| Flutter | `GoRoute\(`, `Navigator\.push`, `context\.(go\|push)\(` | Screens with no route and routes that nothing navigates to. |

**How to confirm it.** Search for **every** way the code can be reached: the route list, dynamic dispatch
(`$this->{$method}`, `call_user_func`, string-built hook names), config-driven registration, and tests.
If the framework can call it by convention (a Laravel `booted()` method, a WordPress template file), it
is not dead.

**Evidence to cite.** The dead code's definition, and the place where it should have been wired in.

**Fix template.** "Delete `<symbol>` (`<file:line>`), or wire it in at `<file:line>` if the behavior is
wanted: `<what to add>`."

**How to show it in a flow.** Use an `EDGE` flow or a step on the path that *should* reach it. Keep the
entity that owns the dead code evidenced as usual, because its code exists. Draw the missing wiring as a
link with `"inferred": true` (which is dashed and needs no evidence), put a `FINDING` step with a
`failed` packet on that link, and add a label with `"icon": "✕"` on the entity (`unreachable`).

## `race-idempotency`

**What it is.** The same operation can run twice, or two operations can interleave, and the code does not
guard against it. The common cases are:

- webhooks that are delivered at least once and are processed every time;
- double-clicked submit buttons;
- retried jobs that charge or email again;
- read-then-write sequences (check the stock, then decrement it) without a lock.

**Why it matters.** Payments, emails and stock are not idempotent by default. Example: Stripe retries a
webhook it did not see acknowledged; the handler marks the order paid again and queues a second
confirmation email. Or a late `payment_failed` arrives after `succeeded` and flips a paid order to failed.

**How to find it.** Start from every `webhook-in` item, every `job` and `cron` item, and every write route
that moves money or stock.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `stripe\.webhooks\.constructEvent`, `event\.id`, `idempotencyKey`, `upsert\(`, `\$transaction\(` | Webhook handlers: is the event id stored under a unique constraint? Is the state change conditional (`where status = 'pending'`)? |
| Laravel | `Webhook::constructEvent`, `ShouldBeUnique`, `WithoutOverlapping`, `lockForUpdate`, `firstOrCreate`, `->update\(\['status'` | Webhook controllers, jobs (`$tries`, `ShouldBeUnique`), scheduler entries (`withoutOverlapping()`, `onOneServer()`). |
| WordPress | `wp_ajax_`, `register_rest_route`, `update_post_meta`, `wc_reduce_stock_levels`, `payment_complete\(` | Payment gateway callbacks (IPN), AJAX handlers that create orders, cron events that can overlap. |
| Flutter | `onPressed:`, `isLoading`, `debounce`, `Idempotency-Key` | Submit buttons that stay enabled during the request, and retry interceptors in Dio. |

**How to confirm it.** Describe the interleaving in two lines: "Delivery 1 runs lines A–B; delivery 2 runs
A–B again; the result is C." Check that nothing upstream already prevents it: a unique index, a
conditional update, a queue's unique-job lock, or a provider that guarantees exactly-once delivery (rare).

**Evidence to cite.** The unguarded write (first), the side effect it repeats (the dispatch or the
charge), and the entry point (the webhook route or the signature check).

**Fix template.** "Record `<event id or idempotency key>` under a unique index before acting, and return
200 early for duplicates. Make the state change conditional: update `<field>` to `<new>` only when it is
`<expected old value>`."

**How to show it in a flow.** Add a step after the happy path's write: an `event` packet labeled with the
retry (`retry: same event id`), then a `failed` packet on the write link (`status = paid, again`). Raise
the HUD counters that double (`writes: 2`, `emails: 2`), and add a `✕` label on the handler
(`no event-id check`).

## `missing-transaction`

**What it is.** Several writes that must succeed or fail together run without a database transaction, or
with external calls in the middle of the transaction: an order insert followed by stock decrements, a
transfer that debits then credits, an invoice and its lines.

**Why it matters.** A crash, a timeout or an exception halfway through leaves the data inconsistent.
Example: the order row is written, the second stock decrement fails, and the shop now has a pending order
with half of its stock taken. Without row locks, two shoppers can also oversell the last item.

**How to find it.** Look at every step whose packets include two or more `write` packets.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `prisma\.\w+\.(create\|update\|delete)` near each other, `\$transaction`, `queryRunner\.startTransaction`, `db\.transaction\(` | Services that write several tables. Calls to Stripe or email **inside** a transaction callback. |
| Laravel | `::create\(`, `->decrement\(`, `->increment\(`, `->save\(\)`, `DB::transaction`, `DB::beginTransaction`, `lockForUpdate` | Controllers and actions with more than one write; `decrement` in a loop. |
| WordPress | `wp_insert_post`, `update_post_meta`, `\$wpdb->(insert\|update\|query)`, `START TRANSACTION` | Handlers that create a post and then its meta, or write custom tables. |
| Flutter | `batch\(`, `runTransaction`, `\.put\(` | Local stores (Firestore, Drift, Hive) written in several steps. |

**How to confirm it.** Show that the writes are in one logical operation, that a failure between them is
possible (an exception, a validation, a network call, a process kill), and that nothing compensates
afterwards (a reconciliation job, a saga). Check the caller too: the transaction may be opened one level
up.

**Evidence to cite.** The first write, the later writes, and the external call between them, if any.

**Fix template.** "Wrap `<writes>` (`<file:line>`–`<line>`) in `<DB::transaction / prisma.$transaction>`.
Lock `<rows>` with `<lockForUpdate / SELECT … FOR UPDATE>` before checking them, and move `<external
call>` after the commit."

**How to show it in a flow.** On a `FINDING` step, send a `write` packet for the first write and a `failed`
packet for the write that can fail, both on the store link. Add a `✕` label on the store
(`no DB transaction`).

## `n-plus-one`

**What it is.** A list is loaded with one query, then each item triggers one more query: a lazy relation
in a loop, a resolver per field, an API call per row.

**Why it matters.** Latency and database load grow with the data. Example: the home page runs 1 + N
queries for N products, so it is fast in development and slow in production.

**How to find it.** Look at `lookup` steps on hot paths, list endpoints, GraphQL field resolvers and
admin tables.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `for (const \w+ of .*)\s*\{[^}]*await`, `\.map\(async`, `findUnique\(` inside loops, `include:`, `DataLoader` | List handlers and resolvers; `Promise.all(items.map(...))` that queries per item. |
| Laravel | `foreach \(\$\w+ as \$\w+\)` followed by `->\w+->`, `::with\(`, `->load\(`, `preventLazyLoading` | Controllers, API resources (`JsonResource` accessing relations), Blade loops, Filament table columns using `relation.field` without eager loading. |
| WordPress | `get_post_meta\(` and `get_the_terms\(` inside `while \( have_posts` loops, `new WP_Query` inside loops | Templates and REST callbacks. `update_meta_cache` and `update_post_term_cache` are the fix side. |
| Flutter | `for \(.*\) \{[^}]*await .*get\(`, `Future\.wait\(` | Repositories that fetch details per list item. |

**How to confirm it.** Count the queries for N items by reading the loop, and check that nothing eager
loads the relation earlier (a global scope, a `$with` property on the model, an `include` in the base
query). A loop over a fixed, tiny set (three settings) is not worth a finding.

**Evidence to cite.** The line inside the loop that queries (first), and the query that loaded the list.

**Fix template.** "Eager-load `<relation>`: `<Model::with('relation')…>` at `<file:line>`, or batch the
lookups with `<whereIn / DataLoader>`."

**How to show it in a flow.** After the `lookup` step that loads the list, add a `FINDING` step with a
`failed` packet on the same store link (`SELECT categories × N`), and set the HUD to a formula
(`queries: "1 + N"`). Add a `✕` label on the store (`N+1: one query per product`).

## `authorization-gap`

**What it is.** A route, action or query lets a user act on data that is not theirs, or perform an action
their role should not allow:

- a missing ownership check (`/orders/{id}` returns any order);
- a missing role check (any signed-in user can refund);
- an unauthenticated route that should be authenticated;
- a middleware matcher that misses a path.

**Why it matters.** It is the most common way real data leaks. Example: `GET /orders/42` returns another
customer's address because the controller loads the order by id without checking `user_id`.

**How to find it.** From `surface.json`, list every route with its middleware (`detail` on Laravel
routes), every `wp-rest` item whose `detail` says `no permission_callback` or `public (__return_true)`,
every `wp-ajax` item marked `logged-out (nopriv)`, and the Next.js `middleware` matcher. Then read every
route that takes an id.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `matcher:`, `getServerSession\|auth\(\)`, `params\.id`, `where: \{ id`, `@UseGuards` | Middleware matchers against the route list; every handler that loads by id without the user in the `where`. |
| Laravel | `middleware\('auth`, `->can\(`, `authorize\(`, `Gate::`, `abort_unless\(`, `::find(OrFail)?\(\$` | Routes outside the `auth` group; Form Requests whose `authorize()` returns `true`; policies that are defined but never called. |
| WordPress | `permission_callback`, `__return_true`, `wp_ajax_nopriv_`, `current_user_can\(`, `check_ajax_referer\(` | Every REST and AJAX handler: capability **and** nonce, and ownership of the post it edits. |
| Flutter | `if \(user\.role`, `isAdmin`, hidden buttons | Client-side role checks. Each one must have a server-side twin; hiding a button is not authorization. |

**How to confirm it.** Name the attacker (a guest, any signed-in user, a user of another tenant) and the
request they send, and trace it to the data it returns or changes without a check. Look for checks in
global middleware, route model binding scopes, query scopes and policies before you write the finding.

**Evidence to cite.** The unprotected route or handler (first), the query that loads by id, and the
middleware list or matcher that misses it.

**Fix template.** "Require `<auth middleware / capability>` on `<route>`, and scope the query to the
current user: `<Order::whereBelongsTo($user)->findOrFail($id)>` at `<file:line>`. Add a test where
user B requests user A's `<resource>` and gets 403 or 404."

**How to show it in a flow.** Add an `EDGE` flow with a second actor (`Other customer`). On its `FINDING`
step, send a `request` packet with the forged id, then a `failed` packet on the response link
(`order 42 · not yours`). Label the service `✕ no ownership check`.

## `silent-failure`

**What it is.** An error is caught and dropped, or turned into a success: an empty `catch`, a `catch`
that only logs at debug level and returns 200, a promise without `await` or `.catch`, a job that catches
everything so the queue never retries, an `error:` branch in the UI that renders nothing.

**Why it matters.** The system reports success while the work was not done, and nobody is told. Example:
the confirmation email job swallows a mail driver error; the job "succeeds", there is no retry and no log
line, and the customer never gets the email.

**How to find it.**

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `catch \(\w*\) \{\s*\}`, `catch \{\s*\}`, `\.catch\(\(\) => \{\}\)`, `\.catch\(\(\) => null\)`, `console\.(log\|warn)\(e`, un-awaited calls on the last line of a handler | Route handlers, server actions and background tasks. |
| Laravel | `catch \(\\?(Throwable\|Exception)[^)]*\) \{\s*\}`, `report\(`, `rescue\(`, `\$tries`, `public function failed\(` | Jobs, webhook controllers, listeners and scheduled closures. |
| WordPress | `@\$`, `is_wp_error\(` (and where it is **not** checked), `wp_remote_post\(` without a result check, `catch \(Exception` | Remote calls and cron callbacks. |
| Flutter | `catch \(e\) \{\s*\}`, `catchError\(`, `onError:`, `error: \(.*\) => const SizedBox`, `AsyncValue` | Repositories, Blocs and providers; UI branches that render nothing on error. |

**How to confirm it.** Show what happens to the error: it is not rethrown, not reported to the error
tracker, not logged at a level that is kept, and not shown to the user. A catch that maps the error to a
handled response (a 422 with a message) is not a silent failure.

**Evidence to cite.** The `catch` (or the missing check) first, then the call whose failure it hides.

**Fix template.** "Remove the empty catch at `<file:line>` so `<queue / caller>` sees the failure, or
report it (`<report($e) / Sentry.captureException>`) and rethrow. For jobs, set `$tries` and `backoff`
and handle the final failure in `failed()`."

**How to show it in a flow.** On the step where the failing call happens, send the normal packet (the
call looks successful) and add a `✕` label on the entity that swallows the error (`errors swallowed`).
List the finding on that step. If you want a dedicated `FINDING` step, use a `failed` packet on the link
whose failure is hidden.

## `hard-coded-config`

**What it is.** A value that differs between environments, or that the business changes, is written into
the code: an API URL, a secret, a fee, a tax rate, a currency, a feature limit, an admin email.

**Why it matters.** Changing it needs a deploy. A hard-coded secret is a leak waiting to happen, and a
hard-coded URL breaks staging or points staging at production. Example: the delivery fee `15` appears in
the web, the API and the app; the business changes it to 20 and only the API is updated (this also
creates `rule-drift`).

**How to find it.**

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `https?://[\w.-]+\.(com\|io\|net\|app\|dev)` (skip `localhost` hits by reading), `sk_(live\|test)_`, `apiKey:\s*['"]`, `const (FEE\|TAX\|RATE)\w* = \d` | API clients and constants files. |
| Laravel | `env\(` outside `config/`, `'https?://`, `=> \d+(\.\d+)?,\s*//.*(fee\|tax\|rate)`, `Mail::to\('` | Controllers and services. `env()` outside `config/` returns null once the config is cached. |
| WordPress | `define\('`, `'https?://`, `update_option\(` with literal values, `api_key` | `functions.php`, the plugin's main file and gateway classes. |
| Flutter | `const String (baseUrl\|apiKey)`, `'https?://`, `--dart-define` | Constants files and the Dio setup. |

**How to confirm it.** Check that the value really varies by environment or by business decision, and that
no config layer overrides it. A protocol constant (an HTTP status code, the Stripe API version) is not a
finding.

**Evidence to cite.** Each line that hard-codes the value. **Never reproduce a secret.** Cite the line and
describe it ("a live Stripe secret key is committed"), and never paste the value.

**Fix template.** "Move `<value>` to `<config/services.php + .env / process.env / --dart-define>` as
`<KEY_NAME>`, read it at `<file:line>`, and rotate it if it was a secret."

**How to show it in a flow.** On the step that uses the value, add a `✕` label on the entity that holds it
(`fee 15 hard-coded`), and list the finding. Use a `FINDING` step with a `failed` packet only when the
value causes a visible failure in the flow, for example staging calling the production API.

## `missing-transition`

**What it is.** A state machine has a state that nothing can enter or leave, or a transition the business
needs that no code performs: an order that can be `shipped` but never `delivered`, a `refunded` status
that exists in the enum but that no code sets, a `pending` order that stays pending forever when the
shopper abandons payment.

**Why it matters.** Records get stuck, reports lie, and support staff fix data by hand. Example: unpaid
orders stay `pending` and keep their reserved stock for ever, because no job expires them.

**How to find it.** Start from `surface.json` → `data.stateCandidates`:

- `neverSet` lists declared values that no code assigns;
- `observed` lists values that are assigned;
- `sites` gives each assignment's `file:line`.

Then build the `stateMachines` entry and look for states with no way out.

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `status: '\w+'`, `\.status = `, `enum \w*Status`, `type \w*Status =` | Every assignment; scheduled tasks that should move stale records. |
| Laravel | `'status' => `, `->status = `, `enum \w*Status`, `Schedule::`, `->where\('status'` | Enum classes, casts, scheduled closures in `routes/console.php`, Filament actions that set a status. |
| WordPress | `post_status`, `register_post_status`, `update_status\(`, `wc-\w+` | WooCommerce status hooks and custom statuses. |
| Flutter | `enum \w*Status`, `switch \(.*status\)`, `default:` | States the app shows but cannot reach, or that the API sends but the app does not handle. |

**How to confirm it.** For a never-set state, search for **every** way it could be set: raw SQL, a
Filament `Select` bound to the column, an admin import, an external system writing to the database. For a
missing exit (a stuck state), check the scheduler and the queue for a sweeper. If the transition is done
outside the code (by hand, by a partner), record it as `inferred: true` in the state machine instead.

**Evidence to cite.** The declaration of the states (the migration or enum line) first, then the
assignments that exist, to show what is missing.

**Fix template.** "Add the `<from> → <to>` transition in `<place>`: `<a scheduled job that expires
pending orders after N minutes and releases their stock>`. Or remove `<state>` from `<file:line>` if it
is not needed."

**How to show it in a flow.** In an `EDGE` flow that follows a record into the stuck state, add a
`FINDING` step with a `failed` packet on the link that should carry the transition, and set the HUD's
status metric to the stuck value. The state machine itself appears in the **Data & state machines** view.

## `timezone-currency`

**What it is.** Dates or amounts are computed in the wrong zone, unit or precision:

- `now()` in the server's zone compared with a date stored in UTC;
- a "today" boundary computed in UTC for a shop in Cairo;
- prices in floating point;
- amounts sent to a payment provider in the wrong minor unit (cents versus whole units, three-decimal
  currencies);
- a currency that is assumed instead of read.

**Why it matters.** Money and deadlines are wrong by small amounts that add up, or wrong by a whole day.
Example: a "valid until midnight" coupon expires two hours early for every shopper in UTC+2; or a 10.10
total becomes 1009 cents because of `floor(10.10 * 100)`.

**How to find it.**

| Stack | Search | Read |
|---|---|---|
| Next.js / Node | `new Date\(`, `Date\.now\(`, `toFixed\(`, `parseFloat\(`, `\* 100`, `currency:\s*'`, `Intl\.NumberFormat` | Totals, discounts, coupon expiry, and payment amount conversion. |
| Laravel | `now\(\)`, `Carbon::(today\|parse)`, `'timezone' =>`, `\* 100`, `round\(`, `'currency' =>`, `decimal\(` vs `float\(` in migrations | `config/app.php` timezone, money columns' types, the amount sent to the payment provider. |
| WordPress | `current_time\(`, `date\(`, `time\(\)`, `wc_get_price_decimals`, `get_woocommerce_currency` | Scheduled actions and coupon or sale date checks. |
| Flutter | `DateTime\.now\(\)`, `toLocal\(\)`, `toUtc\(\)`, `double price`, `NumberFormat` | Dates and prices shown or sent by the app. |

**How to confirm it.** Give a concrete input and the wrong output: "an order at 23:30 Cairo time on 31 May
is counted in June's report", or "an amount of 10.10 is sent as 1009". If the code converts correctly
before use, there is no finding.

**Evidence to cite.** The computation (first), the storage type, and the place the result is used.

**Fix template.** "Store `<amounts>` as integer minor units (or `decimal(12,2)`), and convert with
`<the provider's helper / round, not floor>`. Compute `<boundary>` in `<the shop's timezone>` and store
UTC."

**How to show it in a flow.** On the step that computes or sends the value, add a `failed` packet on the
link that carries it, labeled with the wrong value (`amount: 1009`), and a `✕` label on the computing
entity.

## `other`

Use `other` only for a defect that fits none of the classes above, such as a missing rate limit on a login
route or an unbounded query that loads a whole table. It follows the same rules: evidence, a confirmed
path, a concrete impact and a fix.

---

## Writing a finding

Check every finding against this list before you add it to `logic-map.json`.

- [ ] **The `id`** is the next free `F-NN`. Number findings in the order you found them; the atlas and the
      audit sort them by severity.
- [ ] **The `title`** states the defect in one line, in plain words: "The order total comes from the
      client", not "Security issue in OrderController".
- [ ] **The `category`** is the section of this playbook whose "How to confirm it" you completed.
- [ ] **The `severity`** follows the rubric in [SKILL.md](../SKILL.md#severity-rubric). When in doubt,
      choose the lower one and say why in `impact`.
- [ ] **The `evidence`** starts with the line where the defect is, then the lines that prove the path to
      it. Every string resolves under `validate-map.mjs --root`, and every one has a repo prefix in a
      multi-repo map. You have opened and read each line.
- [ ] **The `impact`** names who is hurt and how, with a concrete example ("pays 0.01 for any cart"), not a
      category ("data integrity risk").
- [ ] **The `fix`** names the change and where it goes. A developer can start on it without asking you
      anything.
- [ ] **No secret** appears anywhere in the finding.
- [ ] **The finding is attached** to the step where it happens (`steps[].findings`), on a `FINDING` step
      with a `failed` packet and a `✕` label, or on the flow step where it is visible.
- [ ] **The scanner lead it came from**, if any, is accounted for in your confirmed, adjusted and
      dismissed counts.

## Worked example 1 (high): the client-sent total

**The lead.** `surface.json` lists `POST /orders` in the `api` repo, with `detail`
`OrderController@store · middleware: auth:sanctum`, and the web repo has a route handler
`POST /api/cart`. The checkout feature's goal "How the order total is computed" means the total has to be
traced end to end.

**Reading the code.**

- `web:app/api/cart/route.ts:10` sums `line.price * line.qty` over the lines **the browser sent**.
- The handler passes that total to `placeOrder()`, which posts it to the API.
- `api:app/Http/Controllers/OrderController.php:18` validates `'total' => 'required|numeric|min:0'`.
- Line 24 stores `'total' => $data['total']`.
- Line 33 charges `(int) round($order->total * 100)`.

No code between the request and the charge recomputes the total from product prices.

**Confirming it.** Name the attacker and the request: any signed-in shopper posts `total: 0.01` with a
full cart. The validation passes (0.01 is numeric and ≥ 0), the order stores 0.01, and the
PaymentIntent is created for 1 cent. There is no observer or mutator on `Order` that recomputes the
total (checked in `app/Models/Order.php`).

**Severity.** `high`: a user can change what they pay. It is not `critical`, because it needs a valid
session and the order record shows the wrong total, so it is detectable and reversible.

**The finding**, as it appears in `examples/demo/logic-atlas/logic-map.json`:

```json
{
  "id": "F-01",
  "severity": "high",
  "title": "The order total comes from the client",
  "category": "missing-server-validation",
  "evidence": [
    "api:app/Http/Controllers/OrderController.php:24",
    "api:app/Http/Controllers/OrderController.php:18",
    "web:app/api/cart/route.ts:10"
  ],
  "impact": "Anyone with a session can post any total, for example 0.01, and Stripe charges exactly that for the whole cart.",
  "fix": "Ignore the client total. Load the products by id, sum price × qty on the server, and store and charge that amount."
}
```

**Showing it in the flows.**

- **In the happy path.** Step 3 of `checkout/happy` ("The route handler totals and forwards") lists
  `"findings": ["F-01"]`, so the finding card appears where the total crosses into the API.
- **In the audit flow.** `checkout/audit` step 1 is the `FINDING` step:
  - it shows the shopper, the web app, the Next server and the Checkout service;
  - it sends `{ "link": "l-mw-checkout", "type": "failed", "label": "total: 0.01" }`;
  - it labels the service `{ "at": "checkout-svc", "text": "trusts client total", "icon": "✕" }`;
  - it states the rule "total is only checked to be numeric and ≥ 0" with the validation line as
    evidence.
- **In the recap.** The audit flow's RECAP step lists F-01 again, so the recap table switches to
  FINDING | WHERE | FIX.

## Worked example 2 (med): the swallowed email failure

**The lead.** `surface.json` lists the job `SendOrderConfirmation` (`queued (ShouldQueue)`), and the
webhook controller dispatches it after marking an order paid. A multiline search for empty catches,
`rg -U 'catch \(\\?Throwable[^)]*\) \{\s*\}' api`, hits `app/Jobs/SendOrderConfirmation.php` lines 26–27,
because the closing brace is on the next line. The same search without `-U` finds nothing.

**Reading the code.** Lines 24–27 wrap `Mail::to(...)->send(new OrderConfirmed(...))` in
`try { … } catch (\Throwable $e) { }`. The catch body is empty: no `report()`, no log, no rethrow. The
job has no `$tries`, `backoff` or `failed()` method.

**Confirming it.** When the mail driver throws (a bad SMTP credential, a provider outage), `handle()`
returns normally, the queue marks the job done, and nothing retries it. No global exception handler sees
the error, because it never leaves the catch. The order itself is still paid and correct.

**Severity.** `med`: a customer misses an email and support has no trace of it, but no money or data is
wrong, and the order page still shows the order. It would be `high` if the swallowed call were the payment
capture or the stock release.

**The finding**, as it appears in the demo map:

```json
{
  "id": "F-03",
  "severity": "med",
  "title": "Confirmation email failures are swallowed",
  "category": "silent-failure",
  "evidence": [
    "api:app/Jobs/SendOrderConfirmation.php:26",
    "api:app/Jobs/SendOrderConfirmation.php:24-27"
  ],
  "impact": "When the mail driver fails, the job still succeeds: no retry, no log line, and the customer never gets the email.",
  "fix": "Remove the empty catch so the queue retries the job (set $tries and backoff), or log and report the exception before rethrowing it."
}
```

**Showing it in the flow.** A silent failure looks like success on the wire, so step 5 of
`stripe-webhook/happy` ("The worker sends the email") keeps its normal `push` packet on `l-jobs-mailer`.
It lists `"findings": ["F-03"]` and labels the job queue `{ "at": "jobs", "text": "errors swallowed",
"icon": "✕" }`. Because the step lists a finding, the `✕` label is drawn rust, and the finding card shows
the impact and the fix under the step's body.
