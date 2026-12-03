# `logic-map.json` reference

`logic-map.json` is the single source of truth for a Logic Atlas. You write it by hand after you have read
the code. `build-atlas.mjs` turns it into `atlas.html`, `logic-audit.md` and `overview.mmd`, and
`validate-map.mjs` checks it before anything is drawn.

This file explains every object and field, the evidence grammar, every validator error and warning, and
how the fields drive the atlas. **The source of truth for the shape is
[`../assets/logic-map.schema.json`](../assets/logic-map.schema.json).** The copy embedded in section 10 is
kept identical to it; if the two ever differ, the asset file wins.

Contents:

1. [Top level](#1-top-level)
2. [`system` and `repos`](#2-system-and-repos)
3. [`entities`](#3-entities)
4. [`links`](#4-links)
5. [`chapters`, `features`, `flows` and `steps`](#5-chapters-features-flows-and-steps)
6. [`stateMachines`](#6-statemachines)
7. [`findings`](#7-findings)
8. [The evidence grammar](#8-the-evidence-grammar)
9. [How the fields drive the atlas](#9-how-the-fields-drive-the-atlas)
10. [The full JSON Schema](#10-the-full-json-schema)
11. [Validator errors and warnings](#11-validator-errors-and-warnings)
12. [A minimal valid map](#12-a-minimal-valid-map)

## 1. Top level

| Field | Required | Type | Meaning |
|---|---|---|---|
| `$schema` | no | string | An optional pointer to the schema, for editors. It is ignored by the tools. |
| `version` | yes | `1` | The format version. It is always the number `1`. |
| `system` | yes | object | The system's name, summary and repos (section 2). |
| `entities` | yes | array | Every node of the system: clients, services, stores, queues, third parties and actors (section 3). |
| `links` | yes | array | Every edge between two entities (section 4). |
| `chapters` | yes | array, at least 1 | The features, grouped into chapters in user-journey order (section 5). |
| `findings` | yes | array | The audit findings (section 7). It may be empty. |
| `stateMachines` | no | array | The state fields and their transitions (section 6). |

No other top-level key is allowed (`additionalProperties: false`, and the same holds for every object in
the map). A typo such as `"finding"` instead of `"findings"` is a `schema` error (`unknown property`), not
a silent no-op.

Ids are lowercase slugs that match `^[a-z0-9][a-z0-9-]*$`: `checkout-svc`, `l-web-api`, `order-status`.
**Entity ids and link ids share one namespace**, so an entity and a link can never have the same id.

## 2. `system` and `repos`

```json
"system": {
  "name": "Demo Shop",
  "summary": "A Next.js storefront in front of a Laravel API that stores orders in MySQL.",
  "repos": [
    { "id": "web", "path": "web", "stack": "nextjs" },
    { "id": "api", "path": "api", "stack": "laravel" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | The product name. It titles the atlas and the audit unless `build-atlas.mjs --title` overrides it. |
| `summary` | yes (may be empty) | Two or three sentences on what the system is. It opens the audit and the Overview map's guide panel. |
| `repos` | yes, at least 1 | One entry per repo or folder of the system. |
| `repos[].id` | yes | A slug. It is used as an evidence prefix (`api:app/Models/Order.php:12`) and in `entities[].repo`. It must not be one of the reference prefixes `route`, `migration`, `job`, `webhook`, `cron`, `event` or `config`, because `config:…` would then be ambiguous. |
| `repos[].path` | yes | The repo folder, **relative to the project root** that `validate-map.mjs --root` and `build-atlas.mjs` point at. Use `.` for a single-repo project. Copy it from `surface.json` → `repos[].path` when you ran `map-routes.mjs` from the project root. |
| `repos[].stack` | yes | A stack id such as `nextjs`, `laravel`, `wordpress`, `flutter`, `nestjs`, `express` or `node`. Copy it from `surface.json` → `repos[].stack`. |

## 3. `entities`

An entity is one box on the diagram: a client, a service, a store, a queue, a third party or a human
actor.

```json
{ "id": "checkout-svc", "label": "Checkout", "sub": "OrderController", "kind": "service",
  "repo": "api", "evidence": ["app/Http/Controllers/OrderController.php:12"] }
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | A slug, unique across entities **and** links. |
| `label` | yes | A short noun: what the thing is to a reader (`Checkout`, `MySQL`, `Stripe`). |
| `sub` | no | The class, file or technology under the label (`OrderController`, `orders · products`). |
| `kind` | yes | The node shape and color. See [entity-vocabulary.md](entity-vocabulary.md). |
| `repo` | no | The `system.repos[].id` it lives in. Unprefixed evidence on this entity resolves against this repo first. Leave it out for actors and for third parties outside every repo, or set it to the repo that calls them. |
| `evidence` | yes, unless `inferred` | A list of evidence strings (section 8). |
| `inferred` | no | `true` when the entity is deduced, not read. An inferred entity needs no evidence and is drawn with a dashed outline. |
| `gx`, `gy` | no | A fixed grid cell for the Overview map and the feature stages. Both must be numbers to take effect; otherwise the auto-layout places the entity. Use them only to fix a layout that reads badly. |
| `color` | no | One of `orange`, `green`, `blue`, `yellow`, `purple`, `slab` or `store`. It overrides the kind's default gradient. |

The validator requires evidence on every entity that is not `inferred: true` (`missing-evidence`), and it
warns when an inferred entity cites evidence anyway (`inferred-with-evidence`), because then it is not
really inferred.

## 4. `links`

A link is one directed edge between two entities.

```json
{ "id": "l-checkout-stripe", "from": "checkout-svc", "to": "stripe", "label": "create PaymentIntent",
  "kind": "request", "evidence": ["api:app/Http/Controllers/OrderController.php:32-36"] }
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | A slug, unique across links and entities. |
| `from`, `to` | yes | Entity ids. An id that is not an entity is an `unknown-endpoint` error. |
| `label` | yes (may be empty) | The caption drawn at the middle of the link, usually the route or the operation (`POST /orders`, `SELECT users`). |
| `kind` | yes | `request`, `response`, `write`, `lookup`, `event`, `push`, `heartbeat`, `handshake` or `async`. It names the relationship. Only `async` changes how the link is drawn: an async link is always dashed. |
| `dashed` | no | `true` draws the link dashed. Use it for a cached or eventually consistent read, or an optional path. An `async` link is dashed without it. |
| `inferred` | no | `true` when the link is deduced. An inferred link needs no evidence and is also drawn dashed. |
| `evidence` | yes, unless `inferred` | Evidence strings. Links get no default repo, so prefix file paths in a multi-repo map. |

A link is dashed when `kind` is `"async"`, or when `dashed` or `inferred` is `true`. This holds in the atlas
and in `overview.mmd` (`-.->`), so an async link needs no `dashed: true`.

## 5. `chapters`, `features`, `flows` and `steps`

### 5.1 Chapters

```json
{ "id": "03", "title": "Cart & Checkout", "color": "orange", "features": [ … ] }
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | A two-digit number (`^\d{2}$`): `01`, `02`, `03`. The id `whole-system` is reserved, because the atlas adds the Whole System chapter itself. |
| `title` | yes | The chapter name in the sidebar and the breadcrumb. |
| `color` | yes | A chapter palette name: `sand`, `green`, `violet`, `orange`, `blue`, `teal`, `pink`, `olive` or `slate`. The hex values are in [entity-vocabulary.md](entity-vocabulary.md#5-chapter-palette). |
| `features` | yes, at least 1 | The features of this chapter, in reading order. |

Order chapters along the user journey: foundations first, then the core flows, then the back office, then
the integrations.

### 5.2 Features

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | A slug, unique across the map. It is the first segment of the hash route (`#/checkout/…`). The id `system` is reserved, because the Whole System views live under `#/system/…`. |
| `title` | yes | The large lesson title. |
| `subtitle` | yes (may be empty) | The muted line under the title. |
| `level` | yes | `Foundations`, `Core`, `Advanced`, `Back-office` or `Integration`. It is shown as the green tag. |
| `minutes` | yes | An integer of at least 1: the reading time, shown as the `⏱` tag. |
| `goals` | yes, at least 1 | The "You'll learn" checklist. Steps tick them through `covers`. |
| `hud` | yes (may be empty) | The HUD metric boxes: `[{ "key", "label", "icon"? }]`. `key` matches `^[A-Za-z0-9_-]+$`. |
| `requirements` | no | Rows of the REQUIREMENTS card: `[{ "key", "value", "highlight"? }]`. |
| `flows` | yes, at least 1 | The flows of the feature: the happy path first, then the edge cases, then an optional audit flow. |

### 5.3 Flows

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | A slug, unique inside its feature. It is the second segment of the hash route (`#/checkout/happy/3`). |
| `title` | yes | The flow tab label. |
| `steps` | yes, at least 1 | The steps, numbered 1 to N in order. |
| `recap` | no | The rows of the recap table: `[{ "question", "decision", "because" }]`. |

### 5.4 Steps

```json
{
  "n": 4, "badge": "FLOW", "title": "The order is stored, then stock drops",
  "body": "The controller inserts the order as **pending** and decrements stock line by line.",
  "show": ["mysql"], "active": ["l-checkout-db"],
  "packets": [{ "link": "l-checkout-db", "type": "write", "label": "INSERT order" }],
  "hud": { "writes": "1 + lines", "status": "pending" },
  "changes": [{ "op": "+", "text": "orders row, status pending" }],
  "rules": [{ "text": "A new order starts as pending", "evidence": "api:app/Http/Controllers/OrderController.php:23" }],
  "covers": [1]
}
```

| Field | Required | Meaning |
|---|---|---|
| `n` | yes | The step number. Steps must run 1, 2, 3 … in array order (`step-order`). |
| `badge` | yes | `SETUP`, `FLOW`, `SOLUTION`, `EDGE`, `FINDING` or `RECAP`. |
| `title` | yes | The step title. The previous step's `Next:` button shows it. |
| `body` | yes (may be empty) | A markdown subset: paragraphs, `**bold**`, `*italic*`, `` `code` ``, `-` or `1.` lists. Links render as their text only, and HTML is escaped. |
| `show` | no | Entity ids revealed at this step. Visibility is cumulative inside a flow (section 9.1). |
| `active` | no | Link ids highlighted at this step. |
| `packets` | no | Packets that travel along links, in order: `[{ "link", "type", "label"? }]`. `type` is `request`, `response`, `write`, `lookup`, `event`, `push`, `heartbeat`, `handshake` or `failed`. |
| `hud` | no | HUD values by key, as strings or numbers. Every key must be declared in the feature's `hud`. Values carry forward (section 9.2). |
| `changes` | no | The WHAT CHANGED list: `[{ "op": "+" \| "~" \| "-", "text" }]`. |
| `rules` | no | Business rules seen at this step: `[{ "text", "evidence" }]`. The schema makes `evidence` optional, but **the validator requires it** (`missing-evidence`). |
| `findings` | no | Finding ids (`F-01`) that happen at this step. A `FINDING` step must list at least one. |
| `keyIdea` | no | The KEY IDEA callout: one sentence a reader should remember. |
| `labels` | no | Floating pills next to nodes: `[{ "at", "text", "variant"?, "progress"?, "icon"? }]`. `variant` is `plain`, `progress` or `success`; `progress` is 0–100; `icon` is a leading glyph. |
| `covers` | no | Indexes into the feature's `goals` that this step teaches (0-based). |
| `evidence` | no | Extra evidence for the step as a whole. It is format-checked, and under `--root` resolved. The guide panel shows it as an EVIDENCE list of chips, after RULES, when the list is not empty. |

Use the badges this way:

- **`SETUP`**: the starting state. Show the actors and entities on stage before anything moves.
- **`FLOW`**: one hop or one decision of the normal path. `SOLUTION` is the same, for a step that shows how
  a problem is solved.
- **`EDGE`**: one hop of an edge case (a declined card, a retry, an expired token).
- **`FINDING`**: the point where an audit finding happens. It must list `findings`, and it should carry a
  `failed` packet on the link where the problem occurs.
- **`RECAP`**: the last step of a flow. It shows the flow's `recap` table.

## 6. `stateMachines`

```json
{
  "id": "order-status", "entity": "mysql", "field": "orders.status",
  "states": ["pending", "paid", "failed", "shipped"], "initial": "pending",
  "transitions": [
    { "from": "pending", "to": "paid", "trigger": "Stripe webhook payment_intent.succeeded",
      "evidence": "api:app/Http/Controllers/StripeWebhookController.php:24" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | A slug, unique among state machines. |
| `entity` | yes | The entity that stores the field, usually the database. The machine is listed on that entity's card in the Data view only when `entity` is that entity's id. |
| `field` | yes | `table.column` or `Model.attribute`, as a reader would search for it. |
| `states` | yes, at least 1 | Every declared state, in lifecycle order. |
| `initial` | yes | The state a new record starts in. It must be one of `states`. |
| `transitions` | yes (may be empty) | `[{ "from", "to", "trigger", "evidence"?, "inferred"? }]`. `from` and `to` must be in `states`. Every transition needs `evidence` (the line that sets the new state) unless it is `inferred: true`. |

A state that is declared but never set by any code is a lead for the `missing-transition` audit class. Do
not invent a transition for it; leave it out and write the finding, or add it with `inferred: true` when a
transition clearly happens outside the code you can read (a manual database update, an external system).

## 7. `findings`

```json
{
  "id": "F-01", "severity": "high", "title": "The order total comes from the client",
  "category": "missing-server-validation",
  "evidence": ["api:app/Http/Controllers/OrderController.php:24", "web:app/api/cart/route.ts:10"],
  "impact": "Anyone with a session can post any total, for example 0.01, and Stripe charges exactly that.",
  "fix": "Ignore the client total. Load the products by id, sum price × qty on the server, and charge that."
}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | `F-` and two or more digits: `F-01`, `F-12`, `F-100`. Unique. |
| `severity` | yes | `critical`, `high`, `med` or `low`. The rubric is in [SKILL.md](../SKILL.md#severity-rubric). |
| `title` | yes | One line that states the defect, not the fix. |
| `category` | yes | One of `missing-server-validation`, `rule-drift`, `dead-path`, `race-idempotency`, `missing-transaction`, `n-plus-one`, `authorization-gap`, `silent-failure`, `hard-coded-config`, `missing-transition`, `timezone-currency` or `other`. Each is a section of [audit-playbook.md](audit-playbook.md). |
| `evidence` | yes, at least 1 | Evidence strings. Put the line where the defect is first; the audit table shows only the first. |
| `impact` | yes | What goes wrong for a user or the business, with a concrete example. |
| `fix` | yes | The change to make, specific enough to act on without asking. |

Attach every finding to at least one step through `steps[].findings`; an unattached finding is a
`finding-unattached` warning, and under `--strict` it fails.

## 8. The evidence grammar

Every entity, link, rule, transition and finding cites where it comes from. An evidence string is one of:

| Form | Example | Meaning |
|---|---|---|
| `path:LINE` | `app/Models/Order.php:12` | One line of a file. Lines start at 1. |
| `path:LINE-LINE` | `app/Http/Controllers/OrderController.php:27-29` | A line range. The end must not be before the start. |
| `repo:path:LINE[-LINE]` | `api:app/Models/Order.php:12` | The same, inside the repo whose id is `repo`. |
| `route:TEXT` | `route:POST /orders` | A route that is defined by convention or outside the code you can cite by line. |
| `migration:TEXT` | `migration:2024_01_01_000000_create_orders_table` | A migration as a whole. |
| `job:TEXT` | `job:SendOrderConfirmation` | A queued job. |
| `webhook:TEXT` | `webhook:Stripe payment_intent.succeeded` | A webhook in or out. |
| `cron:TEXT` | `cron:hourly ship paid orders` | A schedule entry. |
| `event:TEXT` | `event:OrderPaid` | An event or listener. |
| `config:TEXT` | `config:services.stripe.secret` | A configuration key. **Name the key, never its value.** |

The pattern in the schema is:

```text
^(?:(?:route|migration|job|webhook|cron|event|config):\S.*|(?:[a-z0-9][a-z0-9-]*:)?[^:\s][^:]*:[1-9][0-9]*(?:-[1-9][0-9]*)?)$
```

Prefer `path:LINE`. The reference prefixes are for things that have no single line, and they are never
resolved against the file system.

**How a file path is resolved** under `validate-map.mjs --root <dir>` and in every `build-atlas.mjs` run
(the project root is the evidence root there):

1. With a repo prefix, the path is resolved against `system.repos[id].path` only. A prefix that is not a
   repo id is an `unknown-repo-prefix` error.
2. Without a prefix, the tools try, in order: the owning entity's `repo` (this applies to **entity
   evidence only**), then the project root itself, then each repo path in `system.repos` order. The first
   file that exists wins.
3. Nothing outside the project root is ever read. A repo path such as `../api` cannot be resolved, so the
   project root must be the common parent of every repo.
4. The line (or the end of the range) must be inside the file. Lines are counted the way an editor numbers
   them: a trailing newline at the end of the file does not add a line.

Links, rules, transitions, step evidence and findings get no default repo. In a multi-repo map, **prefix
them** (`api:…`, `web:…`), or the first matching file in another repo may be picked.

## 9. How the fields drive the atlas

### 9.1 `show` is cumulative within a flow

The entities on stage at step *n* are the union of `show` over steps 1 to *n* of the **same flow**. A step
that reveals nothing new can leave `show` out. The stage lays out every entity the feature shows in any of
its flows, so the view does not jump between steps; entities that are not yet shown are hidden.

Each flow starts empty. The first step of every flow, including an audit or edge-case flow, must show the
entities that its packets touch, or the validator warns with `packet-endpoint-hidden` (and under
`--strict` it fails). A packet on a hidden link is skipped in the atlas.

An empty `"show": []` on a RECAP step is allowed and changes nothing.

### 9.2 HUD carry-forward

A feature's `hud` declares the metric boxes. A step's `hud` sets some of them; every other key keeps the
value from the latest earlier step of the same flow that set it. A key that no step has set yet shows `—`.
Carry-forward restarts at the start of each flow, so set every key on each flow's first step.

A box gets a **green left border** when its current value equals the value it will have at the last step
of the flow, that is, when the number on screen is final. Use strings for formulas and units
(`"1 + N"`, `"1 + lines"`, `"pending"`), and numbers for counts.

### 9.3 `covers` and the "You'll learn" card

`covers` lists indexes into the feature's `goals` (0-based). A goal is ticked once the reader has reached
any step, in any flow of the feature, that covers it. The validator checks:

- every index is inside `goals` (`covers-out-of-range`, an error);
- every goal is covered by at least one step (`goal-uncovered`, a warning);
- at least one step of the feature declares `covers` (`no-covers`, a warning).

A feature counts as **reviewed** in the sidebar's `x/y` counter once its last step (the last step of its
last flow) has been reached. Progress is saved in `localStorage` per project.

### 9.4 `labels`

A label is a floating pill anchored at an entity (`at`). It is drawn only when that entity is on stage.

- `variant: "plain"` (the default) is a neutral pill, for example `SELECT … FROM orders`.
- `variant: "success"` is a green pill with a leading `✓`, for example `cookie: session` or
  `cached · 5 min`.
- `variant: "progress"` draws a bar filled to `progress` percent, with a leading `◉`, for example a stock
  level or a retry counter.
- `icon` is a leading glyph for `plain` and `progress` labels; a `success` label always leads with `✓`.

**A label with `icon: "✕"` on a step that lists `findings` is the finding note.** It is drawn
rust-colored. When the step also has a `failed` packet, the first such note is moved beside the packet's
marker at the middle of the link; otherwise it stays next to its `at` entity, as on the demo's F-03 step.
Use exactly `"✕"` (U+2715).

If a `FINDING` step has findings and no `✕` label, the atlas adds a note itself, with the first finding's
title, beside the marker of the step's first `failed` packet. Without a `failed` packet there is no
automatic note.

### 9.5 Packets

Packets run along their links one after another, in array order. A `failed` packet travels only to the
middle of its link and stops there; when it lands, its marker grows into a red disc with a white ✕. Under
`prefers-reduced-motion`, packets are placed at their end positions without animation.

### 9.6 `keyIdea`

The KEY IDEA callout is a violet tile under the rules. It is hidden when the step has no `keyIdea`. Write
one sentence that generalizes the step: "Webhooks are delivered at least once. Every handler must be
idempotent on the event id."

### 9.7 `requirements`

The REQUIREMENTS card sits in a corner of the stage on wide screens, and under the diagram below 900px.
Each row is `key` and `value`; `highlight: true` emphasizes the row. Use it for the preconditions a reader
needs before the first step: the auth scheme, the payment provider, a rule that must hold.

### 9.8 `recap`

The recap panel shows on a `RECAP` step, or on the last step of a flow that has `recap` rows and no
`RECAP` step.

- The columns are **QUESTION | DECISION | BECAUSE** by default.
- When the RECAP step itself lists `findings`, the columns become **FINDING | WHERE | FIX**. The `recap`
  rows then fill them in order: put the finding id and title in `question`, the evidence in `decision`
  and the fix in `because`.
- A `decision` that looks like evidence (`path:LINE` or a reference prefix) is drawn as an evidence chip.
- A RECAP step with `findings` and no `recap` rows builds the table from the findings themselves.

### 9.9 `stateMachines`

The Whole System → **Data & state machines** view draws every state machine as a diagram, with a table of
its transitions, their triggers and their evidence. Inferred transitions are dashed and marked "inferred:
no code site found". Each database or store entity gets a card that lists the machines whose `entity` is
that entity, and the links that touch it.

### 9.10 Findings

The Whole System → **Audit findings** view lists every finding sorted by severity, then by number, with
the first evidence and a link to the first step that shows it (`FINDING` steps first). On a step, each
listed finding renders as a card with its severity, impact, fix and evidence, except on a RECAP step,
where the recap table replaces the cards.

### 9.11 Evidence in the atlas

Evidence is shown as monospace chips. Clicking a chip copies the evidence string. The atlas never links to
or loads the source file. On a step, each rule carries its chip, and the step's own `evidence` list follows
the rules as an EVIDENCE list; it is hidden when the list is empty.

### 9.12 The Overview map and its entity index

Every node on the Overview map is a button (`role="button"`, `aria-haspopup="dialog"`) labelled "{label}:
show the features it takes part in". Clicking it, or pressing Enter or Space on it, opens a popover that
links to every feature that shows the entity. The guide panel of the Overview also lists every entity
under ENTITIES as an HTML button that opens the same popover; it is the keyboard and screen reader path to
the popover, and an index of the map. Nodes on feature steps are not interactive and stay `role="img"`.

## 10. The full JSON Schema

This is [`../assets/logic-map.schema.json`](../assets/logic-map.schema.json), embedded verbatim. The asset
file is the source of truth. The schema uses only the keywords that the zero-dependency validator in
`scripts/lib/schema.mjs` implements: `type`, `required`, `properties`, `additionalProperties`, `items`,
`enum`, `const`, `pattern`, `minItems`, `minLength`, `minimum`, `maximum` and `$ref` to `#/$defs/*`.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://github.com/ezzatmakar/ai-code-skills/skills/logic-atlas/assets/logic-map.schema.json",
  "title": "logic-map.json",
  "description": "The source of truth for a Logic Atlas: the system's entities and links, the chapters, features, flows and steps that walk through them, the state machines, and the audit findings. The validator in scripts/validate-map.mjs checks this schema first and then the cross-references that a schema cannot express. Only these keywords are used, because the validator implements exactly these: type, required, properties, additionalProperties, items, enum, const, pattern, minItems, minLength, minimum, maximum and $ref to #/$defs/*.",
  "type": "object",
  "required": ["version", "system", "entities", "links", "chapters", "findings"],
  "additionalProperties": false,
  "properties": {
    "$schema": { "type": "string", "description": "An optional pointer to this schema, for editors." },
    "version": { "const": 1, "description": "The format version. Always 1." },
    "system": { "$ref": "#/$defs/system" },
    "entities": { "type": "array", "items": { "$ref": "#/$defs/entity" } },
    "links": { "type": "array", "items": { "$ref": "#/$defs/link" } },
    "chapters": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/chapter" } },
    "findings": { "type": "array", "items": { "$ref": "#/$defs/finding" } },
    "stateMachines": { "type": "array", "items": { "$ref": "#/$defs/stateMachine" } }
  },
  "$defs": {
    "id": {
      "type": "string",
      "pattern": "^[a-z0-9][a-z0-9-]*$",
      "description": "A lowercase slug. Entity and link ids share one namespace, so an entity and a link can never have the same id."
    },
    "text": { "type": "string", "minLength": 1 },
    "evidence": {
      "type": "string",
      "pattern": "^(?:(?:route|migration|job|webhook|cron|event|config):\\S.*|(?:[a-z0-9][a-z0-9-]*:)?[^:\\s][^:]*:[1-9][0-9]*(?:-[1-9][0-9]*)?)$",
      "description": "Where a claim comes from. Either a file and line (path/to/file.ext:42), a file and line range (path:42-58), or one of the prefixes route:, migration:, job:, webhook:, cron:, event:, config: followed by free text (route:POST /orders). A file path may start with a repo id prefix (api:app/Http/Controllers/OrderController.php:42); it then resolves against system.repos[id].path. Without a prefix, a path resolves against the entity's repo when there is one, and otherwise against each repo path in turn."
    },
    "evidenceList": { "type": "array", "items": { "$ref": "#/$defs/evidence" } },
    "system": {
      "type": "object",
      "required": ["name", "summary", "repos"],
      "additionalProperties": false,
      "properties": {
        "name": { "$ref": "#/$defs/text" },
        "summary": { "type": "string" },
        "repos": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/repo" } }
      }
    },
    "repo": {
      "type": "object",
      "required": ["id", "path", "stack"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "path": { "type": "string", "minLength": 1, "description": "The repo folder, relative to the project root that validate-map --root points at." },
        "stack": { "type": "string", "minLength": 1, "description": "A stack id such as nextjs, laravel, wordpress, flutter, nestjs, express or node." }
      }
    },
    "entityKind": {
      "enum": [
        "client", "web", "browser", "mobile", "admin",
        "service", "api", "server",
        "gateway", "load-balancer", "router", "middleware",
        "cache", "session", "kv",
        "database", "store",
        "queue", "job", "cron",
        "external", "3rd-party", "dns", "push", "payment",
        "actor"
      ],
      "description": "The node shape and color. Every key of IsoKit.KIND_MAP is accepted, including the web and browser aliases of client."
    },
    "gradient": {
      "enum": ["orange", "green", "blue", "yellow", "purple", "slab", "store"],
      "description": "An iso-kit gradient name (IsoKit.GRADIENTS) that overrides the kind's default color."
    },
    "entity": {
      "type": "object",
      "required": ["id", "label", "kind"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "label": { "$ref": "#/$defs/text" },
        "sub": { "type": "string" },
        "kind": { "$ref": "#/$defs/entityKind" },
        "repo": { "$ref": "#/$defs/id" },
        "evidence": { "$ref": "#/$defs/evidenceList" },
        "inferred": { "type": "boolean", "description": "True when the entity is deduced rather than read from code. Inferred entities need no evidence and render with a dashed outline." },
        "gx": { "type": "number", "description": "Grid x position; overrides auto-layout when given together with gy." },
        "gy": { "type": "number", "description": "Grid y position; overrides auto-layout when given together with gx." },
        "color": { "$ref": "#/$defs/gradient" }
      }
    },
    "linkKind": { "enum": ["request", "response", "write", "lookup", "event", "push", "heartbeat", "handshake", "async"] },
    "link": {
      "type": "object",
      "required": ["id", "from", "to", "label", "kind"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "from": { "$ref": "#/$defs/id" },
        "to": { "$ref": "#/$defs/id" },
        "label": { "type": "string", "description": "The caption drawn at the middle of the link; may be empty." },
        "kind": { "$ref": "#/$defs/linkKind" },
        "dashed": { "type": "boolean", "description": "Draw the link dashed (a cached read or an optional path). Links with kind async or inferred true are dashed without it." },
        "inferred": { "type": "boolean", "description": "True when the link is deduced rather than read from code. Inferred links need no evidence." },
        "evidence": { "$ref": "#/$defs/evidenceList" }
      }
    },
    "chapterColor": {
      "enum": ["sand", "green", "violet", "orange", "blue", "teal", "pink", "olive", "slate"],
      "description": "A chapter palette name, in palette order (--ch-1 to --ch-9)."
    },
    "chapter": {
      "type": "object",
      "required": ["id", "title", "color", "features"],
      "additionalProperties": false,
      "properties": {
        "id": { "type": "string", "pattern": "^\\d{2}$", "description": "A two-digit chapter number such as 03. The id whole-system is reserved, because the atlas adds that chapter itself." },
        "title": { "$ref": "#/$defs/text" },
        "color": { "$ref": "#/$defs/chapterColor" },
        "features": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/feature" } }
      }
    },
    "hudKey": { "type": "string", "pattern": "^[A-Za-z0-9_-]+$" },
    "feature": {
      "type": "object",
      "required": ["id", "title", "subtitle", "level", "minutes", "goals", "hud", "flows"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "title": { "$ref": "#/$defs/text" },
        "subtitle": { "type": "string" },
        "level": { "enum": ["Foundations", "Core", "Advanced", "Back-office", "Integration"] },
        "minutes": { "type": "integer", "minimum": 1 },
        "goals": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/text" } },
        "hud": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["key", "label"],
            "additionalProperties": false,
            "properties": {
              "key": { "$ref": "#/$defs/hudKey" },
              "label": { "$ref": "#/$defs/text" },
              "icon": { "type": "string" }
            }
          }
        },
        "requirements": {
          "type": "array",
          "description": "Rows for the stage's REQUIREMENTS card.",
          "items": {
            "type": "object",
            "required": ["key", "value"],
            "additionalProperties": false,
            "properties": {
              "key": { "$ref": "#/$defs/text" },
              "value": { "$ref": "#/$defs/text" },
              "highlight": { "type": "boolean" }
            }
          }
        },
        "flows": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/flow" } }
      }
    },
    "flow": {
      "type": "object",
      "required": ["id", "title", "steps"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "title": { "$ref": "#/$defs/text" },
        "steps": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/step" } },
        "recap": {
          "type": "array",
          "description": "The QUESTION | DECISION | BECAUSE table on a RECAP step.",
          "items": {
            "type": "object",
            "required": ["question", "decision", "because"],
            "additionalProperties": false,
            "properties": {
              "question": { "$ref": "#/$defs/text" },
              "decision": { "$ref": "#/$defs/text" },
              "because": { "$ref": "#/$defs/text" }
            }
          }
        }
      }
    },
    "packetType": { "enum": ["request", "response", "write", "lookup", "event", "push", "heartbeat", "handshake", "failed"] },
    "step": {
      "type": "object",
      "required": ["n", "badge", "title", "body"],
      "additionalProperties": false,
      "description": "One state of a flow. Visibility is cumulative: the entities on stage at step n are the union of show over steps 1..n of the same flow.",
      "properties": {
        "n": { "type": "integer", "minimum": 1, "description": "The step number; steps run 1..N in order." },
        "badge": { "enum": ["SETUP", "FLOW", "SOLUTION", "EDGE", "FINDING", "RECAP"] },
        "title": { "$ref": "#/$defs/text" },
        "body": { "type": "string", "description": "A markdown subset: paragraphs, **bold**, *italic*, `code` and - bullet lists." },
        "show": { "type": "array", "items": { "$ref": "#/$defs/id" }, "description": "Entity ids revealed at this step. Optional; visibility is cumulative, so a step that reveals nothing new may leave it out." },
        "active": { "type": "array", "items": { "$ref": "#/$defs/id" }, "description": "Link ids highlighted at this step." },
        "packets": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["link", "type"],
            "additionalProperties": false,
            "properties": {
              "link": { "$ref": "#/$defs/id" },
              "type": { "$ref": "#/$defs/packetType" },
              "label": { "type": "string" }
            }
          }
        },
        "hud": {
          "type": "object",
          "description": "HUD values by key; every key must be declared in the feature's hud.",
          "additionalProperties": { "type": ["string", "number"] }
        },
        "changes": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["op", "text"],
            "additionalProperties": false,
            "properties": {
              "op": { "enum": ["+", "~", "-"] },
              "text": { "$ref": "#/$defs/text" }
            }
          }
        },
        "rules": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["text"],
            "additionalProperties": false,
            "properties": {
              "text": { "$ref": "#/$defs/text" },
              "evidence": { "$ref": "#/$defs/evidence" }
            }
          }
        },
        "findings": { "type": "array", "items": { "$ref": "#/$defs/findingId" } },
        "keyIdea": { "type": "string", "description": "The KEY IDEA callout text." },
        "labels": {
          "type": "array",
          "description": "Floating pill labels next to nodes.",
          "items": {
            "type": "object",
            "required": ["at", "text"],
            "additionalProperties": false,
            "properties": {
              "at": { "$ref": "#/$defs/id" },
              "text": { "$ref": "#/$defs/text" },
              "variant": { "enum": ["plain", "progress", "success"] },
              "progress": { "type": "number", "minimum": 0, "maximum": 100 },
              "icon": { "type": "string", "description": "A leading glyph, such as ✕ on a finding note." }
            }
          }
        },
        "covers": { "type": "array", "items": { "type": "integer", "minimum": 0 }, "description": "Indexes into the feature's goals that this step teaches." },
        "evidence": { "$ref": "#/$defs/evidenceList" }
      }
    },
    "findingId": { "type": "string", "pattern": "^F-\\d{2,}$" },
    "finding": {
      "type": "object",
      "required": ["id", "severity", "title", "category", "evidence", "impact", "fix"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/findingId" },
        "severity": { "enum": ["critical", "high", "med", "low"] },
        "title": { "$ref": "#/$defs/text" },
        "category": {
          "enum": [
            "missing-server-validation", "rule-drift", "dead-path", "race-idempotency", "missing-transaction",
            "n-plus-one", "authorization-gap", "silent-failure", "hard-coded-config", "missing-transition",
            "timezone-currency", "other"
          ]
        },
        "evidence": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/evidence" } },
        "impact": { "$ref": "#/$defs/text" },
        "fix": { "$ref": "#/$defs/text" }
      }
    },
    "stateMachine": {
      "type": "object",
      "required": ["id", "entity", "field", "states", "initial", "transitions"],
      "additionalProperties": false,
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "entity": { "$ref": "#/$defs/id" },
        "field": { "$ref": "#/$defs/text" },
        "states": { "type": "array", "minItems": 1, "items": { "$ref": "#/$defs/text" } },
        "initial": { "$ref": "#/$defs/text" },
        "transitions": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["from", "to", "trigger"],
            "additionalProperties": false,
            "properties": {
              "from": { "$ref": "#/$defs/text" },
              "to": { "$ref": "#/$defs/text" },
              "trigger": { "$ref": "#/$defs/text" },
              "evidence": { "$ref": "#/$defs/evidence" },
              "inferred": { "type": "boolean", "description": "True when no code site was found for this transition." }
            }
          }
        }
      }
    }
  }
}
```

## 11. Validator errors and warnings

```bash
node <skill-directory>/scripts/validate-map.mjs <logic-map.json> [--root <dir>] [--json] [--strict]
```

- `--root <dir>` also resolves every file evidence under `<dir>` and checks the line.
- `--json` prints `{ ok, errors, warnings, stats }`, where each problem is `{ code, path, message }` and
  `path` is a JSON pointer such as `/chapters/2/features/0/flows/1/steps/3/packets/0/link`.
- `--strict` fails on warnings as well as errors.
- Exit codes: `0` valid, `1` invalid, `2` usage error (bad arguments or an unreadable file).

The schema is checked first, then the cross-references. The semantic checks still run when the schema
fails, so one broken field does not hide the rest. Fix errors from the top: a `schema` error often causes
the ones after it.

`build-atlas.mjs` runs the same checks in-process with the project root as the evidence root. Errors stop
the build and nothing is written; warnings are printed and the build goes on. Run `validate-map.mjs
--strict` yourself so that warnings are fixed too.

### 11.1 Errors

| Code | Cause | Fix |
|---|---|---|
| `json-parse` | The file is not valid JSON. | Fix the syntax at the position in the message: usually a trailing comma, a missing comma or an unescaped quote. |
| `schema` | A field is missing, has the wrong type, is not in an enum, or is not allowed (`additionalProperties`). | Read the JSON pointer and the message, and compare the object with sections 2–7. A misspelled key is reported as `unknown property "…"`. |
| `evidence-format` | An evidence string matches neither `path:LINE[-LINE]` nor a reference prefix. | Rewrite it as `path:LINE`, `repo:path:LINE` or `route:…` (section 8). The usual causes are a missing line (`app/x.php`), a line of `0`, a GitHub-style anchor (`app/x.php#L12`, `app/x.php:L12`), a space after the colon (`app/x.php: 12`, `route: POST /x`), or a Windows path (`C:/x.php:12`). |
| `duplicate-id` | Two entities, two links, or an entity and a link share an id. | Rename one. Prefix link ids with `l-` to keep the namespaces apart. |
| `duplicate-repo` | Two repos share an id. | Give each repo its own id. |
| `reserved-repo-id` | A repo id is `route`, `migration`, `job`, `webhook`, `cron`, `event` or `config`. | Rename the repo, for example `cron` to `scheduler`. |
| `unknown-repo` | An entity's `repo` is not in `system.repos`. | Add the repo, or fix the id. |
| `unknown-repo-prefix` | A file evidence starts with `x:` and `x` is not a repo id. | Fix the prefix, or add the repo. A URL such as `https://example.com/a:12` also triggers it; cite a project-relative path instead. |
| `unknown-endpoint` | A link's `from` or `to` is not an entity. | Add the entity, or fix the id. |
| `duplicate-finding` | Two findings share an id. | Renumber one. |
| `duplicate-chapter` | Two chapters share an id. | Number chapters `01`, `02`, … without gaps or repeats. |
| `reserved-chapter-id` | A chapter's id is `whole-system`. | Use a two-digit number. The atlas adds the Whole System chapter itself. |
| `reserved-feature-id` | A feature's id is `system`. | Rename the feature, for example `system-health`. |
| `duplicate-feature` | Two features share an id, even in different chapters. | Feature ids must be unique across the map, because they are hash routes. |
| `duplicate-flow` | Two flows of one feature share an id. | Rename one. |
| `step-order` | A step's `n` is not its position (1-based) in the flow. | Renumber the flow's steps 1 to N in array order. |
| `unknown-entity` | A step's `show`, a label's `at`, or a state machine's `entity` names an id that is not an entity. | Add the entity, or fix the id. A link id in `show` also triggers it. |
| `unknown-link` | A step's `active` or a packet's `link` names an id that is not a link. | Add the link, or fix the id. An entity id in `active` also triggers it. |
| `unknown-finding` | A step lists a finding id that is not in `findings`. | Add the finding, or fix the id. |
| `undeclared-hud-key` | A step's `hud` sets a key that the feature's `hud` does not declare. | Declare the key in the feature's `hud`, or fix the spelling. |
| `covers-out-of-range` | A `covers` index is negative or not below the number of goals. | Indexes are 0-based: a feature with three goals takes 0, 1 and 2. |
| `finding-step-empty` | A `FINDING` step lists no findings. | Add the finding ids, or change the badge to `EDGE` or `FLOW`. |
| `missing-evidence` | An entity or link without `inferred: true` has no evidence; a rule has no evidence; a transition without `inferred: true` has no evidence; or a finding's evidence list is empty. | Cite the line you read. If you could not find one, mark the entity, link or transition `inferred: true`, or drop the rule. A finding always needs evidence. |
| `evidence-range` | A line range ends before it starts (`:42-12`). | Swap the numbers. |
| `duplicate-state-machine` | Two state machines share an id. | Rename one. |
| `unknown-state` | A machine's `initial`, or a transition's `from` or `to`, is not in its `states`. | Add the state to `states`, or fix the spelling. States are case-sensitive. |
| `evidence-file-missing` | Under `--root`, no file exists at any candidate path. The message lists the paths tried. | Check the repo prefix and `system.repos[].path`, and that the path is relative to the repo, not to the project root. Prefix the path when the file is in another repo. A path that is a symlink resolving outside the project root is reported here too, with "resolves outside the root" in the message: the validator never reads a file outside the root. |
| `evidence-line-out-of-range` | Under `--root`, the line (or the range end) is past the end of the file. | Re-open the file and cite the real line. The file may have changed since you read it. |

