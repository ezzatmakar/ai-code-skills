#!/usr/bin/env python3
"""Find clean-code candidates in a Next.js / React codebase for the next-js-clean-code skill.

Usage:
  scan-patterns.py [--root DIR] [--scope PATH] [--features-dir PATH] [--alias PREFIX=DIR]
                   [--server-dirs a,b] [--max-tsx-lines N] [--limit N] [--json]
  scan-patterns.py --self-test

Every result is a lead to read, never a finding. The scanner does not know intent: a fetch in a
route handler is fine, the same fetch in a client hook may not be. It masks comments (so
commented-out code is ignored), skips tests, generated and vendored folders, resolves the
tsconfig path alias for imports, and orders checks by how often they hide real bugs.
Standard library only.
"""

from __future__ import annotations

import argparse
import bisect
import json
import os
import re
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

SKIP_DIRS = {
    "node_modules", ".next", ".git", "dist", "build", "out", "coverage", ".turbo", ".vercel",
    ".open-next", ".wrangler", "storybook-static", "__generated__", "generated", ".cache",
}
EXTS = (".ts", ".tsx", ".js", ".jsx", ".mjs")
TEST_RE = re.compile(r"(\.(test|spec|stories)\.[jt]sx?$)|(^|/)(__tests__|__mocks__|tests?|e2e|cypress|playwright)/")
FEATURE_DIR_GUESSES = ("src/features", "features", "app/features", "src/modules")
DEFAULT_SERVER_DIRS = ("services", "server", "lib/server", "db")

CHECKS = [
    ("migrate-without-version", "state/persist-hygiene",
     "migrate never runs without a version that differs from storage; confirm and check seeds"),
    ("client-imports-server-module", "data/client-path",
     "a client-reachable file imports a server module; trace whether it ships to the browser"),
    ("effect-sets-state-from-data", "state/server-data-in-query",
     "an effect copies fetched or prop data into state; read it from the query instead"),
    ("query-side-effect", "state/server-data-in-query",
     "a query definition calls a setter or store; queryFn should only fetch"),
    ("persist-without-version", "state/persist-hygiene", "no version; the next shape change has no migration path"),
    ("client-fetch", "data/client-path", "raw fetch in client-reachable code; check the project's data path"),
    ("whole-store-select", "state/slice-selectors", "store hook called without a selector"),
    ("object-selector-no-shallow", "state/slice-selectors", "selector returns a new object without useShallow"),
    ("use-state-from-prop", "state/single-source", "state seeded from a prop or record; does it ever re-sync?"),
    ("get-state-in-render", "state/hydration-gate", "getState() in a component file; non-reactive if in render"),
    ("barrel-bypass", "arch/barrel-only", "deep import into a feature that has an index barrel"),
    ("deep-import-no-barrel", "arch/barrel-only", "deep import into a feature with no barrel"),
    ("missing-barrel", "arch/feature-folder", "feature imported from outside but has no index barrel"),
    ("inline-query-key", "data/key-factory", "inline queryKey array; use the key factory"),
    ("render-equality-chain", "comp/config-driven-steps", "three or more {x === 'a' && ...} branches; consider a lookup map"),
    ("multi-component-file", "comp/responsibilities", "more than one component declared in one file"),
    ("large-file", "comp/responsibilities", "long component file; name the responsibilities it mixes"),
    ("persist-without-partialize", "state/persist-hygiene", "persists the whole state, functions and UI flags included"),
    ("persist-literal-name", "state/persist-hygiene", "storage name is a literal; projects usually keep keys in constants"),
    ("persist-without-skip-hydration", "state/hydration-gate",
     "rehydrates on module load; SSR markup that reads it mismatches unless reads are gated"),
    ("immer-outside-persist", "state/middleware-order", "immer(persist(...)) works; prefer one order, persist outside (Low)"),
    ("mock-import", "hyg/mock-in-production", "production UI imports mock or fixture data"),
    ("console-call", "hyg/console", "console call in shipped code"),
    ("lint-suppression", "hyg/lint-suppression", "lint or type check suppressed"),
    ("double-cast", "hyg/unsafe-cast", "as unknown as hides a type mismatch"),
    ("explicit-any", "hyg/unsafe-cast", "explicit any"),
]
CHECK_INFO = {c[0]: c for c in CHECKS}


