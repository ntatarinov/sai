# ISS-0174 — EN-67 (race) «four resume at once» is unstable: a losing resume got E_CHANNEL_DROPPED, which the test does not allow

Серьёзность: MEDIUM. Статус: open. Найдено: TEST-DESIGN-VALIDATOR and TEST-RUNNER прогона `M3BUILD-20261215-01` (`step-05g-test-design-validator-r2.json`, I1; `step-06-test-runner.json`, F2), заведено DOC-UPDATER, 2026-12-16T11:36:22Z, шаг 10, под номером по заданию ORCH. Пункты планки: Q4 (одна проверка проходит целиком), Q5 (тесты не зависят от порядка и нагрузки), Q10.
Требования: REQ-009 (the team engine, resume).

## Что не так

`check.yml` 49772207167 (`ci/m3build-mutants`, commit 76989ab), attempt 1: 1 of 2403 tests failed, result line printed 2026-12-16T10:17:30Z, the other test files running in parallel in the same `node --test` process on one ubuntu-24.04 runner. The test is declared at `tools/test/team-recovery.test.js:1998`, the failing assertion is at line 2035:

```
# Subtest: EN-67 (race) four resume at once: one engine, the others refused, one PROJECT_RESUMED; senders of say to the opening engine never get E_DISK
not ok 1874 - EN-67 (race) four resume at once: one engine, the others refused, one PROJECT_RESUMED; senders of say to the opening engine never get E_DISK
  ---
  duration_ms: 313.075239
  type: 'test'
  location: 'tools/test/team-recovery.test.js:1998:3'
  failureType: 'testCodeFailure'
  error: |-
    The input did not match the regular expression /^E_(ENGINE_RUNNING|ALREADY_RUNNING|PROJECT_BUSY): /. Input:

    'E_CHANNEL_DROPPED: Сообщение не выполнено: проект перезапускался. Повторите команду\n'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected:
  actual: |-
    E_CHANNEL_DROPPED: Сообщение не выполнено: проект перезапускался. Повторите команду

  operator: 'match'
  stack: |-
    TestContext.<anonymous> (tools/test/team-recovery.test.js:2035:16)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

(The runner's checkout prefix is removed from the paths.) The same test passed on the same `tools/` tree in `check.yml` 49772169322 and 49745633044.

The assertion that failed is over the three **losing resume processes**, not over the senders of `say` (the note of step 05g said a sender; the stack says line 2035).

## Доказательство

`handoffs/M3BUILD-20261215-01/step-06-test-runner.json` (F2, I2, I3). `tools/` of 76989ab is the tree of the base of that run (`git diff --name-status base/M3BUILD-20261215-01 76989ab -- tools` empty), so the red is not from that work (quality-bar §6 item 4); the run was not repeated.

Diagnosis from reading the code, not reproduced: `resumeCommand` (`tools/src/team/cli.js`) goes through the channel when it already sees the winner holding the lock; a message that lies in the inbox when the engine opens it is answered `E_CHANNEL_DROPPED` (`tools/src/team/engine/channel.js`, about line 804). The test allows that code for senders of `say` (`SENDER_REFUSALS`) but not for a losing resume. This path exists only in resume mode.

## Как исправить

Decide by the requirement whether `E_CHANNEL_DROPPED` is a lawful refusal of a losing resume; then fix the assertion or `cli.js`. No weakening of the other checks of the test (Q6), no repeat until green.

## Маршрут

WF-03 from step 1 (ISSUE-FIXER reproduces it by a series of runs on GitHub), together with `ISS-0083` and `ISS-0017` if the cause is shared.
