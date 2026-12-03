# Stack adapters

For each stack, this file lists what `map-routes.mjs` detects, what it cannot see, where the business
rules and state machines usually live, and what to read by hand. The mapper is regex-based and
static: everything it reports is a **lead** to open and read, never a finding.

## 0. How the mapper works

```bash
node <skill-directory>/scripts/map-routes.mjs <root> [<root> ...] [--repo id=path ...] [--out <file>] [--json]
```

- **Roots.** Each positional `<root>` is one repo of the system. Its id is the folder name as a slug
  (`Shop-API` becomes `shop-api`). `--repo id=path` names a repo explicitly; the id must be a lowercase
  slug. The same folder given twice is mapped once, under the first id it was given.
- **Output.** By default it writes `./logic-atlas/surface.json` under the **current folder**, so run it
  from the project root. `--out <file>` writes elsewhere; `--json` prints to stdout and writes nothing. It
  prints a three-line summary per repo: the stack, the item counts by kind, and the tables, state fields
  and SDKs.
- **Errors.** Each file is mapped inside its own try/catch. A file that makes an extractor throw is
  listed in `errors` as `{ repo, file, error }`, the rest of that file is skipped, and the run goes on, so
  one bad file never aborts the map. The summary adds an `errors:` line for that repo. Read a skipped file
  by hand: it may hold routes or state sites the map does not show.
- **Paths.** `repos[].path` is relative to the current folder. Every `file` in the output is relative to
  its repo root, with forward slashes, so `file:line` from `surface.json` is ready to use as
  `repo:file:line` evidence.
- **Walk.** It skips dependency, build and cache folders (`node_modules`, `vendor`, `Pods`, `.git`,
  `dist`, `build`, `.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.vercel`, `.dart_tool`, `.cache`,
  `.output`, `coverage`, `storage`), the paths `public/build`, `public/hot`, `bootstrap/cache`,
  `ios/Pods` and `android/build`, editor and agent folders (`.claude`, `.agents`, `.opencode`,
  `.cursor`, `.idea`, `.vscode`, `.cc-writes`), its own `logic-atlas/` output, lockfiles, minified and
  binary files, and files over 1 MB. It reads `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.php`,
  `.dart`, `.graphql`, `.gql` and `.prisma` files, plus `package.json`, `composer.json` and
  `pubspec.yaml`. It never executes project code and makes no network requests.

The output shape:

```json
{
  "tool": "map-routes", "version": "1.0.0",
  "repos": [{ "id": "api", "path": "api", "stack": "laravel", "frameworks": ["laravel", "php"], "name": "demo/shop-api" }],
  "items": [{ "repo": "api", "kind": "api", "name": "POST /orders", "method": "POST", "path": "/orders",
              "file": "routes/api.php", "line": 14, "detail": "OrderController@store · middleware: auth:sanctum" }],
  "data": {
    "tables": [{ "repo": "api", "name": "orders", "file": "…", "line": 11, "source": "laravel-migration", "columns": [ … ] }],
    "models": [{ "repo": "api", "name": "Order", "file": "app/Models/Order.php", "line": 8, "source": "eloquent", "table": "orders", "relations": [ … ], "casts": { … }, "fillable": [ … ] }],
    "stateCandidates": [{ "repo": "api", "table": "orders", "field": "status", "values": ["pending", "paid", "failed", "shipped"],
                          "default": "pending", "observed": ["failed", "paid", "pending", "shipped"], "neverSet": [],
                          "sites": [{ "file": "app/Http/Controllers/StripeWebhookController.php", "line": 24, "value": "paid", "code": "…" }] }]
  },
  "sdks": [{ "repo": "api", "id": "stripe", "label": "Stripe", "category": "payment", "packages": ["stripe/stripe-php"], "evidence": ["composer.json:9", "…"] }]
}
```