def mask_comments(src: str) -> str:
    """Blank out // and /* */ comments, keep strings and line breaks so offsets stay valid."""
    out = list(src)
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if c in "\"'`":
            j = i + 1
            while j < n and src[j] != c:
                if src[j] == "\\":
                    j += 2
                    continue
                if c != "`" and src[j] == "\n":
                    break
                j += 1
            i = j + 1
        elif c == "/" and src.startswith("//", i):
            j = src.find("\n", i)
            j = n if j < 0 else j
            out[i:j] = " " * (j - i)
            i = j
        elif c == "/" and src.startswith("/*", i):
            j = src.find("*/", i + 2)
            j = n if j < 0 else j + 2
            for k in range(i, j):
                if out[k] != "\n":
                    out[k] = " "
            i = j
        else:
            i += 1
    return "".join(out)


def strip_json_comments(src: str) -> str:
    masked = mask_comments(src)
    return re.sub(r",(\s*[}\]])", r"\1", masked)


def call_span(text: str, open_paren: int) -> int:
    """Index just past the parenthesis that closes the one at open_paren."""
    depth = 0
    for k in range(open_paren, len(text)):
        if text[k] == "(":
            depth += 1
        elif text[k] == ")":
            depth -= 1
            if depth == 0:
                return k + 1
    return len(text)


@dataclass
class ScanOptions:
    scope: str | None = None
    features_dir: str | None = None
    aliases: list[tuple[str, str]] | None = None
    server_dirs: tuple[str, ...] = DEFAULT_SERVER_DIRS
    max_tsx: int = 200


class Project:
    def __init__(self, root: Path, options: ScanOptions):
        self.root = root
        scope = options.scope
        self.scope = (scope if scope is not None else ("src" if (root / "src").is_dir() else "")).strip("/")
        self.features_dir = (options.features_dir or self._guess_features()).strip("/")
        self.aliases = options.aliases if options.aliases is not None else self._load_aliases()
        self.server_re = re.compile(r"(^|/)(%s)(/|$)" % "|".join(re.escape(d) for d in options.server_dirs))
        self.max_tsx = options.max_tsx
        self.candidates: list[dict] = []
        self.feature_names = self._features()
        self.outside_imports: dict[str, int] = {}

    def _guess_features(self) -> str:
        for d in FEATURE_DIR_GUESSES:
            if (self.root / d).is_dir():
                return d
        return ""

    def _load_aliases(self) -> list[tuple[str, str]]:
        cfg = self.root / "tsconfig.json"
        if not cfg.is_file():
            return []
        try:
            data = json.loads(strip_json_comments(cfg.read_text(encoding="utf-8")))
        except (ValueError, OSError):
            return []
        opts = data.get("compilerOptions") or {}
        base = (opts.get("baseUrl") or ".").strip("./")
        out = []
        for key, targets in (opts.get("paths") or {}).items():
            if not targets or not key.endswith("*") or not targets[0].endswith("*"):
                continue
            target = os.path.normpath(os.path.join(base, targets[0][:-1])).strip("./") if targets[0][:-1] else base
            out.append((key[:-1], (target + "/") if target else ""))
        return sorted(out, key=lambda a: -len(a[0]))

    def _features(self) -> dict[str, bool]:
        if not self.features_dir or not (self.root / self.features_dir).is_dir():
            return {}
        out = {}
        for d in sorted((self.root / self.features_dir).iterdir()):
            if d.is_dir():
                out[d.name] = any((d / ("index" + e)).is_file() for e in (".ts", ".tsx", ".js", ".jsx"))
        return out

    def files(self):
        base = self.root / self.scope if self.scope else self.root
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for name in filenames:
                if name.endswith(EXTS) and not name.endswith(".d.ts"):
                    p = Path(dirpath) / name
                    yield p.relative_to(self.root).as_posix()

    def resolve(self, spec: str, importer: str) -> str | None:
        for prefix, target in self.aliases:
            if spec.startswith(prefix):
                return os.path.normpath(target + spec[len(prefix):])
        if spec.startswith("."):
            return os.path.normpath(os.path.join(os.path.dirname(importer), spec))
        return None

    def add(self, check: str, path: str, line: int, snippet: str) -> None:
        info = CHECK_INFO[check]
        self.candidates.append({"check": check, "rule": info[1], "path": path, "line": line,
                                "snippet": " ".join(snippet.split())[:140]})


