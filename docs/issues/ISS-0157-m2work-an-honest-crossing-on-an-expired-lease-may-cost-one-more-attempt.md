# ISS-0157 — An honest crossing of the cap on an already expired lease ends the old way: one more paid attempt may follow

Серьёзность: LOW. Статус: open. Найдено: REVIEWER (шаг 04c, Low 2), прогон `M2WORK-20261129-01`; принято ORCH как Low (`decisions/0142` Addition 11); заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (d)), шаг 10. Пункт планки: Q10 (расход ограничен). Требования: REQ-118 (критерий 8), REQ-119 (критерий 3); выполнены по записи RELEASE-VALIDATOR, шаг 9.

## Что не так

decisions/0142 Addition 9: a post from the holder of the job's **current live** lease that takes the job over its cap is booked and ends the job as `failed`/`budget`. When the lease already expired before the hand-back (the worker lost contact longer than the lease), the honest crossing ends the old way: complete answers 409 `lease_lost`, the worker keeps the entries; its `/spend` of the last epoch is refused 422 (`app/server/services/jobs.js`, `bookSpend`, expired lease → 422; lines 462-464 at `71d28ad`); the worker exits 5 and writes the unbooked file. The sweep sees only the booked total, which is still below the cap, and requeues the job, so one more paid attempt may run; the next crossing then ends the job as `budget`.

No money can be spent now: no real model call is made before G2 and G6. With real calls the overshoot is at most one more attempt of the job.

## Доказательство

`handoffs/M2WORK-20261129-01/step-04c-reviewer.json` (finding 2, the places named above); decisions/0142 Addition 11; `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (`for_doc_updater` item 6 (d)).

## Как исправить

1. Accept the spend of the last epoch's holder on an expired lease when it crosses the cap (book it and end the job as `budget`), or let the sweep read the worker's unbooked crossing; decide together with the caps of M5.
2. A JOB-19 / WLS case: the crossing after the lease expired → booked once, the job `failed`/`budget`, no further claim, no exit 5.

## Маршрут

WF-03 with the spend caps of M5, before the first paid run (G2).
