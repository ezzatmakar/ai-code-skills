// Walks a project and returns the text files worth scanning.
//
// Ignored: dependency, build and cache folders (node_modules, vendor, Pods,
// .git, dist, build, .next, .nuxt, .vercel, .turbo, coverage, storage,
// .dart_tool, public/build, bootstrap/cache, ios/Pods, android/build), editor
// and coding-agent folders (.claude, .agents, .opencode, .cursor, .idea,
// .vscode, .cc-writes), the tool's own output folder (logic-atlas/), minified
// files (*.min.*), lockfiles and binary files. Files larger than 1 MB are
// skipped and counted.
//
// Ignore rules match root-relative path segments only, never the absolute
// path, so a project that itself lives inside a folder called "build" or
// "logic-atlas" is still scanned. A multi-segment rule such as
// "bootstrap/cache" matches at the root and below it (api/bootstrap/cache).
//
// Paths come back relative to the root, with forward slashes, sorted by code
// point. This is the design-system-atlas walker with the logic-atlas ignore
// list; each skill carries its own copy so that it works when installed alone.

import { readdirSync, statSync, openSync, readSync, closeSync } from "node:fs";
import path from "node:path";
import { cmp } from "./json.mjs";

export const MAX_BYTES = 1024 * 1024;

export const IGNORED_DIRS = new Set([
  // dependencies, builds and caches
  "node_modules", "vendor", "Pods", ".git", "dist", "build", ".next", ".nuxt",
  "coverage", "storage", ".svelte-kit", ".turbo", ".vercel", ".dart_tool",
  ".cache", ".output",
  // editor and coding-agent folders (other installed skills live here)
  ".claude", ".agents", ".opencode", ".cursor", ".idea", ".vscode", ".cc-writes",
  // this tool's own output
  "logic-atlas",
]);
export const IGNORED_PATHS = ["public/build", "public/hot", "bootstrap/cache", "ios/Pods", "android/build"];
const LOCKFILES = new Set([
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock",
  "composer.lock", "pubspec.lock", "Gemfile.lock", "Cargo.lock", "poetry.lock",
  "npm-shrinkwrap.json",
]);
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp", ".tif", ".tiff",
  ".woff", ".woff2", ".ttf", ".otf", ".eot", ".mp3", ".mp4", ".webm", ".mov", ".wav",
  ".ogg", ".pdf", ".zip", ".gz", ".tgz", ".rar", ".7z", ".jar", ".class", ".so",
  ".dylib", ".dll", ".exe", ".bin", ".psd", ".sketch", ".fig", ".xd", ".ai", ".heic",
  ".db", ".sqlite", ".wasm", ".map", ".lockb",
]);

export function isIgnoredPath(rel) {
  return IGNORED_PATHS.some((p) => rel === p || rel.endsWith(`/${p}`));
}

function looksBinary(abs) {
  let fd;
  try {
    fd = openSync(abs, "r");
    const buf = Buffer.alloc(4096);
    const n = readSync(fd, buf, 0, buf.length, 0);
    for (let i = 0; i < n; i += 1) if (buf[i] === 0) return true;
    return false;
  } catch {
    return true;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function walkProject(root, { maxBytes = MAX_BYTES } = {}) {
  const files = [];
  const skipped = { binary: 0, large: 0, largeFiles: [] };

  const visit = (relDir) => {
    const absDir = path.join(root, relDir);
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || isIgnoredPath(rel)) continue;
        visit(rel);
        continue;
      }
      if (!entry.isFile()) continue;
      const name = entry.name;
      if (LOCKFILES.has(name) || /\.min\./i.test(name) || name === ".DS_Store") continue;
      const ext = path.extname(name).toLowerCase();
      if (BINARY_EXT.has(ext)) { skipped.binary += 1; continue; }
      const abs = path.join(root, rel);
      let size = 0;
      try { size = statSync(abs).size; } catch { continue; }
      if (size > maxBytes) { skipped.large += 1; skipped.largeFiles.push(rel); continue; }
      if (looksBinary(abs)) { skipped.binary += 1; continue; }
      files.push(rel);
    }
  };

  visit("");
  files.sort(cmp);
  skipped.largeFiles.sort(cmp);
  return { files, skipped };
}
