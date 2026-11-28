# {{Project name}} Clean Code Audit

> Replace every placeholder. Delete this line and every `{{…}}` token before saving.

## 1. Summary

- **Health:** {{Healthy | Needs attention | At risk}}
- **Findings:** {{n}} Critical · {{n}} High · {{n}} Medium · {{n}} Low
- **Mode and scope:** {{Quick | Standard | Deep}} · {{repository | path | feature}}

{{Two to four sentences: the most important result, and the first thing to fix.}}

Top findings:

1. {{ID — one line}}
2. {{ID — one line}}
3. {{ID — one line}}

## 2. Scope and Stack

- **Repository:** {{path or name}} at {{branch and short SHA}}
- **Scope reviewed:** {{paths}} ({{file count}} files)
- **Stack:** {{Next.js, React, TypeScript, store, query library, i18n library, form library, with versions}}
- **Data path:** {{how client code is meant to reach the backend, per project rules}}
- **Excluded:** {{generated, vendored, mocks, tests, or None}}

## 3. Project Rules Applied

| Project rule | Source | Effect on this audit |
|---|---|---|
| {{rule}} | {{CLAUDE.md:line}} | {{which generic rule it overrides or adds}} |

## 4. Scorecard

| Family | Status | Findings | Note |
|---|---|---|---|
| STATE | {{Pass / Warn / Fail / Not assessed}} | {{n}} | {{one line}} |
| DATA | {{status}} | {{n}} | {{one line}} |
| COMP | {{status}} | {{n}} | {{one line}} |
| ARCH | {{status}} | {{n}} | {{one line}} |
| I18N | {{status}} | {{n}} | {{one line}} |
| A11Y | {{status}} | {{n}} | {{one line}} |
| TEST | {{status}} | {{n}} | {{one line}} |
| HYG | {{status}} | {{n}} | {{one line}} |

For a family with no findings, the note reads: No substantiated findings in the reviewed scope.

## 5. Findings

### {{STATE-001}} — {{concise title}}

- **Rule:** `{{state/persist-hygiene}}`
- **Severity:** {{Critical | High | Medium | Low}}
- **Confidence:** {{High | Medium}}
- **Location:** `{{path:line}}` (also `{{path:line}}`, …)
- **Evidence:** {{what the code does, quoted briefly in backticks}}
- **Why it matters:** {{the failure or change cost in this codebase}}
- **Fix:** {{the smallest change that removes the cause}}
- **Verification:** {{test, check, or observable behaviour that proves the fix}}

Order findings by family (STATE, DATA, COMP, ARCH, I18N, A11Y, TEST, HYG), then by severity.

## 6. Feature Conformance

### {{feature name}}

| Part | Status | Evidence |
|---|---|---|
| {{api + keys}} | {{Present / Partial / Missing / N/A}} | {{path:line}} |

## 7. Refactor Roadmap

1. **{{Step name}}**: {{files touched}}. Done when {{acceptance check}}. Tests to update: {{tests or None}}.

## 8. Validation

| Command | Result | Note |
|---|---|---|
| {{scan-patterns.py --root .}} | {{n candidates}} | {{n confirmed, n dismissed}} |

## 9. Out of Scope and Limits

- {{What was not assessed and why, open questions, Low-confidence leads}}
