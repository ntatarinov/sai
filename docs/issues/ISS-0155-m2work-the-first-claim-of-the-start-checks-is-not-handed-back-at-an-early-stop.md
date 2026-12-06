# ISS-0155 — A job claimed by the start check is not handed back when the stop comes before the first turn

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: CODE-FIXER (шаг 05b, `result.issues`, SAME_KIND_OUTSIDE_THE_INPUT), прогон `M2WORK-20261129-01`; принято ORCH как Low (`decisions/0142` Addition 10); заведено DOC-UPDATER, 2026-11-30T02:37:23Z, под номером ORCH (`decisions/0142` Addition 16, пункт (b)), шаг 10. Пункт планки: Q10. Требования: REQ-119 (критерий 3; выполнен по записи RELEASE-VALIDATOR, шаг 9).

## Что не так

The start checks of the worker end with one real claim (`deps.firstClaim`, REQ-119 criterion 1). When that claim answers 200 with a job, the job is held in `nextAnswer` for the first turn of the loop. If the stop (SIGTERM or the STOP path of `stop()`) comes before that first turn, `turns()` in `app/worker/loop.js` returns at `if (stopping) return quietExit();` (line 969 at the work line `71d28ad`) and never reaches `runJob`, whose own stop branch (lines 723-728) would hand the job back at once. The job keeps its lease until the lease expires and the sweep requeues it.

No provider call and no spend happen, so it costs nothing; the job only waits for one lease length (60 s for a text job, 180 s for an owner build) before another claim can take it. decisions/0142 Addition 9 names the hand-back of a job a claim returns after the stop began; this is the same kind on the first claim, outside the input of step 05b.

## Доказательство

`handoffs/M2WORK-20261129-01/step-05b-code-fixer.json` (`result.issues`, the SAME_KIND_OUTSIDE_THE_INPUT item); decisions/0142 Addition 10; `handoffs/M2WORK-20261129-01/step-09-release-validator.json` (`for_doc_updater` item 6 (b)). Reproduce in-process with the worker kit: first claim answers 200 with a job, `stop()` before the loop's first turn → events `start, exit`, no fail post, the job stays `leased` until the sweep.

## Как исправить

1. In `turns()`, when `stopping` is true and `nextAnswer` holds a job, hand it back through the same path as `runJob` (fail of category `timeout`, empty spend) before `quietExit()`; mind ISS-0156 (the hand-back uses an attempt).
2. A WL / WLS case: the stop before the first turn with a held job → one fail post, no provider run, exit 0.

## Маршрут

WF-03 with the next change of `app/worker/loop.js` or with M3.4 (the worker guide), whichever comes first.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** Остановка до первого хода отдаёт задачу первого захвата обратно (`worker/loop.js`). Тест WL-11; дизайн M2WORK. Что при этом тратится попытка — ISS-0156, открыт.
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
