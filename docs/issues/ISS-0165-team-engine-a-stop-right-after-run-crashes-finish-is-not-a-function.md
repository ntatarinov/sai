# ISS-0165 — A `requestStop` from outside right after `run()` crashes the team engine with «finish is not a function», and `run()` never settles

Серьёзность: MEDIUM. Статус: closed, 2026-12-03T17:34:49Z. Найдено: CODE-DESIGN-VALIDATOR (шаг 01f, находка 1 (Low) и I4), прогон `M3CORE-20261130-01`; базовое значение измерил BACKEND-DEV (шаг 02, `result.issues` I7); записать как дефект, закрытый этим выпуском, решил ORCH (`decisions/0144` Addition 3, п. (1)); заведено и закрыто DOC-UPDATER, шаг 10. Пункт планки: Q10 (процесс не падает), R2. Требования: REQ-013 (движок: остановка, критерий 9), REQ-125 (критерий 11, CORE-7).

## Что не так

On `main` before this release (the engine of `tools/src/team/engine/engine.js` at the tag `base/M3CORE-20261130-01`, the same code as `main` 56387b5), `run()` first awaits `open()` and only then makes the promise whose resolver it keeps in `finish` (line 1028: `finish = resolve`). `requestStop(reason)` (line 902) can be called by a host or by the SIGINT handler of `runEngineCommand` while `open()` still awaits its last step; the stop then reaches `exit()`, which calls `finish()` (line 897) while `finish` is still `null`. The result: an uncaught `TypeError: finish is not a function`, and `run()` never settles, so the caller waits for ever.

The window is small for the command line (a signal in the first moments), but the build handler of REQ-124 hosts the engine in-process and stops it from outside, so it would meet it.

The design gate at its first two passes thought «run()'s resolver made before open() changes no outcome»; the validator of pass 3 measured it on the base (step 01f, finding 1).

## Доказательство

- `handoffs/M3CORE-20261130-01/step-01f-code-design-validator.json` (finding 1, I4); `decisions/0144` Addition 3 (1).
- `handoffs/M3CORE-20261130-01/step-02-backend-dev.json` (`result.issues` I7): on a clone of the base, an outside `requestStop("signal")` or `requestStop("stop")` right after `run()`, on a start and on a resume, no options → «NOT SETTLED» ×4 and `uncaughtException` «finish is not a function» ×4; on the build: `paused` / `stopped`, no unhandled error.
- Base code: `git show base/M3CORE-20261130-01:tools/src/team/engine/engine.js` lines 897 (`finish();` in `exit()`) and 1026-1029 (`await open();` then `finish = resolve`).

## Как исправить

Done in the run M3CORE-20261130-01 (see «Закрыто»): `run()` sets up its resolver before `open()`, and a stop during the opening is taken only once the resolver exists.

## Маршрут

Closed by WF-02 run `M3CORE-20261130-01` (REQ-125); no further step.

## Закрыто

Закрыто 2026-12-03T17:34:49Z (время с часов), прогон `M3CORE-20261130-01` (WF-02, шаг 10, DOC-UPDATER после PASS RELEASE-VALIDATOR, `handoffs/M3CORE-20261130-01/step-09c-release-validator.json`, после шагов 09 и 09b). Итог: причина устранена, регрессионный тест есть.

- **What was done.** `tools/src/team/engine/engine.js` (step 02, `ddc7567`; reviewed in steps 03 and 04): the resolver of `run()` is made before `open()`; a stop requested during the opening is recorded and taken once the resolver exists, so `run()` settles with the normal stop events and nothing is thrown outside the engine (design `docs/design/M3CORE-team-core.md` 4.8, `decisions/0144` Addition 2 finding 1 and Addition 3 (1)).
- **Regression test.** `tools/test/team-worker-api.test.js`, «WA-8 a requestStop from outside right after run() (start and resume, stop and signal) settles run() and throws nothing outside the engine (decisions/0144 Addition 3)», with the mutant M70 (the resolver back after `open()`) caught by WA-8 (the list of step 06; the test gate passed at step 06f).
- **How it was checked.** RELEASE-VALIDATOR re-ran the case itself on a fresh clone of the work line (step 09, criterion 11 «Extra: … requestStop right after run() settles (Addition 3 (1))»); GitHub `check.yml` run 47158019594 attempt 2 on the snapshot `ci/m3core-5` (tree equal to `8b77c9a`): 2369 of 2369 tools tests, 0 fail, 0 skipped, 0 todo (step 09c). The tests were not run on the owner's Windows PC (`decisions/0110`).
- **Not done here.** The fix reaches `main` with the release of the run (step 11); nothing of it is deployed (the core runs on the worker, not on the site).
