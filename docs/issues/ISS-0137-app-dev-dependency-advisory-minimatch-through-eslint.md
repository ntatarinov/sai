# ISS-0137 — app/: a dev-only advisory (minimatch, GHSA-g3hv-75wg-m249) comes in through eslint 10.11.0

Серьёзность: MEDIUM. Статус: open. Найдено: AUD-002, SECURITY-AUDITOR (app), 2026-11-22 (находки SEC-APP-04 (Medium)); заведено ORCH, 2026-11-22T19:32:14Z. Пункт планки: Q7 and the dependency rule of WF-05 (a known vulnerability is High; set to Medium because the package is dev-only and unreachable from the internet).
Требования: REQ-108 criterion 1 (pins at least 14 days old, licences).

## Что не так

- `npm audit` reports the advisory through eslint 10.11.0 in the dev tree; `npm audit --omit=dev` reports 0 vulnerabilities, so production is not affected. The AUDIT-COMPILER may rescale it.

## Доказательство

docs/audits/AUD-002/app/security.json (SEC-APP-04).

## Как исправить

1. Update eslint (or its minimatch) to the first fixed version that is at least 14 days old (the pin rule of REQ-108 criterion 1), in app/package.json and the lock file; the CI check and the lint rows prove it. A dependency change goes through WF-03 and a ci/* snapshot.

## Маршрут

WF-03 (a small dependency change; RELEASE-VALIDATOR re-reads `npm audit` on GitHub).

## Добавлено 2026-11-23

Dependabot (switched on by decisions/0132) opened pull request #1 «Bump minimatch and eslint in /tools» on the same advisory for the tools folder. It is NOT merged: it is made against `main` (the old tools) and would conflict with the work line; the pins must also be at least 14 days old (REQ-108 criterion 1). Handle both folders (app and tools) in one WF-03 run after the records are on `main` (M0.13), then close the pull request.

## Добавлено 2026-12-06 (AUD-003)

The audit AUD-003 found a second advisory on the same path: `cross-spawn` 7.0.6 through eslint 10.11.0, in both `app/` and `tools/` (GHSA-ghv9-86vm-4v8m critical, GHSA-m6qr-m48x-3xhh and GHSA-w3gc-668g-rf8f high; all Windows only; eslint calls cross-spawn only for `--init`, `--inspect-config` and `--env-info`, Sai runs only `eslint . --max-warnings 0`; `npm audit --omit=dev` is 0 in both folders). Finding TOOLS-CI-01 in `docs/audits/AUD-003/ci/tools-ci-dependencies.json`. Dependabot opened pull request #3 for `app/` only. The first fixed version 7.1.1 is of 2026-11-28, so by the 14-day rule of REQ-108 criterion 1 the run is done on or after 2026-12-12 for both folders and both advisories at once (`decisions/0148` item 4); pull requests #1-#3 are then closed (ISS-0170).