### 11.2 Warnings

| Code | Cause | Fix |
|---|---|---|
| `entity-never-shown` | No step of any flow shows the entity. | Show it where it takes part, or remove it if it plays no role in any feature. It still appears on the Overview map. |
| `finding-unattached` | No step lists the finding. | Add its id to the `findings` of the step where the problem happens, ideally a `FINDING` step. |
| `finding-step-no-failed-packet` | A `FINDING` step has no packet of type `failed`. | Add a `failed` packet on the link where the problem happens. |
| `packet-endpoint-hidden` | A packet's link touches an entity that is not shown by that step of that flow. | Add the entity to `show` on this step or an earlier step of the **same flow**. Remember that each flow starts empty. |
| `goal-uncovered` | No step covers one of the feature's goals. | Add the goal's index to `covers` on the step that answers it, or drop the goal. |
| `no-covers` | No step of the feature declares `covers`. | Add `covers` to the steps that answer each goal. |
| `inferred-with-evidence` | An entity, link or transition is `inferred: true` but cites evidence. | If the evidence proves it, drop `inferred`. If it does not, drop the evidence. |
| `evidence-line-unchecked` | Under `--root`, the evidence file is larger than 5 MB, so it is not read and its line number is not checked. | Cite a smaller source file if there is one. Otherwise the warning is expected; check the line by hand. |

