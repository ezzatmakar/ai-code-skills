// Parses and resolves evidence strings.
//
// An evidence string is one of:
//   path/to/file.ext:42           a file and a line
//   path/to/file.ext:42-58        a file and a line range
//   api:app/Models/Order.php:12   the same, with a repo id prefix
//   route:POST /orders            a non-file reference; the prefixes are
//                                 route:, migration:, job:, webhook:, cron:,
//                                 event: and config:
//
// parseEvidence(s) returns one of
//   { kind: "ref", prefix, text }
//   { kind: "file", repo | null, file, line, end | null }
//   null when the string matches neither form.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

export const REF_PREFIXES = ["route", "migration", "job", "webhook", "cron", "event", "config"];

const REF_RE = new RegExp(`^(${REF_PREFIXES.join("|")}):(\\S.*)$`);
const FILE_RE = /^(?:([a-z0-9][a-z0-9-]*):)?([^:\s][^:]*):([1-9][0-9]*)(?:-([1-9][0-9]*))?$/;

export function parseEvidence(s) {
  if (typeof s !== "string") return null;
  const ref = REF_RE.exec(s);
  if (ref) return { kind: "ref", prefix: ref[1], text: ref[2] };
  const m = FILE_RE.exec(s);
  if (!m) return null;
  return {
    kind: "file",
    repo: m[1] || null,
    file: m[2],
    line: Number(m[3]),
    end: m[4] ? Number(m[4]) : null,
  };
}

// Counts the lines of a file the way an editor numbers them: a trailing
// newline does not start an extra line.
const lineCache = new Map();
export function countLines(abs) {
  if (lineCache.has(abs)) return lineCache.get(abs);
  const text = readFileSync(abs, "utf8");
  let n = text.length === 0 ? 0 : text.split("\n").length;
  if (text.endsWith("\n")) n -= 1;
  lineCache.set(abs, n);
  return n;
}

// Files above this size are not read for the line check.
export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;

const isFile = (abs) => {
  try { return existsSync(abs) && statSync(abs).isFile(); } catch { return false; }
};

const realRoots = new Map();
function realRoot(root) {
  if (!realRoots.has(root)) {
    let real = null;
    try { real = realpathSync(root); } catch { real = null; }
    realRoots.set(root, real);
  }
  return realRoots.get(root);
}

// True when `real` (a resolved path) is `base` or lies under it.
const inside = (base, real) => {
  const rel = path.relative(base, real);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

// Finds the file behind a parsed file evidence under `root`.
// `repos` is system.repos; `defaultRepo` is the owning entity's repo id, if any.
// Returns { abs, rel, size } when found, or { candidates, outside } listing
// what was tried and which of those paths are symlinks that resolve outside
// the root. A path is checked lexically first, then through realpath, so a
// symlink inside the project can never make the validator read a file
// outside it.
export function resolveEvidenceFile(parsed, { root, repos = [], defaultRepo = null }) {
  const byId = new Map(repos.map((r) => [r.id, r]));
  const bases = [];
  if (parsed.repo) {
    const r = byId.get(parsed.repo);
    if (r) bases.push(r.path);
  } else {
    if (defaultRepo && byId.has(defaultRepo)) bases.push(byId.get(defaultRepo).path);
    bases.push(".");
    for (const r of repos) if (!bases.includes(r.path)) bases.push(r.path);
  }
  const candidates = [];
  const outside = [];
  const realBase = realRoot(path.resolve(root));
  for (const base of bases) {
    const abs = path.resolve(root, base, parsed.file);
    const rel = path.relative(root, abs).split(path.sep).join("/");
    // Never read outside the project root.
    if (rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) continue;
    candidates.push(rel);
    if (!isFile(abs)) continue;
    let real = null;
    try { real = realpathSync(abs); } catch { real = null; }
    if (!real || !realBase || !inside(realBase, real)) { outside.push(rel); continue; }
    let size = 0;
    try { size = statSync(real).size; } catch { size = 0; }
    return { abs: real, rel, size };
  }
  return { candidates, outside };
}