**Item kinds:** `page`, `route`, `api`, `server-action`, `graphql`, `controller`, `filament-resource`,
`filament-action`, `wp-hook`, `wp-rest`, `wp-cpt`, `wp-ajax`, `flutter-screen`, `flutter-route`,
`flutter-repository`, `job`, `cron`, `webhook-in`, `webhook-out`, `event`, `listener`, `middleware`,
`policy` and `sdk-call`.

**Stack detection** reads manifests and a few marker files. The ids are `nextjs`, `nuxt`, `sveltekit`,
`remix`, `nestjs`, `express`, `fastify`, `hono`, `koa`, `graphql`, `prisma`, `typeorm`, `drizzle`,
`react`, `vue`, `node`, `laravel`, `filament`, `wordpress`, `php`, `flutter` and `dart`. The first one
found in the order `nextjs`, `nuxt`, `sveltekit`, `remix`, `nestjs`, `laravel`, `wordpress`, `flutter`,
`express`, `fastify`, `hono`, `koa`, `react`, `vue`, `node`, `php`, `dart` becomes `repos[].stack`; copy
it into `system.repos[].stack`.

**Rules that hold for every stack:**

- **Webhooks in.** A `route`, `api` or `wp-rest` item whose path or handler contains `webhook`,
  `callback` or `ipn` becomes `webhook-in`. The word `callback` also catches OAuth callbacks; check each
  one.
- **Webhooks out.** Only `POST`, `PUT` and `PATCH` calls to a **literal** `http(s)://` URL are caught:
  `fetch(url, { method })` and `axios.post` in JavaScript, and `Http::…->post`, `wp_remote_post` and
  `$client->post` in PHP. A URL built from config or a variable is invisible. GET calls are never
  listed.
- **SDKs.** A catalog of 22 services is matched by package name in the manifests and by import or `use`
  statements in code: Stripe, PayPal, Paymob, Tap, Checkout.com, Twilio, Vonage, SendGrid, Mailgun,
  Postmark, Resend, AWS, Cloudinary, Google Maps, Mapbox, OpenAI, Anthropic, Firebase, OneSignal,
  Pusher, Algolia and Sentry. Each SDK lists its packages and every import site. An SDK that is not in
  the catalog is not reported; search the manifests yourself.
- **State candidates.** A column or attribute named `status`, `state`, `*_status`, `*_state`,
  `*Status` or `*State` becomes a state candidate:
  - `values` are the declared values (enum columns, PHP and TypeScript enums, Prisma and Drizzle enums,
    Eloquent enum casts).
  - `sites` are the code lines that assign a literal or enum case, and `observed` is the set of
    assigned values.
  - `neverSet` lists declared values that no site assigns, apart from the default. **It is the main lead
    for `missing-transition`.**
  - A site whose table cannot be guessed is kept under `table: null`.
  - Sites are collected from JavaScript, TypeScript and PHP only.

## 1. Next.js (App Router, Pages Router, server actions, middleware)

**What `map-routes` detects**

- **App Router pages.** `app/**/page.{tsx,ts,jsx,js,mdx}` gives a `page` item named by its URL. Route
  groups `(shop)` and slots `@modal` are dropped, intercepting markers `(..)` are stripped, and private
  `_folders` are skipped. `detail` says `server component` or `client component` (from `'use client'`).
- **Route handlers.** `app/**/route.{ts,js,tsx,jsx}` gives one `api` item per exported HTTP method
  (`export async function POST`, `export const GET =`, `export { GET }`).
- **Pages Router**, only when `next` is a dependency in that repo's `package.json`:
  - `pages/` and `src/pages/` files give `page` items; `_app`, `_document` and `_error` are skipped.
  - `pages/api/**` gives `api` items with the methods read from `req.method === 'POST'` or
    `case 'POST':`, or `ANY` when no method check is found.
- **Middleware.** A `middleware.{ts,js}` at the repo root or in `src/` gives a `middleware` item, with
  its `matcher` list in `detail`, or `every route` when there is none.
