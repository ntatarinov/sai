# ISS-0163 — The software-profile test is still written inline in four places outside `isSoftware`, and the small points the gates of the team core changes left

Серьёзность: LOW. Статус: closed, 2026-12-06T18:04:21Z. Найдено: CODE-FIXER (шаг 05a, `result.issues` I1), REVIEWER (шаг 04, F3), TEST-DESIGN-VALIDATOR (шаг 06d, I1), TEST-DESIGNER (шаг 06c, I2), RELEASE-VALIDATOR (шаг 09b, G2), прогон `M3CORE-20261130-01`; принято ORCH (`decisions/0144` Addition 6, «(fixer 05a) I1»: «using `isSoftware` there joins the Low test defect»); заведено DOC-UPDATER, 2026-12-03T17:33:13Z, шаг 10, под следующим свободным номером по заданию ORCH. Пункт планки: Q5 (тест держит правило), AP-014 (одно правило — в одном месте). Требования: REQ-125 (все 15 критериев выполнены по записи RELEASE-VALIDATOR, шаги 09, 09b, 09c); ничего из этого не ломает критерий.

## Что не так

(a) **One rule in five places.** REQ-125 (CORE-4) has one rule «the profile is `software`». The run made one function for it, `isSoftware(profile)` in `tools/src/team/executor.js` (line 249), and REVIEWER's finding F3 moved `engine/plan.js`, `engine/review.js` and `executor.js` to it (with one `profileRoles` in `engine/plan.js`). Four places outside that step's write set still compare the text themselves:

- `tools/src/team/engine/schedule.js:193` — `config?.roleProfile === "software"` (one run at a time);
- `tools/src/team/executors/claude-cli.js:167` — `io.config.roleProfile === "software"` (the «REPORT-<task>.md only» rule of the results);
- `tools/src/team/executors/scripted.js:205` — `io?.config?.roleProfile !== "software"` (the site files of a scenario);
- `tools/src/team/runner.js:677` — `config?.roleProfile === "software"` (the result rule in the runner).

Behaviour is the same today (readConfig gives only `business` or `software`), but a later change of the rule (a third profile, a profile recorded in the project) has to find five places, and a missed one is silent.

(b) **Two small test points.** (1) The mutant N-4 of the test gate survives: a cancelled result returned before the site files carries `transient: true`; the runner decides «cancelled» before it reads `transient`, so this is not visible through the engine; the direct call in SP-9 (`tools/test/team-software-profile.test.js`) may assert `result.transient === false` (step 06d, I1). (2) An invalid UTF-8 byte after the version pin is not tested: the fake `claude` writes JavaScript strings, which Node encodes as valid UTF-8, so the case needs one more key of `tools/test/fixtures/team/fake-claude.js` (raw bytes, for example in hex) (step 06c, I2).

(c) **One README pointer slightly wider than its source.** `tools/README.md` line 527, «### A host process», first paragraph: «The one-shot structured call `runStructured` of the plan is not in V1: … (decisions/0136 О2)». The statement is true, but decisions/0136 О2 names `owner-local`; the reason for CORE-9 is in the plan note of REQ-125 («CORE-9 `runStructured` is out of V1 (decisions/0136 О2; the «Plan amendments» row of 2026-11-23T17:13:39Z)»). Naming CORE-9 and that row next to the pointer makes it exact (step 09b, G2).

## Доказательство

- `grep -n '"software"' tools/src/team/engine/schedule.js tools/src/team/executors/claude-cli.js tools/src/team/executors/scripted.js tools/src/team/runner.js` → the four lines above (read 2026-12-03 at the work line `8b77c9a`); `grep -n 'export function isSoftware' tools/src/team/executor.js` → line 249.
- `handoffs/M3CORE-20261130-01/step-04-reviewer.json` (F3); `step-05a-code-fixer.json` (`result.issues` I1); `decisions/0144` Addition 5 (finding 3) and Addition 6 («(fixer 05a) I1»).
- `handoffs/M3CORE-20261130-01/step-06d-test-design-validator.json` (I1, N-4); `step-06c-test-designer.json` (I2).
- `handoffs/M3CORE-20261130-01/step-09b-release-validator.json` (G2).

## Как исправить

1. (a) The four places call `isSoftware(config?.roleProfile)` (import from `executor.js`); a test that greps `tools/src/team` for the literal `"software"` outside `config.js` and `executor.js` finds nothing; the business byte-for-byte rows and SP-* stay green.
2. (b) SP-9's direct call asserts `transient === false`; the fake gets a raw-bytes version key and BA-3 a case «pin followed by an invalid UTF-8 byte» → refused, no task process.
3. (c) The README pointer names CORE-9 and the «Plan amendments» row of 2026-11-23T17:13:39Z; EX-37, EXD-1 and PLT-15 read the README and stay green.

## Маршрут

With the next WF-02 run that touches `tools/src/team` (the build handler, REQ-124, imports the core through the barrel and may be the place): CODE-FIXER → SECURITY-REVIEWER and REVIEWER → TEST-DESIGNER → TEST-DESIGN-VALIDATOR → TEST-RUNNER (GitHub) → RELEASE-VALIDATOR → DOC-UPDATER. LOW: nothing behaves differently today.

## Закрыто

Закрыто 2026-12-06T18:04:21Z, раунд `decisions/0149` (просьба владельца «делай тривиальные задачи и средние»).

- **Что сделано.** (a) `schedule.js`, `claude-cli.js`, `scripted.js`, `runner.js` зовут `isSoftware`; тест SP-14 ищет литерал. (b1) SP-9 проверяет `transient === false`. (b2) фейковый claude получил ключ `stdout_hex`, строка BA-3 «версия и байт не UTF-8». (c) ссылка в `tools/README.md` называет CORE-9 и строку «Plan amendments».
- **Как проверено.** Проверено на GitHub на снимке `ci/r149-5` (дерево `m0-records`): `check.yml` 47681093259 зелёный, `app.yml` 47681093238 зелёный (check, pg, e2e, migration-rehearsal, docker); независимое ревью `docs/audits/AUD-003/review-0149.json` (первый проход FAIL, его замечания R149-1 … R149-8 исправлены) и `review-0149-r2.json` (второй проход PASS); маршрут — `decisions/0149` п. 2.
