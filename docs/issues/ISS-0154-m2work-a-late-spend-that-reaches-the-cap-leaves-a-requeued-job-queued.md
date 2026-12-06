# ISS-0154 — A late `/spend` that takes a requeued job exactly to its cap leaves the job queued forever

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: CODE-FIXER (шаг 05b, `result.issues`, RESIDUAL), прогон `M2WORK-20261129-01`; принято ORCH как Low (`decisions/0142` Addition 10); заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (a)), шаг 10. Пункт планки: Q10 (задача не должна висеть без конца). Требования: REQ-118 (все критерии выполнены по записи RELEASE-VALIDATOR, шаг 9).

## Что не так

The server refuses to claim a job whose booked spend is at or over its cap (`claimOne` in `app/server/db/job-store.js`, decisions/0142 Addition 9), and the sweep `sweepExpired` ends an expired lease at the cap as `failed` with category `budget`. One path is left between them: the lease of a text job expires, the sweep requeues it (below the cap), and only then the last epoch's holder posts a late `/spend` (rule (d) of decisions/0142 Addition 3) whose entries take the total **exactly** to the cap. That post is not over the cap, so it is booked and the job is not ended. The job is now `queued` at its cap: no claim takes it, the sweep reads only leases, and the poll hint does not count it as busy. It stays `queued` and never runs.

Nothing is lost and nothing is paid twice: the spend is booked once, no provider runs. The owner only sees a request that never moves.

## Доказательство

`handoffs/M2WORK-20261129-01/step-05b-code-fixer.json` (`result.issues`, the RESIDUAL item); decisions/0142 Addition 10 («a late `/spend` that takes a requeued job exactly to its cap leaves it queued forever (it never runs, nothing is lost)»); `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (`for_doc_updater` item 6 (a)). Reproduce on PGlite: a job of cap 1.5 with 1.0 booked, lease expired and swept to `queued`, then `/spend` of 0.5 from the last epoch's holder → 200 `booked` 1, the job stays `queued`, every following claim answers 204.

## Как исправить

1. When a booking takes a `queued` job to or over its cap, end it in the same transaction as `failed` with category `budget` (as the sweep and the claim already treat a job at its cap), or let the sweep also end queued jobs at their cap.
2. A test beside JOB-19 / JOB-21: the case above ends `failed`/`budget`, the ledger keeps the one booking, a claim after it answers 204.

## Маршрут

WF-03 with the spend caps of M5 or before the first paid run (G2), whichever comes first. LOW: no real model call is made before G2 and G6, so the stuck job cannot cost money now.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** Оператор S13 `failQueuedAtCap` в `bookSpend`: поставленная обратно задача, дошедшая до потолка трат, завершается с `budget` в той же транзакции; повтор ничего не меняет. Тест JOB-31; дизайн M2WORK.
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