- **Server actions.** A file that starts with `'use server'` gives one `server-action` item per exported
  async function. An inline `'use server'` directive inside an async function gives one too.
- **Data.** Prisma models and enums, TypeORM entities, Drizzle tables and TypeScript enums; see section
  2.

**Blind spots**

- `next.config.*` rewrites, redirects and headers, and `basePath`.
- A `proxy.ts` file (the newer name for middleware) is not detected; read it by hand.
- Route handlers re-exported from another module other than through `export { GET }`.
- Server actions defined in one file and passed through props; only the definition is listed.
- Data fetching inside server components: `fetch()` GETs, ORM calls and `unstable_cache` / `revalidate`
  settings are not items.
- Auth libraries (NextAuth or Auth.js callbacks, Clerk middleware helpers) beyond the middleware file.

**Where the business rules live**

- Server actions and route handlers, and the `lib/`, `server/` or `services/` modules they call.
- Zod (or Valibot, Yup) schemas. Check that the schema runs **on the server**, not only in a client form.
- Prices, totals and discounts computed in a client component are a `missing-server-validation` lead
  when the server accepts them.

**Where state machines hide**

- Prisma enums and status columns.
- TypeScript union types such as `type OrderStatus = 'pending' | 'paid'`. The mapper ignores union
  members, so read the type and find who assigns each value.
- Client state stores (Zustand, Redux) that mirror a server status. They are a `rule-drift` lead when
  they move a status the server never confirms.

**Read by hand:** `middleware.ts` (and `proxy.ts`), `next.config.*`, every server action file, the auth
configuration, the API client module the pages use (`lib/api.ts`), and `.env.example` for the services
it names (key names only).

## 2. Express, Fastify, Hono, Koa and NestJS

**What `map-routes` detects**

- **Express-style routes**, only when `express`, `fastify`, `hono` or `koa` is a dependency in that
  repo's `package.json`:
  - `<receiver>.get|post|put|patch|delete|all|options|head('/path'` gives a `route` item. `all` becomes
    `ANY`, and `detail` is `receiver.method`.
  - Fastify's `.route({ method, url })` is read too.
  - Receivers that are usually HTTP clients or stores are skipped: `axios`, `http`, `https`, `fetch`,
    `client`, `api`, `request`, `instance`, `res`, `response`, `redis`, `db`, `prisma` and a few more.
- **NestJS**, in any file with `@Controller(`, whatever the manifest says. Each controller gives a
  `controller` item, and each `@Get`, `@Post` and similar decorator gives an `api` item with the
  controller prefix joined and `detail` set to `Class.method`.
- **Events.** `@OnEvent('name')` gives a `listener` item. `<something>Event|Emitter|Bus.emit|emitAsync|publish('name')`
  gives an `event` item.
- **Data.** Prisma models and enums (`*.prisma`), TypeORM `@Entity` classes with columns, relations and
  enum values, Drizzle `pgTable` / `mysqlTable` / `sqliteTable` with `pgEnum` / `mysqlEnum`, and
  TypeScript `enum` declarations.

**Blind spots**

- **Mount prefixes are not joined.** `app.use('/api/v1', router)` then `router.post('/orders')` is listed
  as `POST /orders`. Read the mount points and correct the path in your notes.
- Routes on a receiver named `api` or `client` (for example `const api = express.Router()`) are skipped.
  Search for `Router()` and read those files.
- Routes whose path is a variable or a template string.
- NestJS `setGlobalPrefix`, versioning, guards, interceptors, pipes and the module graph; NestJS
  microservice handlers (`@MessagePattern`, `@EventPattern`); BullMQ `@Processor` classes.
- Queue workers (BullMQ, Bee-Queue, SQS consumers) and schedulers (`node-cron`, `@Cron`) are not items.
- Middleware registered with `app.use(...)`, and validation middleware such as `celebrate` or
  `express-validator`.

