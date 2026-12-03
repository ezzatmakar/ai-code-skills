# Entity vocabulary

This file explains how to pick an entity `kind`, how to label an entity, which packet type and link kind
to use, and which chapter color means what. The shapes and colors come from the shared `scale-ui` kit
(`assets/scale-ui/iso-kit.js` → `KIND_MAP`, `PACKET_COLORS` and `GRADIENTS`, and
`assets/scale-ui/scale-ui.css`). The field-by-field reference is
[logic-map-schema.md](logic-map-schema.md).

## 1. Kind → shape and gradient

This is the table from the spec, verbatim:

| kind | Shape | Gradient |
|---|---|---|
| `client` (web/browser) | laptop on slab | slab |
| `mobile` | phone on slab | slab |
| `admin` | laptop on slab with a violet screen | slab |
| `service` / `api` / `server` | iso cube with a server icon | blue |
| `gateway` / `load-balancer` / `router` / `middleware` | iso cube with a hierarchy icon | orange |
| `cache` / `session` / `kv` | iso cube with a signpost/bolt icon | green |
| `database` / `store` | cylinder | purple |
| `queue` / `job` / `cron` | iso cube with a list/clock icon | store (pale violet) |
| `external` / `3rd-party` / `dns` / `push` / `payment` | iso cube with a bell/globe/card icon | yellow |
| `actor` (human role) | pill label only (`👤 Admin`) | — |

The implementation adds detail to that table:

- **`web` and `browser` are aliases of `client`.** All three are accepted and draw the same laptop.
- **The icon per kind** is fixed: `cache` and `kv` get the bolt, `session` the signpost; `queue` gets the
  list, `job` and `cron` the clock; `external`, `3rd-party` and `dns` get the globe, `push` the bell and
  `payment` the card.
- **Auto-layout columns.** The Overview map and each feature stage place kinds in five layers, left to
  right:
  1. actors and clients;
  2. gateways, routers and middleware;
  3. services;
  4. caches, databases, queues, jobs and cron;
  5. externals.

  At most five entities share a column, and an empty layer takes no column. `gx` and `gy` on an entity
  override its cell.
- **`color` overrides the gradient.** An entity's `color` (`orange`, `green`, `blue`, `yellow`,
  `purple`, `slab` or `store`) replaces the kind's default. Use it sparingly, for example to mark a
  legacy service orange, and say why in `sub`.
- **Inferred entities** (`inferred: true`) are drawn with a dashed outline in every view, and as a dashed
  node in `overview.mmd`.
- **The Whole System views group by kind.** `database` and `store` entities get a card in **Data & state
  machines**. `external`, `3rd-party`, `payment`, `push` and `dns` entities get a card in
  **Integrations**.

## 2. Each kind: when to use it, how to label it, common mistakes

Two labeling rules hold for every kind:

- **`label` is a noun a reader recognizes**: what the thing is for (`Checkout`, `Orders DB`, `Stripe`).
  It is not a class name and not a verb.
- **`sub` is the class, file or technology**: what a developer would search for (`OrderController`,
  `MySQL · orders, products`, `PaymentIntents · webhooks`).

### `client`, `web`, `browser`

- **Use for** a web front end that a person uses: a Next.js storefront, a WordPress theme, a Blade or
  Inertia app, an SPA.
- **Label** `Web app`, `Storefront`, `Customer site`. **Sub** `Next.js storefront`, `Blade views`,
  `theme: shop-child`.
- **Mistakes:**
  - Do not draw one client per page; pages are steps, not entities.
  - Do not use `client` for the server half of a full-stack framework. Next.js route handlers, server
    actions and middleware run on the server: draw them as a `gateway` or a `service`.

### `mobile`

- **Use for** a native or Flutter app.
- **Label** `Mobile app`, `Driver app`. **Sub** `Flutter · GoRouter`, `iOS (Swift)`.
- **Mistakes:** do not draw each screen; screens are steps. Draw the app's own local store (Hive,
  SharedPreferences, SQLite) as a separate `store` only when a flow depends on it, for example an offline
  cart.

### `admin`

- **Use for** a back-office UI: a Filament panel, the WordPress admin, Nova, a React admin.
- **Label** `Admin panel`, `Back office`. **Sub** `Filament 3`, `wp-admin`.
- **Mistakes:** do not use `admin` for the human administrator; that is an `actor`. Do not draw an admin
  panel that shares the API's process as a second service; it is a client of the same service.