IMPORT_RE = re.compile(
    r"(?:\bimport\s+(?:type\s+)?[^'\";]*?\bfrom\s*|\bexport\s+[^'\";]*?\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)"
    r"['\"]([^'\"]+)['\"]"
)
USE_CLIENT_RE = re.compile(r"\A(?:\s|;)*['\"]use client['\"]")
SERVER_ONLY_RE = re.compile(r"^\s*import\s+['\"]server-only['\"]", re.M)
USE_SERVER_RE = re.compile(r"\A(?:\s|;)*['\"]use server['\"]")
PERSIST_IMPORT_RE = re.compile(r"import\s*\{[^}]*\bpersist\b[^}]*\}\s*from\s*['\"]zustand/middleware['\"]")
COMPONENT_DECL_RE = re.compile(
    r"^(?:export\s+(?:default\s+)?)?(?:(?:async\s+)?function\s+([A-Z]\w*)\s*[(<]|const\s+([A-Z]\w*)\s*(?::[^=\n]+)?=\s*(?:\(|memo\(|forwardRef\(|React\.memo\())",
    re.M,
)
SIMPLE = [
    ("whole-store-select", re.compile(r"\buse[A-Z]\w*Store\(\s*\)")),
    ("inline-query-key", re.compile(r"\bqueryKey\s*:\s*\[")),
    ("use-state-from-prop", re.compile(r"\buseState\(\s*[a-z]\w*(?:\.\w+)+\s*\)")),
    ("console-call", re.compile(r"\bconsole\.(?:log|debug|info|warn|error|trace)\(")),
    ("double-cast", re.compile(r"\bas\s+unknown\s+as\b")),
    ("explicit-any", re.compile(r":\s*any\b(?!\w)|\bas\s+any\b|<any>")),
]
OBJECT_SELECTOR_RE = re.compile(r"\buse[A-Z]\w*Store\(\s*\(\s*\w+\s*\)\s*=>\s*\(\s*\{")
SUPPRESS_RE = re.compile(r"eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck")
EQ_CHAIN_RE = re.compile(r"(?<![=\w])\{\s*[\w.?]+\s*===\s*['\"][^'\"]+['\"]\s*&&")
TYPE_ONLY_RE = re.compile(r"^(?:import|export)\s+type\b")
BRACED_RE = re.compile(r"^(?:import|export)\s*\{([^}]*)\}")


def is_type_only(statement: str) -> bool:
    if TYPE_ONLY_RE.match(statement):
        return True
    braced = BRACED_RE.match(statement)
    if not braced:
        return False
    names = [s.strip() for s in braced.group(1).split(",") if s.strip()]
    return bool(names) and all(s.startswith("type ") for s in names)


SETTER_RE = re.compile(r"\bset[A-Z]\w*\s*\(|\.setState\s*\(|\.getState\(\)\.\w+\s*\(")


def is_client_reachable(path: str, text: str, features_dir: str) -> bool:
    if USE_SERVER_RE.search(text) or SERVER_ONLY_RE.search(text):
        return False
    if re.search(r"(^|/)app/.*\b(route|page|layout|template|default|not-found|sitemap|robots)\.[jt]sx?$", path) \
            and not USE_CLIENT_RE.search(text):
        return False
    if USE_CLIENT_RE.search(text):
        return True
    name = path.rsplit("/", 1)[-1]
    if re.search(r"\.api\.[jt]sx?$|Queries\.[jt]sx?$|^use[-A-Z][\w-]*\.[jt]sx?$", name):
        return True
    return bool(features_dir) and path.startswith(features_dir + "/") and re.search(r"/(api|hooks)/", path) is not None


class SourceFile:
    def __init__(self, proj: Project, path: str, raw: str):
        self.proj = proj
        self.path = path
        self.raw = raw
        self.text = mask_comments(raw)
        self.raw_lines = raw.splitlines()
        self._starts = [0] + [m.end() for m in re.finditer("\n", self.text)]

    def line_of(self, offset: int) -> int:
        return bisect.bisect_right(self._starts, offset)

    def hit(self, check: str, offset: int) -> None:
        line = self.line_of(offset)
        snippet = self.raw_lines[line - 1] if 0 < line <= len(self.raw_lines) else ""
        self.proj.add(check, self.path, line, snippet)


