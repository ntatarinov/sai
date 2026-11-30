# ISS-0156 — The stop hand-back is sent as a fail of category timeout and so uses one attempt of the job

Серьёзность: LOW. Статус: open. Найдено: REVIEWER (шаг 04c, Low 1), прогон `M2WORK-20261129-01`; принято ORCH как Low (`decisions/0142` Addition 11); заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (c)), шаг 10. Пункт планки: Q10. Требования: REQ-118 (критерии 7, 8), REQ-119 (критерий 3); все выполнены по записи RELEASE-VALIDATOR, шаг 9.

## Что не так

decisions/0142 Addition 9 says a job that a claim returns after the stop began is handed back «as interrupted». The worker routes have no category `interrupted`, so the code hands it back as a fail of category `timeout` with an empty spend (`app/worker/loop.js`, `runJob`, lines 723-728 at `71d28ad`). The server treats that as a retryable fail (`app/server/services/jobs.js`, `fail`: requeue when the category is retryable and attempts < max_attempts). The claim had already counted an attempt, so the owner's stop costs the job one attempt with no run: at its last attempt the job ends `failed`/`timeout` although nothing ran. The test WL-4 asserts this behaviour as built (the job comes back `queued` with attempts 1 and `error_category` `timeout`).

## Доказательство

`handoffs/M2WORK-20261129-01/step-04c-reviewer.json` (finding 1, the places named above); `handoffs/M2WORK-20261129-01/step-06-test-designer-worker.json` (`result.issues` I6); decisions/0142 Addition 11; `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (`for_doc_updater` item 6 (c)).

## Как исправить

1. Give the hand-back its own form that does not count an attempt: either a worker category that the server maps to «requeue, attempts − 1», or a separate hand-back route; the server stays the one that decides.
2. Change WL-4 to the new expectation (attempts unchanged after a stop hand-back), and a case at the last attempt: the job is queued again, not `failed`.

## Маршрут

WF-03 with M5 (the client's stop and the limits) or with the next change of the worker routes. LOW: a job only loses one attempt; nothing is paid.