### `service`, `api`, `server`

- **Use for** a unit of server code that owns business logic: a controller group, a module, a
  microservice, a serverless function.
- **Label** by capability: `Checkout`, `Auth`, `Catalog`, `Payments webhook`. **Sub** `OrderController`,
  `orders.module.ts`, `lambda: create-order`.
- **Mistakes:**
  - Do not draw one entity per controller method. One entity per capability is the right grain; the
    methods are steps.
  - Do not draw a whole monolith as a single box when its features differ. Split it by capability, so
    that each feature's stage shows only the parts it uses.
  - Pick one of `service`, `api` and `server` and use it throughout the map.

### `gateway`, `load-balancer`, `router`, `middleware`

- **Use for** something every request passes through that decides where it goes or whether it may go
  on: Next.js `middleware.ts`, a BFF route handler, an API gateway, nginx, Laravel middleware that a flow
  depends on, a WordPress REST `permission_callback`.
- **Label** `Edge middleware`, `API gateway`, `Next server`. **Sub** `middleware.ts · /api/cart`,
  `auth:sanctum`.
- **Mistakes:** do not draw framework middleware that no flow depends on (CORS, trim strings). Draw a
  middleware only when it changes the outcome of a step you trace.

### `cache`, `session`, `kv`

- **Use for** Redis, Memcached, an in-process cache, a session store, Cloudflare KV, the WordPress object
  cache or transients.
- **Label** `Cache`, `Sessions`, `Rate limiter`. **Sub** `Redis · 5 min TTL`, `transients`.
- **Mistakes:**
  - A cache that is configured but that no flow reads is noise; leave it out.
  - A queue driver that runs on Redis is part of the `queue`. Draw Redis separately only when a flow
    reads or writes it directly.

### `database`, `store`

- **Use for** a relational or document database (`database`), and for object storage, a search index or
  a device-local store (`store`).
- **Label** `MySQL`, `Orders DB`, `S3 uploads`, `Algolia index`. **Sub** the tables the flows touch:
  `orders · products`.
- **Mistakes:** do not draw one entity per table. Show the table in `sub`, in link labels
  (`INSERT orders`) and in pill labels (`SELECT … FROM orders`). Do draw a second database when the
  system really has two (a read replica, a separate analytics store).

### `queue`, `job`, `cron`

- **Use for** a queue and its workers (`queue`), one important background job (`job`), and a scheduler
  entry (`cron`): Laravel queues and `Schedule`, BullMQ, SQS, `wp_schedule_event`, Firebase scheduled
  functions.
- **Label** `Job queue`, `Nightly sync`, `Abandoned cart sweep`. **Sub** `SendOrderConfirmation`,
  `hourly`, `everyFiveMinutes()`.
- **Mistakes:**
  - The hop into a queue is asynchronous: give that link `kind: "async"`, which draws it dashed.
  - Do not draw the queue when a job runs synchronously (a Laravel job without `ShouldQueue`, or the
    `sync` driver). Draw the call as part of the service, and say so in the step body.

### `external`, `3rd-party`, `dns`, `push`, `payment`

- **Use for** any system outside the code you audit:
  - `payment` for Stripe, PayPal, Paymob, Tap or Checkout.com;
  - `push` for FCM, APNs or OneSignal;
  - `dns` for DNS and CDNs;
  - `external` or `3rd-party` for everything else: email, SMS, maps, AI, a partner API, a headless CMS
    you do not audit.
- **Label** the vendor: `Stripe`, `Twilio`, `Mailer`. **Sub** the API surface used:
  `PaymentIntents · webhooks`, `Messages API`.
- **Mistakes:**
  - Do not draw an SDK that is installed but never called on a traced path; report it in the summary
    instead.
  - Inbound webhooks are a link **from** the external entity **to** your handler, with `kind: "event"`.

### `actor`

- **Use for** a human role that starts a flow: `Shopper`, `Admin`, `Driver`, `Guest`.
- **Label** the role. **Sub** the qualifier: `signed-in customer`, `role: manager`.
- **Mistakes:**
  - An actor is not a device. Draw the person as an `actor` and the browser or app as a `client` or
    `mobile`.
  - Use one actor per role that behaves differently, not one per user story.

## 3. Packet types

Packets are the small shapes that travel along a link during a step. Pick the type by what moves, not by
the link's kind.