**Where the business rules live**

- Service classes (Nest providers) and the handlers that call them.
- DTOs with `class-validator` decorators. They run only when a `ValidationPipe` is registered; check
  `main.ts` for `useGlobalPipes`.
- Prisma or TypeORM transactions: `$transaction`, `QueryRunner`, `manager.transaction`.

**Where state machines hide**

- Prisma enums, TypeORM `enum` columns, TypeScript enums and union types.
- Status updates in services (`prisma.order.update({ data: { status: 'paid' } })`), which the mapper
  lists as state sites.
- XState machines, and `switch (order.status)` blocks.

**Read by hand:** the server bootstrap (`main.ts`, `app.ts`, `server.ts`), every router mount, guards and
auth middleware, queue processors, and cron definitions.

## 3. GraphQL

**What `map-routes` detects**

- **SDL files** (`*.graphql`, `*.gql`): every field of `type Query`, `type Mutation` and
  `type Subscription`, including `extend type`. Each field gives a `graphql` item named `Query.field`,
  with `detail: "schema"`.
- **Resolver maps in JavaScript and TypeScript:** the top-level keys of `Query: { … }`,
  `Mutation: { … }` and `Subscription: { … }` (`detail: "resolver"`).
- **Decorators:** `@Query()`, `@Mutation()` and `@Subscription()` in NestJS and TypeGraphQL
  (`detail: "resolver decorator"`).

**Blind spots**

- Code-first schema builders (Pothos, Nexus, `GraphQLObjectType` objects).
- Field resolvers on non-root types, where most N+1 queries live.
- Schema directives (`@auth`, `@hasRole`), persisted queries, federation.
- WPGraphQL's `register_graphql_field`, `register_graphql_object_type` and `register_graphql_mutation`;
  see the WordPress section.

**Where the business rules live**

- In the resolvers and the services they call.
- Input validation often lives only in the SDL types (non-null, enums). Check custom scalars and
  business limits in the resolver.

**Where state machines hide:** enum types in the SDL mirror the database states. A value that exists in
one but not the other is a `rule-drift` lead.

**Read by hand:** the context factory (auth), DataLoader setup (N+1), and resolvers for every mutation.

## 4. Laravel

**What `map-routes` detects**

- **Routes** in `routes/*.php`: items from `routes/api.php` have kind `api`, all other route files
  `route`. It handles:
  - `Route::get|post|put|patch|delete|options|any|match|view|redirect|permanentRedirect`;
  - `resource` and `apiResource`, expanded into their actions, honoring `only` and `except`;
  - groups with `prefix`, `middleware`, `controller` and `name`, in both the chained and the array form.

  `detail` holds the handler (`OrderController@store`), the middleware (`middleware: auth:sanctum`) and
  the route name.
- **Classes:**

  | Folder | Items |
  |---|---|
  | `app/Http/Controllers/` | One `controller` item per public method, as `Class@method`. |
  | `app/Jobs/` | `job`, with `queued (ShouldQueue)` or `sync` in `detail`. |
  | `app/Events/` | `event`. |
  | `app/Listeners/` | `listener`, with the event it handles and whether it is queued. |
  | `app/Policies/` | `policy`, with its methods. |
  | `app/Http/Middleware/` | `middleware`. |

  `Gate::define('name', …)` gives a `policy` item, and `Event::listen(A::class, B::class)` gives a
  `listener` item.
- **Scheduler.** `Schedule::` and `$schedule->` `call`, `job`, `command` and `exec` give `cron` items,
  with the frequency chain in `detail` (`hourly()`, `dailyAt('02:00')`).
- **Outbound.** `Http::…->post|put|patch('https://…')` and Guzzle `$client->post('https://…')` give
  `webhook-out` items.
