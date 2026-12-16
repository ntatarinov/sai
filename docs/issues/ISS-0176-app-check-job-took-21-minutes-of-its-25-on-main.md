# ISS-0176 — The `check` job of `app.yml` took 21 min 26 s of its 25 on `main`: the margin of `ISS-0162` is gone again

Серьёзность: MEDIUM. Статус: open. Найдено: RELEASE-FINALIZER прогона `M3BUILD-20261215-01` (step 11, finding 2 of `docs/releases/M3BUILD-20261215-01.md`), заведено DOC-UPDATER, 2026-12-16T12:39:17Z. Пункты планки: Q4 (одна проверка проходит целиком), Q6, Q10.
Требования: REQ-108 (проверка приложения на GitHub), REQ-030 (проверки на GitHub).

## Что не так

The job `check` of `.github/workflows/app.yml` has `timeout-minutes: 25` (line 32). On the released commit badfa78 it took 21 min 26 s (`app.yml` 49790199984, 11:52:37Z to 12:14:03Z; its step «Run the app check» 21 min 7 s), a margin of 3 min 34 s. `ISS-0162` asked for at least five minutes over the slowest measured run; it is closed (the limit was raised from 15 to 25 minutes).

The same `app/` code took 16 min 20 s on `ci/m3build-mutants` (49772207183), and about 16.7 minutes in 49772169472 (911 s of them the int tests). So the time varies by about five minutes on the same code, and the next slow runner or the next large test file can stop the job by the limit with no test failing.

This is the sign of `ISS-0162` come back, so the severity is MEDIUM by the rule of `docs/workflows/WF-03-defect.md`, step 1, item 1; whether the cause is the same is for the diagnosis.

## Доказательство

`gh run view 49790199984 --json jobs` and `gh run view 49772207183 --json jobs` (read by DOC-UPDATER on 2026-12-16, read-only); `handoffs/M3BUILD-20261215-01/step-06-test-runner.json` (I4); `docs/issues/ISS-0162-*.md`.

## Как исправить

Measure where the time of the job goes on the last ten runs (which int test files take most), then raise the limit with a decision record or split the job; the steps, the tests and the thresholds stay (Q4, Q6). A change of `app.yml` is pinned by `app/test/unit/ci-workflow.test.js`. A run stopped by the limit is not repeated until green (`decisions/0079` item 2).

## Маршрут

WF-03, as written in `ISS-0162`.