def check_simple_patterns(src: SourceFile) -> None:
    for n, line in enumerate(src.raw_lines, 1):
        if SUPPRESS_RE.search(line):
            src.proj.add("lint-suppression", src.path, n, line)
    for check, rx in SIMPLE:
        for m in rx.finditer(src.text):
            src.hit(check, m.start())
    for m in OBJECT_SELECTOR_RE.finditer(src.text):
        if "useShallow" not in src.text[m.start() - 40:m.start()]:
            src.hit("object-selector-no-shallow", m.start())


def check_component_file(src: SourceFile) -> None:
    if not src.path.endswith((".tsx", ".jsx")):
        return
    for m in re.finditer(r"\.getState\(\)", src.text):
        src.hit("get-state-in-render", m.start())
    if len(src.raw_lines) > src.proj.max_tsx:
        src.proj.add("large-file", src.path, 1, "%d lines (limit %d)" % (len(src.raw_lines), src.proj.max_tsx))
    names = []
    for m in COMPONENT_DECL_RE.finditer(src.text):
        name = m.group(1) or m.group(2)
        if name not in names:
            names.append(name)
    if len(names) > 1:
        first = COMPONENT_DECL_RE.search(src.text).start()
        src.proj.add("multi-component-file", src.path, src.line_of(first), "components: " + ", ".join(names))
    chain = list(EQ_CHAIN_RE.finditer(src.text))
    if len(chain) >= 3:
        src.hit("render-equality-chain", chain[0].start())


def check_persisted_store(src: SourceFile) -> None:
    text = src.text
    inverted = re.search(r"\bimmer\(\s*persist\(", text)
    if inverted:
        src.hit("immer-outside-persist", inverted.start())
    persist_call = re.search(r"\bpersist\(", text)
    if not (PERSIST_IMPORT_RE.search(text) and persist_call):
        return
    at = persist_call.start()
    has_version = re.search(r"\bversion\s*:", text) is not None
    migrate = re.search(r"\bmigrate\s*[:(]", text)
    if migrate and not has_version:
        src.hit("migrate-without-version", migrate.start())
    elif not has_version:
        src.hit("persist-without-version", at)
    if "partialize" not in text:
        src.hit("persist-without-partialize", at)
    literal_name = re.search(r"\bname\s*:\s*['\"`]", text)
    if literal_name:
        src.hit("persist-literal-name", literal_name.start())
    if "skipHydration" not in text:
        src.hit("persist-without-skip-hydration", at)


def check_copied_server_data(src: SourceFile) -> None:
    text = src.text
    for m in re.finditer(r"\buseEffect\(", text):
        body = text[m.start():call_span(text, m.end() - 1)]
        deps = re.findall(r"\[([^\[\]]*)\]\s*\)\s*$", body)
        if SETTER_RE.search(body) and deps and re.search(r"\b\w*[dD]ata\b|\bquery\b|\w+Query\b", deps[-1]):
            src.hit("effect-sets-state-from-data", m.start())
    for m in re.finditer(r"\b(?:useQuery|useInfiniteQuery|queryOptions|infiniteQueryOptions)\(", text):
        body = text[m.start():call_span(text, m.end() - 1)]
        if SETTER_RE.search(body):
            src.hit("query-side-effect", m.start())


def check_feature_import(src: SourceFile, target: str, own: str | None, offset: int) -> None:
    proj = src.proj
    if not proj.features_dir or not target.startswith(proj.features_dir + "/"):
        return
    rest = target[len(proj.features_dir) + 1:].split("/", 1)
    feature = rest[0]
    if feature == own or feature not in proj.feature_names or len(rest) < 2 or rest[1] in ("index", ""):
        return
    if proj.feature_names[feature]:
        src.hit("barrel-bypass", offset)
    else:
        src.hit("deep-import-no-barrel", offset)
        proj.outside_imports[feature] = proj.outside_imports.get(feature, 0) + 1