| Type | Meaning | Shape and color |
|---|---|---|
| `request` | A call that expects an answer: an HTTP request, an RPC, a function call across a boundary. | Circle, amber `#efb041` |
| `response` | The answer to a request: a status code, a JSON body, a redirect. | Circle, green `#9fd28f` |
| `write` | A write to a store: an INSERT, UPDATE or DELETE, a cache set, a file upload. | Rounded square, dark violet `#5d5466` |
| `lookup` | A read from a store: a SELECT, a cache get, a search query. | Circle, light orange `#f3b47f` |
| `event` | A fire-and-forget message: an inbound webhook, a domain event, a job dispatched to a queue. | Circle, green `#9fd28f` |
| `push` | A message sent to a person or device: an email, an SMS, a push notification. | Circle, green `#9fd28f` |
| `heartbeat` | A periodic signal: a health check, a keep-alive, a polling tick, a cron tick. | Circle, near-white `#f4fbef` |
| `handshake` | Connection or session setup: a TLS or WebSocket handshake, an OAuth code exchange. | Ring, green stroke `#7fc278` |
| `failed` | **Where an audit finding happens.** | Travels to the middle of its link, stops, and turns into a red `#e5534b` disc with a white ✕. |

Rules of thumb:

- Use **one packet per hop**. A step with more than three packets is usually two steps.
- Give each packet a short `label` with what it carries: `POST /orders`, `INSERT order`,
  `payment_intent.succeeded`.
- Put a `failed` packet on the link where the defect happens, and label it with the bad value or the bad
  operation: `total: 0.01`, `UPDATE stock`, `status = paid, again`. It belongs on the `FINDING` step.
- The legend under the stage lists every packet type, so the colors need no explanation in the body.

## 4. Link kinds and dashed links

`links[].kind` names the relationship. The Data and Integrations views print it after a link that is
dashed but not inferred, for example `(async)`. Use the kinds this way:

| Kind | Use for |
|---|---|
| `request` | A synchronous call from `from` to `to`. |
| `response` | The answer path back, when it matters to a flow that it is a separate hop. Draw it as its own link (for example `checkout-svc → web`), not as a reversed request. |
| `write` | Writes into a store. |
| `lookup` | Reads from a store. |
| `event` | An inbound webhook or a published event. |
| `push` | Notifications to people or devices. |
| `heartbeat` | Health checks and polling. |
| `handshake` | Connection or session setup. |
| `async` | A hop that is queued or deferred: a job dispatch, a worker consuming a queue, a delayed send. |

Apart from `async`, which is always drawn dashed, the link kind does not change how the link is drawn on
the stage, and it does not have to match the packet type on it.
A `request` link can carry a `failed` packet.

**A link is dashed when, and only when, its `kind` is `async`, or `dashed: true` or `inferred: true` is set.**
Every `async` link (a queue, a deferred job, a webhook delivery that is retried later) is dashed by its
kind alone. Set `dashed: true` for:

- a cached or eventually consistent read;
- an optional path that only some requests take.

Set `inferred: true` (which also dashes the link and needs no evidence) when the link is deduced, not read:
for example a queue driver that is configured outside the repo, or a CDN in front of the site. The
Overview map's legend reads "dashed = async or inferred · dashed outline = inferred", and `overview.mmd`
draws both cases as `-.->`.

## 5. Chapter palette

`chapters[].color` takes one of nine palette names. They map, in order, to the CSS variables `--ch-1` to
`--ch-9` in `scale-ui.css`, which color the chapter folder icons in the sidebar.

| Name | Variable | Hex | Suggested use |
|---|---|---|---|
| `sand` | `--ch-1` | `#d9b98c` | Foundations: auth, accounts, settings |
| `green` | `--ch-2` | `#5fae57` | Catalog, content, browsing |
| `violet` | `--ch-3` | `#7c63d0` | Search, recommendations, AI features |
| `orange` | `--ch-4` | `#e8853f` | Cart, checkout, payments |
| `blue` | `--ch-5` | `#2f86ce` | Integrations and webhooks |
| `teal` | `--ch-6` | `#2a9d8f` | Shipping, zones, delivery |
| `pink` | `--ch-7` | `#d9506a` | Offers, loyalty, marketing |
| `olive` | `--ch-8` | `#8c9a3c` | Notifications and messaging |
| `slate` | `--ch-9` | `#64728a` | Admin and back office |

The suggested uses are a convention, not a rule. Give each chapter its own color, and keep the same color
for the same kind of chapter across projects, so that readers learn it. The Whole System chapter is added
by the atlas and needs no color.
