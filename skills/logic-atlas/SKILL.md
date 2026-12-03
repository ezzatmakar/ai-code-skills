---
name: logic-atlas
description: Audit the full business and system logic of any existing website, app or backend, split it into features, and render an interactive Logic Atlas — step-by-step isometric flow diagrams per feature plus a whole-system map, in the Designed-to-Scale visual style — with audit findings (bugs, gaps, inconsistent rules, risky flows) shown in place. Use when asked to "audit the logic", "map how the system works", "draw the whole system", "document feature flows", or "explain this codebase end to end". Read-only on source; for C4/arc42 architecture docs use code-architecture-drawer instead.
license: MIT
compatibility: Node 18+ with no dependencies and no network access. The regex surface mapper covers Next.js, Express, Fastify, Hono, Koa and NestJS, GraphQL, Laravel and Filament, WordPress (classic and headless) and Flutter; any other stack is mapped by reading. The atlas is one offline, self-contained HTML file. The browser check prefers the chrome-devtools MCP server or Playwright when either is available. Designed for Claude Code, Codex and OpenCode using the Agent Skills open standard.
metadata:
  author: Ezzat Malak
  version: "1.0.0"
---

# Logic Atlas

Audit the **business and system logic** of an existing project, break it down by feature, and render an
interactive **Logic Atlas**: isometric, steppable flow diagrams for each feature, plus one whole-system
map, in the Designed-to-Scale style. Audit findings appear inside the diagrams, at the step where they
happen.

The project can be anything: Next.js and TypeScript, Laravel and Filament, headless WordPress, a
WordPress theme, Flutter, or several of them at once. The deliverable is a folder, `./logic-atlas/`,
holding the hand-written `logic-map.json` and the files built from it.

This is a **hybrid** skill:

- **The scripts do the mechanical work.** `map-routes.mjs` lists every route, handler, job, webhook, SDK,
  table and state field it can find, each with `file:line`. `validate-map.mjs` checks your map against
  the schema and against itself. `build-atlas.mjs` builds the page, the audit and the Mermaid overview.
- **You do the reading.** You open the code behind each lead, decide what the entities and features are,
  trace each flow hop by hop, audit it, and write `logic-map.json`. The atlas shows exactly what you
  wrote, so its quality is the quality of your reading.

References, loaded as needed:

- [references/stack-adapters.md](references/stack-adapters.md): for each stack, what `map-routes`
  detects, its blind spots, where business rules and state machines live, and what to read by hand. It
  ends with the multi-repo setup.
- [references/audit-playbook.md](references/audit-playbook.md): one section per audit class, with search
  patterns per stack, how to confirm a finding, the fix template and how to show it in a flow, then the
  finding checklist and two worked examples.
- [references/logic-map-schema.md](references/logic-map-schema.md): every object and field of
  `logic-map.json`, the evidence grammar, every validator error and warning with its fix, how the fields
  drive the atlas, the full JSON Schema and a minimal valid map.
- [references/entity-vocabulary.md](references/entity-vocabulary.md): entity kinds and their shapes, how
  to label entities, packet types, link kinds, dashed links and the chapter palette.
- [references/designed-to-scale-style.md](references/designed-to-scale-style.md): the Designed-to-Scale
  visual language that the atlas uses.