def check_imports(src: SourceFile) -> None:
    proj = src.proj
    client = is_client_reachable(src.path, src.raw, proj.features_dir)
    if client:
        for m in re.finditer(r"(?<![\w.])fetch\(", src.text):
            src.hit("client-fetch", m.start())
    own = None
    if proj.features_dir and src.path.startswith(proj.features_dir + "/"):
        own = src.path[len(proj.features_dir) + 1:].split("/", 1)[0]
    in_data_layer = re.search(r"(^|/)(mocks|fixtures)/", src.path) or proj.server_re.search(src.path)
    for m in IMPORT_RE.finditer(src.text):
        target = proj.resolve(m.group(1), src.path)
        if target is None:
            continue
        if client and proj.server_re.search(target) and not is_type_only(m.group(0)):
            src.hit("client-imports-server-module", m.start())
        if not in_data_layer and re.search(r"(^|/)(mocks|__mocks__|fixtures)(/|$)", target):
            src.hit("mock-import", m.start())
        check_feature_import(src, target, own, m.start())


FILE_CHECKS = (check_simple_patterns, check_component_file, check_persisted_store,
               check_copied_server_data, check_imports)


def scan_file(proj: Project, path: str) -> None:
    try:
        raw = (proj.root / path).read_text(encoding="utf-8", errors="replace")
    except OSError as err:
        print("skipped unreadable file %s: %s" % (path, err), file=sys.stderr)
        return
    src = SourceFile(proj, path, raw)
    for check in FILE_CHECKS:
        check(src)


def run(proj: Project) -> dict:
    scanned = 0
    for path in proj.files():
        if TEST_RE.search(path):
            continue
        scanned += 1
        scan_file(proj, path)
    for feature, count in sorted(proj.outside_imports.items()):
        proj.add("missing-barrel", "%s/%s" % (proj.features_dir, feature), 1,
                 "%d deep import(s) from outside the feature" % count)
    order = {c[0]: i for i, c in enumerate(CHECKS)}
    proj.candidates.sort(key=lambda c: (order[c["check"]], c["path"], c["line"]))
    return {
        "meta": {
            "root": str(proj.root), "scope": proj.scope or ".", "files_scanned": scanned,
            "aliases": ["%s* -> %s*" % a for a in proj.aliases], "features_dir": proj.features_dir or None,
            "features": proj.feature_names,
        },
        "candidates": proj.candidates,
    }


def render_markdown(result: dict, limit: int) -> str:
    meta, cands = result["meta"], result["candidates"]
    lines = [
        "## Scan candidates", "",
        "- Root: `%s` · scope `%s` · %d files scanned (tests, generated and vendored folders skipped)"
        % (meta["root"], meta["scope"], meta["files_scanned"]),
        "- Aliases: %s" % (", ".join("`%s`" % a for a in meta["aliases"]) or "none"),
        "- Features dir: `%s` · with barrel: %s · without: %s" % (
            meta["features_dir"],
            ", ".join(k for k, v in meta["features"].items() if v) or "none",
            ", ".join(k for k, v in meta["features"].items() if not v) or "none"),
        "",
        "These are leads, not findings. Open each one before reporting it.",
        "",
        "| Check | Rule | Count |",
        "|---|---|---:|",
    ]
    counts: dict[str, int] = {}
    for c in cands:
        counts[c["check"]] = counts.get(c["check"], 0) + 1
    for name, rule, _ in CHECKS:
        if counts.get(name):
            lines.append("| %s | `%s` | %d |" % (name, rule, counts[name]))
    if not cands:
        lines.append("| none | | 0 |")
    for name, rule, hint in CHECKS:
        group = [c for c in cands if c["check"] == name]
        if not group:
            continue
        lines += ["", "### %s (`%s`): %d" % (name, rule, len(group)), "", hint, ""]
        for c in group[:limit]:
            lines.append("- `%s:%d`: `%s`" % (c["path"], c["line"], c["snippet"].replace("`", "'")))
        if len(group) > limit:
            lines.append("- … %d more (raise --limit or use --json)" % (len(group) - limit))
    return "\n".join(lines) + "\n"