## 12. A minimal valid map

This map passes `validate-map.mjs --strict`. It has one repo, three entities, two links, one feature with
one flow of three steps, and one finding shown on a `FINDING` step.

```json
{
  "version": 1,
  "system": {
    "name": "Notes",
    "summary": "One Express API that stores notes in Postgres.",
    "repos": [{ "id": "api", "path": "api", "stack": "express" }]
  },
  "entities": [
    { "id": "user", "label": "User", "kind": "actor", "inferred": true },
    { "id": "notes-api", "label": "Notes API", "sub": "src/routes/notes.js", "kind": "service", "repo": "api", "evidence": ["src/routes/notes.js:12"] },
    { "id": "db", "label": "Postgres", "sub": "notes", "kind": "database", "repo": "api", "evidence": ["migrations/001_notes.sql:1"] }
  ],
  "links": [
    { "id": "l-user-api", "from": "user", "to": "notes-api", "label": "POST /notes", "kind": "request", "evidence": ["route:POST /notes"] },
    { "id": "l-api-db", "from": "notes-api", "to": "db", "label": "INSERT notes", "kind": "write", "evidence": ["api:src/routes/notes.js:18"] }
  ],
  "chapters": [{
    "id": "01", "title": "Notes", "color": "sand",
    "features": [{
      "id": "create-note", "title": "Create a note", "subtitle": "One request, one write.",
      "level": "Foundations", "minutes": 2, "goals": ["How a note is stored"],
      "hud": [{ "key": "writes", "label": "DB writes" }],
      "flows": [{
        "id": "happy", "title": "Happy path",
        "steps": [
          { "n": 1, "badge": "SETUP", "title": "A user and the API", "body": "The user is signed in.", "show": ["user", "notes-api"], "hud": { "writes": 0 } },
          { "n": 2, "badge": "FLOW", "title": "The note is posted", "body": "`POST /notes` reaches the handler.", "active": ["l-user-api"], "packets": [{ "link": "l-user-api", "type": "request", "label": "POST /notes" }] },
          { "n": 3, "badge": "FINDING", "title": "The body is stored unchecked", "body": "No validation runs before the insert.", "show": ["db"], "active": ["l-api-db"], "packets": [{ "link": "l-api-db", "type": "failed", "label": "INSERT notes" }], "hud": { "writes": 1 }, "findings": ["F-01"], "labels": [{ "at": "db", "text": "no validation", "icon": "✕" }], "rules": [{ "text": "Any JSON body is inserted", "evidence": "api:src/routes/notes.js:18" }], "covers": [0] }
        ]
      }]
    }]
  }],
  "findings": [
    { "id": "F-01", "severity": "med", "title": "Notes are inserted without validation", "category": "missing-server-validation", "evidence": ["api:src/routes/notes.js:18"], "impact": "An empty title or a 5 MB body is stored as is.", "fix": "Validate the body with a schema before the insert and return 422 when it fails." }
  ]
}
```

Without `--root`, the evidence is only format-checked, so this map passes as it is. Under `--root`, the
files it cites must exist.
