#!/usr/bin/env python3
"""Validate the structure of a CLEAN_CODE_AUDIT.md written by next-js-clean-code.

Usage:
  validate-report.py <CLEAN_CODE_AUDIT.md> [--root DIR]
  validate-report.py --self-test    Validate built-in samples (CI smoke test).

It checks structure and evidence discipline, not prose quality:
- the title and the nine required sections, in order;
- no template tokens left behind;
- one health verdict, and summary counts that match the findings;
- every finding has a known family ID, a rule slug, a valid severity and confidence,
  a path:line location, evidence, a reason, and a fix; no ID appears twice;
- scorecard rows use known families and statuses, their counts match the findings,
  and no family with a High or Critical finding is marked Pass;
- every `path:line` in backticks names a file that exists under the project root and a line inside
  it. The root is --root, or the report's folder when it holds a package.json; otherwise the check
  is skipped. A short path (`cart.store.ts:12`) passes when it ends exactly one project file.
JSX and generics inside backticks are fine; only {{...}} tokens count as placeholders.
"""

from __future__ import annotations

import os
import re
import sys
import tempfile
from pathlib import Path

TITLE_RE = re.compile(r"^#\s+.+\bClean Code Audit\s*$", re.M)

HEADINGS = [
    "## 1. Summary",
    "## 2. Scope and Stack",
    "## 3. Project Rules Applied",
    "## 4. Scorecard",
    "## 5. Findings",
    "## 6. Feature Conformance",
    "## 7. Refactor Roadmap",
    "## 8. Validation",
    "## 9. Out of Scope and Limits",
]

FAMILIES = ("STATE", "DATA", "COMP", "ARCH", "I18N", "A11Y", "TEST", "HYG")
SEVERITIES = ("Critical", "High", "Medium", "Low")
CONFIDENCE = ("High", "Medium")
STATUSES = ("Pass", "Warn", "Fail", "Not assessed")
VERDICTS = ("Healthy", "Needs attention", "At risk")
REQUIRED_FIELDS = ("Rule", "Severity", "Confidence", "Location", "Evidence", "Why it matters", "Fix")

PLACEHOLDER_RE = re.compile(r"\{\{|Replace every placeholder")
FINDING_RE = re.compile(r"^###\s+(" + "|".join(FAMILIES) + r")-(\d{3})\b", re.M)
FIELD_RE = re.compile(r"^-\s+\*\*(?P<name>[^*]+):\*\*\s*(?P<value>.*)$", re.M)
RULE_RE = re.compile(r"^`?[a-z0-9]+/[a-z0-9-]+`?$")
LOCATION_RE = re.compile(r"[\w./@\[\]()-]+\.[a-z]{1,5}:\d+")
COUNTS_RE = re.compile(
    r"\*\*Findings:\*\*\s*(\d+)\s+Critical\s+·\s+(\d+)\s+High\s+·\s+(\d+)\s+Medium\s+·\s+(\d+)\s+Low"
)
HEALTH_RE = re.compile(r"\*\*Health:\*\*\s*(.+)$", re.M)


def _section(text: str, heading: str) -> str:
    start = text.find(heading)
    if start < 0:
        return ""
    nxt = text.find("\n## ", start + len(heading))
    return text[start: nxt if nxt >= 0 else len(text)]