FIXTURES = {
    "tsconfig.json": '{\n  // comment\n  "compilerOptions": {\n    "paths": { "@/*": ["./src/*"] },\n  }\n}\n',
    "src/features/wizard/index.ts": 'export { Wizard } from "./components/Wizard";\n',
    "src/features/wizard/store/wizard.store.ts": (
        'import { create } from "zustand";\nimport { persist } from "zustand/middleware";\n'
        'import { immer } from "zustand/middleware/immer";\n'
        'export const useWizardStore = create()(immer(persist((set) => ({ step: 0 }),\n'
        '  { name: "wizard", migrate: (s: unknown) => s })));\n'
    ),
    "src/features/wizard/api/wizard.api.ts": (
        'import { getOptions } from "@/services/options";\n'
        'export const optionsQuery = () => ({\n  queryKey: ["wizard", "options"],\n'
        '  queryFn: async () => { const r = await fetch("/x"); console.log(r); return getOptions(); },\n});\n'
    ),
    "src/features/wizard/components/Wizard.tsx": (
        '"use client";\nimport { useEffect, useState } from "react";\nimport { DATA } from "@/mocks/data";\n'
        'import { useWizardStore } from "../store/wizard.store";\n'
        'export function Wizard({ order, data }: Props) {\n  const all = useWizardStore();\n'
        '  // const again = useWizardStore();\n  const [status] = useState(order.status);\n'
        '  const [items, setItems] = useState([]);\n  useEffect(() => { setItems(data); }, [data]);\n'
        '  const x = DATA as unknown as string;\n  // eslint-disable-next-line\n'
        '  return (<div>{step === "a" && <A />}{step === "b" && <B />}{step === "c" && <C />}</div>);\n}\n'
        'function Helper() {\n  return <span />;\n}\n' + "\n" * 30
    ),
    "src/features/legacy/thing.ts": "export const thing = 1;\n",
    "src/app/page.tsx": (
        'import { useWizardStore } from "@/features/wizard/store/wizard.store";\n'
        'import { thing } from "@/features/legacy/thing";\nimport { Wizard } from "@/features/wizard";\n'
        'export default function Page() { return <Wizard />; }\n'
    ),
    "src/app/api/thing/route.ts": 'export async function GET() { const r = await fetch("https://a.b/c"); return r; }\n',
    "src/services/options.ts": 'import "server-only";\nexport async function getOptions() { return fetch("https://a.b"); }\n',
    "src/features/clean/index.ts": 'export { Clean } from "./components/Clean";\n',
    "src/features/clean/store/clean.store.ts": (
        'import { create } from "zustand";\nimport { persist } from "zustand/middleware";\n'
        'import { immer } from "zustand/middleware/immer";\nimport { STORAGE_KEYS } from "@/constants/keys";\n'
        'export const useCleanStore = create()(persist(immer((set) => ({ a: 1 })),\n'
        '  { name: STORAGE_KEYS.clean, version: 1, skipHydration: true, partialize: (s: { a: number }) => ({ a: s.a }) }));\n'
    ),
    "src/features/clean/components/Clean.tsx": (
        '"use client";\nimport { useQuery } from "@tanstack/react-query";\nimport { cleanQuery } from "../api/clean.api";\n'
        'import { useCleanStore } from "../store/clean.store";\n'
        'export function Clean() {\n  const a = useCleanStore((s) => s.a);\n  const q = useQuery(cleanQuery(a));\n'
        '  const url = "https://example.com//path";\n'
        '  return <p a={k === "x" && 1} b={k === "y" && 2} c={k === "z" && 3}>{q.data?.label}{url}</p>;\n}\n'
    ),
    "src/features/clean/api/clean.api.ts": (
        'import { queryOptions } from "@tanstack/react-query";\nimport { http } from "@/lib/http";\n'
        'import type { Opt } from "@/services/options";\nimport { type Row } from "@/services/rows";\n'
        'import { clean_keys } from "./clean.keys";\n'
        'export const cleanQuery = (a: number) => queryOptions({ queryKey: clean_keys.item(a), queryFn: () => http.get("/api/clean") });\n'
    ),
    "src/features/wizard/wizard.test.ts": 'console.log("ignored in tests");\n',
    "src/app/promo/page.tsx": (
        'import { PROMO } from "@/mocks/promo";\n'
        'export function PromoFrame({ children }: { children: string }) {\n  return <div>{children}</div>;\n}\n'
        'export async function PromoSection() {\n  return <PromoFrame>{PROMO}</PromoFrame>;\n}\n'
    ),
    "src/services/promo.ts": 'import { PROMO } from "@/mocks/promo";\nexport const getPromo = async () => PROMO;\n',
}