- `assets/`: the schema (`logic-map.schema.json`, the source of truth for the map's shape), the atlas
  template and app, and the `scale-ui` kit. `build-atlas.mjs` inlines them; you never edit them for a run.
- `examples/demo/`: a two-repo fake shop (`web/` in Next.js, `api/` in Laravel) with its finished
  `logic-atlas/` folder. Read its `logic-map.json` before you write your first map.

Helpers. Resolve `<skill-directory>` from the loaded skill path. Every script is a zero-dependency Node
ES module, makes no network requests and never executes project files. The first three print their usage
with `--help`.

- `<skill-directory>/scripts/map-routes.mjs <root> [<root> ...] [--repo id=path ...] [--out <file>] [--json]`:
  maps the surface and the data of one or more repos into `surface.json`. `--repo id=path` names a repo
  (repeatable); a positional root gets its folder name as its id. `--out` defaults to
  `./logic-atlas/surface.json` **under the current folder**, so run it from the project root. `--json`
  prints the surface and writes nothing. A file that fails to map is listed in `errors` and skipped; the
  run goes on. Exit codes: `0` mapped, `2` usage error.
- `<skill-directory>/scripts/validate-map.mjs <logic-map.json> [--root <dir>] [--json] [--strict]`: checks
  the map against the schema, then every cross-reference: link endpoints, the ids each step names, HUD
  keys, goal coverage, state machines and evidence. `--root` also checks that every `file:line` evidence
  resolves to a real line under `<dir>`. `--strict` fails on warnings too. `--json` prints
  `{ ok, errors, warnings, stats }`. Exit codes: `0` valid, `1` invalid, `2` usage error.
- `<skill-directory>/scripts/build-atlas.mjs <project-root> [--map <file>] [--date YYYY-MM-DD] [--title <name>]`:
  validates the map in-process, with the project root as the evidence root, then writes `atlas.html`,
  `logic-audit.md` and `overview.mmd` to `<project-root>/logic-atlas/`. Errors stop the build, print the
  report, exit `1` and write nothing; warnings are printed and the build goes on. `--map` defaults to
  `<project-root>/logic-atlas/logic-map.json`, `--date` to today, and `--title` to `system.name`. The same
  map and date always produce byte-identical files.
- `<skill-directory>/scripts/selftest.mjs`: the skill's own offline test suite.

## Ground rules

These four rules come from the skill's specification, word for word:

- **Evidence or it didn't happen.** Every entity, link, rule and step cites `file:line` (or `route`, `migration`, `job`, `webhook`). Mark anything you infer `inferred: true` and show it with a dashed outline.
- **Read before you draw.** No diagram until `logic-map.json` passes `validate_map`.
- **Multi-repo aware.** If the project spans several repos or folders (web, API, dashboard, mobile, CMS), accept a list of roots. Map them as one system and give each node a `repo` field.
- **Read-only.** This skill never edits the audited project's code. It writes only to `./logic-atlas/`.

How they map onto the tools:

- `validate_map` is `scripts/validate-map.mjs`. "Passes" means `--root <project-root> --strict` exits `0`
  with no errors and no warnings.
- The validator enforces evidence on entities, links, rules, state transitions and findings. A step cites
  its evidence through its `rules` (and optionally its own `evidence` list, which the guide panel shows
  as an EVIDENCE list after the rules). Under `--root`, a symlink that resolves outside the project root
  is never read (`evidence-file-missing`), and a file over 5 MB is not line-checked
  (`evidence-line-unchecked` warning). The accepted reference
  prefixes are `route:`, `migration:`, `job:`, `webhook:`, `cron:`, `event:` and `config:`; see
  [the evidence grammar](references/logic-map-schema.md#8-the-evidence-grammar).
- `inferred: true` is allowed on entities, links and state transitions. Inferred entities get a dashed
  outline, and inferred links are drawn dashed. A link with `kind: "async"` is always drawn dashed too,
  in the atlas and in `overview.mmd`, so it needs no `dashed: true`.

The rules this skill adds:

- **Scanner output is a lead, not a finding.** Every `surface.json` item, every `neverSet` state and every
  search hit is a place to read. Open it, trace it, then keep it, correct it or dismiss it. Report how
  many leads you confirmed and how many you dismissed.
- **Never reproduce a secret.** Cite the line that holds a key, token, password or connection string, and
  describe it ("a live Stripe secret key is committed"). Never paste the value into the map, the audit or
  the chat. Use `config:services.stripe.secret`-style evidence for configuration, by key name only.
- **Ask before overwriting `./logic-atlas/`.** If the folder already exists, read its `logic-map.json`
  first; it is evidence, and it may be stale. Ask whether to update it in place, replace it, or write to
  another folder. The scripts overwrite `surface.json`, `atlas.html`, `logic-audit.md` and `overview.mmd`
  without asking, so the check is your job.
- **Edit the map, never the outputs.** `atlas.html`, `logic-audit.md` and `overview.mmd` are rebuilt from
  `logic-map.json` on every build. Fix the map and rebuild.
- **The atlas stays self-contained.** `atlas.html` is one file with inline CSS, JavaScript and data: no
  CDN, no web font download, no remote image, no `fetch`. Never add an external reference to it or to
  the assets.
- **Report limits honestly.** Name what static reading could not see (see "Limits" below), and never claim
  a check ran when it did not.

## Inputs

Settle these first and echo them back:

1. **Roots.** One root (the current repository, by default) or several. For several repos, pick a
   **project root that contains all of them** (their common parent), because the tools never read
   outside the project root. Name each repo with `--repo id=path`: `web`, `api`, `admin`, `mobile`,
   `cms`. See [the multi-repo section](references/stack-adapters.md#10-multi-repo-one-system-across-web-api-dashboard-mobile-and-cms).
2. **Scope.** The whole system (the default), or named features ("checkout and payments only"). With a
   narrow scope, still draw the entities those features touch, and say in the summary what was out of
   scope.
3. **Depth.** The default is **Standard**.
   - **Quick:** the surface and the Overview map, plus the top 3 features (the ones with the most business
     value or risk), with their happy paths.
   - **Standard:** all features, 1–2 flows each (the happy path, plus the most important edge case or an
     audit flow), and the full audit on the traced flows.
   - **Deep:** all features with 1–4 flows each, every state machine with every transition, and every
     audit class in the playbook checked on every hot path.
4. **Output.** `./logic-atlas/` at the project root. Apply the overwrite rule above.

## Outputs

Everything goes to `./logic-atlas/` at the project root. The mapper never scans this folder.

| File | Written by | Content | Who edits it |
|---|---|---|---|
| `surface.json` | `map-routes.mjs` | The leads: repos and stacks, routes, handlers, jobs, cron, webhooks in and out, events, middleware, policies, SDK calls, tables, models and state candidates, each with `file:line`, plus the `errors` list of files that failed to map | Nobody; re-run the mapper |
| `logic-map.json` | You | The source of truth: system, entities, links, chapters, features, flows, steps, state machines and findings | You |
| `atlas.html` | `build-atlas.mjs` | The interactive atlas, one self-contained offline file | Nobody |
| `logic-audit.md` | `build-atlas.mjs` | The system summary, the findings table sorted by severity, a detail block per finding with links to the steps where it appears, and the counts by severity | Nobody |
| `overview.mmd` | `build-atlas.mjs` | A Mermaid flowchart of the whole system, one subgraph per repo, for READMEs and pull requests | Nobody |

The atlas has hash routes that you can link to from a PR or a ticket: `#/{feature}/{flow}/{n}`,
`#/{feature}/{n}` (the feature's first flow), and `#/system/overview`, `#/system/data`,
`#/system/integrations` and `#/system/findings`.

## Severity rubric

Every finding gets one of four severities. Rate the impact on the traced path as it is today, not the
worst imaginable case.

| Severity | Meaning | Examples |
|---|---|---|
| `critical` | Anyone, without special access, can take money, data or control, at scale or irreversibly. | A webhook that marks orders paid without verifying the provider's signature; an unauthenticated route that refunds any order; a live payment secret committed to the repo. |
| `high` | A user can change what they pay or reach another user's data, or money, stock or state goes wrong on a common path. | The API trusts the order total the client sends (demo F-01); retried payment webhooks are processed twice and send a second email (demo F-02); a signed-in user can read any order by id. |
| `med` | Data becomes inconsistent, or a user-visible step fails silently, on a less common path or with a workaround. | A confirmation email failure is swallowed (demo F-03); the order insert and the stock decrements are not in one transaction (demo F-04); the web and the API disagree on a quantity limit. |
| `low` | Performance or hygiene: it costs time or maintenance but gives no wrong result today. | One query per product on the home page (demo F-05); a non-secret fee hard-coded in one place; an unreachable controller method. |

## Procedure

### 1. Map the surface

Run the mapper from the project root:

```bash
cd <project-root>
node <skill-directory>/scripts/map-routes.mjs .                                    # one repo
node <skill-directory>/scripts/map-routes.mjs --repo web=web --repo api=api        # several repos
```

It prints three lines per repo: the stack and frameworks, the item counts by kind, and the tables,
state fields and SDKs it found. Then:

1. **Check the stack line.** A repo detected as `unknown`, or with almost no items, means a wrong root or
   a stack the mapper does not cover. Fix the root, or plan to map that repo by reading.
2. **Load the stack sections.** Open the section of
   [references/stack-adapters.md](references/stack-adapters.md) for each detected stack, and note its
   blind spots; you will read those places by hand.
3. **Read the surface.** Go through `surface.json` → `items` by kind: pages and routes, API endpoints,
   controllers, server actions, GraphQL fields, Filament resources and actions, WordPress hooks, REST
   routes, CPTs and AJAX handlers, Flutter screens, routes and repositories, jobs and cron, webhooks in
   and out, events and listeners, middleware and policies, and SDK calls (payments, maps, SMS, email,
   storage, AI). Open the entry points that matter and confirm what each one is.
4. **Fill the blind spots.** Read the framework bootstrap, router mounts, service providers and anything
   else the adapter lists. Note new surface items with `file:line`; they go into the map like any other.

### 2. Map the data

1. **Stores.** Read `surface.json` → `data.tables` and `data.models`, then the migrations, schemas and
   models themselves. Decide the store entities: one per database, cache, queue, object store or search
   index that a flow uses, not one per table.
2. **Third parties.** Turn `surface.json` → `sdks` into `external` (or `payment`, `push`) entities, but
   only for SDKs you find called on a path. Note installed-but-unused SDKs for the summary.
3. **State machines.** Start from `data.stateCandidates`:
   - `values` are the declared states;
   - `sites` are the lines that set a state, and each one is a transition's evidence;
   - `neverSet` lists declared states that nothing sets, which are `missing-transition` leads.

   For each status field a feature depends on (order status, payment status, subscription state), write a
   `stateMachines` entry with every state and every transition, its trigger and its `file:line`. Mark a
   transition `inferred: true` only when it clearly happens outside the code you can read.

### 3. Cluster into features

1. **Group by user goal.** A feature is the set of routes, jobs and models that serve one goal: *Auth*,
   *Catalog*, *Cart & Checkout*, *Payments*, *Shipping & Zones*, *Offers*, *Notifications*, *Admin*.
2. **Order the chapters along the user journey:** Foundations, then the core flows, then the back office,
   then the integrations. Number chapters `01`, `02`, …, and give each a palette color
   ([entity-vocabulary.md](references/entity-vocabulary.md#5-chapter-palette)).
3. **Define each feature.** Give it an `id` (not `system`, which is reserved), a title, a subtitle, a
   `level`, the reading time in `minutes`, 2–4 `goals` phrased as questions a reader wants answered ("How
   the order total is computed"), and 2–3 `hud` metrics that change along its flows (round trips, DB
   writes, order status).

### 4. Trace flows

For each feature, write **1–4 flows**: the happy path first, then the important edge cases (a declined
payment, a retried webhook, an expired session), then an optional audit flow. Trace each flow in the code
from the first user action to the last side effect, and record every hop as `file:line`.

**A good step is one hop or one decision.** One request crosses one link, one write lands in one store, or
one rule decides which way the flow goes. Two hops are two steps. Within a step:

- **`show`** the entities that appear for the first time. Visibility is cumulative **within a flow**, and
  every flow starts empty, so the first step of each flow shows everything its packets touch.
- **`active`** the links that carry this step's packets, and send one **`packet`** per hop with a short
  label (`POST /orders`, `INSERT order`).
- **`hud`**: set every metric on each flow's first step; later steps set only what changes, and the rest
  carries forward.
- **`changes`**: what the step adds (`+`), modifies (`~`) or removes (`-`) in the system's state.
- **`rules`**: the business rules that decide this step, each with its evidence.
- **`covers`**: the indexes of the goals this step answers. Every goal needs at least one step.
- **`keyIdea`** (optional): one sentence worth remembering.
- **`labels`** (optional): pills such as `SELECT … FROM orders` or `cached · 5 min`.

Start each flow with a `SETUP` step, use `FLOW` (or `SOLUTION`) for the main path and `EDGE` for edge
cases, and end with a `RECAP` step backed by the flow's `recap` table: `question`, `decision` and
`because` for the 2–4 choices that shape the flow. Aim for 4–9 steps per flow. The fields are in
[logic-map-schema.md](references/logic-map-schema.md#54-steps).

### 5. Audit

Work through [references/audit-playbook.md](references/audit-playbook.md) on the flows you traced, hot
paths first. The classes, by `category`:

- `missing-server-validation`: validation missing on the server side.
- `rule-drift`: business rules duplicated, or disagreeing between layers (web, API, mobile).
- `dead-path`: unreachable or dead code paths.
- `race-idempotency`: race conditions and missing idempotency (payments, webhooks, retries).
- `missing-transaction`: missing transactions.
- `n-plus-one`: N+1 queries on hot paths.
- `authorization-gap`: authorization gaps.
- `silent-failure`: silent failures (swallowed exceptions).
- `hard-coded-config`: hard-coded config.
- `missing-transition`: missing state transitions.
- `timezone-currency`: timezone or currency bugs.

Anything else is `other`.

For each confirmed issue, write a finding with `id`, `severity` (the rubric above), `title`, `category`,
`evidence`, `impact` and `fix`, and run the playbook's "Writing a finding" checklist. Then **attach it to
the step where it happens**:

- list its id in that step's `findings`;
- usually add a `FINDING` step (or a whole audit flow), with a `failed` packet on the link where the
  problem occurs and a label with `"icon": "✕"` on the entity at fault.

### 6. Write `logic-map.json` and validate it

Write `./logic-atlas/logic-map.json` following [logic-map-schema.md](references/logic-map-schema.md),
using `examples/demo/logic-atlas/logic-map.json` as a model. Then validate from the project root:

```bash
node <skill-directory>/scripts/validate-map.mjs logic-atlas/logic-map.json --root . --strict
```

Each problem prints as `error [code] /json/pointer: message` or `warning [code] …`. Fix errors from the
top, because an early `schema` error often causes later ones, and re-run **until it prints
`logic-map OK` with no warnings**. Every code and its fix are in
[logic-map-schema.md](references/logic-map-schema.md#11-validator-errors-and-warnings). The usual ones:

- `evidence-file-missing`: a path relative to the wrong folder, or a missing repo prefix.
- `packet-endpoint-hidden`: a flow that does not re-show its entities on its first step.
- `goal-uncovered`: a goal that no step's `covers` names.

Do not weaken the map to pass: if a line cannot be found, re-read the code, or mark the element
`inferred: true`.

### 7. Build the outputs

```bash
node <skill-directory>/scripts/build-atlas.mjs .
```

Add `--title <name>` when `system.name` is not the product name, and `--date YYYY-MM-DD` for a
reproducible build. The build runs the same validation; if the map has errors it prints them, writes
nothing and exits `1`. On success it prints six lines: the project, generator and date; the counts of
features, flows, steps, entities and links; the findings by severity; and the three files it wrote.

### 8. Verify, then summarize

**Browser check, when a browser tool is available.** Prefer the chrome-devtools MCP server, then
Playwright. Open `file://<absolute path>/logic-atlas/atlas.html` and check:

1. **It renders.** Take a screenshot of the first screen. The sidebar, the lesson header, the HUD, the
   stage and the guide panel are all visible.
2. **The console is clean.** List the console messages; there must be no errors.
3. **One flow steps through.** Press the right arrow key through one whole flow, preferably one with a
   `FINDING` step. Check that entities appear, packets move, the failed packet stops with a red ✕, and the
   HUD and the timeline update. `R` replays the step and Space pauses it.
4. **Both themes work.** Click `#theme-toggle`, take a second screenshot, and check that the stage and the
   panels switch.
5. **The drawer works.** Resize the viewport below 900px wide, click `#hamburger`, check that the chapter
   drawer opens over a backdrop, and close it again.

Optionally, open ⌘K or Ctrl+K search and the `#/system/findings` view.

If no browser tool is available, say plainly that the atlas was **not verified in a browser**. The build
checks the map, not the rendering. Never report a screenshot you did not take.

**Summary.** Print exactly these five lines in chat, then the limits:

```text
<system name> · <repo id (stack), …> · depth <Quick|Standard|Deep>
features <n> · flows <n> · steps <n> · entities <n> · links <n>
findings <n> (critical <n>, high <n>, med <n>, low <n>) · leads confirmed <n> · dismissed <n>
top fix: <the highest-severity finding's one-line fix, with file:line>
atlas: <path to atlas.html> · browser check: <passed | not run, and why>
```

After the five lines, list the limits that apply to this project, the parts that were out of scope, and
any SDKs that are installed but never called.

## How findings appear in the atlas

A finding shows up in five places, all driven by `logic-map.json`:

- **The `FINDING` step.**
  - Its badge is rust-colored.
  - The guide panel shows a card per finding with its severity, impact, fix and evidence chips.
  - The step's title, body and rules explain what goes wrong at that hop.
  - Any step can list findings (a `FLOW` step on the happy path, for example), and gets the same cards.
- **The failed packet.** A packet of type `failed` travels only to the middle of its link, stops, and
  turns into a red disc with a white ✕: the request that should not have gone through, or the write that
  can fail. The legend under the stage lists it.
- **The rust note.** On a step that lists findings, a label with `"icon": "✕"` is drawn rust-colored
  (`trusts client total`, `no event-id check`). When the step has a failed packet, the note is placed
  beside the packet's marker; otherwise it stays next to its entity. If a `FINDING` step has a failed
  packet but no such label, the atlas adds a note itself, with the first finding's title.
- **The recap table.** When a `RECAP` step lists findings, its table switches from
  QUESTION | DECISION | BECAUSE to **FINDING | WHERE | FIX**.
- **The Audit findings view.** Whole System → Audit findings (`#/system/findings`) shows:
  - the counts by severity;
  - every finding sorted by severity, with its first evidence and a link to the first step that shows it;
  - its fix.

  On the Whole System views, the HUD's findings box gets a rust border when there is any critical or high
  finding.

`logic-audit.md` lists the same findings with links into the atlas (`atlas.html#/checkout/audit/1`), and
⌘K search finds them by id, title, category or evidence.

## Limits

State the ones that apply in the summary:

- **Static analysis only.** The skill reads code; it does not run it. Nothing is measured, so latencies,
  query counts and HUD values are what the code implies, not what production does.
- **No runtime traces.** There are no logs, APM spans or database contents. Behavior that depends on data
  (feature flags stored in the database, CMS-driven rules, per-tenant settings) is invisible unless you
  find the code that reads it.
- **Blind spots in the code itself:**
  - dynamic routing (routes built from variables, config or the database);
  - reflection and string-built calls (`call_user_func`, `$this->{$method}`, dynamic hook names);
  - dependency injection containers and framework autowiring;
  - configuration that is only resolved at run time;
  - infrastructure outside the repos (queues, gateways, CDNs, cron on the server).
- **The mapper is regex-based.** It finds leads by pattern, misses what does not match, and can report
  false positives. Its per-stack blind spots are in
  [references/stack-adapters.md](references/stack-adapters.md).
- **Inferred elements are dashed.** Anything marked `inferred: true` (an entity, a link or a state
  transition) was deduced, not read. The atlas draws it with a dashed outline or a dashed line, and the
  summary should say how many there are.
