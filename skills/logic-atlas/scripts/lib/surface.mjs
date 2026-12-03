// Regex-based surface extractors (spec section 2.3, step 1).
//
// Every extractor is a pure function extractX(file, text) that returns a list
// of items { kind, name, method?, path?, file, line, detail? }. `file` is the
// root-relative path with forward slashes and is used both for the output and
// for path-based rules (a Next.js route comes from its folder path). The
// mapper in map-routes.mjs decides which extractors run on which file.
//
// These are leads, not findings: a regex cannot follow imports, resolve
// variables or evaluate code. The agent reads the code behind every lead.

import { lineIndex, matchBracket, stripComments, stringList, firstString, valueAt, singularize, trimLine } from "./text.mjs";
import { sdkForPackage, sdkForNamespace, sdkForUrl } from "./sdks.mjs";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const WEBHOOK_RE = /webhook|callback|\bipn\b|\/ipn|ipn\//i;

const basename = (s) => String(s).split("\\").pop();
const joinPath = (...parts) => {
  const joined = parts.filter((p) => p !== undefined && p !== null && p !== "").join("/").replace(/\/{2,}/g, "/");
  let out = joined.startsWith("/") ? joined : `/${joined}`;
  if (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
};

// Turns a route item into a webhook-in item when its path or handler says so.
// The handler is the first " · " segment of detail; later segments (middleware,
// permission_callback) are notes and must not count.
export function markWebhooks(items) {
  return items.map((it) => {
    if (!["route", "api", "wp-rest"].includes(it.kind)) return it;
    if (!WEBHOOK_RE.test(`${it.path || ""} ${String(it.detail || "").split(" · ")[0]}`)) return it;
    return { ...it, kind: "webhook-in", detail: [`${it.kind}`, it.detail].filter(Boolean).join(" · ") };
  });
}

// Reads a chain of "->name(args)" calls (PHP) or ".name(args)" calls (JS/Dart)
// that starts at `from`. Returns [{ name, args }].
function readTail(text, from, { php = true } = {}) {
  const calls = [];
  let i = from;
  const re = php ? /^\s*->\s*(\w+)\s*\(/ : /^\s*\.\s*(\w+)\s*\(/;
  for (;;) {
    const m = re.exec(text.slice(i, i + 200));
    if (!m) break;
    const open = i + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: php });
    if (close === -1) break;
    calls.push({ name: m[1], args: text.slice(open + 1, close) });
    i = close + 1;
  }
  return calls;
}

// ---------------------------------------------------------------- Next.js

function appSegments(file) {
  const segs = file.split("/");
  const at = segs.indexOf("app");
  if (at === -1) return null;
  return { prefix: segs.slice(0, at), rest: segs.slice(at + 1) };
}

// "app/(shop)/orders/[id]/page.tsx" -> "/orders/[id]"; null for private folders.
export function nextAppRoute(file) {
  const parts = appSegments(file);
  if (!parts) return null;
  const segs = parts.rest.slice(0, -1);
  const out = [];
  for (let seg of segs) {
    if (seg.startsWith("_")) return null; // private folder
    if (/^\(.*\)$/.test(seg) && !/^\(\.+\)/.test(seg)) continue; // route group
    if (seg.startsWith("@")) continue; // parallel route slot
    seg = seg.replace(/^\(\.+\)/, ""); // intercepting route marker
    if (seg) out.push(seg);
  }
  return joinPath(...out);
}

// "pages/orders/[id].tsx" -> "/orders/[id]"; "pages/index.tsx" -> "/".
export function nextPagesRoute(file) {
  const m = /^(?:src\/)?pages\/(.+)\.(?:tsx|ts|jsx|js|mdx)$/.exec(file);
  if (!m) return null;
  const segs = m[1].split("/");
  if (segs.some((s) => s.startsWith("_"))) return null; // _app, _document, _error, private
  if (segs[segs.length - 1] === "index") segs.pop();
  return joinPath(...segs);
}

export function extractNext(file, raw, { pagesRouter = true } = {}) {
  const items = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  const name = file.split("/").pop();

  // App Router pages and route handlers.
  if (/^page\.(tsx|ts|jsx|js|mdx)$/.test(name) && appSegments(file)) {
    const route = nextAppRoute(file);
    if (route) {
      const def = /export\s+default\s+(?:async\s+)?function\s*(\w*)|export\s+default\s+(\w+)/.exec(text);
      const client = /^\s*(['"])use client\1/.test(text);
      items.push({ kind: "page", name: route, path: route, file, line: def ? line(def.index) : 1, detail: client ? "client component" : "server component" });
    }
  }
  if (/^route\.(ts|js|tsx|jsx)$/.test(name) && appSegments(file)) {
    const route = nextAppRoute(file);
    if (route) {
      const seen = new Set();
      const re = new RegExp(`export\\s+(?:async\\s+)?function\\s+(${HTTP_METHODS.join("|")})\\b|export\\s+const\\s+(${HTTP_METHODS.join("|")})\\s*=`, "g");
      let m;
      while ((m = re.exec(text))) {
        const method = m[1] || m[2];
        if (seen.has(method)) continue;
        seen.add(method);
        items.push({ kind: "api", name: `${method} ${route}`, method, path: route, file, line: line(m.index), detail: "route handler" });
      }
      const reexport = /export\s*\{([^}]*)\}/g;
      while ((m = reexport.exec(text))) {
        for (const part of m[1].split(",")) {
          const alias = part.trim().split(/\s+as\s+/).pop();
          if (HTTP_METHODS.includes(alias) && !seen.has(alias)) {
            seen.add(alias);
            items.push({ kind: "api", name: `${alias} ${route}`, method: alias, path: route, file, line: line(m.index), detail: "route handler" });
          }
        }
      }
    }
  }

  // Pages Router.
  if (pagesRouter) {
    const route = nextPagesRoute(file);
    if (route) {
      if (route === "/api" || route.startsWith("/api/")) {
        const methods = new Set();
        const re = /req\.method\s*[!=]==?\s*(['"])(\w+)\1|case\s+(['"])(GET|POST|PUT|PATCH|DELETE)\3\s*:/g;
        let m;
        while ((m = re.exec(text))) methods.add((m[2] || m[4]).toUpperCase());
        const def = /export\s+default/.exec(text);
        const at = def ? line(def.index) : 1;
        if (!methods.size) items.push({ kind: "api", name: `ANY ${route}`, method: "ANY", path: route, file, line: at, detail: "pages api route" });
        for (const method of [...methods].sort()) items.push({ kind: "api", name: `${method} ${route}`, method, path: route, file, line: at, detail: "pages api route" });
      } else if (/\.(tsx|jsx|js|mdx)$/.test(file)) {
        const def = /export\s+default/.exec(text);
        items.push({ kind: "page", name: route, path: route, file, line: def ? line(def.index) : 1, detail: "pages router" });
      }
    }
  }

  // Middleware.
  if (/^(?:src\/)?middleware\.(ts|js)$/.test(file)) {
    const def = /export\s+(?:async\s+)?function\s+middleware\b|export\s+default/.exec(text);
    // The matcher value is read with a bracket scanner that skips strings, so
    // a "]" inside a pattern such as '/((?!api|_next\\/static).*)' does not end it.
    const key = /matcher\s*:/.exec(text);
    const matcher = key ? valueAt(text, key.index + key[0].length) : null;
    items.push({ kind: "middleware", name: "middleware", file, line: def ? line(def.index) : 1, detail: matcher ? `matcher: ${stringList(matcher).join(", ")}` : "every route" });
  }

  // Server actions: a 'use server' file exports actions; an inline directive marks one function.
  if (/\.(ts|tsx|js|jsx)$/.test(file)) {
    if (/^\s*(['"])use server\1/.test(text)) {
      const re = /export\s+(?:default\s+)?async\s+function\s+(\w+)|export\s+const\s+(\w+)\s*=\s*async\b/g;
      let m;
      while ((m = re.exec(text))) items.push({ kind: "server-action", name: m[1] || m[2], file, line: line(m.index), detail: "'use server' file" });
    }
    const inline = /async\s+function\s+(\w+)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*(['"])use server\2/g;
    let m;
    while ((m = inline.exec(text))) items.push({ kind: "server-action", name: m[1], file, line: line(m.index), detail: "inline 'use server'" });
  }
  return items;
}

// ---------------------------------------------------------------- Express, Fastify, Hono, Koa

// Receivers that are HTTP clients, not routers.
const CLIENT_RECEIVERS = new Set(["axios", "http", "https", "fetch", "client", "api", "request", "superagent", "ky", "got", "$http", "httpClient", "instance", "res", "response", "map", "cache", "params", "searchParams", "headers", "cookies", "store", "storage", "localStorage", "sessionStorage", "redis", "db", "prisma"]);

export function extractNodeRoutes(file, raw) {
  const items = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  const re = /\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete|all|options|head)\(\s*(['"`])(\/[^'"`]*)\3/g;
  let m;
  while ((m = re.exec(text))) {
    if (CLIENT_RECEIVERS.has(m[1])) continue;
    const method = m[2] === "all" ? "ANY" : m[2].toUpperCase();
    items.push({ kind: "route", name: `${method} ${m[4]}`, method, path: m[4], file, line: line(m.index), detail: `${m[1]}.${m[2]}` });
  }
  // fastify.route({ method: 'POST', url: '/x' })
  const routeObj = /\.route\(\s*\{/g;
  while ((m = routeObj.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    const body = close === -1 ? "" : text.slice(open, close);
    const method = /method\s*:\s*(['"])(\w+)\1/.exec(body);
    const url = /(?:url|path)\s*:\s*(['"])([^'"]+)\1/.exec(body);
    if (method && url) {
      items.push({ kind: "route", name: `${method[2].toUpperCase()} ${url[2]}`, method: method[2].toUpperCase(), path: url[2], file, line: line(m.index), detail: "route({ ... })" });
    }
  }
  return items;
}

// ---------------------------------------------------------------- NestJS

export function extractNest(file, raw) {
  const items = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  const ctrlRe = /@Controller\(\s*(?:(['"])([^'"]*)\1|\{[^}]*?path\s*:\s*(['"])([^'"]*)\3[^}]*\})?\s*\)\s*(?:@\w+\((?:[^()]|\([^()]*\))*\)\s*)*export\s+(?:default\s+)?class\s+(\w+)[^{]*\{/g;
  let c;
  while ((c = ctrlRe.exec(text))) {
    const prefix = c[2] ?? c[4] ?? "";
    const cls = c[5];
    const open = c.index + c[0].length - 1;
    const close = matchBracket(text, open);
    const body = text.slice(open, close === -1 ? text.length : close);
    items.push({ kind: "controller", name: cls, file, line: line(c.index), detail: `@Controller('${prefix}')` });
    const mRe = /@(Get|Post|Put|Patch|Delete|All|Options|Head)\(\s*(?:(['"])([^'"]*)\2)?\s*\)/g;
    let mm;
    while ((mm = mRe.exec(body))) {
      const after = body.slice(mm.index + mm[0].length, mm.index + mm[0].length + 400);
      const fn = /^(?:\s*@\w+(?:\((?:[^()]|\([^()]*\))*\))?)*\s*(?:public\s+|private\s+|protected\s+)?(?:async\s+)?(\w+)\s*\(/.exec(after);
      const method = mm[1] === "All" ? "ANY" : mm[1].toUpperCase();
      const route = joinPath(prefix, mm[3] || "");
      items.push({ kind: "api", name: `${method} ${route}`, method, path: route, file, line: line(open + mm.index), detail: `${cls}.${fn ? fn[1] : "?"}` });
    }
  }
  return items;
}

// ---------------------------------------------------------------- GraphQL

// Identifiers at depth 0 of a brace body that are followed by "(" or ":".
function topLevelKeys(body) {
  const keys = [];
  let depth = 0;
  let atStart = true;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const close = matchBracketString(body, i);
      i = close;
      atStart = false;
      continue;
    }
    if ("{([".includes(ch)) { depth += 1; atStart = false; continue; }
    if ("})]".includes(ch)) { depth -= 1; atStart = false; continue; }
    if (depth === 0 && (ch === "," || ch === "\n" || ch === ";")) { atStart = true; continue; }
    if (depth === 0 && atStart && /[A-Za-z_$]/.test(ch)) {
      const m = /^(?:async\s+)?([A-Za-z_$][\w$]*)\s*(\(|:)/.exec(body.slice(i));
      if (m) keys.push({ name: m[1], offset: i });
      atStart = false;
      continue;
    }
    if (!/\s/.test(ch)) atStart = false;
  }
  return keys;
}
function matchBracketString(text, start) {
  const q = text[start];
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === "\\") { i += 1; continue; }
    if (text[i] === q) return i;
  }
  return text.length;
}

export function extractGraphql(file, raw) {
  const items = [];
  const isSdl = /\.(graphql|gql)$/.test(file);
  const text = isSdl ? raw.replace(/#[^\n]*/g, (s) => " ".repeat(s.length)) : stripComments(raw);
  const line = lineIndex(text);
  // SDL: type Query { field(args): Type }
  const sdl = /\b(?:extend\s+)?type\s+(Query|Mutation|Subscription)\s*\{/g;
  let m;
  while ((m = sdl.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    if (close === -1) continue;
    const body = text.slice(open + 1, close);
    let depth = 0;
    let offset = open + 1;
    for (const ln of body.split("\n")) {
      if (depth === 0) {
        const f = /^\s*(\w+)\s*[(:]/.exec(ln);
        if (f) items.push({ kind: "graphql", name: `${m[1]}.${f[1]}`, method: m[1], file, line: line(offset), detail: "schema" });
      }
      for (const ch of ln) { if (ch === "(") depth += 1; else if (ch === ")") depth -= 1; }
      offset += ln.length + 1;
    }
  }
  if (isSdl) return items;
  // Resolver maps: Query: { field() {...}, other: ... }
  const res = /\b(Query|Mutation|Subscription)\s*:\s*\{/g;
  while ((m = res.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    if (close === -1) continue;
    for (const key of topLevelKeys(text.slice(open + 1, close))) {
      items.push({ kind: "graphql", name: `${m[1]}.${key.name}`, method: m[1], file, line: line(open + 1 + key.offset), detail: "resolver" });
    }
  }
  // NestJS / TypeGraphQL decorators.
  const deco = /@(Query|Mutation|Subscription)\((?:[^()]|\([^()]*\))*\)\s*(?:@\w+\((?:[^()]|\([^()]*\))*\)\s*)*(?:async\s+)?(\w+)\s*\(/g;
  while ((m = deco.exec(text))) items.push({ kind: "graphql", name: `${m[1]}.${m[2]}`, method: m[1], file, line: line(m.index), detail: "resolver decorator" });
  return items;
}

// ---------------------------------------------------------------- Laravel routes

const RESOURCE_ACTIONS = [
  ["index", "GET", ""], ["create", "GET", "/create"], ["store", "POST", ""], ["show", "GET", "/{p}"],
  ["edit", "GET", "/{p}/edit"], ["update", "PUT", "/{p}"], ["update", "PATCH", "/{p}"], ["destroy", "DELETE", "/{p}"],
];

function parseAction(args, groupController) {
  let m = /\[\s*\\?([\w\\]+)::class\s*,\s*(['"])(\w+)\2\s*\]/.exec(args);
  if (m) return `${basename(m[1])}@${m[3]}`;
  m = /(['"])\\?([\w\\]+)@(\w+)\1/.exec(args);
  if (m) return `${basename(m[2])}@${m[3]}`;
  m = /^\s*\\?([\w\\]+)::class\s*$/.exec(args);
  if (m) return `${basename(m[1])}@__invoke`;
  m = /^\s*(['"])(\w+)\1\s*$/.exec(args);
  if (m && groupController) return `${groupController}@${m[2]}`;
  if (/^\s*(?:static\s+)?(?:function|fn)\b/.test(args)) return "closure";
  return trimLine(args, 60) || null;
}

// Splits call arguments at top-level commas.
function splitArgs(args) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < args.length; i += 1) {
    const ch = args[i];
    if (ch === "'" || ch === '"') {
      const end = matchBracketString(args, i);
      cur += args.slice(i, end + 1);
      i = end;
      continue;
    }
    if ("([{".includes(ch)) depth += 1;
    if (")]}".includes(ch)) depth -= 1;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim());
}

function groupAttrs(chain) {
  const attrs = { prefix: [], middleware: [], controller: null, name: null };
  for (const call of chain) {
    if (call.name === "prefix") attrs.prefix.push(firstString(call.args) || "");
    if (call.name === "middleware") attrs.middleware.push(...stringList(call.args));
    if (call.name === "controller") {
      const m = /([\w\\]+)::class/.exec(call.args);
      if (m) attrs.controller = basename(m[1]);
    }
    if (call.name === "name") attrs.name = firstString(call.args);
  }
  return attrs;
}

export function extractLaravelRoutes(file, raw) {
  const items = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  const kindBase = /(^|\/)routes\/api\.php$/.test(file) ? "api" : "route";

  // Groups: Route::prefix()->middleware()->group(function () { ... }) and
  // Route::group(['prefix' => ..., 'middleware' => ...], function () { ... }).
  const groups = [];
  const gRe = /\bRoute::(\w+)\s*\(/g;
  let m;
  while ((m = gRe.exec(text))) {
    const firstOpen = m.index + m[0].length - 1;
    const firstClose = matchBracket(text, firstOpen, { hashComments: true });
    if (firstClose === -1) continue;
    const chain = [{ name: m[1], args: text.slice(firstOpen + 1, firstClose) }, ...readTail(text, firstClose + 1)];
    const groupCall = chain.find((c) => c.name === "group");
    if (!groupCall) continue;
    let attrs;
    if (m[1] === "group") {
      const arr = chain[0].args;
      attrs = { prefix: [], middleware: [], controller: null };
      const p = /(['"])prefix\1\s*=>\s*(['"])([^'"]*)\2/.exec(arr);
      if (p) attrs.prefix.push(p[3]);
      const mwKey = /(['"])middleware\1\s*=>/.exec(arr);
      const mw = mwKey ? valueAt(arr, mwKey.index + mwKey[0].length) : null;
      if (mw) attrs.middleware.push(...stringList(mw));
    } else {
      attrs = groupAttrs(chain.filter((c) => c.name !== "group"));
    }
    // The group body is the closure's braces inside the group call.
    const gArgsAt = text.indexOf(groupCall.args, firstOpen);
    const brace = text.indexOf("{", gArgsAt);
    const end = brace === -1 ? -1 : matchBracket(text, brace, { hashComments: true });
    if (brace !== -1 && end !== -1) groups.push({ start: brace, end, ...attrs });
  }
  const groupsAt = (pos) => groups.filter((g) => g.start < pos && pos < g.end).sort((a, b) => a.start - b.start);

  // Route definitions, with an optional chain before the verb.
  const rRe = /\bRoute::((?:\w+\s*\((?:[^()]|\([^()]*\))*\)\s*->\s*)*)(get|post|put|patch|delete|options|any|match|resource|apiResource|view|redirect|permanentRedirect)\s*\(/g;
  while ((m = rRe.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    if (close === -1) continue;
    const verb = m[2];
    const args = splitArgs(text.slice(open + 1, close));
    const pre = [];
    const preRe = /(\w+)\s*\(((?:[^()]|\([^()]*\))*)\)/g;
    let p;
    while ((p = preRe.exec(m[1]))) pre.push({ name: p[1], args: p[2] });
    const tail = readTail(text, close + 1);
    const own = groupAttrs([...pre, ...tail]);
    const enclosing = groupsAt(m.index);
    const prefix = enclosing.flatMap((g) => g.prefix);
    const middleware = [...enclosing.flatMap((g) => g.middleware), ...own.middleware];
    const controller = own.controller || [...enclosing].reverse().map((g) => g.controller).find(Boolean) || null;
    const at = line(m.index);
    const extra = [];
    if (middleware.length) extra.push(`middleware: ${[...new Set(middleware)].join(", ")}`);
    if (own.name) extra.push(`name: ${own.name}`);
    const push = (method, routePath, handler) => {
      const full = joinPath(...prefix, ...own.prefix, routePath);
      items.push({ kind: kindBase, name: `${method} ${full}`, method, path: full, file, line: at, detail: [handler, ...extra].filter(Boolean).join(" · ") || undefined });
    };
    if (verb === "resource" || verb === "apiResource") {
      const resName = firstString(args[0]);
      const ctrl = /([\w\\]+)::class/.exec(args[1] || "");
      if (!resName) continue;
      const only = tail.find((c) => c.name === "only");
      const except = tail.find((c) => c.name === "except");
      const onlySet = only ? new Set(stringList(only.args)) : null;
      const exceptSet = except ? new Set(stringList(except.args)) : new Set();
      const segs = resName.split(".");
      const base = segs.map((s, i) => (i < segs.length - 1 ? `${s}/{${singularize(s).replace(/-/g, "_")}}` : s)).join("/");
      const param = `{${singularize(segs[segs.length - 1]).replace(/-/g, "_")}}`;
      for (const [action, method, suffix] of RESOURCE_ACTIONS) {
        if (verb === "apiResource" && (action === "create" || action === "edit")) continue;
        if (onlySet && !onlySet.has(action)) continue;
        if (exceptSet.has(action)) continue;
        push(method, `${base}${suffix.replace("{p}", param)}`, ctrl ? `${basename(ctrl[1])}@${action}` : action);
      }
      continue;
    }
    if (verb === "match") {
      const methods = stringList(args[0] || "").map((s) => s.toUpperCase());
      const routePath = firstString(args[1]);
      if (routePath === null) continue;
      const handler = parseAction(args.slice(2).join(", "), controller);
      for (const method of methods) push(method, routePath, handler);
      continue;
    }
    const routePath = firstString(args[0]);
    if (routePath === null) continue;
    if (verb === "view") { push("GET", routePath, `view: ${firstString(args[1]) || "?"}`); continue; }
    if (verb === "redirect" || verb === "permanentRedirect") { push("GET", routePath, `redirect: ${firstString(args[1]) || "?"}`); continue; }
    push(verb === "any" ? "ANY" : verb.toUpperCase(), routePath, parseAction(args.slice(1).join(", "), controller));
  }
  return items;
}

// ---------------------------------------------------------------- Laravel classes, scheduler, Filament

const LARAVEL_DIRS = [
  { re: /(^|\/)app\/Http\/Controllers\//, kind: "controller" },
  { re: /(^|\/)app\/Jobs\//, kind: "job" },
  { re: /(^|\/)app\/Events\//, kind: "event" },
  { re: /(^|\/)app\/Listeners\//, kind: "listener" },
  { re: /(^|\/)app\/Policies\//, kind: "policy" },
  { re: /(^|\/)app\/Http\/Middleware\//, kind: "middleware" },
];

export function extractLaravelClasses(file, raw) {
  const items = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  const dir = LARAVEL_DIRS.find((d) => d.re.test(file));
  if (dir) {
    const cls = /^[ \t]*(abstract\s+|final\s+)?class\s+(\w+)([^{]*)\{/m.exec(text);
    if (cls && !cls[1]?.includes("abstract")) {
      const name = cls[2];
      const classLine = line(cls.index + cls[0].search(/\S/));
      const open = cls.index + cls[0].length - 1;
      const close = matchBracket(text, open, { hashComments: true });
      const body = text.slice(open, close === -1 ? text.length : close);
      const methods = [];
      const mRe = /public\s+(?:static\s+)?function\s+(\w+)\s*\(([^)]*)\)/g;
      let mm;
      while ((mm = mRe.exec(body))) methods.push({ name: mm[1], params: mm[2], line: line(open + mm.index) });
      if (dir.kind === "controller") {
        for (const meth of methods) {
          if (["__construct", "middleware", "callAction"].includes(meth.name)) continue;
          items.push({ kind: "controller", name: `${name}@${meth.name}`, file, line: meth.line });
        }
      } else if (dir.kind === "job") {
        items.push({ kind: "job", name, file, line: classLine, detail: /ShouldQueue/.test(cls[3]) ? "queued (ShouldQueue)" : "sync" });
      } else if (dir.kind === "listener") {
        const handle = methods.find((x) => x.name === "handle");
        const evt = handle && /([\w\\]+)\s+\$\w+/.exec(handle.params);
        items.push({ kind: "listener", name, file, line: classLine, detail: [evt ? `handles ${basename(evt[1])}` : null, /ShouldQueue/.test(cls[3]) ? "queued" : null].filter(Boolean).join(" · ") || undefined });
      } else if (dir.kind === "policy") {
        items.push({ kind: "policy", name, file, line: classLine, detail: methods.filter((x) => x.name !== "__construct").map((x) => x.name).join(", ") || undefined });
      } else {
        items.push({ kind: dir.kind, name, file, line: classLine });
      }
    }
  }
  // Gates and explicit listener registrations anywhere.
  let m;
  const gate = /\bGate::define\(\s*(['"])([^'"]+)\1/g;
  while ((m = gate.exec(text))) items.push({ kind: "policy", name: m[2], file, line: line(m.index), detail: "Gate::define" });
  const listen = /\bEvent::listen\(\s*\\?([\w\\]+)::class\s*,\s*\[?\s*\\?([\w\\]+)::class/g;
  while ((m = listen.exec(text))) items.push({ kind: "listener", name: basename(m[2]), file, line: line(m.index), detail: `handles ${basename(m[1])}` });
  return items;
}

export function extractLaravelSchedule(file, raw) {
  const items = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  const re = /(?:\bSchedule::|\$schedule\s*->\s*)(call|job|command|exec)\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    if (close === -1) continue;
    const args = text.slice(open + 1, close);
    const tail = readTail(text, close + 1);
    let name;
    if (m[1] === "job") {
      const j = /new\s+\\?([\w\\]+)|\\?([\w\\]+)::class/.exec(args);
      name = j ? basename(j[1] || j[2]) : "job";
    } else if (m[1] === "command") {
      const c = /\\?([\w\\]+)::class/.exec(args);
      name = c ? basename(c[1]) : firstString(args) || "command";
    } else if (m[1] === "exec") {
      name = firstString(args) || "exec";
    } else {
      name = "closure";
    }
    const named = tail.find((c) => c.name === "name" || c.name === "description");
    if (named && firstString(named.args)) name = m[1] === "call" ? firstString(named.args) : `${name} (${firstString(named.args)})`;
    const freq = tail.filter((c) => !["name", "description", "withoutOverlapping", "onOneServer", "runInBackground", "evenInMaintenanceMode"].includes(c.name))
      .map((c) => `${c.name}(${trimLine(c.args, 30)})`);
    items.push({ kind: "cron", name, file, line: line(m.index), detail: [`Schedule ${m[1]}`, ...freq].join(" · ") });
  }
  return items;
}

export function extractFilament(file, raw) {
  const items = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  if (/(^|\/)app\/Filament\/(.*\/)?Resources\/\w+Resource\.php$/.test(file)) {
    const cls = /class\s+(\w+Resource)\b/.exec(text);
    const model = /\$model\s*=\s*\\?([\w\\]+)::class/.exec(text);
    if (cls) items.push({ kind: "filament-resource", name: cls[1], file, line: line(cls.index), detail: model ? `model ${basename(model[1])}` : undefined });
  }
  if (/(^|\/)app\/Filament\//.test(file) || /\bFilament\\/.test(text)) {
    const re = /\b(\w*Action)::make\(\s*(['"])([^'"]+)\2/g;
    let m;
    while ((m = re.exec(text))) items.push({ kind: "filament-action", name: m[3], file, line: line(m.index), detail: m[1] });
  }
  return items;
}

// ---------------------------------------------------------------- WordPress

function wpCallback(args) {
  const a = String(args).trim();
  let m = /^\[\s*\$this\s*,\s*(['"])(\w+)\1\s*\]/.exec(a) || /^array\(\s*\$this\s*,\s*(['"])(\w+)\1\s*\)/.exec(a);
  if (m) return `$this->${m[2]}`;
  m = /^\[\s*\\?([\w\\]+)::class\s*,\s*(['"])(\w+)\2\s*\]/.exec(a) || /^(?:\[|array\()\s*(['"])([\w\\]+)\1\s*,\s*(['"])(\w+)\3/.exec(a);
  if (m) return m.length === 4 ? `${basename(m[1])}::${m[3]}` : `${basename(m[2])}::${m[4]}`;
  m = /^(['"])([\w\\:]+)\1/.exec(a);
  if (m) return m[2];
  if (/^(?:static\s+)?(?:function|fn)\b/.test(a)) return "closure";
  return trimLine(a, 40);
}

const WP_METHODS = { READABLE: "GET", CREATABLE: "POST", EDITABLE: "POST, PUT, PATCH", DELETABLE: "DELETE", ALLMETHODS: "ANY" };

export function extractWordPress(file, raw) {
  const items = [];
  const text = stripComments(raw, { hashComments: true });
  const line = lineIndex(text);
  let m;
  const rest = /\bregister_rest_route\s*\(/g;
  while ((m = rest.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    if (close === -1) continue;
    const args = splitArgs(text.slice(open + 1, close));
    const ns = firstString(args[0]);
    const route = firstString(args[1]);
    if (ns === null || route === null) continue;
    const opts = args.slice(2).join(", ");
    let methods = "GET";
    const mm = /(['"])methods\1\s*=>\s*(?:(['"])([^'"]+)\2|\\?WP_REST_Server::(\w+)|(\[[^\]]*\]|array\([^)]*\)))/.exec(opts);
    if (mm) methods = mm[3] ? mm[3].toUpperCase() : mm[4] ? WP_METHODS[mm[4]] || mm[4] : stringList(mm[5]).map((s) => s.toUpperCase()).join(", ");
    const valueOf = (key) => {
      const at = new RegExp(`(['"])${key}\\1\\s*=>\\s*`).exec(opts);
      return at ? wpCallback(splitArgs(opts.slice(at.index + at[0].length))[0] || "") : null;
    };
    const cb = valueOf("callback");
    const permText = valueOf("permission_callback");
    const full = joinPath(ns, route);
    const detail = [cb, !permText ? "no permission_callback" : permText === "__return_true" ? "public (__return_true)" : `permission: ${permText}`].filter(Boolean).join(" · ");
    for (const method of methods.split(/\s*,\s*/)) {
      items.push({ kind: "wp-rest", name: `${method} ${full}`, method, path: full, file, line: line(m.index), detail });
    }
  }
  const hooks = /\badd_(action|filter)\s*\(\s*(['"])([^'"]+)\2\s*,\s*/g;
  while ((m = hooks.exec(text))) {
    const hook = m[3];
    const cb = wpCallback(text.slice(m.index + m[0].length, m.index + m[0].length + 200));
    const at = line(m.index);
    const ajax = /^wp_ajax_(nopriv_)?(.+)$/.exec(hook);
    if (ajax) items.push({ kind: "wp-ajax", name: ajax[2], file, line: at, detail: `${ajax[1] ? "logged-out (nopriv)" : "logged-in"} → ${cb}` });
    else items.push({ kind: "wp-hook", name: hook, file, line: at, detail: `${m[1]} → ${cb}` });
  }
  const cpt = /\bregister_post_type\s*\(\s*(['"])([^'"]+)\1/g;
  while ((m = cpt.exec(text))) items.push({ kind: "wp-cpt", name: m[2], file, line: line(m.index) });
  const cron = /\bwp_schedule_(single_)?event\s*\(/g;
  while ((m = cron.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open, { hashComments: true });
    if (close === -1) continue;
    const args = splitArgs(text.slice(open + 1, close));
    const hook = m[1] ? firstString(args[1]) : firstString(args[2]);
    const recurrence = m[1] ? "single" : firstString(args[1]);
    items.push({ kind: "cron", name: hook || "?", file, line: line(m.index), detail: `wp_schedule_${m[1] ? "single_" : ""}event · ${recurrence || "?"}` });
  }
  return items;
}

// ---------------------------------------------------------------- Flutter

export function extractFlutter(file, raw) {
  const items = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  let m;
  const screen = /\bclass\s+(\w+(?:Screen|Page))\s+extends\s+(StatelessWidget|StatefulWidget|ConsumerWidget|ConsumerStatefulWidget|HookWidget|HookConsumerWidget)\b/g;
  while ((m = screen.exec(text))) items.push({ kind: "flutter-screen", name: m[1], file, line: line(m.index), detail: m[2] });
  const builderWidget = (s) => {
    const b = /(?:builder|pageBuilder)\s*:\s*\([^)]*\)\s*(?:=>|\{[\s\S]*?return)\s*(?:const\s+)?([A-Z]\w*)\s*\(/.exec(s);
    return b ? b[1] : null;
  };
  const go = /\bGoRoute\s*\(/g;
  while ((m = go.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    const args = text.slice(open + 1, close === -1 ? open + 400 : close);
    const routePath = /\bpath\s*:\s*(['"])([^'"]*)\1/.exec(args);
    const name = /\bname\s*:\s*(['"])([^'"]*)\1/.exec(args);
    const widget = builderWidget(args);
    items.push({ kind: "flutter-route", name: routePath ? routePath[2] : name ? name[2] : "GoRoute", path: routePath ? routePath[2] : undefined, file, line: line(m.index), detail: ["GoRoute", widget, name ? `name: ${name[2]}` : null].filter(Boolean).join(" · ") });
  }
  const mpr = /\b(MaterialPageRoute|CupertinoPageRoute)\s*(?:<[^>]*>)?\s*\(/g;
  while ((m = mpr.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    const widget = builderWidget(text.slice(open + 1, close === -1 ? open + 400 : close));
    items.push({ kind: "flutter-route", name: widget || m[1], file, line: line(m.index), detail: m[1] });
  }
  const routesMap = /(['"])(\/[^'"]*)\1\s*:\s*\([^)]*\)\s*=>\s*(?:const\s+)?([A-Z]\w*)\s*\(/g;
  while ((m = routesMap.exec(text))) items.push({ kind: "flutter-route", name: m[2], path: m[2], file, line: line(m.index), detail: `routes map · ${m[3]}` });
  const repo = /\b(?:abstract\s+)?class\s+(\w*Repository)\b/g;
  while ((m = repo.exec(text))) items.push({ kind: "flutter-repository", name: m[1], file, line: line(m.index) });
  const call = /\b([A-Za-z_]\w*)\.(get|post|put|patch|delete)\s*(?:<[^>]*>)?\s*\(\s*(?:Uri\.parse\(\s*)?(['"])([^'"]*)\3/g;
  while ((m = call.exec(text))) {
    if (!/dio|http|client|api/i.test(m[1])) continue;
    const sdk = sdkForUrl(m[4]);
    items.push({ kind: "sdk-call", name: sdk ? sdk.id : /dio/i.test(m[1]) ? "dio" : "http", method: m[2].toUpperCase(), path: m[4], file, line: line(m.index), detail: `${m[1]}.${m[2]}` });
  }
  return items;
}

// ---------------------------------------------------------------- outbound webhooks and SDK imports

export function extractOutbound(file, raw) {
  const items = [];
  const php = file.endsWith(".php");
  const text = stripComments(raw, { hashComments: php });
  const line = lineIndex(text);
  const push = (method, url, at, how) => {
    const sdk = sdkForUrl(url);
    items.push({ kind: "webhook-out", name: `${method} ${url}`, method, path: url, file, line: line(at), detail: [how, sdk ? sdk.label : null].filter(Boolean).join(" · ") });
  };
  let m;
  if (php) {
    const http = /\bHttp::[^;]*?(?:::|->)\s*(post|put|patch)\s*\(\s*(['"])(https?:\/\/[^'"]+)\2/g;
    while ((m = http.exec(text))) push(m[1].toUpperCase(), m[3], m.index, "Http facade");
    const wp = /\bwp_remote_post\s*\(\s*(['"])(https?:\/\/[^'"]+)\1/g;
    while ((m = wp.exec(text))) push("POST", m[2], m.index, "wp_remote_post");
    const guzzle = /\$\w+\s*->\s*(post|put|patch)\s*\(\s*(['"])(https?:\/\/[^'"]+)\2/g;
    while ((m = guzzle.exec(text))) push(m[1].toUpperCase(), m[3], m.index, "HTTP client");
    return items;
  }
  const fetchRe = /\bfetch\s*\(\s*(['"`])(https?:\/\/[^'"`]+)\1\s*,\s*\{/g;
  while ((m = fetchRe.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    const opts = text.slice(open, close === -1 ? open + 300 : close);
    const method = /method\s*:\s*(['"])(\w+)\1/.exec(opts);
    if (method && /^(POST|PUT|PATCH)$/i.test(method[2])) push(method[2].toUpperCase(), m[2], m.index, "fetch");
  }
  const axios = /\baxios\.(post|put|patch)\s*\(\s*(['"`])(https?:\/\/[^'"`]+)\2/g;
  while ((m = axios.exec(text))) push(m[1].toUpperCase(), m[3], m.index, "axios");
  return items;
}

// Imports and use statements that name a known SDK. One item per SDK per file.
export function extractSdkImports(file, raw) {
  const hits = [];
  const text = file.endsWith(".php") ? stripComments(raw, { hashComments: true }) : stripComments(raw);
  const line = lineIndex(text);
  let m;
  if (/\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte)$/.test(file)) {
    const re = /(?:\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?|\brequire\s*\(\s*|\bimport\s*\(\s*|\bexport\s+[\w*{}\s,$]+\s+from\s+)(['"])([^'"]+)\1/g;
    while ((m = re.exec(text))) {
      const sdk = sdkForPackage(m[2], "npm");
      if (sdk) hits.push({ sdk, module: m[2], line: line(m.index) });
    }
  } else if (file.endsWith(".php")) {
    const re = /^\s*use\s+\\?([A-Z][\w\\]+)/gm;
    while ((m = re.exec(text))) {
      const sdk = sdkForNamespace(m[1]);
      if (sdk) hits.push({ sdk, module: m[1], line: line(m.index + m[0].indexOf("use")) });
    }
    const fq = /\bnew\s+\\([A-Z][\w\\]+)\s*\(/g;
    while ((m = fq.exec(text))) {
      const sdk = sdkForNamespace(m[1]);
      if (sdk) hits.push({ sdk, module: m[1], line: line(m.index) });
    }
  } else if (file.endsWith(".dart")) {
    const re = /\bimport\s+(['"])package:(\w+)\//g;
    while ((m = re.exec(text))) {
      const sdk = sdkForPackage(m[2], "pub");
      if (sdk) hits.push({ sdk, module: `package:${m[2]}`, line: line(m.index) });
    }
  }
  const seen = new Set();
  const items = [];
  for (const h of hits) {
    if (seen.has(h.sdk.id)) continue;
    seen.add(h.sdk.id);
    items.push({ kind: "sdk-call", name: h.sdk.id, file, line: h.line, detail: `${h.sdk.category} · ${h.module}` });
  }
  return items;
}

// Packages in package.json, composer.json and pubspec.yaml that name a known SDK.
// Returns [{ sdk, package, file, line }].
export function extractManifestSdks(file, raw) {
  const out = [];
  const line = lineIndex(raw);
  const name = file.split("/").pop();
  const scan = (names, ecosystem) => {
    for (const pkg of names) {
      const sdk = sdkForPackage(pkg, ecosystem);
      if (!sdk) continue;
      const esc = pkg.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
      const at = new RegExp(ecosystem === "pub" ? `^\\s+${esc}\\s*:` : `"${esc}"\\s*:`, "m").exec(raw);
      out.push({ sdk, package: pkg, file, line: at ? line(at.index + at[0].search(/\S/)) : 1 });
    }
  };
  if (name === "package.json" || name === "composer.json") {
    let json;
    try { json = JSON.parse(raw); } catch { return out; }
    const keys = name === "package.json" ? ["dependencies", "devDependencies", "optionalDependencies"] : ["require", "require-dev"];
    const names = keys.flatMap((k) => Object.keys((json && json[k]) || {}));
    scan(names, name === "package.json" ? "npm" : "composer");
  } else if (name === "pubspec.yaml") {
    const deps = [];
    let inDeps = false;
    for (const ln of raw.split("\n")) {
      if (/^(dependencies|dev_dependencies)\s*:/.test(ln)) { inDeps = true; continue; }
      if (/^\S/.test(ln)) inDeps = false;
      const m = inDeps && /^ {2}([a-z0-9_]+)\s*:/.exec(ln);
      if (m) deps.push(m[1]);
    }
    scan(deps, "pub");
  }
  return out;
}

// Events and listeners in Node code (NestJS @OnEvent, emitter.emit).
export function extractNodeEvents(file, raw) {
  const items = [];
  const text = stripComments(raw);
  const line = lineIndex(text);
  let m;
  const on = /@OnEvent\(\s*(['"])([^'"]+)\1/g;
  while ((m = on.exec(text))) items.push({ kind: "listener", name: m[2], file, line: line(m.index), detail: "@OnEvent" });
  const emit = /\b(\w*(?:[Ee]vent|[Ee]mitter|[Bb]us)\w*)\.(emit|emitAsync|publish)\(\s*(['"])([^'"]+)\3/g;
  while ((m = emit.exec(text))) items.push({ kind: "event", name: m[4], file, line: line(m.index), detail: `${m[1]}.${m[2]}` });
  return items;
}