EXPECTED = [
    ("immer-outside-persist", "wizard/store/wizard.store.ts"),
    ("migrate-without-version", "wizard/store/wizard.store.ts"),
    ("persist-without-partialize", "wizard/store/wizard.store.ts"),
    ("persist-literal-name", "wizard/store/wizard.store.ts"),
    ("persist-without-skip-hydration", "wizard/store/wizard.store.ts"),
    ("client-imports-server-module", "wizard/api/wizard.api.ts"),
    ("client-fetch", "wizard/api/wizard.api.ts"),
    ("inline-query-key", "wizard/api/wizard.api.ts"),
    ("console-call", "wizard/api/wizard.api.ts"),
    ("whole-store-select", "wizard/components/Wizard.tsx"),
    ("use-state-from-prop", "wizard/components/Wizard.tsx"),
    ("effect-sets-state-from-data", "wizard/components/Wizard.tsx"),
    ("mock-import", "wizard/components/Wizard.tsx"),
    ("double-cast", "wizard/components/Wizard.tsx"),
    ("lint-suppression", "wizard/components/Wizard.tsx"),
    ("render-equality-chain", "wizard/components/Wizard.tsx"),
    ("multi-component-file", "wizard/components/Wizard.tsx"),
    ("large-file", "wizard/components/Wizard.tsx"),
    ("barrel-bypass", "app/page.tsx"),
    ("deep-import-no-barrel", "app/page.tsx"),
    ("missing-barrel", "src/features/legacy"),
    ("mock-import", "app/promo/page.tsx"),
    ("multi-component-file", "app/promo/page.tsx"),
]


def self_test() -> int:
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for rel, body in FIXTURES.items():
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(body, encoding="utf-8")
        proj = Project(root, ScanOptions(max_tsx=40))
        result = run(proj)
        cands = result["candidates"]
        for check, suffix in EXPECTED:
            if not any(c["check"] == check and c["path"].endswith(suffix) for c in cands):
                failures.append("missing %s in %s" % (check, suffix))
        noisy = [c for c in cands if "/clean/" in c["path"] or "/app/api/" in c["path"]
                 or "/services/" in c["path"] or c["path"].endswith(".test.ts")]
        for c in noisy:
            failures.append("false positive %s at %s:%d" % (c["check"], c["path"], c["line"]))
        whole = [c for c in cands if c["check"] == "whole-store-select"]
        if len(whole) != 1:
            failures.append("commented-out code was scanned: %d whole-store hits" % len(whole))
        if result["meta"]["aliases"] != ["@/* -> src/*"]:
            failures.append("alias not resolved: %s" % result["meta"]["aliases"])
        md = render_markdown(result, 5)
        if "## Scan candidates" not in md or "migrate-without-version" not in md:
            failures.append("markdown output incomplete")
    for f in failures:
        print("FAIL  " + f, file=sys.stderr)
    if failures:
        return 1
    print("scan-patterns self-test: %d expectations passed, 0 false positives" % (len(EXPECTED) + 3))
    return 0


def parse_alias(values: list[str] | None) -> list[tuple[str, str]] | None:
    if not values:
        return None
    out = []
    for v in values:
        prefix, _, target = v.partition("=")
        out.append((prefix, target.strip("./").rstrip("/") + "/" if target.strip("./") else ""))
    return sorted(out, key=lambda a: -len(a[0]))


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", default=".")
    ap.add_argument("--scope", help="limit to a sub-path such as src/features/checkout")
    ap.add_argument("--features-dir", help="feature folder root (default: auto-detect)")
    ap.add_argument("--alias", action="append", help="import alias as PREFIX=DIR, e.g. @/=src (default: tsconfig paths)")
    ap.add_argument("--server-dirs", default=",".join(DEFAULT_SERVER_DIRS),
                    help="comma-separated folders that hold server-only code")
    ap.add_argument("--max-tsx-lines", type=int, default=200)
    ap.add_argument("--limit", type=int, default=15, help="examples shown per check in Markdown")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args(argv)
    if args.self_test:
        return self_test()
    root = Path(args.root).resolve()
    if not root.is_dir():
        print("not a directory: %s" % root, file=sys.stderr)
        return 2
    server_dirs = tuple(d.strip().strip("/") for d in args.server_dirs.split(",") if d.strip())
    options = ScanOptions(args.scope, args.features_dir, parse_alias(args.alias), server_dirs, args.max_tsx_lines)
    proj = Project(root, options)
    result = run(proj)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        sys.stdout.write(render_markdown(result, args.limit))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
