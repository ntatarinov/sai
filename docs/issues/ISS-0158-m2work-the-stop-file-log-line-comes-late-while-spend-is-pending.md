# ISS-0158 — While spend is pending, the worker logs `stop_file` only after the pending entry ends

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: TEST-DESIGNER, дорожка «worker» (шаг 06, `result.issues` I1, DISCREPANCY), прогон `M2WORK-20261129-01`; принято ORCH как Low (`decisions/0142` Addition 12 I1); заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (e)), шаг 10. Пункт планки: Q12 (код и проект согласованы). Требования: REQ-119 (критерий 3; выполнен по записи RELEASE-VALIDATOR, шаг 9).

## Что не так

Design `docs/design/M2WORK-queue-worker.md` 4.10.4 says each turn runs (4) the pending spend post and then (5) the STOP-file check, which logs `stop_file` when the file appears. In the code (`app/worker/loop.js`, `turns()`), when spend is pending the turn posts it in step (4) and then `continue`s, so step (5) never runs while the post keeps failing: a STOP file planted then is logged only after the pending entry ends (measured with `kit.runLoop`: complete 409, `/spend` 503 then status 0, STOP planted after the second post → no `stop_file` line before the guard exit 3).

The behaviour is safe: no claim is sent and the post goes on. Only the log line is late, so an owner reading the log does not see at once that the worker took his STOP. WLS-8 asserts the safe behaviour as built.

## Доказательство

`handoffs/M2WORK-20261129-01/step-06-test-designer-worker.json` (`result.issues` I1); decisions/0142 Addition 12 I1; `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (`for_doc_updater` item 6 (e)).

## Как исправить

1. In `turns()`, check the STOP file (and log `stop_file` once when it appears) before the `continue` of the pending-spend step, without sending a claim.
2. Change WLS-8 to expect the `stop_file` line at the first turn after the file appears, with the post still going on.

## Маршрут

WF-03 with the next change of `app/worker/loop.js`, at the latest with the worker guide of M3.4.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** Шаг ожидания трат проверяет файл STOP и пишет `stop_file` один раз. WLS-8 изменён; дизайн M2WORK.
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
