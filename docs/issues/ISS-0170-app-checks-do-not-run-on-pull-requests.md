# ISS-0170 — A pull request that changes only `app/` shows a green required `check`, although no app check ran on it

Серьёзность: MEDIUM. Статус: open. Найдено: AUD-003, DEPENDENCY-AUDITOR (CI), 2026-12-06 (находка TOOLS-CI-02 (Medium)); заведено ORCH, 2026-12-06. Пункт планки: Q4, Q6 (a green mark that proves nothing about the changed part).
Требования: REQ-030 (the check on GitHub), REQ-108 (the app checks); `decisions/0116` О1.

## Что не так

`.github/workflows/app.yml` runs only on push to `main` and `ci/**` (`decisions/0116` О1: the team proves the app on a `ci/*` snapshot before it pushes `main`). `check.yml` runs on every push and pull request but checks only `tools/`. The protection of `main` requires the context `check`. So Dependabot pull requests #2 and #3, which change only `app/package.json` and `app/package-lock.json`, show «check pass» while nothing of `app/` ran. Merging one of them by the GitHub button would put untested app code on `main`. The job of `app.yml` is also called `check`, the same name as the required context.

## Доказательство

`docs/audits/AUD-003/ci/tools-ci-dependencies.json` (TOOLS-CI-02); ORCH read `gh api repos/ntatarinov/sai/branches/main/protection/required_status_checks` → contexts `["check"]` and `gh pr list` → #1, #2, #3 open, on 2026-12-06.

## Как исправить

1. Now (rule): no pull request is merged on GitHub; a dependency change is redone in a WF-03 run on a `ci/*` snapshot (`decisions/0148` item 4). Pull requests #1-#3 are closed when ISS-0137 is fixed (closing them is the owner's word).
2. Later, if pull requests should carry their own proof: a WF-01 change of REQ-108 and `decisions/0116` О1 that adds `pull_request` with the same paths to `app.yml`, gives its job a distinct name and makes it required; the test of `app/test/unit/ci-workflow.test.js` that pins «push only» changes with it.

## Маршрут

Item 1 with ISS-0137 (from 2026-12-12); item 2 only by a requirement change.
