# ISS-0162 — The `check` job of `app.yml` runs 10-15 minutes against its 15-minute limit and was once stopped by it

Серьёзность: LOW. Статус: closed, 2026-12-06T16:51:48Z. Найдено: ORCH (`decisions/0144` Addition 7 и Addition 8), RELEASE-VALIDATOR (шаг 09, критерий 15: «the app check job 10 min 18 s of 15»; шаг 09b, список для DOC-UPDATER), прогон `M3CORE-20261130-01`; заведено DOC-UPDATER, 2026-12-03T17:33:13Z, шаг 10, под следующим свободным номером по заданию ORCH. Пункт планки: Q4 (одна проверка проходит целиком), Q6 (красное от предела времени толкает к перезапуску до зелёного), Q10 (предел ещё должен ловить зависание). Требования: REQ-108 (проверка приложения на GitHub), REQ-030 (проверки на GitHub).

## Что не так

The job `check` of `.github/workflows/app.yml` has `timeout-minutes: 15` (line 32). In the run M3CORE-20261130-01 its time on the five snapshots was (read with `gh api …/actions/runs/<id>/jobs`, started_at → completed_at):

- `ci/m3core-1`, app run 47124263289: attempt 1 **cancelled by the limit** at 15 min 15 s (14:13:44Z → 14:28:59Z); attempt 2 success in 10 min 23 s;
- `ci/m3core-2`, app run 47128184899: success in 14 min 43 s (17 s under the limit);
- `ci/m3core-3`, app run 47136844372: 11 min 40 s;
- `ci/m3core-4`, app run 47146720151: 10 min 18 s;
- `ci/m3core-5`, app run 47158019544: 12 min 23 s.

Earlier runs took 11-15 minutes (`decisions/0144` Addition 7). The job's time varies by up to five minutes on the same code, and its upper end touches the limit, so a run can go red for time alone, with no test failing. That costs a rerun, and a rerun of a red check is exactly what decisions/0079 item 2 and quality-bar §6 item 10 warn about.

ISS-0099 is the same kind of point for `check.yml` (13-15 minutes of its 30); this defect is the app workflow.

## Доказательство

- `decisions/0144` Addition 7 («The app run's check job hit its 15-minute limit … and was rerun») and Addition 8 («the app check took 14 min 43 s of its 15 — a separate Low defect to raise that limit»).
- `handoffs/M3CORE-20261130-01/step-09-release-validator.json` (criterion 15: «the app check job 10 min 18 s of 15»); `step-09b-release-validator.json` (the list for DOC-UPDATER: «the app check limit 10 min 18 s of 15»).
- The times above: `gh api repos/<repo>/actions/runs/<id>/jobs` and `…/attempts/1/jobs` for the five app runs, read by DOC-UPDATER on 2026-12-03 (read-only).
- `grep -n timeout-minutes .github/workflows/app.yml` → 15 (check), 15 (pg), 30, 20, 20.

## Как исправить

1. Measure where the time of the job goes (the steps of the job in the GitHub record: install, unit, int, e2e) on the last ten runs, and write the numbers into the design of the change.
2. Either raise the limit of the job to a value with a margin of at least five minutes over the slowest measured run (for example 25 minutes, as `decisions/0106` did for `check.yml`), with a decision record, or split the job; the steps, their order, the tests and the thresholds stay the same (Q4, Q6). A change of `app.yml` is pinned by `app/test/unit/ci-workflow.test.js`; its rows change by a "was → became" table.

## Маршрут

WF-02 short path is not enough (a change of a check workflow): WF-03 with a decision record (`decisions/`), CODE-DESIGNER → CODE-DESIGN-VALIDATOR → BACKEND-DEV → SECURITY-REVIEWER and REVIEWER → TEST-DESIGNER → TEST-DESIGN-VALIDATOR → TEST-RUNNER (GitHub) → RELEASE-VALIDATOR → DOC-UPDATER.

## Закрыто

Закрыто 2026-12-06T16:51:48Z, уже исправлено; разбор открытых дефектов по `decisions/0149` п. 1.

- **Почему.** Предел задания `check` в `.github/workflows/app.yml` поднят с 15 до 25 минут (строка 32, коммит 1cf7d16, `decisions/0146` Addition 12); с тех пор ни один запуск этого задания не был остановлен пределом (последние зелёные `app.yml` 47652997999 и 47654880357 на `ci/aud003-3` и `ci/aud003-release-2`).
- **Как проверено.** ORCH прочитал названные строки и коммиты в текущем дереве `m0-records` (2026-12-06).

## Note of 2026-12-16 (the defect stays closed)

In `app.yml` 49772169472 (attempt 1, run `M3BUILD-20261215-01`) the job `check` took about 16.7 of its 25 minutes, 911 s of them the int tests (`handoffs/M3BUILD-20261215-01/step-06-test-runner.json`, I4). The margin is about 8 minutes; the next large test file should be measured against it.
On `main` the same day (49790199984, badfa78) the job took 21 min 26 s; the sign came back and is the new defect `ISS-0176` (Medium). This one stays closed.