def _cells(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def _findings(text: str) -> list[dict]:
    body = _section(text, "## 5. Findings")
    matches = list(FINDING_RE.finditer(body))
    out = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        block = body[m.start():end]
        fields = {f.group("name").strip(): f.group("value").strip() for f in FIELD_RE.finditer(block)}
        out.append({"id": "%s-%s" % (m.group(1), m.group(2)), "family": m.group(1), "fields": fields})
    return out


def _check_findings(findings: list[dict], errors: list[str]) -> None:
    seen = set()
    for f in findings:
        fid, fields = f["id"], f["fields"]
        if fid in seen:
            errors.append("duplicate finding ID %s" % fid)
        seen.add(fid)
        for name in REQUIRED_FIELDS:
            if not fields.get(name):
                errors.append("%s: missing or empty **%s:**" % (fid, name))
        sev = fields.get("Severity", "")
        if sev and sev not in SEVERITIES:
            errors.append("%s: severity %r is not one of %s" % (fid, sev, ", ".join(SEVERITIES)))
        conf = fields.get("Confidence", "")
        if conf and conf not in CONFIDENCE:
            errors.append("%s: confidence %r must be High or Medium (Low goes under Limits)" % (fid, conf))
        rule = fields.get("Rule", "")
        if rule and not RULE_RE.match(rule):
            errors.append("%s: rule %r is not a slug like `state/persist-hygiene`" % (fid, rule))
        loc = fields.get("Location", "")
        if loc and not LOCATION_RE.search(loc):
            errors.append("%s: location %r has no path:line" % (fid, loc))


def _check_summary(text: str, findings: list[dict], errors: list[str]) -> None:
    summary = _section(text, "## 1. Summary")
    health = HEALTH_RE.search(summary)
    if not health:
        errors.append("summary has no **Health:** line")
    elif health.group(1).strip().strip("*") not in VERDICTS:
        errors.append("health verdict %r is not one of %s" % (health.group(1).strip(), ", ".join(VERDICTS)))
    counts = COUNTS_RE.search(summary)
    if not counts:
        errors.append("summary has no '**Findings:** n Critical · n High · n Medium · n Low' line")
        return
    stated = dict(zip(SEVERITIES, (int(n) for n in counts.groups())))
    actual = {s: sum(1 for f in findings if f["fields"].get("Severity") == s) for s in SEVERITIES}
    if stated != actual:
        errors.append("summary counts %s do not match findings %s" % (stated, actual))


def _check_scorecard(text: str, findings: list[dict], errors: list[str]) -> None:
    rows = [_cells(l) for l in _section(text, "## 4. Scorecard").splitlines() if l.startswith("|")]
    rows = [r for r in rows if r and r[0] not in ("Family", "") and not set(r[0]) <= set("-: ")]
    seen = set()
    for r in rows:
        if len(r) < 3:
            errors.append("scorecard row %r has too few columns" % "|".join(r))
            continue
        fam, status, count = r[0], r[1], r[2]
        if fam not in FAMILIES:
            errors.append("scorecard family %r is unknown" % fam)
            continue
        seen.add(fam)
        if status not in STATUSES:
            errors.append("scorecard %s status %r is not one of %s" % (fam, status, ", ".join(STATUSES)))
        mine = [f for f in findings if f["family"] == fam]
        if count.isdigit() and int(count) != len(mine):
            errors.append("scorecard %s says %s findings, report has %d" % (fam, count, len(mine)))
        severe = [f for f in mine if f["fields"].get("Severity") in ("Critical", "High")]
        if status == "Pass" and severe:
            errors.append("scorecard %s is Pass but has High/Critical %s" % (fam, severe[0]["id"]))
    for fam in sorted({f["family"] for f in findings} - seen):
        errors.append("findings use family %s but the scorecard has no %s row" % (fam, fam))


CITED_RE = re.compile(r"`([^`\s]*?([\w@\[\]()-]+\.[a-z]{1,5})):(\d+)")


SKIP_DIRS = {"node_modules", ".git", ".next", "dist", "build", "coverage", ".turbo"}


def _project_files(root: Path) -> list[str]:
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        rel_dir = os.path.relpath(dirpath, root)
        for name in filenames:
            files.append(name if rel_dir == "." else rel_dir.replace(os.sep, "/") + "/" + name)
    return files


def check_paths(text: str, root: Path) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    index: list[str] | None = None
    lengths: dict[str, int] = {}
    for m in CITED_RE.finditer(text):
        rel, line = m.group(1), int(m.group(3))
        if not (root / rel).is_file():
            if index is None:
                index = _project_files(root)
            matches = [f for f in index if f == rel or f.endswith("/" + rel)]
            if not matches:
                errors.append("cited path not found: %s" % rel)
                continue
            if len(matches) > 1:
                warnings.append("short path %s matches %d files; cite it in full" % (rel, len(matches)))
                continue
            rel = matches[0]
        if rel not in lengths:
            with (root / rel).open(encoding="utf-8", errors="ignore") as fh:
                lengths[rel] = sum(1 for _ in fh)
        if line > lengths[rel]:
            errors.append("cited line %s:%d is past the end of the file (%d lines)" % (rel, line, lengths[rel]))
    return sorted(set(errors)), sorted(set(warnings))


def validate(text: str) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    if not TITLE_RE.search(text):
        errors.append("no H1 ending in 'Clean Code Audit'")
    pos = -1
    for h in HEADINGS:
        i = text.find("\n" + h)
        if i < 0:
            errors.append("missing section %r" % h)
        elif i < pos:
            errors.append("section %r is out of order" % h)
        else:
            pos = i
    for n, line in enumerate(text.splitlines(), 1):
        if PLACEHOLDER_RE.search(line):
            errors.append("line %d: unresolved template token" % n)
            break
    findings = _findings(text)
    _check_findings(findings, errors)
    _check_summary(text, findings, errors)
    _check_scorecard(text, findings, errors)
    if not findings:
        warnings.append("no findings: confirm the scorecard says why for every family")
    return errors, warnings


GOOD = """# Shop Clean Code Audit

## 1. Summary

- **Health:** Needs attention
- **Findings:** 0 Critical · 1 High · 1 Medium · 0 Low
- **Mode and scope:** Standard · repository

The persisted wizard store never migrates.

## 2. Scope and Stack

- **Scope reviewed:** src (120 files)

## 3. Project Rules Applied

| Project rule | Source | Effect on this audit |
|---|---|---|
| Locale is part of every query key | CLAUDE.md:40 | overrides data/locale-in-key |

## 4. Scorecard

| Family | Status | Findings | Note |
|---|---|---|---|
| STATE | Fail | 1 | migration never runs |
| COMP | Warn | 1 | one mixed component |
| DATA | Pass | 0 | No substantiated findings in the reviewed scope. |

## 5. Findings

### STATE-001 — Wizard store migrate never runs

- **Rule:** `state/persist-hygiene`
- **Severity:** High
- **Confidence:** High
- **Location:** `src/features/wizard/store/wizard.store.ts:41`
- **Evidence:** `persist(immer(...), { migrate })` with no `version`
- **Why it matters:** returning users keep the old shape
- **Fix:** add `version: 1`
- **Verification:** seed v0 state, reload, expect renamed key

### COMP-001 — `<WizardPanel />` mixes fetch, state, and layout

- **Rule:** `comp/responsibilities`
- **Severity:** Medium
- **Confidence:** Medium
- **Location:** `src/features/wizard/WizardPanel.tsx:12` (also `src/features/wizard/Steps.tsx:8`)
- **Evidence:** `useQuery<Options>` and `useReducer` in one 280-line file
- **Why it matters:** every step change touches one file
- **Fix:** split into container and step leaves
- **Verification:** each step renders in isolation in a unit test

## 6. Feature Conformance

### wizard

| Part | Status | Evidence |
|---|---|---|
| store | Partial | src/features/wizard/store/wizard.store.ts:41 |

## 7. Refactor Roadmap

1. **Store**: wizard.store.ts. Done when reload keeps picks.

## 8. Validation

| Command | Result | Note |
|---|---|---|
| scan-patterns.py | 12 candidates | 2 confirmed |

## 9. Out of Scope and Limits

- Performance was not assessed.
"""

BAD_CASES = [
    ("placeholder", GOOD.replace("Shop Clean", "{{Project name}} Clean"), "unresolved template token"),
    ("missing section", GOOD.replace("## 6. Feature Conformance", "## Six"), "missing section"),
    ("bad verdict", GOOD.replace("**Health:** Needs attention", "**Health:** Fine"), "health verdict"),
    ("counts mismatch", GOOD.replace("0 Critical · 1 High", "0 Critical · 2 High"), "do not match"),
    ("bad severity", GOOD.replace("- **Severity:** High", "- **Severity:** Urgent"), "severity"),
    ("low confidence", GOOD.replace("- **Confidence:** Medium", "- **Confidence:** Low"), "confidence"),
    ("no line number", GOOD.replace("wizard.store.ts:41`", "wizard.store.ts`", 1), "no path:line"),
    ("missing fix", GOOD.replace("- **Fix:** add `version: 1`\n", ""), "**Fix:**"),
    ("bad rule", GOOD.replace("`state/persist-hygiene`", "`persist`"), "not a slug"),
    ("duplicate id", GOOD.replace("### COMP-001", "### STATE-001"), "duplicate finding ID"),
    ("pass with high", GOOD.replace("| STATE | Fail |", "| STATE | Pass |"), "is Pass but"),
    ("scorecard count", GOOD.replace("| COMP | Warn | 1 |", "| COMP | Warn | 3 |"), "says 3 findings"),
    ("missing family row", GOOD.replace("| COMP | Warn | 1 | one mixed component |\n", ""),
     "no COMP row"),
    ("no title", GOOD.replace("# Shop Clean Code Audit", "# Shop Review"), "no H1"),
]


def self_test() -> int:
    failures = []
    errs, _ = validate(GOOD)
    if errs:
        failures.append("good sample rejected: %s" % errs)
    for name, text, expect in BAD_CASES:
        errs, _ = validate(text)
        if not any(expect in e for e in errs):
            failures.append("%s: expected an error containing %r, got %s" % (name, expect, errs))
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "CLEAN_CODE_AUDIT.md"
        p.write_text(GOOD, encoding="utf-8")
        if main([str(p)]) != 0:
            failures.append("CLI rejected the good sample")
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        cited = sorted({m.group(1) for m in CITED_RE.finditer(GOOD) if "/" in m.group(1)})
        for rel in cited:
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            (root / rel).write_text("x\n" * 300, encoding="utf-8")
        errs, _ = check_paths(GOOD, root)
        if errs:
            failures.append("path check rejected existing files: %s" % errs)
        (root / cited[0]).unlink()
        errs, _ = check_paths(GOOD, root)
        if not any("cited path not found" in e for e in errs):
            failures.append("path check missed a deleted file")
        (root / cited[0]).write_text("x\n", encoding="utf-8")
        errs, _ = check_paths(GOOD.replace(cited[0] + ":", cited[0] + ":999", 1), root)
        if not any("past the end" in e for e in errs):
            failures.append("path check missed a line past the end")
    for f in failures:
        print("FAIL  " + f, file=sys.stderr)
    if failures:
        return 1
    print("validate-report self-test: %d cases passed" % (len(BAD_CASES) + 5))
    return 0


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    if argv[0] == "--self-test":
        return self_test()
    path = Path(argv[0])
    if not path.is_file():
        print("not found: %s" % path, file=sys.stderr)
        return 2
    root = None
    if "--root" in argv[1:]:
        i = argv.index("--root")
        if i + 1 >= len(argv):
            print("--root needs a directory", file=sys.stderr)
            return 2
        root = Path(argv[i + 1])
    elif (path.parent / "package.json").is_file():
        root = path.parent
    text = path.read_text(encoding="utf-8")
    errors, warnings = validate(text)
    if root is not None:
        path_errors, path_warnings = check_paths(text, root)
        errors += path_errors
        warnings += path_warnings
    for w in warnings:
        print("WARN  " + w)
    for e in errors:
        print("FAIL  " + e)
    if errors:
        print("\n%d problem(s) in %s" % (len(errors), path))
        return 1
    print("OK  %s passes structure and evidence checks" % path)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
