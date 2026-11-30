# ISS-0160 — Test Low points of the run M2WORK-20261129-01: a 5 s window in WRK-1, kk and en of the changed keys not pinned, two uncovered cases, two inert @ts-ignore, a file reference of REQ-118 criterion 2

Серьёзность: LOW. Статус: open. Найдено: TEST-DESIGN-VALIDATOR (шаг 06g, Low 1-3), RELEASE-VALIDATOR (шаг 9, F3, F4), прогон `M2WORK-20261129-01`; заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (g)), шаг 10. Пункт планки: Q5 (тест держит критерий), Q6 (знаки обхода проверки), Q12. Требования: REQ-118 (критерии 2, 12), REQ-119; все критерии выполнены по записи RELEASE-VALIDATOR, шаг 9.

## Что не так

- **(a) 06g Low 1.** `app/test/e2e/workers.test.js` WRK-1, step 6b, is deterministic only while the held list of worker names arrives within the page's own `NAMES_WAIT_MS` of 5 s after the reload (the page drops a late list by design). The window is normally well under a second.
- **(b) 06g Low 2.** Only the ru texts of the changed keys are pinned word for word (and `wrk_seen_never.en`) in `app/test/unit/texts.test.js` TX-14 and WRK-1; kk and en of these keys rest on the text readers (08c, 08e) and on the generic checks (three languages non-empty, same placeholders).
- **(c) 06g Low 3.** Not covered (from REVIEWER 04e I2, named by 06f I2): `totp_required` inside the switch-off form, and the placement of that form at the phone width (the stacked cell). WRK-1 runs one window size and an admin without a second factor.
- **(d) RELEASE-VALIDATOR F4.** `app/test/fixtures/worker/kit.js` holds two `// @ts-ignore` lines (lines 441 and 451 at `71d28ad`, moved there by step 07, aa22ca1). `app/jsconfig.json` includes no `test/` path, so `tsc` never reads them and they suppress nothing in the check command; they are inert erosion markers that the reviewers' own Q6 search lists.
- **(e) RELEASE-VALIDATOR F3.** REQ-118 criterion 2 names `app/server/services/jobs.js` among the files that `grep -rnE 'withWorker\(' app/server` prints; the command prints `app/server/db/tx.js` and `app/server/services/workers.js` only (`jobs.js` runs inside `workerTransaction` of `workers.js`). The output is a subset, so the criterion's «only» holds; the reference is left as it is now (decisions/0142 Addition 16) and fixed by a micro-amendment with the next edit of the block.

## Доказательство

`handoffs/M2WORK-20261129-01/step-06g-test-design-validator.json` (`result.findings`, three Low), `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (findings F3 and F4, `for_doc_updater` item 6 (g)); decisions/0142 Addition 16. `grep -n "@ts-ignore" app/test/fixtures/worker/kit.js` → lines 441 and 451; `grep -rnE 'withWorker\(' app/server` → two files.

## Как исправить

1. (a) If WRK-1 ever shows red on GitHub at step 6b, shorten the work in that window; do not loosen the check (06f I1, 06g).
2. (b) Pin kk and en of the changed keys in TX-14 after the native-speaker reading of ISS-0127 (kk) and the owner's G21 (en).
3. (c) A WRK case with an admin who has a second factor (switch-off asks the code) and one at 390 px for the stacked form.
4. (d) Replace both `@ts-ignore` with a typed cast at the next edit of `kit.js`.
5. (e) A WF-01 micro-amendment of REQ-118 criterion 2: the expected files are `app/server/db/tx.js` and `app/server/services/workers.js` (with `before_copy`).

## Маршрут

With the next test step of the worker section or the next WF-01 edit of REQ-118, whichever comes first.
