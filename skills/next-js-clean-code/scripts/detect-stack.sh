#!/usr/bin/env bash
# Summarize a Next.js / React project for a clean-code audit: versions that change rule behaviour,
# the import alias, feature folders and their barrels, and the project rule files that override
# generic rules. Prints Markdown. Read source to confirm anything that affects a finding.
#
# Usage: detect-stack.sh [project-root]
set -euo pipefail

root="${1:-$PWD}"
if git -C "$root" rev-parse --show-toplevel >/dev/null 2>&1; then
  root="$(git -C "$root" rev-parse --show-toplevel)"
fi
cd "$root"

dep_version() {
  [[ -f package.json ]] || return 0
  node -e '
    const fs=require("fs");
    try{
      const p=JSON.parse(fs.readFileSync("package.json","utf8"));
      const n=process.argv[1];
      const v=(p.dependencies&&p.dependencies[n])||(p.devDependencies&&p.devDependencies[n])||(p.peerDependencies&&p.peerDependencies[n]);
      if(v) process.stdout.write(v);
    }catch(e){}
  ' "$1" 2>/dev/null || true
}

printf '## Detected stack\n\n'
printf -- '- Root: `%s`\n' "$root"
if git rev-parse --short HEAD >/dev/null 2>&1; then
  printf -- '- Git: `%s` at `%s`\n' "$(git branch --show-current 2>/dev/null || echo detached)" "$(git rev-parse --short HEAD)"
fi

if [[ ! -f package.json ]]; then
  printf -- '- No `package.json` at this root. Confirm the project location.\n'
  exit 0
fi

for dep in next react typescript zustand immer @tanstack/react-query swr @reduxjs/toolkit jotai \
  next-intl react-i18next react-hook-form zod; do
  v="$(dep_version "$dep")"
  [[ -n "$v" ]] && printf -- '- %s: `%s`\n' "$dep" "$v"
done

pm="unknown"
if [[ -f pnpm-lock.yaml ]]; then pm="pnpm"
elif [[ -f yarn.lock ]]; then pm="yarn"
elif [[ -f bun.lockb || -f bun.lock ]]; then pm="bun"
elif [[ -f package-lock.json ]]; then pm="npm"
fi
printf -- '- Package manager (from lockfile): `%s`\n' "$pm"

router=""
{ [[ -d app ]] || [[ -d src/app ]]; } && router="App Router"
if [[ -d pages ]] || [[ -d src/pages ]]; then
  [[ -n "$router" ]] && router="$router + Pages Router" || router="Pages Router"
fi
printf -- '- Router: `%s`\n' "${router:-undetermined}"

if [[ -f tsconfig.json ]]; then
  alias="$(node -e '
    const fs=require("fs");
    try{
      const src=fs.readFileSync("tsconfig.json","utf8");let raw="",i=0;
      while(i<src.length){const c=src[i],n=src[i+1];
        if(c==="\""){let j=i+1;while(j<src.length&&src[j]!=="\""){if(src[j]==="\\")j++;j++;}raw+=src.slice(i,j+1);i=j+1;}
        else if(c==="/"&&n==="/"){while(i<src.length&&src[i]!=="\n")i++;}
        else if(c==="/"&&n==="*"){i=src.indexOf("*/",i+2);i=i<0?src.length:i+2;}
        else{raw+=c;i++;}}
      raw=raw.replace(/,(\s*[}\]])/g,"$1");
      const paths=(JSON.parse(raw).compilerOptions||{}).paths||{};
      process.stdout.write(Object.entries(paths).map(([k,v])=>k+" -> "+v.join(", ")).join("; "));
    }catch(e){}
  ' 2>/dev/null || true)"
  printf -- '- Path aliases: `%s`\n' "${alias:-none}"
fi

features=""
for d in src/features features app/features src/modules; do
  [[ -d "$d" ]] && features="$d" && break
done
if [[ -n "$features" ]]; then
  with=(); without=()
  for f in "$features"/*/; do
    name="$(basename "$f")"
    if [[ -f "${f}index.ts" || -f "${f}index.tsx" || -f "${f}index.js" ]]; then with+=("$name"); else without+=("$name"); fi
  done
  printf -- '- Features dir: `%s` (%d features)\n' "$features" "$(( ${#with[@]} + ${#without[@]} ))"
  printf -- '  - with barrel: %s\n' "${with[*]:-none}"
  printf -- '  - without barrel: %s\n' "${without[*]:-none}"
else
  printf -- '- Features dir: none found (check for a domain folder under another name)\n'
fi

rules=()
for f in CLAUDE.md AGENTS.md CONTRIBUTING.md .cursorrules .github/copilot-instructions.md \
  .eslintrc .eslintrc.json .eslintrc.js .eslintrc.cjs eslint.config.js eslint.config.mjs eslint.config.ts; do
  [[ -f "$f" ]] && rules+=("$f")
done
while IFS= read -r f; do rules+=("$f"); done < <(find . -path ./node_modules -prune -o -mindepth 2 -maxdepth 4 \
  \( -name CLAUDE.md -o -name AGENTS.md \) -print 2>/dev/null | sed 's|^\./||' | head -10)
printf -- '- Project rule files (read these first, they override generic rules): %s\n' "${rules[*]:-none}"

if grep -rqlE "^import ['\"]server-only['\"]" src app 2>/dev/null; then
  printf -- "- \`server-only\` guard: used in source\n"
else
  printf -- "- \`server-only\` guard: not found; server modules can leak into client bundles silently\n"
fi

printf '\nzustand 5 runs `persist` migrations only when stored and configured `version` differ. TanStack Query 5 uses `placeholderData: keepPreviousData` and `skipToken`.\n'
