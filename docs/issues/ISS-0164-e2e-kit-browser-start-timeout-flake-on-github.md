# ISS-0164 — The e2e stage of `check.yml` sometimes fails on GitHub because the browser does not start in 20 s (START_TIMEOUT), before any page

Серьёзность: MEDIUM. Статус: closed, 2026-12-06T13:22:08Z. Найдено: TEST-RUNNER (шаг 07, `result.issues` I1, FLAKY), RELEASE-VALIDATOR (шаг 09, F6; шаг 09b, G1 и I2: «the defect should be opened with priority above Low»), прогон `M3CORE-20261130-01`; заведено DOC-UPDATER, 2026-12-03T17:33:13Z, шаг 10, под следующим свободным номером по заданию ORCH (`decisions/0144` Addition 9). Пункт планки: Q4 (одна проверка проходит целиком), Q6 (нестабильная проверка толкает к перезапуску до зелёного; `decisions/0079` п. 2 — нестабильный тест есть дефект, ORCH говорит владельцу). Требования: REQ-030 (проверка на GitHub), REQ-104 (комплект e2e `tools/test/e2e/kit/`: запуск браузера).

## Что не так

The last stage of `npm run check` in `.github/workflows/check.yml` is `npm run e2e`. Its kit starts a real browser (`tools/test/e2e/kit/browser.js`, `launchBrowser`, `startTimeoutMs = 20000`) and waits for the line «DevTools listening» on its stderr. Twice in one day on GitHub runners the browser did not print that line in 20 s; the kit killed it and the whole check went red, after every tools test had passed and before any e2e page was opened:

- `check.yml` run 47146720754, attempt 1 (snapshot `ci/m3core-4`, commit 6934c33), 2026-12-03T16:12:21Z → 16:12:41Z: «e2e: error=START_TIMEOUT: the browser did not start in 20000 ms (no "DevTools listening" line on its stderr); it was killed», after `# tests 2369`, `# pass 2369`, `# fail 0`; attempt 2 on the same commit green (all e2e files ok).
- `check.yml` run 47158019594, attempt 1 (snapshot `ci/m3core-5`, commit e0a8bad), 17:10:20Z: the same line, `exit=1 duration_ms=20055`, after 2369 of 2369 tools tests; attempt 2 on the same commit green («e2e: command=npm run e2e selection=all exit=0 duration_ms=213948»).

So it hit the first attempt of two of the last three snapshots of the run (`ci/m3core-3` was green on its first attempt). Both times the only parallel work was the `app.yml` run of the same commit on other runners. The cause is not established: the saved output is the log of attempt 1 of job 144396637647 (kept by TEST-RUNNER outside the project); the browser's own stderr tail was not analysed.

Not from the work of the run: the files of M3CORE-20261130-01 do not intersect `tools/test/e2e` nor the eight-file import closure of `tools/test/e2e/kit/browser.js` (none under `tools/src/team`) — RELEASE-VALIDATOR, step 09, by quality-bar §6 item 4, way 2.

Why it matters: each time the release waited for a rerun of the whole job (about nine minutes), and a red check that turns green on a rerun is the pattern the bar forbids to accept silently (Q6, `decisions/0079` item 2). Medium, not Low, because it hit two of three first attempts in one day.

## Доказательство

- `handoffs/M3CORE-20261130-01/step-07-test-runner.json` (`result.issues` I1); `step-09-release-validator.json` (F6, and the analysis of attempt 1 in criterion 15); `step-09b-release-validator.json` (G1, I2); `step-09c-release-validator.json` (attempt 2 of 47158019594 green).
- `gh run list --branch ci/m3core-4` and `--branch ci/m3core-5` → `check` 47146720754 and 47158019594 both `success` at attempt 2 (read by DOC-UPDATER on 2026-12-03, read-only).
- Code: `tools/test/e2e/kit/browser.js`, `launchBrowser` (the default `startTimeoutMs = 20000`, the `START_TIMEOUT` error).

## Как исправить

1. ISSUE-FIXER first reproduces or explains it: read the logs of both failed attempts (the browser's stderr tail if the kit prints it; the runner image and the Chrome version of each attempt) and of a series of green runs; measure the browser start time on GitHub runners (the time from spawn to the «DevTools listening» line) over at least 20 runs.
2. Then by the measured cause: a start bound with a margin over the measured spread, or one bounded retry of the browser start inside the kit that is logged and counted (never a retry of a failed test), or a fix of the cause (profile folder, flags, a busy runner). The kit keeps its other bounds; Q6: no skip, no silent retry of a test.
3. A test of the kit: a fake browser that prints the line late (inside and outside the new bound) gives a start and a `START_TIMEOUT` as designed.

## Маршрут

WF-03: ISSUE-FIXER (diagnosis on GitHub records) → CODE-DESIGN-VALIDATOR → CODE-FIXER → SECURITY-REVIEWER and REVIEWER → TEST-DESIGNER → TEST-DESIGN-VALIDATOR → TEST-RUNNER (GitHub series) → RELEASE-VALIDATOR → DOC-UPDATER. Until it is fixed, a START_TIMEOUT rerun is recorded in the run's handoffs with this number, and ORCH tells the owner (`decisions/0079` item 2).

## Закрыто

Закрыто 2026-12-06T13:22:08Z, аудит AUD-003 (WF-03 внутри аудита, `decisions/0148`).

- **Что сделано.** `launchBrowser` в `tools/test/e2e/kit/browser.js` после START_TIMEOUT один раз запускает браузер заново (новый процесс и профиль, первый убит и удалён), с записью `e2e: retry=START_TIMEOUT …`; граница 20 с прежняя. Тесты E2K-11, E2K-11b, E2K-11c; E2K-50 знает новую переменную `SAI_FAKE_CHROME_DELAY_MS`. Что повтор убирает сбой на GitHub, докажет только серия прогонов: если START_TIMEOUT появится дважды подряд, дефект открывается снова.
- **Как проверено.** Проверено на GitHub на снимке `ci/aud003-3` (дерево `m0-records` 0e35f4a): `check.yml` 47652997969 зелёный (tools 2374 теста, traces «следов 0», handoffs-check «нарушений 0», e2e), `app.yml` 47652997999 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью исправлений PASS (`docs/audits/AUD-003/review.json`); маршрут — `decisions/0148` п. 2.