- **Data:**
  - Migrations (`Schema::create` and `Schema::table`, merged per table) with columns, types, defaults,
    `nullable` and enum values.
  - Eloquent models (classes extending `Model`, `Authenticatable`, `Pivot`, `MorphPivot` or `User`) with
    the table, relations, casts and `$fillable`.
  - PHP 8.1 enums and their cases.
  - State sites: `'status' => 'paid'` and `->status = 'paid'`, and the same with an enum case such as
    `OrderStatus::Paid`. An array inside `where([...])` is skipped, because it is a filter, not a write.

**Blind spots**

- **The `/api` prefix is not added.** Routes in `routes/api.php` are listed without it (`POST /orders`,
  not `POST /api/orders`). Check `bootstrap/app.php` (`withRouting`) or `RouteServiceProvider` for the
  real prefix.
- Route files in subfolders (`routes/admin/web.php`) and routes registered in service providers or by
  packages (Fortify, Cashier, Horizon).
- Form Requests (`app/Http/Requests`): their `rules()` and `authorize()` are not extracted. That is where
  most validation and many authorization rules live.
- Observers (`app/Observers`), model events in `booted()`, notifications, mailables, and console
  commands that are not scheduled.
- Livewire and Inertia components.
- `DB::transaction` and `lockForUpdate` are not reported; search for them during the audit.

**Where the business rules live**

- Form Requests (`rules()`, `authorize()`), controllers, Action or Service classes (`app/Actions`,
  `app/Services`), model mutators, accessors and observers, policies, and `config/*.php` for limits and
  fees.

**Where state machines hide**

- Enum casts on models (`'status' => OrderStatus::class`) and backed enums.
- `spatie/laravel-model-states` state classes, which the mapper does not read.
- Status writes in webhooks, jobs and scheduled closures (`routes/console.php`).
- Observers that react to `updated` with a status check.

**Read by hand:** `bootstrap/app.php` or `app/Http/Kernel.php` (middleware groups and the API prefix),
`app/Providers/*`, Form Requests on every write route, jobs (`$tries`, `backoff`, `failed()`), the
webhook controllers, and `config/services.php` (key names only).

## 5. Filament

**What `map-routes` detects**

- Every `app/Filament/**/Resources/*Resource.php` gives a `filament-resource` item, with its
  `model X` from `$model`.
- Every `*Action::make('name')` in `app/Filament/`, or in a file that references `Filament\`, gives a
  `filament-action` item named `name`. `detail` is the action class, such as `Action` or `BulkAction`.
- Filament is detected from `filament/filament` in `composer.json` or an `app/Filament/` folder.
  Filament apps are Laravel apps, so everything in section 4 applies too.

**Blind spots**

- Actions made without a string name, such as `DeleteAction::make()` or `EditAction::make()`. The
  built-in actions are usually made this way, so read each resource's `table()` and page header actions.
- Form schemas (field rules such as `->required()`, `->maxValue()` and `->rules([...])`) and table
  filters.
- Resource Pages (`CreateX`, `EditX`) and their hooks: `mutateFormDataBeforeCreate`, `afterCreate`,
  `beforeSave`.
- Relation managers, widgets, custom pages and panel providers.
- Authorization: `canCreate`, `canEdit`, `canDelete` and `canViewAny` overrides, and the model policies
  that Filament applies automatically.

**Where the business rules live**

- Custom actions' `->action(fn …)` closures, which often write to the database directly and **bypass the
  API's validation**. This is a classic `rule-drift` and `missing-server-validation` source.
- Page hooks and `mutateFormData…` methods.
- Model observers that the panel's saves trigger.

**Where state machines hide**

- Actions named after a transition (`markAsShipped`, `approve`, `refund`) that set a status, usually with
  `->visible(fn ($record) => $record->status === …)`. Compare the visibility condition with the API's
  rule for the same transition.
- `Select` fields bound to a status column that let an admin jump to **any** state. That is a
  `missing-transition` or `authorization-gap` lead.

**Read by hand:** every resource's `form()`, `table()` and actions, the panel provider (`->authMiddleware`,
`->login`), and the policies of every resource model.

## 6. WordPress (hooks, REST, CPTs, cron, admin-ajax)

**What `map-routes` detects**

- **REST.** `register_rest_route('ns/v1', '/route', [...])` gives one `wp-rest` item per method, read
  from `'methods' => 'POST'`, `WP_REST_Server::CREATABLE` (and the other constants) or an array.
  `detail` holds the callback and the permission check:
  - `no permission_callback` when the key is missing;
  - `public (__return_true)` when the route is open on purpose;
  - `permission: <callback>` otherwise.
- **Hooks.** `add_action` and `add_filter` give `wp-hook` items, with `action → callback` or
  `filter → callback` in `detail`. Callbacks are read from strings, `[$this, 'm']`, `[Class::class, 'm']`
  and closures.
- **admin-ajax.** Hooks named `wp_ajax_x` and `wp_ajax_nopriv_x` become `wp-ajax` items named `x`, with
  `logged-in` or `logged-out (nopriv)` in `detail`.
- **Custom post types.** `register_post_type('slug', …)` gives a `wp-cpt` item.
- **Cron.** `wp_schedule_event` and `wp_schedule_single_event` give `cron` items, with the hook name and
  the recurrence.
- **Outbound.** `wp_remote_post('https://…')` gives a `webhook-out` item.
- **State sites.** `'post_status' => 'publish'` and `'status' => 'x'` assignments are listed, because
  `post_status` matches `*_status`.
- **Detection.** WordPress is detected from a theme `style.css` with `Theme Name:`, a plugin header with
  `Plugin Name:`, `wp-config.php`, or a Composer dependency on WordPress. The extractors run on any PHP
  file that calls these functions, whatever the detected stack.

**Blind spots**

- `register_taxonomy`, `add_shortcode`, `register_block_type` and `block.json` render callbacks,
  `register_post_status`, and `admin_post_*` handlers (they appear only as `wp-hook` items).
- `do_action` and `apply_filters` firing points: only the listeners are listed, not who fires them.
- Core REST endpoints for post types with `show_in_rest`, and WooCommerce's REST API.
- Hooks with a dynamic name (`"woocommerce_order_status_{$status}"`).
- Nonce checks (`check_ajax_referer`, `wp_verify_nonce`) and capability checks (`current_user_can`). Read
  every handler for them.
- Custom tables created with `dbDelta`, options in `wp_options`, and post meta. There are no
  migrations, so `data.tables` is usually empty.

**Where the business rules live**

- The callbacks of `save_post`, `woocommerce_*` and `pre_get_posts` hooks, REST callbacks and AJAX
  handlers.
- `functions.php` and the plugin's main file, which often hold everything.
- `sanitize_callback` and `validate_callback` in `register_rest_route` args and in `register_meta`.

**Where state machines hide**

- `post_status`, including custom statuses from `register_post_status`.
- WooCommerce order statuses (`wc-pending`, `wc-processing`, `wc-completed`, `wc-cancelled`,
  `wc-refunded`) and the `woocommerce_order_status_*` hooks; `$order->update_status('x')` calls are not
  extracted as state sites, so search for them.
- Status-like post meta (`_payment_status`, `_sync_state`).

**Read by hand:**

- every `wp-ajax` item with `nopriv`;
- every `wp-rest` item whose `detail` says `no permission_callback` or `public (__return_true)`;
- `functions.php`;
- the plugin bootstrap;
- `wp-config.php`, for constants such as `DISABLE_WP_CRON` (key names only).

## 7. Headless WordPress

A headless site is two repos: WordPress as the CMS and API, and a front end (usually Next.js) that reads
from it. Map both, with `--repo cms=… --repo web=…`, and read sections 1 and 6.

**What `map-routes` detects:** the WordPress side's custom REST routes, hooks, CPTs and cron, and the
front end's pages, route handlers and middleware. A revalidation route handler on the front end
(`app/api/revalidate/route.ts`) is listed as an `api` item.

**Blind spots**

- **The content reads.** The front end fetches `/wp-json/wp/v2/...` or WPGraphQL with GET requests, which
  the mapper never lists. Those core endpoints are not in the WordPress code either. Search the front end
  for `wp-json`, `graphql` and the CMS base URL.
- **WPGraphQL** fields, types and mutations.
- **The revalidation webhook from WordPress to the front end** is listed as `webhook-out` only when
  `wp_remote_post` gets a literal URL. It is usually built from an option or a constant.
- ISR and cache settings (`revalidate`, `cache: 'no-store'`, tags).

**Where the business rules live**

- Preview mode and draft access: who may see unpublished content, and how the preview secret is checked.
- The revalidation route: whether it checks a shared secret.
- Field-level rules in ACF field groups (JSON or PHP exports) that the front end assumes.

**Where state machines hide:** `post_status` (draft, pending, publish, future) and how each one is
treated by the front end's queries; scheduled posts and their `future` → `publish` cron transition.

**Read by hand:** the front end's CMS client module, the preview and revalidate route handlers, the
WordPress hooks that fire on `save_post` or `transition_post_status`, and the CORS and auth configuration
of the REST or GraphQL endpoint.

Model the CMS as a `service` (or an `admin` client for the WordPress admin) when you audit its code, and
as an `external` when you only consume it.

## 8. Flutter (screens, GoRouter, repositories, Dio/http, Riverpod/Bloc)

**What `map-routes` detects**

- **Screens.** A class named `*Screen` or `*Page` that extends `StatelessWidget`, `StatefulWidget`,
  `ConsumerWidget`, `ConsumerStatefulWidget`, `HookWidget` or `HookConsumerWidget` gives a
  `flutter-screen` item.
- **Routes:**
  - `GoRoute(path:, name:, builder:)` gives a `flutter-route` item, with the widget the builder returns;
  - `MaterialPageRoute` and `CupertinoPageRoute` give `flutter-route` items named by the built widget;
  - a `routes:` map entry such as `'/cart': (context) => CartScreen()` gives a `flutter-route` item.
- **Repositories.** Any class named `*Repository` (abstract or not) gives a `flutter-repository` item.
- **HTTP calls.** `<receiver>.get|post|put|patch|delete('url'` or `(Uri.parse('url')`, where the receiver's
  name contains `dio`, `http`, `client` or `api`, gives an `sdk-call` item named `dio`, `http`, or the SDK
  whose host the URL names. The path is in `path`.
- **SDKs** from `pubspec.yaml` dependencies and `package:` imports, for example `flutter_stripe`,
  `firebase_messaging`, `onesignal_flutter`, `google_maps_flutter` and `sentry_flutter`.

**Blind spots**

- **No data layer.** Dart files yield no tables, models or state sites.
- Other routers: `auto_route`, `beamer` and Navigator 2.0 `RouterDelegate` code. `GoRoute` paths built
  from constants.
- Retrofit or Chopper interfaces (`@GET('/orders')`); base URLs and interceptors (auth headers, retries,
  refresh tokens) in Dio setup.
- Riverpod providers, Bloc and Cubit classes, events and states; `freezed` unions.
- Firebase calls (Firestore, Auth, Functions) other than the messaging package, and local stores (Hive,
  Drift, sqflite, SharedPreferences).

**Where the business rules live**

- Repositories and use cases, and Bloc, Cubit or Notifier methods.
- Form validators. They run **only on the device**. Find the server rule for each one; a rule that exists
  only in the app is `missing-server-validation`, and a rule that differs from the web is `rule-drift`.
- Price formatting and currency conversion in the app (`intl`, `NumberFormat`), a common
  `timezone-currency` source.

**Where state machines hide**

- Bloc and Cubit state classes, `sealed` classes and `freezed` unions (`OrderState.pending`,
  `OrderState.paid`).
- Dart enums that mirror the API's statuses. A value the API can send but the app does not handle falls
  into a `default` branch; check every `switch`.
- Riverpod `AsyncValue` handling: an `error:` branch that shows nothing is a `silent-failure` lead.

**Read by hand:** `main.dart` and the router, the Dio or http client setup (interceptors, base URL, token
refresh), every repository that writes, and the Bloc or Notifier of each traced flow.

## 9. Other stacks

Nuxt, SvelteKit and Remix are detected as stacks, but the mapper has no route extractor for them. In
their `.js` and `.ts` files, SDK imports, outbound calls, Prisma, TypeORM or Drizzle data and state sites
are still reported; `.vue` and `.svelte` files are not read. Rails, Django, Go, .NET and others are not
detected at all: `repos[].stack` is `unknown`, and the mapper reads none of their source files, so expect
an almost empty surface. For those stacks, map the surface by reading the router and the framework's
conventional folders, and cite `file:line` as usual. The rest of the procedure does not change.

## 10. Multi-repo: one system across web, API, dashboard, mobile and CMS

A typical system spans several repos: a Next.js web store, a Laravel API with a Filament dashboard, a
Flutter app and a WordPress CMS. Map them as **one** system.

**1. Pick a project root that contains every repo.** The validator and the build never read outside the
project root, so a repo at `../api` cannot be cited. If the repos are siblings, run from their common
parent:

```text
~/work/shop/            ← project root: run everything from here
├── storefront/         Next.js
├── backend/            Laravel + Filament
├── app/                Flutter
└── cms/                WordPress
```

**2. Map them together, naming each repo.**

```bash
cd ~/work/shop
node <skill-directory>/scripts/map-routes.mjs --repo web=storefront --repo api=backend --repo mobile=app --repo cms=cms
```

This writes `~/work/shop/logic-atlas/surface.json`, with `repos[].path` set to `storefront`, `backend`,
`app` and `cms`. The Filament dashboard lives in the API's repo, so it is **not** a separate repo; the same
folder given twice is mapped only once. Draw the dashboard as an `admin` entity with `"repo": "api"`.

**3. Copy the repos into the map.** `system.repos` takes the same ids, paths and stacks:

```json
"repos": [
  { "id": "web", "path": "storefront", "stack": "nextjs" },
  { "id": "api", "path": "backend", "stack": "laravel" },
  { "id": "mobile", "path": "app", "stack": "flutter" },
  { "id": "cms", "path": "cms", "stack": "wordpress" }
]
```

**4. Give every entity its `repo`,** and prefix the evidence of links, rules, transitions and findings
with the repo id (`api:app/Http/Controllers/OrderController.php:24`). Unprefixed evidence on those objects
is resolved against the project root and then each repo in turn, so the wrong file can win when two
repos have the same path (`routes/api.php`, `package.json`).

**5. Draw each cross-repo call from both ends.** A link from the web client to the API cites the caller
and the route: `"evidence": ["web:lib/api.ts:21", "api:routes/api.php:9"]`. The mobile app's call to the
same endpoint is a separate link from the `mobile` entity, with its own evidence.

**6. Compare the layers.** Multi-repo systems are where `rule-drift` lives. For each rule a flow depends
on (a price, a limit, a status transition, a permission), find it in every repo that implements it: web
validation, the API's Form Request, the app's validator, a Filament action. When they disagree, cite every
copy in one finding.

**7. Validate and build from the project root.**

```bash
node <skill-directory>/scripts/validate-map.mjs logic-atlas/logic-map.json --root . --strict
node <skill-directory>/scripts/build-atlas.mjs .
```

`overview.mmd` groups the entities in one Mermaid subgraph per repo, plus "Outside the repos" for actors
and third parties without a `repo`.
