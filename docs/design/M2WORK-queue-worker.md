# M2WORK — code design: the job queue and the worker API (REQ-118) and the worker as a Linux container (REQ-119)

Run `M2WORK-20261129-01`, WF-02 step 1 (CODE-DESIGNER, handoff `handoffs/M2WORK-20261129-01/step-01-code-designer.json`),
task M2.4 of PLAN M2: one build of two requirements released together; REQ-119 depends on REQ-118. The contract is the
blocks REQ-118 (13 criteria) and REQ-119 (13 criteria) of `docs/requirements.yaml` as they stand on the base. Base of the
run: the tag `base/M2WORK-20261129-01` = main 6f80008, whose app.yml run 46255001820 is green (F1). The code of M2.2 and
M2.3 is the ground: `docs/design/M2AUTH-accounts-tenancy-backup.md` («M2AUTH» with its section numbers) and
`docs/design/M2PROJ-invites-projects.md` («M2PROJ»), and the code of `app/` read at the base (the code is the fact).
Decisions that bind this design: 0001 (stack), 0091 (frozen PLAN and ARCH: changes as «Plan amendments» rows), 0110,
0127 and 0129 (checks run on GitHub only), 0127 Ж and audit R-8, 0133, 0134 (item 4: the worker is a Linux container;
item 2: no deploy, G2 and G6 stay the owner's), 0135 (I17: migration 0004), 0136 (О1-О12 of lane B), 0137 (О1 grants.sql,
О2 no zod, Addition 4 SEC F1: the audit writer only under platform settings), 0138 (C1 the plan; О9 functional forms,
G21 on the UAT screens), 0139, 0140.

This file holds shapes, signatures, tables, closed lists and rules. It holds no implementation code: the statements of
4.6 are written as rules over columns, the migration of 4.2 as column lists with constraints. Values are marked **[M]**
measured (fact number of section 1), **[R]** required by a block, a decision or ARCH, **[P]** proposed here with its
reason (a disputable [P] is a question of section 13). Nothing under `app/`, `tools/` or `docs/` but this file and the
handoff's `result` was written by this step; the trials ran in fresh clones `<scratch>` outside the project (section 14).

**Pass 2** (step 01c, handoff `handoffs/M2WORK-20261129-01/step-01c-code-designer.json`): the rework after the
CODE-DESIGN-VALIDATOR FAIL of step 01b, by its findings 1-14 and by decisions/0142 Addition 1. The pass-2 measurements are
facts F23-F29.

**Pass 3** (step 01e, handoff `handoffs/M2WORK-20261129-01/step-01e-code-designer.json`): the rework after the
CODE-DESIGN-VALIDATOR FAIL of step 01d, by its findings 1-5 exactly as decisions/0142 Addition 3 decides. The pass-3
measurements are facts F30-F33.

**History pointer, 2026-11-30 (run `M2WORK-20261129-01`, step 10, DOC-UPDATER; `decisions/0142` Additions 8 and 15):** some texts of the sections below describe the design before the fixes and the wording rounds and are kept as the record of that version; each is marked `[history: …]` where it stands. Superseded by the section «Changes after the reviews (step 05a)»: S8 as «a plain read» (4.6.2 and section 6; S8 takes the row lock), the per-entry cap of О18 (4.6.2 and section 13; the cap is checked on the job's total booked spend), `mode & 0o004` of 4.10.3 (now `mode & 0o077`), the contact rule of 4.10.4 step (3) (counted from the first failing request), the quarantine folder name of 4.10.5 (now `quarantine/<UTC stamp>-<pid>/`, `mv -n`) and the `x-api-key` header of WPA-7 (7.2; the pinned SDK sends `Authorization: Bearer`). Superseded by the wording rounds 08b and 08d (`decisions/0142` Additions 14 and 15): the control and the words of 4.9 (two radio buttons instead of a select, «ключ доступа», «Отключить», «Программы-исполнители»). The rows of the two «Changes» sections below win over the sections, as they say.

## Changes after the re-checks (step 05b), 2026-11-30

CODE-FIXER, handoff `handoffs/M2WORK-20261129-01/step-05b-code-fixer.json`, by decisions/0142 Addition 9 (the answers of
ORCH to SECURITY-REVIEWER step 03b, finding F6, and REVIEWER step 04b, Low 1-4). Where a row below differs from a section
of this design or from the section «Changes after the reviews (step 05a)», the row wins; the sections themselves are not
rewritten. No test file is changed here: the last column is what TEST-DESIGNER adds or changes at step 5.

**What «crosses the cap» means here.** A post crosses the cap of its job when its new entries (a ref booked already, at
any epoch, and a ref repeated in the body after its first entry are not new) add a positive amount and the job's total
booked spend would then exceed `jobs.cap_usd` (whole micro-dollars). A post that adds nothing — a replay, entries of 0 —
never crosses, also once an honest crossing has taken the total past the cap; so the worker's `/spend` replay after a
lost answer is still 200 with `booked` 0 (rule (c)).

| Finding | Code change (file) | Test TEST-DESIGNER adds or changes |
| --- | --- | --- |
| SECURITY 03b F6, REVIEWER 04b Low 4 (the honest crossing) | complete, fail or `/spend` from the holder of the job's current live lease (leased to this worker and epoch, not expired) that crosses the cap: the entries are booked and in the same transaction the job becomes `failed`, `error_category` `budget`, `finished_at` now, lease token and expiry cleared — terminal, never retried. Complete: S6 with `budget` and no requeue instead of S5 (the result is not stored); fail: S6 with `budget` whatever the category; `/spend`: the new statement **S12** `failOverCap(q, {id, workerId, epoch, now})` (UPDATE under the fence worker + epoch + `leased` + `lease_expires_at > now`, no token: the body of W5 has none; after the row lock of S8). S8 `readLastEpoch` also returns `status` and `lease_expires_at`. The answer is 200 with the one extra field `budget: true`: W3 `{"ok":true,"budget":true}`, W4 `{"requeued":false,"run_after":null,"budget":true}`, W5 `{"booked":n,"budget":true}`; every other answer keeps its form (no `budget` key). `capStanding` / `spendAgainstCap` replace `overCap` / `checkSpendOf` (`server/services/jobs.js`, `server/db/job-store.js`, `server/routes/worker.js`) | JOB-19 (the total cap) changes: complete of 0.8 + 0.8 on the cap 1.5 → 200 `{"ok":true,"budget":true}`, job `failed`/`budget`, both rows booked (1.6), no result stored; fail of 1.6 → 200 with `budget`, `requeued` false; `/spend` of 1.0 + 0.7 on a live lease → 200 `{"booked":2,"budget":true}`, job `failed`/`budget`, then complete and heartbeat of that lease → 409. New JOB cases: the F6 path (attempt 1 fails `network` with 1.4 → queued; attempt 2 is claimed and completes with 0.2 → 200 `budget`, ledger 1.6 in 2 rows, the next claim an hour later → 204; a repeat of that complete → 409; the worker's `/spend` replay of the booked ref → 200 `{"booked":0}`; a new entry of 0 → `{"booked":1}`, total unchanged; a new entry of 0.01 → 422) |
| Addition 9 «every other crossing post is refused whole» | a crossing post that is not from the current live lease — the last epoch's holder after `done` or `failed`, after the sweep's requeue, or of an expired lease not yet swept — is refused whole with 422 `invalid_spend`, nothing booked; another worker and an older epoch keep their 409 `lease_lost` of rules (a) and (d) (refused before the cap is read, nothing booked) | JOB-19 keeps: after `done` a post of 0.6 → 422 and the ledger unchanged; 30 posts of 1.5 after done → none booked (the 45 USD of Addition 7), one post of 20 × 1.5 → 422; a post after done that stays within the cap (total exactly 1.5) → booked, the job stays `done`. New: a crossing `/spend` of an expired, not yet swept lease → 422; of the last epoch after the sweep's requeue → 422; of an older epoch after a re-claim → 409; another worker naming the live epoch → 409; nothing booked in each |
| Addition 9 (the claim at the cap) | S2 `claimOne` claims only a job whose booked total (the sum of its `spend_ledger` rows) is below its cap; S10 `pollFacts` takes the same condition into its filter (as 4.6.2 says: the filter of S2 without `run_after`), so a queued job at its cap, which no claim takes, keeps no worker at the busy hint 3 000 (`server/db/job-store.js`) | a new case beside JOB-3-JOB-5 (the claim filter of c5): a queued job whose total is exactly the cap and one over it are never claimed (204) while a job 0.000001 below its cap is, whatever their priority; JOB-21: with only such capped jobs queued the 204 hint is 30 000, not 3 000; CR (pg): two claimers and a concurrent `/spend` of the last epoch on one requeued job → the row lock serialises them (no claim of a job the post took to its cap) |
| Addition 9 (a retryable fail at the cap) | fail with a retryable category whose total after its entries is at or over the cap → `failed` with `budget`, `requeued` false, the answer with `budget`; below the cap it is queued as before; a not-retryable category with the total exactly at the cap keeps its own category (no `budget` key); over the cap it is `budget` (`server/services/jobs.js`) | JOB-19 / JOB-16 table: (network, 1.0 booked + 0.5) → failed/budget; (timeout, 1.0 + 0) → queued; (rate_limited, 1.5 booked, no entries) → failed/budget; (refused, 1.0 + 0.5) → failed/refused, no `budget`; (refused, 1.0 + 0.6) and (network, 1.0 + 0.6) → failed/budget |
| Addition 9 (the sweep at the cap; the requeue of an expired lease is the server's retryable fail) | S1 `sweepExpired`: an expired lease of a text kind whose total is at or over its cap becomes `failed` with `budget` and `finished_at` (not queued, also at its last attempt); a `build` stays `interrupted`/`timeout`; below the cap the old rules hold (queued with the backoff, or `failed`/`timeout` at the last attempt). Without it a job swept at its cap would stay queued forever, never claimed (`server/db/job-store.js`) | JOB-10 gains: an expired lease at its cap → `failed`/`budget` at the next claim; below its cap → `queued`, `error_category` unchanged; at its last attempt below the cap → `failed`/`timeout` |
| the storable value of an entry (needed by the honest crossing) | the crossing entries are now inserted, so an entry whose `usd` the ledger column `numeric(12, 6)` cannot hold reached the insert and answered 500 (measured: 1e21, 1e300, 9007199254.74 → 500 `server_error`). `spendEntryRule` refuses `usd > SPEND_USD_MAX` (999 999.999999, the new constant of `public/shared/ai/spend.js`) as `usd`, so such a post is 422 `invalid_spend`, never a 5xx | AIS (the `spendEntryRule` table of step 05a): 999999.999999 passes, 1000000 and 999999.9999995 → `usd`; JOB-19: usd 1e21, 1e300, 9007199254.740991, 1000000 → 422 `invalid_spend` (never 500); 999999.999999 from a live lease → booked as the one crossing post, job `failed`/`budget` |
| the worker reads `budget` | a complete or fail answered 200 with `budget: true` logs `failed` (level warn) with the code `budget` instead of `completed` or the category; a `/spend` answered so logs `spend_posted` with the code `budget`; the loop goes on to its next turn (no exit 5, no unbooked file). `ANSWERS` is unchanged (`worker/loop.js`) | WLS-7 rows: complete answered `{"ok":true,"budget":true}` → `failed:budget`, the next claim is sent, no file; fail answered `{…,"budget":true}` → the same; `/spend` answered `{"booked":1,"budget":true}` → `spend_posted:budget`; WL (in-process against `createApp`, api worker with an injected provider whose spend is 0.2 on a job booked at 1.4 of 1.5 by an earlier attempt) → one claim with a job, one provider run, the job `failed`/`budget`, ledger 1.6, `idle_exit`, exit 0, no unbooked file |
| REVIEWER 04b Low 2 | a job that a claim answers after the stop began is handed back at once by fail with category `timeout` and no spend, before the demo rule, the kind check, the guard and the provider; no provider call (`worker/loop.js`, `runJob`) | WLS / WL-4 case: SIGTERM while the claim is in flight and the claim answers a job → events `start, stopping, claimed, failed:timeout, exit`, 0 provider runs, one fail with `spend` [], exit 0 at once; the same with that fail answered 503 → one fail, no repeat, no unbooked file, exit 0 |
| REVIEWER 04b Low 1 | the doc of `CONTACT_PAUSE_MS` says what the loop does: the STOP file after a good answer never loses contact; after a failing request the time of failing stays, so when the file goes the worker logs `contact_lost`, sends one health probe and logs `contact_back` (behaviour unchanged; `worker/loop.js`) | WLS case of the reviewer's P1 / P1b: (503, 204, STOP 10 min) → 0 health probes; (503, then STOP 10 min) → 1 health probe, `contact_lost` and `contact_back` |
| REVIEWER 04b Low 3 | the doc of `checkSpend` names `spendAgainstCap` (`server/services/jobs.js`) | — |

The overshoot of one honest crossing is bounded by one post: at most 20 entries, each at most `SPEND_USD_MAX`. A tighter
bound per entry (for example the cap of the job's kind) would bring back the per-entry form of О18 that Addition 7
withdrew; it is a question for ORCH, not a change of this step.

## Changes after the reviews (step 05a), 2026-11-29

CODE-FIXER, handoff `handoffs/M2WORK-20261129-01/step-05a-code-fixer.json`, by decisions/0142 Addition 7 (the answers of
ORCH to SECURITY-REVIEWER step 03 and REVIEWER step 04). Where a row below differs from a section of this design, the row
wins; the sections themselves are not rewritten. No test file is changed here: the last column is what TEST-DESIGNER
adds or changes at step 5.

| Finding | Code change (file) | Test TEST-DESIGNER adds or changes |
| --- | --- | --- |
| REVIEWER 1 (C2: the injected registry) | `enqueue` calls `validatePayload(kind, payload, kinds)`; `complete` takes `jobs` and calls `validateResult(job.kind, result, jobs.kinds)` (`server/services/jobs.js`) | JOB-6 gains: with the test registry holding `build` (with a payload and a result shape, since the validators now read the registry's shapes), enqueue a `build` payload, claim it with an `api` worker, a result the planted shape refuses → 422 `invalid_output`, a good one → 200 and `done`; with the real registry enqueue of `build` is a `TypeError` |
| REVIEWER 2 (C18) | «no successful contact for 60 s» is counted from the first failing request (a 5xx or status 0) since the last answer that was not a failure, never from the last success: `failingSince`, `failingFor(ms)`; the pause of claims and posts after `CONTACT_PAUSE_MS` of failing, the abort of a running job after `CONTACT_ABORT_MS` of failing; the STOP file and an idle wait send no request and so never lose contact (`worker/loop.js`) | WLS-1 reads «after 60 s of failing requests»; new cases: claims answered 204 with `Sai-Next-Poll-Ms: 60000` for 20 minutes → no `/api/health`, no `contact_lost`; `STOP` standing for 10 minutes → no request, no `contact_lost`; a 503 outage → `contact_lost` once, the first probe ≥ 60 s after the first failure, `contact_back` on the 200; WLS-2: the abort ≥ 150 s after the first failing heartbeat |
| REVIEWER 3 (the stop path) | after `stop()` `pause()` returns at once; `handBack` does not retry a 5xx, status 0 or a 429 once stopping: it keeps the spend (the exit writes it to the unbooked file as `unposted`) and returns; no heartbeat is sent when the grace ends within `REQUEST_TIMEOUT_MS`; the bound: `STOP_GRACE_MS` 100 000 + one request of 15 000 + the file write, below the compose `stop_grace_period` of 120 s (`worker/loop.js`) | WL-4 / WLS new cases with the asserted exit time (injected clock; each request taking the full 15 s of the client): SIGTERM while a claim answers 204 with 60 000 → exit 0 right after that claim; SIGTERM during a job whose heartbeats and fail answer 503 → exactly one fail, exit 0 under 120 s after the stop, the spend in `logs/unbooked-…json` with the reason `unposted`; SIGTERM with a 429 on complete → one complete, exit 0, the spend unposted in the file |
| REVIEWER 4 | the header comment: `checkOutcome` is the shape the conformance suite reads; the loop does not call it and the app re-checks the content (`worker/providers/contract.js`) | — |
| REVIEWER 5 | one spend-entry rule `spendEntryRule(entry, mode)` with `SPEND_ENTRY_KEYS`, `SPEND_TOKEN_KEYS`, `SPEND_ACCOUNTED`, `SPEND_REF`, `SPEND_TOKENS_MAX` in the new served file `public/shared/ai/spend.js`, used by `checkSpend` (server) and re-exported by `providers/contract.js` (worker); `server/app.js` reads `POLL_HEADER` of `routes/worker.js`; the `KindRegistry` typedef of `services/jobs.js` is the one of `ai/schemas.js`. `APP_CODES` of `worker/client.js` stays a copy (the worker imports nothing of `app/server`) | a pin: `APP_CODES` of `worker/client.js` deep-equals `WORKER_CODES` of `server/http/errors.js`, and `POLL_HEADER` of `worker/client.js` equals the one of `server/routes/worker.js`; `unit/ai-spend.test.js` (or AIS-4): `spendEntryRule` on a literal table of good and bad entries; the new file is read by `check-public` rule 1 and the walks of `app/public` (green on the snapshot) |
| REVIEWER 6 | a refused API key (`stopWorker`) ends with exit 4 and the exit line's code `key_refused`, a new own code of `log.js` (`worker/loop.js`, `worker/log.js`) | a WLS case: an outcome with `stopWorker` → exit 4, the `exit` line with `key_refused`; WLG-1's closed code list gains `key_refused` |
| REVIEWER 7 | the header comment of `server/app.js`: «before the session pipeline (takesPipeline)» | — |
| REVIEWER 8-10 | no change (decisions/0142 Addition 7) | — |
| SECURITY F1 | the unbooked file writes each entry as `spendRecordOf(entry)` of `providers/contract.js`: exactly `ref`, `mode`, `model`, `usd`, `accounted`, `tokens`; a text kept only in its closed form (the ref form, a mode, a model name, a way of accounting), else null; numbers only as finite numbers, else null; only the four token keys (`worker/loop.js`, `worker/providers/contract.js`) | WLG-1 / WLS-7 case: an injected provider whose entry has an extra key and a planted text in `model` and in `tokens` → the file's entry has exactly the six keys, `model` null, no planted text |
| SECURITY F2 | a token of the worker form that names no live worker (unknown or revoked) is counted in T1 under the new limit `worker_unknown`, 60 a minute per client address (`addressKey`), and T1 commits that count before the uniform 401; past the limit 429 `rate_limited` with `Retry-After`; `workerTransaction` takes an optional `unknown` step; the worker pipeline gets `clientIp` (`server/http/rate-limit.js`, `server/services/workers.js`, `server/http/worker-mw.js`, `server/app.js`) | WA-1 stays byte-equal 401 with fewer than 60 unknown or revoked tokens per address and window (a test that sends more must use another address or the next window); WA-3's clause «a request with an unknown token stores no count» becomes: no count of any worker, one count of the address limit; new WA case: 60 unknown tokens → 60 × the one 401, the 61st and a revoked token → 429, another address and a malformed token → 401, a live worker of the same address → 204, the next window → 401 |
| SECURITY F3 | `verifyGuard` also checks before every job: `logs/` and `quarantine/` folders (not links) of mode 0700 and `logs/guard.log` absent or a regular file (not a link), all owned by the owner of `bin/` (the worker's user, checked by the install); the script's quarantine folder is `quarantine/<UTC stamp>-<pid>/` made by `mkdir` without `-p` (an existing one refuses, 126), `mv -n`, and 126 when the source is still there (`worker/guard/claude-guard.js`) | WG-4 reads `quarantine/<UTC stamp>-<pid>/<depth>/` (`^\d{8}T\d{6}Z-\d+$`); WG-5 gains one row per planted change: a link at `logs/`, at `quarantine/`, at `logs/guard.log`, `guard.log` a folder, another owner of each, `logs/` 0777, `quarantine/` 0755, `logs/` removed → `guard_tampered`; two guard runs in one second keep both quarantined copies |
| SECURITY F4 | the compose service `worker` joins only `networks: [worker-net]`, a top-level network no other service joins (`app/compose.yaml`) | WI-1 / WI-2: the key `networks: [worker-net]` of the worker, the top-level `worker-net`, and no other service naming it (a damaged copy without it is red); CI's «Validate the worker service» stays green |
| SECURITY F5 | a secret file with any permission for its group or others (`mode & 0o077` ≠ 0) refuses the start (was `mode & 0o004`); `SAI_WORKER_TOKEN_FILE` or `SAI_ANTHROPIC_API_KEY_FILE` equal to or under `SAI_WORKER_HOME` (after normalising; a trailing slash and `./` parts included) refuses at the config check (`worker/start-checks.js`, `worker/config.js`) | WSC-1 rows: token files of mode 0640, 0604, 0660, 0620, 0602 and a key file of 0640 refused, 0600 and 0400 pass; the token file under the home, under a home given with a trailing slash, through a `./` part, the home itself, the key file deeper under the home → `config` refusals; a sibling folder `<home>-secrets/` accepted |
| SECURITY I2 (О18 withdrawn) | the cap of a job is checked on its total booked spend: `checkSpend(entries, { worker })` checks only the form; before the first write complete, fail and `/spend` read the job's total and its booked refs (new statement S11 `bookedSpend`) and refuse the whole request with 422 `invalid_spend` when the total of the booked rows plus the new entries (a booked ref and a ref repeated in the body not counted) would exceed `jobs.cap_usd`, compared in whole micro-dollars; S8 `readLastEpoch` now takes the row lock (`for update`), so posts of one job check the total one after the other (`server/services/jobs.js`, `server/db/job-store.js`) | JOB-19 «above the cap» becomes the total: complete with 1.0 on the cap 1.5 → 200; after `done` a post of 0.6 → 422, ledger unchanged; a post of 0 and 0.500001 → 422 and the 0 entry not booked; 0.5 (total exactly 1.5) → booked; a replay of a booked ref → booked 0; 30 entries of 1.5 after done → none booked; complete of 0.8 + 0.8 and fail of 1.6 → 422 with the job still `leased`; a ref repeated in one body counted once; AIS or abort cases that call `checkSpend` with `capUsd` read only the form now |
| SECURITY I3 | an answer whose `id` is not a text or is empty → `{ok: false, category: "invalid_output", spend: []}`; never a ref `msg:` alone (`worker/providers/api.js`). A residual like the answer without usage (section 5): the usage of such an answer is not booked | WPA case: answers with no id, an empty id, a number and null → `invalid_output` and no spend entry; an answer with an id → one entry `msg:<id>` |
| SECURITY I1 | not code: the security-invariants rows name the tests of step 5; `TABLES` of `app/test/fixtures/auth.js` gains `workers`, `jobs`, `spend_ledger` there | TEST-DESIGNER |
| Addition 6 I2 / REVIEWER I2 | no code change | WPA-7 asserts `Authorization: Bearer <key>` and no `X-Api-Key` header (the pinned SDK) |

## Changes of pass 3 (finding → section)

Every new rule with its test and its mutant:

| Finding | Rule or change | Test | Mutant | Sections |
| --- | --- | --- | --- | --- |
| 1 (a) | the caller must be the worker that held the epoch it names, else 409 (another worker, a job never held; epoch 0 → 400 by the body and 409 by S8) | JOB-18 rule (a) | M77 | 4.6.2 (S8, the rules table), 4.4.3 W5, 5, F30 |
| 1 (b) | `spend_ledger.epoch` (integer ≥ 1) stores the epoch of each booked row, by `/spend`, complete and fail; the CI poll counts the rows of the last epoch | JPG-1, JOB-18 rule (b), the docker step D3 | M74 | 4.2.3, 4.2.5, 4.4.3, 4.6.2 (S7), 4.11.4 D3, 12, F10, F30 |
| 1 (c) | a ref already booked answers 200 `booked` 0 whatever epoch the repeat names — a replay, never a second row, the stored epoch kept; the worker logs `spend_posted` with the closed code `spend_replay` | JOB-18 rule (c), JPG-3, WLS-7 | M75, M82 | 4.2.3 (the key), 4.4.3 W5, 4.6.2 (S7), 4.10.4, 4.10.9, 5, F30 |
| 1 (d) | the holder of the LAST epoch may post after `done`, `failed`, a requeue or an interrupt; no earlier epoch, also not the same worker's before its re-claim; the residual of a lease re-claimed before the post is named | JOB-18 rule (d) (and M46's case) | M76, M46 | C8, 4.6.2 (S8, the rules table, the residual), 5, F30 |
| 1 (О24) | О24 recorded as answered by decisions/0142 Additions 2 and 3 | — | — | 0, C25, 8 (Q12), 13, 15 |
| 2 | fail closed: the table «Answers of the app» (route × status → action, log code, exit); exit codes 5 `spend_refused`, 6 `result_refused`, 7 `request_refused`; the unbooked file `logs/unbooked-…json` (closed shape, all-or-nothing, never a result); a 429 waits `Retry-After`; a 409 on `/spend` keeps the entry in the file | WLS-7 (one row per answer), WL-7 (a real 422 of the app), WSC-1 (the first claim answering 400: a start refusal, exit 2) | M78, M80, M81, M86 | C26, 4.10.1, 4.10.3, 4.10.4, 4.10.9, 5, 7.2 c2 and c3, 8 (Q5, Q7, Q10) |
| 2 | the checks of each turn run in a fixed order also while spend is pending: guard, idle exit, contact, the pending post, STOP, then the claim only with nothing pending; every exit writes the pending entries first | WLS-8 | M79 | 4.10.4, 5 |
| 3 | the four steps «Make the worker token of this run», «Seed the worker job», «The job is done …», «Remove the worker» as exact lines (blocks D1-D4); the traps of rule (3) (`node:crypto`), `\|\|` (also in SQL), `! `, the missing mask line; the token and its hash masked and passed through `GITHUB_ENV` as `SAI_CI_WORKER_TOKEN`, `SAI_CI_WORKER_HASH` | CIW-1, CIW-2 (four copies) | M83 | 4.11.4, 9 (G19), F31, F32 |
| 4 | PB-1 (the kk draft `DEMO_LABEL.kk` served by the kk-less open build; no kk-only value «Тест ЖИ», «ЖИ», «Тест»), PW-5 (no `minlength`), KZ-6 (`formatDateTime` only), FW-8 in section 9.1, and the kk constraint in 4.7 and 4.9 | PB-1, PW-5, KZ-6, FW-8 (unchanged, green under the conditions) | M84, M85 | 4.7, 4.9, 9.1, F33 |
| 5 | the sentence that S8 (a plain SELECT) then S7 in one transaction is safe against a claim between them | — (no new behaviour) | — | 6 |

Counts after pass 3: 26 criteria mapped; 94 new tests (unit 41, int 43, pg 9, e2e 1); 86 mutants; 29 guard rows; 24
questions, all answered; no implementation code.

## Changes of pass 2 (finding → section)

| Finding | Change | Sections |
| --- | --- | --- |
| 1 (VD-2, VD-4 not in the table) | rows G27 (VD-2: exactly three pairs of file and specifier leave `app/`) and G28 (VD-4: the exclude list gains exactly `worker/core-bridge.js`), with damaged copies; VD-4 red at W1, VD-2 red at W4; the full list of the tests that walk `app/` | F23, 9 (G27, G28, 9.1), 10 (W1, W4) |
| 2 (G20 too narrow) | G20 names the three sub-conditions (1a), (1b), (1c) of rule (1) with their words and lifts (1a) and (1b) and, in (1c), exactly the image word, for `docker run` only; `--security-opt=no-new-privileges:true` in the one-word form; nine damaged copies | F24, 4.11.4, 9 (G20) |
| 3 (CI checks that cannot fail) | positive controls: the container is running, `id -u` prints exactly 1000, a write to `/tmp` succeeds and the home folder of `node` (`$HOME` in the container) belongs to uid 1000 before the write there is refused; the token greps first find a known line in the same files; damaged copies | 4.11.4, 9 (G19), 11 (M64, M65) |
| 4 (DELETE through api.js) | `public/js/api.js` in the write set (owner F): the method type gains `"DELETE"`; `send` already sends the JSON body, the CSRF and the re-auth headers for every non-GET | F28, 3, 4.9, 10 (F2) |
| 5 (the guard install on a restart) | the exact install sequence for a new and an existing `bin/`, file, `logs/`, `quarantine/`, links and extra entries; the refusal line and exit 2; WG-6 (a second start) | 4.10.3, 4.10.5, 5, 7.2 c7, 11 (M69, M70) |
| 6 (the SDK's own logger) | decisions/0142 Addition 1: the client gets the worker's own `logger` and `logLevel: "warn"`; the start refuses every variable whose name starts with `ANTHROPIC_` (the 24 names the SDK reads, `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS` among them); WSC-1 rows, WPA-9 | F26, 4.10.2, 4.10.6, 4.10.9, 7.2 c1 and c5, 11 (M67, M68), 13 (О13) |
| 7 (refused requests not counted) | decisions/0142 Addition 1: the count is a short worker transaction of its own that commits before the request's transaction; WA-3 counts refused requests (409, 422, 400); the «unchanged» comparisons of worker refusals leave out `rate_limits` | F27, 4.4.2, 5, 7 (header, c4), 11 (M66) |
| 8 (constraints of green guards) | section 9.1: PB-5, check-public rule 1, NF-2, ENV-1 (the refused names are not read by name and are not in `.env.example`), DETAIL_KEYS (row G29), and the other walks of `app/` | 4.7, 4.8, 4.10.2, 9 (G29), 9.1 |
| 9 (TX-13 taken) | the new texts case is TX-14 | 7.1 c12, 7.3 |
| 10 (the audit journal) | `adm_act_worker_create`, `adm_act_worker_revoke` (ru, kk, en) and `js/admin/admin-audit.js` in section 3 | 3, 4.9 |
| 11 (M36, M46) | M36 mutates S3; M71 mutates S5; JOB-13 gains the heartbeat at exactly the expiry instant and complete or fail on an expired unswept lease; JOB-18 gains the same worker re-claiming and posting the older epoch; the loop posts pending spend before its next claim | 4.10.4, 7.1 c7 and c8, 11 |
| 12 (mutants per criterion) | M63 (REQ-118 c12), M64 (REQ-119 c10) and M65-M73; B5 no longer names IS-1 | 10 (B5), 11 |
| 13 (spend without the lease token) | named as a reading of REQ-118 (C25, Q12), question О24 | 2, 4.4.3, 8 (Q12), 13 |
| 14 (compose on a worker-only host) | measured: every compose command of the worker profile fails without the three db/web values and succeeds with placeholders that reach no service; the guide and the CI step use the placeholder form; what CI proves is named; 4.3 says that no worker-to-tenant switch exists by convention only | F25, 4.3, 4.11.2, 4.11.4, 12 |
| I3 of the gate | already in decisions/0142 Addition 1 (ORCH) | — |

---

## 0. Summary

**What is built.** The owner opens «Исполнители» on his admin page, creates a worker token with his password (it is
shown once) and revokes it the same way (REQ-118). A worker container built from `app/Dockerfile.worker` takes queued
jobs from the app over HTTPS with that token, runs them through a provider (`scripted` for the `fake` mode, `api` for the
Messages API) and hands back the result and the spend (REQ-119). In M2 nothing enqueues a job but the tests and the
CI step: the interview routes of M3 will call the one enqueue service. No real model runs: the `api` provider is proved
only against recorded answers written by hand, through an injected transport (G2, G6).

**The hard points, settled here.**

- A 204 answer cannot carry a body in Node 22 (F12): the claim's `next_poll_ms` of a 204 goes into the header
  `Sai-Next-Poll-Ms`; the 200 answer keeps it in the body (C3, question О2).
- `build` is not a registered kind in M2 (REQ-118: «`build` by R3.3 and M4»), yet criterion 5 claims a `build` row: the
  kind registry is injected through `deps.jobs.kinds` (default: the frozen registry of `public/shared/ai/schemas.js`
  with `interview_turn` only); the tests plant a registry that also holds `build` (C2, question О1).
- The CI rule «every image by digest» of `ci-workflow.test.js` refuses `docker run` of a locally built image (F15): one
  narrow exception, the tag `sai-worker:ci` built in the same job, run only with `--pull=never` (guard row G20,
  question О4).
- The import walk of the core reaches `tools/src/pixel-office/public/schema.js` too, which REQ-119 does not name and
  app.yml does not watch (F7): it joins the COPY list and the paths list (question О5).
- The worker routes run under `withWorker`, whose only caller is `services/workers.js` (criterion 2's grep); the
  protection of every worker write is the fence of the one UPDATE (or the row lock that the next statement of the same
  transaction uses), never a check in an earlier call.
- A refused worker request must still count toward 600 a minute, yet a refusal rolls its transaction back (F27): the
  count is its own short worker transaction, committed before the request's transaction (4.4.2).
- The SDK reads 24 `ANTHROPIC_*` variables and, at `ANTHROPIC_LOG=debug`, hands the request body to its logger (F26): the
  client gets the worker's own logger and a fixed level, and the start refuses every `ANTHROPIC_*` name.
- Compose interpolates `db` and `web` for every command, so the worker profile alone needs their three values (F25): a
  worker host passes placeholders that reach no service (4.11.2).
- Spend is booked per entry: each `(job, ref)` at most once, any number of entries per epoch, only by the worker that
  held the epoch it names and only for the job's last epoch, also after `done` or `failed`; each row stores its epoch
  and a repeated ref is a replay (decisions/0142 Addition 3, rules (a)-(d) of 4.6.2, F30).
- A refused hand-back (400, 404, 413, 415, 422 of `/spend`, `complete` or `fail`) stops the worker with a closed exit
  code after it writes the entries to a file of `logs/`; while spend is pending the guard check, the STOP file and the
  idle exit keep running (decisions/0142 Addition 3, 4.10.4).

**Build.** Migration `0004_jobs.sql` (3 tables, 1 widened check), `grants.sql` (3 blocks), the rehearsal seed of 0004,
`withWorker`, 8 new routes (5 worker routes, 3 admin routes), a worker request pipeline, two services and two stores, two
shared modules (`ai/schemas.js`, `ai/limits.js`), the section «Исполнители» on `admin.html`; the worker package
`app/worker/` (14 code files and a declaration, 1 prompt, fixtures), `app/Dockerfile.worker` with its ignore file, the `worker` service of
`app/compose.yaml`, the docker-job steps of `app.yml` with one CI seed file, and the SDK pin.

Criteria mapped: 26 of 26 (section 7). New tests: 94 (unit 41, int 43, pg 9, e2e 1; section 7.3). Mutants: 86 (section
11). Questions: 24 (section 13), all answered: О1-О23 by decisions/0142, О24 by its Additions 2 and 3; none was
settled by a guess.

---

## 1. Checked facts (command, output, date)

Trial clones in `<scratch>` (fresh `git clone -c core.autocrlf=false -b base/M2WORK-20261129-01`, `npm ci` in `app/`),
Node 22.23.4 first on PATH. Dates UTC. No app test, no `npm run check` ran on this PC (decisions/0110, 0129).

| # | Fact | Command and output | Date |
| --- | --- | --- | --- |
| F1 | Base = main = 6f80008; the last app.yml run on it, 46255001820, is green in all five jobs; its counts: check job unit 180 and int 176, pg 28, e2e 17, each `# fail 0`, `# skipped 0`, `# todo 0` | `git rev-parse base/M2WORK-20261129-01 HEAD` → 6f80008…×2; `gh run list --workflow app.yml --limit 6` → 46255001820 success on 6f80008; `gh run view 46255001820 --json jobs` → migration-rehearsal, docker, pg, e2e, check success; `gh run view 46255001820 --log \| grep -E "# (tests\|fail\|skipped\|todo) "` → pg 28/0/0/0, e2e 17/0/0/0, check 180/0/0/0 and 176/0/0/0 | 2026-11-29T15:58Z |
| F2 | Nothing of this work exists on the base: no `app/worker`, no `app/Dockerfile.worker`, no `withWorker`, no `child_process` in `app/server`; REQ-118 and REQ-119 are `pending` (WF-02 step 0 sets `in_progress`: issue I1, AP-185) | `ls app/worker app/Dockerfile.worker` → no such file (both); `grep -rnE 'withWorker\(' app/server \| wc -l` → 0; `grep -rn 'child_process' app/server \| wc -l` → 0; `grep -n "^  - id: REQ-11[89]" -A4 docs/requirements.yaml \| grep status` → pending, pending | 2026-11-29T15:45Z |
| F3 | The route table has 29 rows; every row's `worker` is false; `takesPipeline` sends a row to the session pipeline when `session` is true **or** `rateLimit` is not null (so a worker row with a rate limit would enter the session pipeline unless the app checks `worker` first); RT-1 asserts `worker` false for every row and `rows.length >= 29`; RT-5 already expects `session` false on `/api/worker/*`; CS-2 already allows non-GET routes without session only for `POST /api/demo/result` and `/api/worker/*` | read `app/server/routes/index.js`, `app/server/http/auth-mw.js` (`takesPipeline`), `app/test/unit/route-table.test.js:303-344, 469-487`, `app/test/int/auth-csrf.test.js:421-437` | 2026-11-29 |
| F4 | An admin route without a session cookie answers the uniform 404 before any statement (pipeline step 0a); RT-3 and the golden matrix pin it for anonymous callers. REQ-118 criterion 3 says «no session (401)» for `POST /api/admin/workers` (question О3) | read `app/server/http/auth-mw.js` (`if (meta.admin && token === null) throw new HttpError("not_found")`), `route-table.test.js` RT-3 | 2026-11-29 |
| F5 | The re-auth purpose `worker_token` is already in `PURPOSES` and in `reauth_tokens_purpose_check` (0002, widened in 0003); the audit writer refuses unless `app.role` is `platform`; `audit_log_action_check` is a closed list that 0003 replaced by drop-and-add; MAC labels are a closed list in `keys.js` | read `app/server/auth/reauth.js`, `app/server/services/audit.js` (`appendAudit`), `app/db/migrations/0003_projects.sql`, `app/server/auth/keys.js` (`MAC_LABELS`) | 2026-11-29 |
| F6 | The strict body validator knows only string kinds and `bool` (a number or an array is `bad_body`); RT-6 scans every `server/http/*.js` file and the five route and service files for code literals and demands each be in `AUTH_CODES` (the page codes) | read `app/server/http/schema.js` (`fits`), `route-table.test.js:13-33, 118-135` | 2026-11-29 |
| F7 | **[import walk]** The relative imports of every file of `tools/src/team` (30 files) and of `tools/src/pixel-office/mask.js`, followed to the end, reach 34 files; outside `tools/src/team` and `mask.js` exactly `tools/src/node-floor.js`, `tools/src/platform-guard.js` and **`tools/src/pixel-office/public/schema.js`** (imported by `mask.js` line 13); the walked files import `node:child_process`, `node:crypto`, `node:fs`, `node:os`, `node:path`, `node:url` and no package. app.yml's `paths` lacks `platform-guard.js` and `public/schema.js` | `node <scratch>/sketch/walk.mjs <scratch>/base` → `team files 30 walked 34 outside ["tools/src/node-floor.js","tools/src/pixel-office/public/schema.js","tools/src/platform-guard.js"]`, `node modules ["node:child_process","node:crypto","node:fs","node:os","node:path","node:url"]`, `bare packages []`; `grep -n "paths:" -A12 .github/workflows/app.yml \| grep -c "platform-guard\|public/schema"` → 0 (16:09Z) | 2026-11-29T15:47Z |
| F8 | **[image layout]** A copy laid out as the image (`/sai/app/{package.json,worker/}`, `/sai/tools/src/{team,node-floor.js,platform-guard.js,pixel-office/mask.js,pixel-office/public/schema.js}`, **no** `tools/package.json`) imports a bridge sketch that dynamically imports `tools/src/team/store.js`, `tools/src/team/engine/engine.js` and `mask.js`: the four named exports load, nothing is printed on stderr (Node 22.23.4 reads the typeless ES modules by syntax) | `cd <scratch>/img/sai/app && node -e 'import("./worker/bridge-sketch.js")…'` → `exports CORE_MODULES,loadCore`, `core createProject:function,readEvents:function,createEngine:function,maskSecrets:function` | 2026-11-29T15:48Z |
| F9 | **[tsc]** With `worker/**/*.js` in `jsconfig.json` `include` and `worker/core-bridge.js` in `exclude`, a twin `worker/core-bridge.d.ts` types the bridge for its importers: `tsc --noEmit -p jsconfig.json` exits 0 and its file list holds `core-bridge.d.ts` and no file of `tools/src`; without the twin the program pulls `tools/src` (1 304 listed lines) and reports 1 272 errors | `npx tsc --noEmit -p jsconfig.json --listFiles` in `<scratch>/tsc/app` → exit 0, `worker/core-bridge.d.ts`, `worker/user.js`; the same without the `.d.ts` → `grep -c tools/src` 1304, `grep -c "error TS"` 1272 | 2026-11-29T15:49Z |
| F10 | **[0004 on PGlite]** A trial `0004_jobs.sql` (the tables of 4.2) and the three grant blocks apply through the real runner after 0001-0003; the column lists read from `information_schema` are those of 4.2.1-4.2.3; mode `owner-local`, `subscription`, `""` and isolation `container` are refused (23514), a job status outside the set (23514), a job of organisation A pointing at a project of B (23503), a second job with one `(org_id, idempotency_key)` (23505), a second spend row with one `(job_id, ref)` adds nothing, a negative `usd` is refused (23514); `jobs` and `spend_ledger` have row security enabled and forced, `workers` none; the tables with `org_id` become `audit_log, idea_versions, invites, jobs, org_members, projects, spend_ledger`; sai_app has jobs `INSERT,SELECT,UPDATE`, spend_ledger `INSERT,SELECT`, workers `INSERT,SELECT,UPDATE`; an identity column inserts as sai_app with no sequence grant (pass 3: `spend_ledger` gains the column `epoch`, 12 columns; its rules are measured in F30) | `node sk1.mjs` in `<scratch>/tsc/app` → `migrate applied ["0001_init.sql","0002_identity.sql","0003_projects.sql","0004_jobs.sql"]`, `columns workers […11]`, `columns jobs […22]`, `columns spend_ledger […11]`, `worker mode "owner-local" "E_DB_QUERY/23514"` (×3), `worker isolation container "E_DB_QUERY/23514"`, `job status outside the set …/23514`, `composite key …/23503`, `second job with one (org, idempotency key) …/23505`, `spend rows: first, same ref, other ref [1,0,1]`, `spend usd -1 …/23514`, `row security […jobs true true, spend_ledger true true, workers false false]`, `tables with org_id […]`, `grants of sai_app […]` | 2026-11-29T15:52Z |
| F11 | **[claim filter on PGlite]** Under worker settings (`set local role sai_app`, `app.role` worker, `app.org_id` empty) one claim statement of the form of 4.6.2: a `fake` worker without the flag claims the owner organisation's text job and nothing of a customer; an `api` worker claims the text job of a customer organisation with `ai_allowed` and never the one without; with the flag a `fake` worker claims the `ai_allowed` customer job and never the `ai_allowed = false` one; a `host` `api` worker claims the owner's `build` (lease 09:03 = now + 180 s) and never the customer's; a text lease is now + 60 s, epoch 1, attempts 1; with `kill_switch` = `true` nothing is claimed; the kill-switch predicate «a row whose value is distinct from jsonb false» is on for `true`, `"weird"`, `null`, `{}` and off for `false`; heartbeat fence rows: right 1, stale epoch 0, another worker 0, another token 0, after expiry 0; the expiry at +300 s returns text jobs to `queued` with `run_after` = expiry time + 30 s (attempts 1), makes the `build` `interrupted`, keeps `lease_epoch` and `lease_worker_id`; tenant C sees 0 foreign jobs and spend rows; deleting a customer organisation's projects (the purge form of M2PROJ 4.2.3) removes its jobs and spend rows by `on delete cascade` with no DELETE grant (sai_app DELETE on jobs: 42501); sai_app cannot UPDATE `platform_settings` (42501) | `node sk1.mjs` → `claims in order [["fake, no ALLOW_FAKE","owner text"],["fake, no ALLOW_FAKE, again",null],["api","ai-on customer text",{"epoch":1,"attempts":1,"expires":"2026-11-29T09:01:00.000Z"}],["api again",null],["fake with the ALLOW_FAKE flag (ai-off job left)",null],["fake without the flag, ai-on customer job queued",null],["fake with the flag","ai-on customer text"],["host api build","owner build",{"expires":"2026-11-29T09:03:00.000Z"}],["host api build again",null]]`, `heartbeat rows … [1,0,0,0,0]`, `expiry at +300 s [{"kind":"interview_turn","status":"queued","run_after":"2026-11-29T09:05:30.000Z",…,"lease_epoch":1,"keeps_worker":true},{"kind":"build","status":"interrupted",…}…]`, `tenant C-on sees foreign rows {"foreignJobs":0,"foreignSpend":0}`, `purge of C-on … {"j":0,"s":0,"alljobs":5}`, `sai_app delete from jobs directly "E_DB_QUERY/42501"`, `claim with kill_switch true null`, `kill switch predicate … [true,false,true,true,true]`, `sai_app update of platform_settings "E_DB_QUERY/42501"` | 2026-11-29T15:52Z |
| F12 | **[204]** Node 22's `Response` refuses a body with status 204 (TypeError), and Hono's `c.body(text, 204)` therefore answers 500; `c.body(null, 204, {header})` answers 204 with the header | `node r204.mjs` in `<scratch>/base/app` → `Response 204 with a body: TypeError Response constructor: Invalid response status code 204`, `/a 500 "Internal Server Error"`, `/b 204 "" 3000` | 2026-11-29T15:50Z |
| F13 | **[SDK]** `@anthropic-ai/sdk` versions: 1.8.0 published 2026-11-10T16:38:44Z (19 days before this design), 1.9.0 2026-11-16 (13 days: too new), latest 1.14.0; licence Apache-2.0; 1.8.0 has no install script; its dependencies `standardwebhooks`, `json-schema-to-ts`, `@opentelemetry/api`, peer `zod` optional; added to a copy of `app/` with `npm install @anthropic-ai/sdk@1.8.0 --save-exact --before=2026-11-15T00:00:00Z` the production tree grows from 16 to 24 packages (`@anthropic-ai/sdk` Apache-2.0, `@babel/runtime` MIT, `@opentelemetry/api` Apache-2.0, `@stablelib/base64` MIT, **`fast-sha256` Unlicense**, `json-schema-to-ts` MIT, `standardwebhooks` MIT, `ts-algebra` MIT), no existing entry of the lockfile changes, `npm audit --omit=dev` finds 0 vulnerabilities. Its typings: `ClientOptions` has `fetch`, `timeout`, `maxRetries`, `baseURL`; request options have `signal`; `OutputConfig` = `{effort?, format?: {type: "json_schema", schema}}`; `StopReason` = `end_turn \| max_tokens \| stop_sequence \| tool_use \| pause_turn \| refusal \| model_context_window_exceeded`; error classes `APIUserAbortError`, `APIConnectionError`, `APIConnectionTimeoutError`, `RateLimitError`, `InternalServerError` | `npm view @anthropic-ai/sdk time --json` (the last 12 versions); `npm view @anthropic-ai/sdk@1.8.0 dependencies peerDependencies license scripts --json`; `npm install …` in `<scratch>/appdep` → the lockfile diff `added node_modules/@anthropic-ai/sdk dev=false` … (8 lines, no `changed`); `npm audit --omit=dev` → `found 0 vulnerabilities`; `grep -n "fetch?:\|maxRetries?:\|timeout?:" client.d.ts`, `grep -n "interface JSONOutputFormat" -A12`, `grep -n "export type StopReason"`, `grep -n "class … Error" core/error.d.ts` in the packed 1.8.0 | 2026-11-29T15:44Z |
| F14 | **[claude-api skill, cached 2026-11-03]** Model ids `claude-sonnet-5-5` (2 $ input, 10 $ output per million tokens, cache reads 0.10 $) and `claude-opus-5-5` (4 $ / 20 $, cache reads 0.20 $); cache writes ≈ 1.25 × input; structured output by `output_config: {format: {type: "json_schema", schema}}` on `messages.create`; the JSON-schema subset has no `minLength`/`maxLength`, no numeric bounds, no complex array constraints, and needs `additionalProperties: false` on every object; `stop_reason` `refusal` must be checked before reading `content`; prefill is refused; forced `tool_choice` is refused on these models; effort is `output_config.effort` (Sonnet 5.5 default `high`); the TS SDK's typed errors are checked most specific first, `APIConnectionError` before `APIError`; the skill recommends server-side refusal fallbacks by default (question О12) | the skill's README sections «Current Models», «Thinking & Effort», «Structured outputs», `typescript/claude-api/README.md` (Stop Reasons, Error Handling), `shared/tool-use-concepts.md` (JSON Schema Limitations), `shared/error-codes.md` | 2026-11-29T15:42Z |
| F15 | **[CI rules]** `ci-workflow.test.js` refuses every `docker run`/`create`/`pull` whose image word carries no `@sha256:` digest (rule 1), so `docker run … sai-worker:ci` is red today; the job list `JOBS` and the docker steps `DOCKER_STEPS` are exact ordered lines; `\|\|`, `continue-on-error`, `set +e` and a line starting with `! ` are refused; `if …; then exit 1; fi` is the accepted negative form (used by the step «The app connects as sai_app_login only»); `PATHS` is an exact list | read `app/test/unit/ci-workflow.test.js:20-110, 285-340, 410-560` | 2026-11-29 |
| F16 | `docker-files.test.js` DF-1 demands the services of `compose.yaml` before the top-level `volumes:` be exactly `["db","web"]`, and the rules of `app/Dockerfile` (FROM pinned on line 1, `RUN npm ci --omit=dev`, a USER not root, the CMD of the web); the FROM line of `app/Dockerfile` is `FROM node:22.23.4-bookworm-slim@sha256:5ec23b7c…d96d` and its user is `node` | read `app/test/unit/docker-files.test.js:7-62`, `app/Dockerfile` | 2026-11-29 |
| F17 | `import-boundaries.test.js` reads `worker/` files but gives them no path or package rule (no branch of `findings` is taken for `worker/`: only the general rules — a declaration not read, an escape, a non-literal `import(`), so the REQ-119 guard row (4) «was worker/ files read with the server's package rule» does not match the code; `fileFindings` refuses every non-`.js` file under `worker/` (so `prompts/*.md`, `fixtures/ai/*.json` and `core-bridge.d.ts` need rows); `SERVER_PACKAGES` does not hold `@anthropic-ai/sdk` (a server import of it is red already) | read `app/test/unit/import-boundaries.test.js:400-525` (`findings`), `:728-748` (`fileFindings`) | 2026-11-29 |
| F18 | `npmrc.test.js`: `ALLOWED_DEPS` = hono, @hono/node-server, pg, zod, fflate; the licence rule reads only the direct dependencies; ENV-1 reads the environment names of `server/`, `api/`, `scripts/` and `test/fixtures/pg-env.js` (not `worker/`); `INT_FILES` 31, `PG_FILES` 8, `E2E_FILES` 3, `E2E_TESTS` 17 | read `app/test/unit/npmrc.test.js:18-90, 120-160, 200-260` | 2026-11-29 |
| F19 | `isolation.test.js` IS-4 sends every non-GET route of the real table with `{as, body, reauth}` and no other header, and IS-5 every route; `canonical` throws «no canonical request» for a route without one; the mask table `MASKED` holds top-level fields and `x[*]`; `permission-matrix.test.js` PM-2 demands `routes × 6` golden rows; `fixtures/auth.js` `call` takes `headers` | read `app/test/int/isolation.test.js:30-80, 640-680, 996-1040`, `permission-matrix.test.js:75-90, 289-330`, `app/test/fixtures/auth.js:225-260` | 2026-11-29 |
| F20 | `.vercelignore` is an allowlist (`/*` then `!api`, `!server`, `!public`, `!content`, `!scripts`, `!db`, the package files, `vercel.json`): `worker/` and the Docker files never reach the upload; `grep -nE '^!(worker\|Dockerfile)' app/.vercelignore` prints nothing on the base | `cat app/.vercelignore`; `grep -cE '^!(worker\|Dockerfile)' app/.vercelignore` → 0 | 2026-11-29T16:09Z |
| F21 | The owner organisation is created with `ai_allowed` true (setup), a customer organisation with false (accept) | `grep -n "ai_allowed" app/server/db/auth-store.js app/server/db/org-store.js` → `…'owner', true…` (334), `…'customer', false…` (170) | 2026-11-29 |
| F22 | Guard greps: `tools/test` and `tools/src` name no `app/worker`, `Dockerfile.worker` or `0004_jobs`; in `app/test` only `import-boundaries.test.js` names `worker/` paths; the release commit of the ISS-0132 fix is in `main`'s history and `git diff --stat <R> 6f80008 -- tools/src tools/test` is empty for `<R>` = 40235db, 6e62db1 and c0f8da8 | `grep -rln "app/worker\|Dockerfile.worker\|0004_jobs" tools/test tools/src app/test` → `app/test/unit/import-boundaries.test.js`; `git diff --stat <R> 6f80008 -- tools/src tools/test` → empty (three) | 2026-11-29T15:55Z |
| F23 | **[pass 2, VD-2 and VD-4]** VD-2's `importFindings` (copied from `vendored.test.js:57-72`) over the 90 `.js`/`.mjs`/`.cjs` files of `app/` without `test/` and `node_modules/` finds nothing today; with the bridge of 4.10.1 added it finds its three imports «outside app/»; with the exception of G27 (three exact pairs of file and specifier) it finds nothing, and each damaged copy of G27 is red with its line (a fourth outside import of the bridge, another worker file importing the core, the same target spelled `./store.js`, a server file importing the core); VD-4's rule with the list of G28 is green, and red for today's list, for `worker/**` in place of the bridge, for a wider exclude and for one file more | `node <scratch>/trials/vd2.mjs <scratch>/base/app` → `real tree, files 90 today's rule []`, `tree + bridge, today's rule ["worker/core-bridge.js imports ../../tools/src/team/store.js, outside app/", …engine.js…, …mask.js…]`, `tree + bridge, with G27 []`, four `damaged:` lines each with one finding; `VD-4 G28 list ok` and four `jsconfig.json excludes …` lines | 2026-11-29T16:54Z |
| F24 | **[pass 2, rule (1) and G20]** Rule (1) of `ci-workflow.test.js` (its code copied from the base) has three sub-conditions per `docker run`/`create`/`pull`: (1a) the word read as the image ends in `@sha256:<64 hex>`; (1b) some word not after `=` carries `@sha256:<64 hex>`; (1c) no word is shaped as `UNPINNED`. On the two `docker run` lines of 4.11.4 all three fail today; with the exception of G20 both lines are green; every one of the nine damaged copies of G20 is red (another tag, no `--pull=never`, `--pull=missing`, the build step removed, the build step after the run, `docker create` of the tag, `--security-opt` followed by a space, a second unpinned word, the tag twice, an unpinned image in another command) | `node <scratch>/trials/g20.mjs <scratch>/base/app/test/unit/ci-workflow.test.js` → `real lines, no exception [{a:false,b:false,c:false}×2]`, `real lines, with the exception []`, the nine damaged lines each one finding (the space form and the tag twice: `a:true,b:true,c:false`) | 2026-11-29T16:53Z |
| F25 | **[pass 2, compose on a worker-only host]** Docker CLI 29.5.2 and Compose v5.1.4 are installed, the engine is not (no daemon). With the service of 4.11.2 added to a copy of `compose.yaml` and none of `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `SECRET_PEPPER` set, every command of the worker profile ends with exit 1 on the interpolation of `db` or `web` (`config --quiet`, `config worker`, `--dry-run build worker`, `--dry-run up -d worker`, and `config` without the profile); with the three set to the placeholder `unused-on-worker-host`, `--profile worker config --quiet` exits 0 and `config worker` prints only the service `worker` (with the network `default` and the volume `worker-home`), in which the placeholder appears 0 times; `--dry-run up` and `build` need the engine | `bash <scratch>/trials/compose.sh <scratch>/compose` → A-E `error while interpolating services.db.environment.POSTGRES_PASSWORD: required variable POSTGRES_PASSWORD is missing a value` (A: `services.web.environment.DATABASE_URL`), `exit 1` each; F `exit 0`; G `exit 0`, `worker: default: worker-home:`, `0`; H `unable to get image 'app-worker': failed to connect to the docker API` | 2026-11-29T16:53Z |
| F26 | **[pass 2, the SDK's logger]** With `ANTHROPIC_LOG=debug` and an injected `fetch` (no network, a test key text), the SDK 1.8.0 logs «sending request» with the request options at debug: through `console` it prints 49 lines (the messages shown as `[Array]` by the console depth), and a logger that serialises its arguments receives the planted customer text; with `logLevel: "warn"` in the client options the same logger receives nothing, and the design's own logger receives no call on a normal answer. The SDK also logs through `defaultLogger()` (console filtered by `ANTHROPIC_LOG`) where no client is known (`core/middleware.js`, `internal/trace-headers.js`), and it reads 28 environment names: 24 starting with `ANTHROPIC_` (`ANTHROPIC_LOG`, `ANTHROPIC_CUSTOM_HEADERS`, `ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE`, `ANTHROPIC_PROFILE`, `ANTHROPIC_IDENTITY_TOKEN_FILE` among them) and `APPDATA`, `HOME`, `USERPROFILE`, `XDG_CONFIG_HOME` | `ANTHROPIC_LOG=debug node <scratch>/sdk/log-trial.mjs <case>` → `plain` 49 lines, planted 0; `deep` planted 1; `deepwarn` planted 0; `own` 1 line, `own-logger calls []`; `grep -rhoE "readEnv\)\('[A-Z_]+'" --include=*.js` in the installed 1.8.0 \| sort -u → 28 names, 4 not `ANTHROPIC_`; `internal/utils/log.js` (`levelNumbers` off/error/warn/info/debug, `defaultLogger`) | 2026-11-29T16:55Z |
| F27 | **[pass 2, a counted refusal]** With the real `countRequest` of the base on PGlite under worker-like settings (role sai_app, `app.role` worker; limit `user` of 600 as the stand-in): three requests whose count commits in its own transaction and whose second transaction throws leave the count 3; three whose count stands inside the throwing transaction leave 0; 602 requests against a limit of 600 answer 429 twice and leave the stored count at 600 | `node rl-trial.mjs` in `<scratch>/base/app` (kept as `<scratch>/trials/rl-trial.mjs`) → `pass 2 form: 3 refused requests, stored count 3`, `pass 1 form: … stored count 0`, `limit 600: requests 602, answered 429 2, stored count 600` | 2026-11-29T16:56Z |
| F28 | **[pass 2, DELETE through api.js]** A page file calling `call("DELETE", …)` of `public/js/api.js` fails `tsc --noEmit -p jsconfig.json` with one error, TS2345 «Argument of type '"DELETE"' is not assignable to parameter of type '"GET" \| "POST"'»; with the JSDoc type `"GET" \| "POST" \| "DELETE"` the program exits 0. `send` sets `content-type: application/json` and `x-sai-csrf` and sends `JSON.stringify(body ?? {})` for every method but GET, and `x-sai-reauth` whenever a token is given | `npx tsc --noEmit -p jsconfig.json` in `<scratch>/tscdel/app` with `public/js/trial-delete.js` → `1`, the TS2345 line; after the one-line type change → `exit 0`; read `public/js/api.js` `send`, `call` | 2026-11-29T16:56Z |
| F29 | **[pass 2, reads]** PB-5 (`public-build.test.js:699-737`) refuses in every `.js` of `app/` outside `lang.js` a literal list `["ru", "en"]` and any naming of `PUBLIC_LANGS`; `quick-facts.js` exports `OPTIONS.lang` (the source languages without kk); `scripts/check-public.js` `checkText` refuses in every served text file of `public/` (comments included) the phrases «Claude Code», «Около 2 минут», «типовой вариант», the words handoff(s), orch, decisions, `REQ-` before a digit, any `http://` or `https://` address, and the code forms of its closed list; NF-2 (`node-floor.test.js:19`) allows the text `nodeFloorRefusal(` only in `server/node-main.js` among the `.js` files of `app/` outside `node_modules` and `test`; ENV-1 reads names only in the forms `raw("NAME")`, `env.NAME`, `env?.NAME` and `env["NAME"]` (`npmrc.test.js:208-220`); `admin-board.test.js:40` `DETAIL_KEYS` is a closed list of ten keys without `mode`; `admin-audit.js` `ACTIONS` maps 22 codes and shows any other as `adm_act_other`; `texts.test.js` has TX-10 … TX-13 (TX-13 taken); the walks of `app/` in tests: VD-2, PB-5, NF-2, import-boundaries, ENV-1, SC-4 (`selfcheck.test.js`, `api`, `server`, `scripts`), DBC (`server/db`), SQL-1 (`server`), the audit-writer grep of `audit-chain.test.js` (`server`) | read on `<scratch>/base` | 2026-11-29 |
| F30 | **[pass 3, the spend rules of decisions/0142 Addition 3 on PGlite]** Reduced tables of 4.2 (`workers`; `jobs` with the lease columns; `spend_ledger` with `epoch integer not null check (epoch >= 1)` and unique `(job_id, ref)`), the sweep of S1, the claim of S2, the fence of S5/S6, and W5 as S8 (id, `lease_worker_id` = caller, `lease_epoch` = the body's epoch, any status) then S7 (insert with the epoch, `on conflict do nothing returning id`) in one transaction. A claims j1 (epoch 1); A posts epoch 1 `msg:a1` → booked 1; the same again → booked 0 (replay); B posts epoch 1 → 409; A posts epoch 0 → 409; the lease expires, the sweep requeues j1; A posts epoch 1 (status `queued`, the last epoch) → booked 1; A re-claims (epoch 2); A posts epoch 1 → 409; A posts at epoch 2 the ref `msg:a1` booked at epoch 1 → booked 0, still one row of that ref, its `epoch` 1; A completes epoch 2; A posts epoch 2 after `done` → booked 1, a new ref again → booked 1; B posts epoch 2 → 409; A posts epoch 1 after `done` → 409; B claims and fails j2; B posts epoch 1 after `failed` → booked 1; A posts epoch 1 of j2, never held → 409; the ledger holds five rows, each with the epoch it was booked for. Four mutants, each changing an outcome: the key `(job_id, ref, epoch)` → the repeated ref at epoch 2 books a second row; S8 only for `status = 'leased'` → the posts after the sweep, after `done` and after `failed` answer 409; S8 without the worker → B books at epochs 1 and 2 and A books on j2; S8 without the epoch → A books epoch 1 after its own re-claim and after `done`, and epoch 0 reaches the insert and is refused by the column check (23514) | `node <scratch>/trials/spend-trial.mjs <scratch>/base/app <none\|key3\|leasedOnly\|anyWorker\|anyEpoch>` → the lines above (`<scratch>/trials/spend-trial.out`) | 2026-11-29T17:30Z |
| F31 | **[pass 3, the docker-job lines]** The code of `ci-workflow.test.js` up to its first test, copied at run time, over a copy of `app.yml` with the steps of 4.11.4 «Build the worker image», «Validate the worker service», «Make the worker token of this run», «Seed the worker job», «Start the worker», «The job is done …», «Remove the worker» inserted before «Logs of the containers» and their lines added to `DOCKER_STEPS`, and the G20 exception written from its words: the base file has no finding; the copy has none; without G20 it has `image of docker run`. Traps, each red: the token line with `require("node:crypto")` → `image node:crypto` (rule (3)) and the exact line missing; `docker volume rm sai-worker-ci-home \|\| true` → `a hidden exit code`; a SQL concatenation `'n=' \|\| (select …)` in the poll line → `a hidden exit code`; `! docker rm -f …` → `a negated command`; the token step without `echo "::add-mask::$tok"` → the missing exact line | `node <scratch>/trials/ci-steps.mjs <scratch>/base` → `base app.yml, today's rules: []`, `with the new steps, rules + G20: []`, `no G20: ["image of docker run"]`, `["image node:crypto","new 6"]`, `["new 18","a hidden exit code"]`, `["new 15","a hidden exit code"]`, `["new 17","a negated command"]`, `["new 4"]` | 2026-11-29T17:32Z |
| F32 | **[pass 3, the token and its HMAC in the job]** With a pepper made as the docker job makes it (`openssl rand -hex 32`, which is valid base64url and is decoded so by `config.js`), `swk_$(openssl rand 32 \| base64 -w0 \| tr '+/' '-_' \| tr -d '=')` has the shape `^swk_[A-Za-z0-9_-]{43}$` (47 characters); the `node -e` line of 4.11.4 (`require("crypto")`, `createHmac("sha256", Buffer.from(SECRET_PEPPER, "base64url"))`, `label + "\u0000" + token`) prints 64 hex digits, and for the existing label `session` it equals `makeKeys(pepper).mac("session", token)` of the base's `keys.js` | `bash <scratch>/trials/token-step.sh <scratch>/base/app` → `token shape ok, length 47`, `worker hash shape ok`, `session hash shape ok`, `session: the node -e form equals makeKeys().mac` | 2026-11-29T17:32Z |
| F33 | **[pass 3, the guards of finding 4]** PB-1 `leakFindings` (`public-build.test.js:266-316`): every `order_` value and every kk-only value (kk differs from ru and en) of the source `texts.js` that no kept ru or en value equals is refused as a whole word or phrase (case-folded, white space folded) in every file of the open build; over the base's 461 such values a draft of the served `limits.js` text of 4.7 (the lists and `DEMO_LABEL` with kk «Тест ЖИ: ») holds none, while a kk-only value «Тест ЖИ», «ЖИ» or «Тест» would be found in it; the kk-only values that hold «ЖИ» today («ЖИ-команда», «ЖИ агенті» …) are not found. PW-5 (`auth-password.test.js:265`): no `.html`, `.js` or `.css` of `public/` holds `minlength=` or «10 символов», «10 таңба», «10 characters». KZ-6 (`format-kz.test.js:280`): no `.js` directly under `public/js/pages` or `public/js/admin` holds `toLocale…`, `Intl` or `getTimezoneOffset`. FW-8 (`forbidden-words.test.js:644`): the word «кепілдейді» stands only in `scripts/word-lists.js` among the files of `app/` outside `test/` and `node_modules` | `node <scratch>/trials/pb1-scan.mjs <scratch>/base/app` → `leak values 461 hits in the draft []`, `"Тест ЖИ" … true`, `"ЖИ" … true`, `"Тест" … true`, the 18 values with «ЖИ» listed; read the four tests on `<scratch>/base` | 2026-11-29T17:29Z |

Not measurable on this PC (no Docker engine: virtualization is off, only the CLI is installed, F25; no Postgres binary; no
app test, decisions/0110): the claim race on a real pool (CR-1…CR-3, pg job); the image build, the container hardening,
the copy-up of the image folder's owner and mode into a new named volume, the uid and the home of the user `node` in the
image (the docker job checks them itself, 4.11.4), `compose up` of the worker (the docker job of 4.11.4 and the
post-deploy record); the mode bits and the owners of the guard install on a POSIX file system (this PC is Windows; WG-1
and WG-6 run on the Linux runner of the check job); the permissions that Docker Desktop on Windows and on macOS gives to a
bind-mounted host file (the owner's host, section 12); every real SDK request (none is made: G2, G6).

---

## 2. Choices (the disputable ones are questions of section 13)

| # | Choice | Reason | Alternative |
| --- | --- | --- | --- |
| C1 | **[P]** Worker routes have their own pipeline `app/server/http/worker-mw.js`; `app.js` dispatches a row with `meta.worker` to it **before** `takesPipeline` (which also gains `!meta.worker`); the pipeline never reads a cookie, CSRF, Origin or session | F3; TB3 is its own boundary (ARCH §1.2) | a branch in `runPipeline` (mixes cookie and bearer paths) |
| C2 | **[P, О1]** The kind registry is injected: `deps.jobs.kinds` (a frozen map kind → {payload, result, leaseMs, maxAttempts, capUsd}); the default is `KINDS` of `public/shared/ai/schemas.js` (`interview_turn` only); claim, complete and enqueue use the injected one | REQ-118 c5 claims a `build` row and REQ-118 says a kind without a registered schema is never claimed; the production registry stays closed | register a placeholder `build` schema now |
| C3 | **[P, О2]** `POST /api/worker/claim` answers 200 `{job, lease_token, epoch, lease_expires_at, next_poll_ms}` or 204 with no body and the header `Sai-Next-Poll-Ms: <ms>` | F12 | 200 `{job: null, next_poll_ms}` (changes the status of ARCH and the criteria) |
| C4 | **[P]** The 401 of every worker route is the existing `{"error":"auth_required"}` (status 401), the same bytes for a missing, malformed, unknown or revoked token and for a cookie without a bearer | one body (REQ-118 c4); the page code already exists | a new code |
| C5 | **[P]** Worker token `swk_` + 43 base64url of 32 random bytes; stored as `mac("worker", token)`; the lease token 43 base64url of 32 random bytes, stored as `mac("lease", token)`; `MAC_LABELS` gains `worker` and `lease` | REQ-118 («HMAC(SECRET_PEPPER, token)»); the closed label list of M2AUTH 4.9.1 (F5) | plain sha256 |
| C6 | **[R, P]** `withWorker(db, fn, opts)` in `db/tx.js` (role sai_app, `app.role` worker, `app.org_id` empty); its one caller is `services/workers.js` `workerTransaction` (criterion 2 greps `withWorker\(`; `services/jobs.js` holds none, `tx.js` the definition); the pipeline calls `workerTransaction` twice per request, the count and then the request (4.4.2, pass 2) | criterion 2 | a call in the pipeline file (would print a line of `http/worker-mw.js`) |
| C7 | **[P]** Fencing: every worker write runs inside one worker transaction whose fenced statement carries `id`, `lease_worker_id`, `lease_epoch`, `lease_token_hash`, `status = 'leased'` and `lease_expires_at > now`; zero rows → thrown 409 `lease_lost` (the whole transaction, the lease sweep included, rolls back, so the job row is unchanged: REQ-118 c7) | REQ-118 c7 «sha256 unchanged»; the sweep commits only with a returned answer (a claim of 200 or 204, a heartbeat of 200) | commit the sweep before the refusal (the row would change) |
| C8 | **[R, decisions/0142 Addition 3]** On expiry and on fail the job keeps `lease_worker_id` and `lease_epoch`; spend is accepted when `lease_worker_id` = the caller and `lease_epoch` = the body's `epoch`, whatever the status (rules (a) and (d) of 4.6.2, S8); a re-claim moves the epoch, so an older epoch answers 409, also for the worker that held it; each booked row stores its epoch (rule (b)) and a ref is booked once per job whatever epoch names it (rule (c)) (F11, F30) | REQ-118 «spend accepted for the job's last epoch even after lease_lost»; only the last epoch has a recorded holder | a separate table of epochs |
| C9 | **[P]** `complete` keeps `lease_token_hash`; a second complete with the same token, epoch and worker on a `done` job answers the same 200 `{"ok":true}` and writes nothing | REQ-118 c8; ARCH §8.5 | a stored answer copy |
| C10 | **[P, О9]** `complete` body `{lease_token, epoch, result, demo, spend[]}` (no `outcome`: it comes with `build`, R3.3); the server refuses 422 `invalid_output` unless `demo` = (the worker's mode is `fake`) and stores `jobs.demo` from the worker's mode. `fail` body `{lease_token, epoch, category, retry_after_s?, spend[]}`: the server decides retryability by the closed sets of ARCH §8.5, never by a worker flag | TB3 «the server re-validates every field» | ARCH's `retryable` from the worker |
| C11 | **[P]** The claim filter, the kill switch and the lease length are in **one** UPDATE; the sweep of expired leases is the statement before it in the same transaction; the sweep locks only rows it can lock (`skip locked`) | protection in the same operation; 20 parallel claimers do not queue behind one sweep | ARCH's sweep without `skip locked` |
| C12 | **[P, О19]** Kill switch: on when `platform_settings` has a row `kill_switch` whose value is anything but jsonb `false` (F11); no row → off; the claim answers 204, the heartbeat `control: "halt"` | fail closed | only jsonb `true` is on |
| C13 | **[P]** Poll hints are computed without a new column: «busy» = a job of the worker's filter (mode, kinds, ai_allowed, demo rule, kill switch off) is `queued` or `leased`; otherwise «idle since» = the later of the worker's `created_at` and the newest `finished_at` of a job of the same filter; idle ≥ 10 min → 60 000, else 30 000 | REQ-118 keeps the column list of `workers`; one read statement | a column `workers.idle_since` |
| C14 | **[P, О7]** `jobs` unique `(org_id, idempotency_key)`, not global; enqueue answers the existing job only inside the same organisation | a key of another organisation can never return its job (Q8) | ARCH's global unique |
| C15 | **[P, О8]** `jobs (org_id, project_id) → projects (org_id, id) on delete cascade`, `spend_ledger (org_id, job_id) → jobs (org_id, id) on delete cascade` and `(org_id, project_id) → projects on delete cascade`: the purge of a deleted organisation (M2PROJ 4.2.3) removes its jobs (customer text) and spend rows with no DELETE grant and no change of `purgeOrg` | F11; decisions/0100 (data of a deleted account go) | a change of `project-store.js` `purgeOrg` and DELETE grants |
| C16 | **[P, О6]** `workers.isolation` check `isolation in ('host')` in 0004; R7.1 widens it to `container` with the proxies | decisions/0136 О3: no customer build before R7.1, also not by a planted row | ARCH's two values now |
| C17 | **[P]** No `session_id` columns in 0004 (`dev_sessions` comes with R3.3, which adds the column and its key); no trigger on `spend_ledger` (insert by the worker routes only; no UPDATE grant; DELETE only by cascade) | REQ-118 «left out: the session part» | a nullable column without a key |
| C18 | **[P, О10]** Fail-safe probe: with no successful contact for 60 s the worker sends no claim; it probes `GET <SAI_APP_URL>/api/health` at the backoff interval; a 200 restores contact | REQ-119 c3 «no claim is sent until an answer succeeds again» needs a request that is not a claim | a claim with empty `kinds` |
| C19 | **[P, О11]** The worker's secrets come from one read-only bind mount `/run/secrets/sai/` (files `worker_token`, `anthropic_api_key`); compose's top-level `secrets:` would refuse to start a `fake` worker without an API key file | the key file exists only in mode `api` | compose `secrets:` with `file:` |
| C20 | **[P]** The workspace guard is a POSIX `sh` script generated by `guard/claude-guard.js` into `$SAI_WORKER_HOME/bin/claude-guard` (LF, mode 0500, `exec` keeps the pid); no shell file is stored under `app/worker` | ARCH §9.4 («a short shell script»); REQ-119 «no shell script under app/worker» (repository files) | a Node guard (needs `child_process` in the worker) |
| C21 | **[P]** The worker's logs are JSON lines with a closed key set and closed value forms (4.10.9): no free text, no error message, no field of a job | ARCH §14.10; makes REQ-119 c8 hold by construction | masking free text with `mask.js` |
| C22 | **[P, О17]** «Исполнители» is a section of `admin.html` (the admin page of REQ-117) driven by `js/admin/admin.js` | REQ-118 Files («the admin page and script of REQ-117, changed»); no page-list guard moves | a page `admin-workers.html` |
| C23 | **[P, О13; pass 2: decisions/0142 Addition 1, finding 6]** The worker refuses to start when any environment name starts with `ANTHROPIC_` (the SDK 1.8.0 reads 24 such names, F26: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` — a base URL could send the key elsewhere —, `ANTHROPIC_LOG`, `ANTHROPIC_CUSTOM_HEADERS`, the OpenTelemetry content modes, profiles and identity files among them), and passes `apiKey`, `baseURL: "https://api.anthropic.com"`, its own `logger` and `logLevel: "warn"` explicitly (4.10.6) | stricter than REQ-119 c1 and than the four names of the Addition: every name of the same kind (AP-014) | refuse only the named four |
| C24 | **[P, О12]** No server-side refusal fallback in M2: `stop_reason` `refusal` → category `refused`, not retryable | REQ-119 c5; the model and money choice is G6 | the skill's default `fallbacks` |
| C25 | **[P, О24; pass 2, finding 13]** A reading of REQ-118 («every worker write carries lease_token and epoch»): heartbeat, complete and fail carry both; the spend write `{epoch, spend}` carries no lease token, because spend must be accepted after `lease_lost`, when the sweep or a fail has already cleared `lease_token_hash` (C8). Its fence is the authenticated worker plus the job's last epoch (S8). Answered (pass 3): decisions/0142 Addition 2 takes the reading on its condition, and Addition 3 says what «at most once» means — each entry `(job, ref)` is booked at most once, an epoch may book any number of entries (the per-entry cap is the О18 residual) [history: the per-entry cap of О18 is withdrawn, the cap is checked on the job's total booked spend, the section «Changes after the reviews (step 05a)», SECURITY I2, decisions/0142 Addition 7] — and the four server rules (a)-(d) of 4.6.2, which this design implements (F30) | Q12: the departure is named, not silent | carry the token and keep a second hash column after the sweep (changes the column list of REQ-118) |
| C26 | **[R, decisions/0142 Addition 3, finding 2; pass 3]** The worker fails closed on a refused hand-back: a 400, 404, 413, 415 or 422 answer of `/spend`, `complete` or `fail` stops all claims and ends the run with one closed exit code (5 `spend_refused`, 6 `result_refused`; the same answers of `claim` and `heartbeat`: 7 `request_refused`), after the spend entries concerned are written to a file of `logs/` for the owner to read (4.10.4); the entry is never dropped silently and the request is never repeated in a loop; while spend is pending the guard check, the STOP file and the idle exit keep running at their normal times | money and results are involved; a skew of the price or model list, or a bug, gives exactly these answers | drop the entry with a log line, or keep it in memory and stop claiming forever |

---

## 3. Files, owners and order

Owner: **B** = BACKEND-DEV, **F** = FRONTEND-DEV, **T** = TEST-DESIGNER (step 5). New unless «changed». REQ-118's and
REQ-119's file lists name fewer files than the build needs (keys.js, errors.js, schema.js, rate-limit.js, config.js,
app.js, audit.js, node-main.js, jsconfig.json, the ignore file, the CI seed): question О14.

| Owner | File | What |
| --- | --- | --- |
| B | `app/db/migrations/0004_jobs.sql` | 4.2 |
| B | `app/db/grants.sql` (changed) | 4.2.4 |
| B | `app/test/fixtures/rehearsal/0004_jobs.sql` | 4.2.5 |
| B | `app/server/db/tx.js` (changed) | `withWorker` (4.3) |
| B | `app/server/db/job-store.js` | the job and spend statements (4.6.2) |
| B | `app/server/db/worker-store.js` | the worker statements (4.6.3) |
| B | `app/server/services/jobs.js` | enqueue, claim, heartbeat, complete, fail, spend, poll (4.6.1) |
| B | `app/server/services/workers.js` | create, list, revoke, `workerTransaction` (4.6.1) |
| B | `app/server/http/worker-mw.js` | the worker pipeline (4.4.2) |
| B | `app/server/http/schema.js` (changed) | field kinds `int`, `list`, `json` (4.1) |
| B | `app/server/http/errors.js` (changed) | four codes, `WORKER_CODES` (4.5) |
| B | `app/server/http/rate-limit.js` (changed) | limit `worker` (4.4.2) |
| B | `app/server/http/auth-mw.js` (changed) | `takesPipeline` skips worker rows; `RouteMeta.rateLimit` gains `worker` |
| B | `app/server/auth/keys.js` (changed) | labels `worker`, `lease` (C5) |
| B | `app/server/services/audit.js` (changed) | actions `worker.create`, `worker.revoke`; details key `mode` |
| B | `app/server/routes/worker.js` | rows W1-W5 (4.4) |
| B | `app/server/routes/admin-workers.js` | rows A1-A3 (4.4) |
| B | `app/server/routes/index.js` (changed) | the table order, the typedef |
| B | `app/server/app.js` (changed) | dispatch of worker rows (C1); `AppDeps.jobs`; `tag.actor` may be `worker` |
| B | `app/server/config.js` (changed) | `allowFake` (4.8) |
| B | `app/server/node-main.js` (changed) | passes `config.allowFake` to `createApp` |
| B | `app/.env.example` (changed) | `ALLOW_FAKE` and the worker names, no values |
| B | `docs/security-invariants.md` (changed, if О15) | rows 20-24 |
| F | `app/public/shared/ai/schemas.js` | the kind registry and validators (4.7) |
| F | `app/public/shared/ai/limits.js` | models, prices, categories, limits (4.7) |
| F | `app/public/admin.html`, `app/public/js/admin/admin.js` (changed) | the section «Исполнители» (4.9) |
| F | `app/public/js/api.js` (changed; pass 2, finding 4) | the JSDoc type of `call`'s `method` becomes `"GET" \| "POST" \| "DELETE"`; nothing else (F28) |
| F | `app/public/js/admin/admin-audit.js` (changed; pass 2, finding 10) | `ACTIONS` gains `"worker.create": "adm_act_worker_create"` and `"worker.revoke": "adm_act_worker_revoke"` |
| F | `app/public/shared/i18n/texts.js` (changed) | the `wrk_*` keys and the two `adm_act_worker_*` keys (4.9) |
| B | `app/worker/{main,config,start-checks,client,loop,log,errors,core-bridge}.js`, `app/worker/core-bridge.d.ts` | 4.10 |
| B | `app/worker/providers/{contract,registry,api,scripted}.js`, `app/worker/guard/claude-guard.js`, `app/worker/text/customer-data.js` | 4.10 |
| B | `app/worker/prompts/interview-turn.md`, `app/worker/fixtures/ai/{scripted-interview-turn,api-interview-turn-question,api-interview-turn-done,api-refusal,api-bad-schema}.json` | 4.10.7, 4.10.8 |
| B | `app/Dockerfile.worker`, `app/Dockerfile.worker.dockerignore`, `app/compose.yaml` (changed) | 4.11 |
| B | `app/jsconfig.json` (changed) | `include` `worker/**/*.js`, `exclude` `worker/core-bridge.js` (F9) |
| B | `app/package.json`, `app/package-lock.json` (changed) | `@anthropic-ai/sdk` 1.8.0 (4.12) |
| B | `.github/workflows/app.yml` (changed) | the docker-job steps, `paths`, timeout (4.11.4) |
| B | `app/test/fixtures/ci/worker-job.sql` | the CI seed of the worker step (4.11.4) |
| T | the tests of section 7, the guard edits of section 9 (`vendored.test.js` and `admin-board.test.js` among them, G27-G29), `app/test/fixtures/{auth,browser}.js` (the `jobs` options, `serveAccounts` env), `permission-matrix.golden.json` | 7, 9 |
| ORCH / DOC-UPDATER | `decisions/0001` (an Addition with the pin), `docs/program/public-v1/PROGRESS.md` (Plan amendments) | 12 |

Order: (1) B writes the shared contract first: `errors.js`, `schema.js`, `keys.js`, the route rows and bodies of 4.4,
and F the two shared modules `ai/schemas.js` and `ai/limits.js` (the server and the worker import them; B reads them
and reports a divergence through ORCH); (2) B the server side (sub-steps B1-B6) and F the admin section (F1-F2) in
parallel, in their own files; (3) B the worker (W1-W6) after B6, because its loop test runs against the app; (4) T after
both (step 5). No file has two writers.

---

## 4. Interfaces

### 4.1 Common shapes

What M2AUTH 4.1 and M2PROJ 4.1 fixed stays: ids are lower-case uuid texts checked by `UUID` before any statement (a
path id that is not a uuid answers as an unknown one); times come from the injected clock as parameters (no `now()`
default in 0004); bodies are strict; answers carry ISO-8601 times with `Z` and milliseconds.

New body field kinds of `app/server/http/schema.js` (additive; the existing kinds unchanged):

| Kind | Accepts | Refused (`bad_body`) |
| --- | --- | --- |
| `int` `{min, max, optional?}` | a JSON number that is a safe integer in `[min, max]` | a string, a fraction, out of range, `-0` is accepted as 0 |
| `list` `{values, min, max, optional?}` | a JSON array of `min`…`max` distinct strings, each one of `values` | another type, a repeated value, a value outside |
| `json` `{type: "object" \| "array", maxItems?, optional?}` | the raw JSON value of that type (an array of at most `maxItems`), passed on unchecked: the route's own rule checks it and answers 422 | another type, an array over `maxItems` |

The worker bodies use these kinds for their **shape** (400 on a shape error, M2AUTH), and the services check the
**content** (result, spend entries, category) and answer 422 (REQ-118: «a refused write answers 422»).

### 4.2 Migration `app/db/migrations/0004_jobs.sql`

Applied by `server/db/migrate.js` in one transaction as the owner role, like 0001-0003. Expand-only. No `grant` in the
file (MG-7: grants live in `grants.sql`). No column has `now()` as a default.

#### 4.2.1 `workers` (global: no `org_id`, no row-level security)

| Column | Type and rule |
| --- | --- |
| id | uuid primary key default `gen_random_uuid()` |
| name | text not null, `char_length` 1-60 (the body also refuses control and invisible signs) |
| mode | text not null, in (`api`, `fake`) [R: no `owner-local`] |
| isolation | text not null, in (`host`) [C16, О6] |
| token_hash | text not null unique, `^[0-9a-f]{64}$` |
| created_by | uuid not null → users |
| created_at | timestamptz not null |
| last_seen_at | timestamptz null |
| version | text null, `char_length` 1-40 |
| claude_version | text null, `char_length` 1-40 |
| revoked_at | timestamptz null |

#### 4.2.2 `jobs` (tenant)

| Column | Type and rule |
| --- | --- |
| id | uuid primary key default `gen_random_uuid()` |
| org_id | uuid not null → orgs |
| project_id | uuid not null; `(org_id, project_id)` → `projects (org_id, id)` **on delete cascade** (C15) |
| kind | text not null, in (`interview_turn`, `spec_draft`, `spec_revise`, `build`) (the names of ARCH §8.1; which are served is the registry's) |
| payload | jsonb not null, an object, `octet_length(payload::text) <= 262144` |
| status | text not null default `queued`, in (`queued`, `leased`, `done`, `failed`, `cancelled`, `interrupted`) |
| priority | integer not null default 100, 0-1000 (lower first) |
| run_after | timestamptz not null |
| attempts | integer not null default 0, ≥ 0 |
| max_attempts | integer not null, 1-10 |
| cap_usd | numeric(12,6) not null, ≥ 0 |
| lease_worker_id | uuid null → workers |
| lease_epoch | integer not null default 0, ≥ 0 |
| lease_token_hash | text null, `^[0-9a-f]{64}$` |
| lease_expires_at | timestamptz null |
| idempotency_key | text not null, `char_length` 1-200 |
| result | jsonb null, an object |
| demo | boolean not null default false |
| error_category | text null, in the ten categories of 4.7 |
| created_at | timestamptz not null |
| claimed_at | timestamptz null |
| finished_at | timestamptz null |

Keys and checks: unique `(org_id, id)` (the target of the spend key); unique `(org_id, idempotency_key)` (C14); check
«`status <> 'leased'` or `lease_worker_id`, `lease_token_hash` and `lease_expires_at` are all not null»; check
«(`status = 'done'`) = (`result is not null`)». Indexes: `jobs_queued` on `(priority, run_after, created_at)` where
`status = 'queued'`; `jobs_leased` on `(lease_expires_at)` where `status = 'leased'`; `jobs_org_project` on
`(org_id, project_id)`.

#### 4.2.3 `spend_ledger` (tenant) and the action check

| Column | Type and rule |
| --- | --- |
| id | bigint generated always as identity primary key (no sequence grant needed, F10) |
| org_id | uuid not null → orgs |
| project_id | uuid not null; `(org_id, project_id)` → projects on delete cascade |
| job_id | uuid not null; `(org_id, job_id)` → `jobs (org_id, id)` on delete cascade |
| epoch | integer not null, ≥ 1: the lease epoch the entry was booked for (pass 3, decisions/0142 Addition 3 rule (b); F30) |
| ref | text not null, `^[A-Za-z0-9._:-]{1,80}$` |
| mode | text not null, in (`api`, `fake`) |
| model | text not null, `char_length` 1-80 (the closed list is the server's, 4.7) |
| usd | numeric(12,6) not null, ≥ 0 |
| accounted | text not null, in (`reported`, `assumed`) |
| tokens | jsonb not null, an object |
| created_at | timestamptz not null |

Keys: unique `(job_id, ref)` — without the epoch, so a ref is booked once per job whatever epoch a later post names
(rule (c), F30: with the epoch in the key the repeat would book a second row); index `(org_id, created_at)`.

Row-level security on `jobs` and `spend_ledger`: enabled and forced, one policy each `<table>_tenant for all to sai_app`,
USING and WITH CHECK the form of M2PROJ 4.2.3 (`org_id = nullif(current_setting('app.org_id', true), '')::uuid or
current_setting('app.role', true) in ('platform', 'worker')`), F10, F11.

`audit_log_action_check` is dropped and added again with the 22 actions of 0003 plus `worker.create` and
`worker.revoke` (the form of 0003, F5).

The column lists the test of REQ-118 criterion 1 compares with `information_schema` (in `ordinal_position` order) are the
three tables above, held in the test as literals: workers 11, jobs 22, spend_ledger 12 (F10; pass 3: `epoch`).

#### 4.2.4 `app/db/grants.sql` (decisions/0137 О1: static blocks, one table each, guarded by `to_regclass`)

| Table | Grants to `sai_app` | Why |
| --- | --- | --- |
| `workers` | select, insert, update | create, list, revoke, `last_seen_at`, versions |
| `jobs` | select, insert, update | enqueue, claim, fence, sweep; no delete (cascade only) |
| `spend_ledger` | select, insert | booking only (F10: the identity column needs no sequence grant) |

The least-grants oracles RLS-5 and MG-6 gain these lines (guard rows G12, G13).

#### 4.2.5 The rehearsal seed `app/test/fixtures/rehearsal/0004_jobs.sql`

Fixed test values, every table 0004 creates filled, no 0002 or 0003 table touched (the previous-schema mode of db-verify
compares them): `workers` 2 (mode `fake` and `api`, isolation `host`, `token_hash` = `repeat('7', 64)` and
`repeat('8', 64)`: no token, no key shape, created by the seeded owner user `0a000000-…0001`), `jobs` 3 (an
`interview_turn` `queued` and a `done` one of the seeded owner organisation's project `11000000-…0001`, a `failed` one of
the client project `11000000-…0002`, each with a fixed id, key `seed:<n>`, `cap_usd` 1.5, a payload of the schema with
the texts `Seed idea`, the done one with a result `{"kind":"done"}` and `demo` true), `spend_ledger` 2 (the done job,
`ref` `seed:1`, mode `fake`, model `scripted`, usd 0; the failed job, mode `api`, model `claude-sonnet-5-5`, usd 0.01;
both `epoch` 1, and the done and the failed job `lease_epoch` 1 with `lease_worker_id` the worker of their mode: pass 3).

### 4.3 `withWorker` (`app/server/db/tx.js`, changed)

`withWorker(db, fn, opts = {}) → Promise<T>`: the `run` of the file with org `""` and role `"worker"`, the deadline
`opts.deadlineAt ?? performance.now() + TX_DEADLINE_MS`. No uuid argument. The file's header comment names three helpers
and `switchToTenant`. No code of this work moves a worker transaction to platform or tenant settings, but this holds by
convention only (pass 2, finding 14b): `switchToTenant(q, orgId)` accepts any `q`, a worker one too; the guard is review
and the rule that the worker files (`services/jobs.js`, `services/workers.js`, `db/job-store.js`, `db/worker-store.js`,
`http/worker-mw.js`, `routes/worker.js`) never name `switchToTenant`, `withTenant` or `withPlatform` (a grep of
RELEASE-VALIDATOR, and the mutant M9). The text
`withWorker(` stands only in `db/tx.js` (definition) and `services/workers.js` (the one call): no comment of another file
writes it (criterion 2's grep prints comments too).

### 4.4 The route table, the worker pipeline, every route

#### 4.4.1 Rows (29 + 8 = 37)

`routeTable` order: demo rows, health, `authRoutes`, `adminRoutes`, `inviteRoutes`, `adminProjectRoutes`,
`projectRoutes`, **`adminWorkerRoutes` (A1-A3)**, **`workerRoutes` (W1-W5)**. Metadata keys stay exactly the six; the
typedef `RouteMeta.rateLimit` gains `"worker"`.

| # | Method, path | tenant | admin | reauth | worker | session | rateLimit | File |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | GET /api/admin/workers | f | t | null | f | t | user | routes/admin-workers.js |
| A2 | POST /api/admin/workers | f | t | worker_token | f | t | user | routes/admin-workers.js |
| A3 | DELETE /api/admin/workers/:id | f | t | worker_token | f | t | user | routes/admin-workers.js |
| W1 | POST /api/worker/claim | f | f | null | **t** | f | worker | routes/worker.js |
| W2 | POST /api/worker/jobs/:id/heartbeat | f | f | null | **t** | f | worker | routes/worker.js |
| W3 | POST /api/worker/jobs/:id/complete | f | f | null | **t** | f | worker | routes/worker.js |
| W4 | POST /api/worker/jobs/:id/fail | f | f | null | **t** | f | worker | routes/worker.js |
| W5 | POST /api/worker/jobs/:id/spend | f | f | null | **t** | f | worker | routes/worker.js |

A1-A3 take the session pipeline unchanged (M2AUTH 4.7): the uniform 404 for everyone but the platform admin (an
anonymous caller included: question О3), Origin, JSON, CSRF for A2 and A3 (DELETE counts as a write), the re-auth token of
purpose `worker_token` consumed in the transaction of the action (step 8), the body at step 9, the handler under
platform settings, the audit row in the same transaction.

#### 4.4.2 The worker pipeline (`app/server/http/worker-mw.js`)

```
runWorkerPipeline(ctx: AuthContext & { jobs: JobsContext }, db: Db | null, route: PipelineRoute, req: {
  method, headers: Headers, params: Record<string,string>, bodyBytes: Uint8Array, startedAt: number,
  noteActor: (kind: "worker") => void }) → Promise<RouteAnswer>
WorkerRequest = { q: Q, worker: LiveWorker, params, body: Record<string, any>, now: number }
LiveWorker = { id: string, mode: "api" | "fake", isolation: "host", createdAt: number }
JobsContext = { kinds: KindRegistry, allowFake: boolean }
```

Two worker transactions per request (pass 2, finding 7, decisions/0142 Addition 1): **T1** authenticates and counts, and
commits before **T2** starts; **T2** authenticates again and does the request's work. A refusal of T2 rolls back T2
only, so every request of a known worker is counted, a refused one too (F27). Both use one `deadlineAt` taken once at
the start of the request (`startedAt + TX_DEADLINE_MS`), so a T2 that would start after it refuses before its first
statement and the 503 still comes within 4.9 s (TX_DEADLINE_MS 4 000 + one COMMIT limit 900).

| Step | Rule | Refusal (thrown: the transaction of the step rolls back) |
| --- | --- | --- |
| 1 | `Authorization` must equal `Bearer ` + `^swk_[A-Za-z0-9_-]{43}$` exactly; a cookie is never read | 401 `auth_required` (no statement) |
| 2 | keys configured, a database present | 503 `server_config` / `db_unavailable` |
| 3 (T1) | `workerTransaction(db, keys, token, now, deadlineAt, fn)` (services/workers.js): `withWorker`; `findLiveWorker(q, mac("worker", token))` (`revoked_at is null`); then `fn` = `countRequest(q, mac, "worker", worker.id, now)`: `LIMITS.worker` = 600 per 60 000 ms, keyed by the worker id (`SUBJECT_LIMITS` gains `worker`); T1 writes nothing else and commits | 401 `auth_required` (the same bytes as step 1; nothing counted: there is no worker to count for); 429 `rate_limited` with `Retry-After` (the bump rolls back, the stored count stays at 600, F27) |
| 4 (T2) | `workerTransaction(…)` again with the same `deadlineAt`: `findLiveWorker` (a token revoked between T1 and T2 answers 401 here) | 401 `auth_required` |
| 5 (T2) | `touchWorker(q, id, now)` (`last_seen_at`) | — |
| 6 (T2) | media type `application/json`; the body by the row's shape (4.1) | 415 `unsupported_type`; 400 `bad_json` / `bad_body` |
| 7 (T2) | the handler with `WorkerRequest`; it answers or throws | its own (4.4.3) |

So a refused worker request (400, 409, 415, 422, a late 401) changes exactly one row: the worker's `rate_limits` row of
the current window, +1; `last_seen_at` and every other row stay as they were. A body over the size limit (`body_too_large`)
and a closed site (`site_closed`) are answered by the app before the pipeline, as for every route, and are not counted.

`app.js` maps a thrown `HttpError` to its status and body (and `Retry-After`), a `DbError` to 503 `db_unavailable` or 500
`server_error`, as the session routes; a handler's 204 is written as `c.body(null, 204, {"Sai-Next-Poll-Ms": n})` (F12).
The log line of the request is the app's line with `actor_kind: "worker"`; the route pattern, never the path or a body.
The pipeline runs no lazy cleanup.

#### 4.4.3 Request, answer and own refusals

«thrown» = the whole transaction rolls back. 409 bodies are exactly `{"error":"lease_lost"}` (no field of a job).

| # | Body in | → answer | Own refusals |
| --- | --- | --- | --- |
| A1 | (GET) | 200 `{"workers":[{"id","name","mode","isolation","version","claude_version","last_seen_at","created_at","revoked_at"}…]}`, newest `created_at` first, at most 100; never `token_hash` | — |
| A2 | `{name: text 1-60, mode: enum api\|fake, isolation?: enum host}` | 201 `{"id","token":"swk_…","mode","isolation":"host"}`; one `workers` row (`token_hash` = `mac("worker", token)`, `created_by` the admin, clock time); one audit row `worker.create` (actor admin, target `worker` + id, details `{mode, reauth_id}`); the API's `Cache-Control: no-store` (all `/api`) | thrown: 400 `bad_body` (`owner-local`, an unknown mode, `isolation` `container` or any other value, an unknown key, a bad name) |
| A3 | `{}`; `:id` uuid | 200 `{"ok":true,"revoked_at":<iso>}`; `revoked_at` = clock; one audit row `worker.revoke` (details `{reauth_id}`) | thrown: 404 `not_found` (not a uuid, unknown, already revoked) |
| W1 | `{version: form ^[0-9A-Za-z._+-]{1,40}$, claude_version?: same form, kinds: list of the four kind names, 1-4}` | the sweep (4.6.2 S1), then the claim (S2) with `kinds` = the body's kinds ∩ the registry's; `workers.version`, `claude_version` stored. 200 `{"job":{"id","kind","org_kind","attempt","payload"},"lease_token","epoch","lease_expires_at","next_poll_ms"}`; or 204, header `Sai-Next-Poll-Ms` | — (an empty intersection or the kill switch is a 204) |
| W2 | `{lease_token: form 43 b64url, epoch: int 1-2147483647}` | the sweep, then the fenced renewal (S3): 200 `{"lease_expires_at","control":"continue"\|"halt"}` (`halt` while the kill switch is on; the lease is renewed either way) | thrown: 409 `lease_lost` |
| W3 | `{lease_token, epoch, result: json object, demo: bool, spend: json array ≤ 20}` | the fenced read with row lock (S4): `done` with this token → 200 `{"ok":true}`, nothing written (C9); `leased` and live → validate (4.6.1), then the fenced update to `done` and the spend inserts (S5, S7) → 200 `{"ok":true}` | thrown: 409 `lease_lost`; 422 `invalid_output` (the result by the kind's schema and the text rules; `demo` ≠ mode); 422 `invalid_spend` |
| W4 | `{lease_token, epoch, category: form ^[a-z_]{1,40}$, retry_after_s?: int 0-3600, spend: json array ≤ 20}` | the fenced update (S6): retryable and `attempts < max_attempts` → `queued`, `run_after` = now + max(30 s × 2^(attempts−1), retry_after_s); otherwise `failed`, `finished_at`; `lease_token_hash`, `lease_expires_at` null; `error_category`; the spend inserts. 200 `{"requeued":<bool>,"run_after":<iso\|null>}` | thrown: 409 `lease_lost`; 422 `invalid_category` (outside both sets); 422 `invalid_spend` |
| W5 | `{epoch: int 1-2147483647, spend: json array 1-20}` (no `lease_token`: the reading C25, О24, answered by decisions/0142 Additions 2 and 3) | the spend rules (a)-(d) of 4.6.2: the job read by `id`, `lease_worker_id` = the caller, `lease_epoch` = `epoch`, any status (S8; the holder of the last epoch also after `done`, `failed`, `interrupted` or a requeue, no earlier epoch); the content checks; the inserts with `epoch` = the body's epoch, `on conflict (job_id, ref) do nothing` (S7). 200 `{"booked":<n newly booked>}`; a ref already booked — by an earlier post, by complete or fail, at any epoch, or earlier in the same body — is a replay: it adds no row, leaves the stored row and its epoch as they were, and is not counted in `booked` | thrown: 409 `lease_lost` (no such job of this worker and epoch); 400 `bad_body` (epoch 0 or another shape error); 422 `invalid_spend` |

The spend entries of W3 and W4 are booked by the same S7 with `epoch` = the body's epoch (which the fence has just
matched to the job's `lease_epoch`); a ref already booked is a replay there too, and their answers stay as written.

`org_kind` of W1 is read from the join at the claim (`orgs.kind`), not stored in the payload: REQ-119 c6's «payload says
the organisation is not the owner's» is read as this field of the claim answer's `job`.

### 4.5 Error codes (`app/server/http/errors.js`)

Four new entries of `ERROR_STATUS`: `lease_lost` 409, `invalid_output` 422, `invalid_spend` 422, `invalid_category` 422.
`AUTH_CODES` (the page codes, 31) is unchanged: no page shows a worker code. A new closed list `WORKER_CODES` holds every
code a worker route can answer: `auth_required`, `rate_limited`, `unsupported_type`, `bad_json`, `bad_body`,
`body_too_large`, `site_closed`, `server_config`, `db_unavailable`, `server_error`, `not_found` (a path the router does not
know), and the four new ones. The new codes are thrown only from `services/jobs.js` and `routes/worker.js` (not from a
file RT-6 scans, F6); RT-6 gains a second assertion over those two files and `services/workers.js` (guard row G4).

### 4.6 Services and stores

Services hold the rules and never run a statement (DBC-1); every statement is a constant text with bound parameters in
`db/job-store.js` or `db/worker-store.js` (SQL-1).

#### 4.6.1 `services/jobs.js` and `services/workers.js` (signatures only)

```
// services/workers.js
createWorker(q, keys, { name, mode, adminId, reauthId, ip, now }) → { id, token, mode, isolation: "host" }   // + audit row
listWorkers(q) → WorkerView[]
revokeWorker(q, { id, adminId, reauthId, ip, now }) → { revokedAt } | null                                   // + audit row
workerTransaction(db, keys, token, now, deadlineAt, fn: (q, worker: LiveWorker) => Promise<T>) → Promise<T>   // the one withWorker call

// services/jobs.js
enqueue(q, { orgId, projectId, kind, payload, idempotencyKey, now }, kinds = KINDS) → { id, created: boolean } | null   // null: ai_allowed false
claim(q, worker, { kinds, version, claudeVersion }, { now, mac, jobs }) → { status: 200, body } | { status: 204, nextPollMs }
heartbeat(q, worker, jobId, { leaseToken, epoch }, { now, mac, jobs }) → { leaseExpiresAt, control }
complete(q, worker, jobId, { leaseToken, epoch, result, demo, spend }, { now, mac, jobs }) → { ok: true }
fail(q, worker, jobId, { leaseToken, epoch, category, retryAfterS, spend }, { now, mac, jobs }) → { requeued, runAfter }
bookSpend(q, worker, jobId, { epoch, spend }, { now, jobs }) → { booked }
nextPollMs(q, worker, kinds, { now, jobs }) → 3000 | 30000 | 60000
checkSpend(entries, { worker, capUsd }) → null | { index, rule }        // pure
```

Rules of the content checks (all before the first write of the request; a failure throws 422 and nothing changes):

- **Result** (`invalid_output`): `validateResult(kind, value)` of `ai/schemas.js` returns null (4.7); and `demo` equals
  `worker.mode === "fake"`.
- **Spend entry** (`invalid_spend`), each of at most 20: exactly the keys `ref`, `mode`, `model`, `usd`, `accounted`,
  `tokens`; `ref` the form of 4.2.3; `mode` = the worker's mode; `model` ∈ `MODELS[mode]`; `usd` a finite JSON number,
  `0 ≤ usd ≤ job.cap_usd`, at most 6 decimals after rounding to `toFixed(6)` equal to itself, and `usd = 0` when the
  mode is `fake`; `accounted` ∈ (`reported`, `assumed`); `tokens` an object with only the keys `input`, `output`,
  `cache_read`, `cache_write`, each a safe integer 0-1 000 000 000. A `1e400` in the body parses to `Infinity` and is
  refused here.
- **Category** (`invalid_category`): in `RETRYABLE` or `NOT_RETRYABLE` of `ai/limits.js`.
- **Enqueue** (a program error, `TypeError`, no statement): a kind not in the registry, a payload refused by
  `validatePayload(kind, payload)`, an idempotency key outside 1-200 characters. The organisation's `ai_allowed` is read
  in the insert statement itself (S9): `null` back when it is false (no row).

`createWorker` builds the token (`swk_` + `randomBytes(32).toString("base64url")`), stores only its mac, and appends the
audit row (it runs under the platform settings of the admin pipeline; F5). The token text is returned once and never
logged; the audit `details` hold `mode` and `reauth_id` only (the new details key `mode`: `api` or `fake`).

#### 4.6.2 The job statements (`db/job-store.js`; rules, not text)

| # | Statement | Rule |
| --- | --- | --- |
| S1 | `sweepExpired(q, now)` | the rows `status = 'leased'` and `lease_expires_at < now`, locked with `skip locked`: a `build` → `interrupted`, `finished_at` = now, `error_category` `timeout`; a text kind with `attempts >= max_attempts` → `failed`, the same; otherwise `queued`, `run_after` = now + 30 s × 2^(attempts − 1); in every case `lease_token_hash` and `lease_expires_at` null; `lease_worker_id`, `lease_epoch` kept (F11) |
| S2 | `claimOne(q, {workerId, tokenHash, now, kinds, mode, isolation, fakeAllowed, leaseMs})` | one UPDATE of the one row chosen by a sub-select `for update of jobs skip locked limit 1`, ordered by `priority, run_after, created_at`, joined to `orgs`, where: `status = 'queued'`; `run_after <= now`; `kind = any(kinds)`; `orgs.ai_allowed`; (`mode = 'api'` and (`kind <> 'build'` or `orgs.kind = 'owner'` or `isolation = 'container'`)) or (`mode = 'fake'` and (`orgs.kind = 'owner'` or `fakeAllowed`)); and no `platform_settings` row `kill_switch` whose value is distinct from jsonb `false`. Sets `leased`, `lease_worker_id`, `lease_token_hash`, `lease_epoch + 1`, `lease_expires_at` = now + the kind's lease (the registry's `leaseMs`, bound as a second array parameter parallel to `kinds`, read by the kind's position: 60 000 text, 180 000 build; no lease length is written in the statement text), `attempts + 1`, `claimed_at` = now. Returns id, kind, `orgs.kind`, attempts, epoch, expiry, payload |
| S3 | `renewLease(q, {id, workerId, epoch, tokenHash, now})` | UPDATE `lease_expires_at` = now + the kind's lease (the same two array parameters as S2) where id, `lease_worker_id`, `lease_epoch`, `lease_token_hash`, `status = 'leased'`, `lease_expires_at > now`; returns the new expiry, or no row |
| S4 | `lockLease(q, {id, workerId, epoch, tokenHash})` | SELECT … `for update` where id, worker, epoch, token: status, kind, `cap_usd`, `lease_expires_at` |
| S5 | `finishDone(q, {id, workerId, epoch, tokenHash, now, result, demo})` | UPDATE to `done`, `result`, `demo`, `finished_at` = now, `lease_expires_at` null, under the full fence of S3; must change one row (else 409) |
| S6 | `finishFail(q, {…fence, now, category, requeue, runAfter})` | UPDATE under the full fence to `queued` with `run_after` or to `failed` with `finished_at`; `error_category`; lease token and expiry null |
| S7 | `insertSpend(q, {orgId, projectId, jobId, epoch, entry, now})` | INSERT … with `epoch` the caller's epoch, `on conflict (job_id, ref) do nothing returning id` (F10, F30): a returned id is a newly booked entry; no id is a replay (rule (c)) |
| S8 | `readLastEpoch(q, {id, workerId, epoch})` | SELECT org, project, `cap_usd` where id, `lease_worker_id` = worker, `lease_epoch` = epoch, with no status predicate (rules (a), (d)) [history: since step 05a S8 takes the row lock (`for update`), the section «Changes after the reviews (step 05a)», SECURITY I2] |
| S9 | `insertJob(q, {orgId, projectId, kind, payload, key, now, maxAttempts, capUsd})` | INSERT … SELECT from `orgs` where id = orgId and `ai_allowed` … `on conflict (org_id, idempotency_key) do nothing returning id`; then, with no row, a SELECT of the id by `(org_id, idempotency_key)`, or null when the organisation is not allowed |
| S10 | `pollFacts(q, {kinds, mode, isolation, fakeAllowed, now})` | one SELECT: `busy` = a job of the S2 filter (without `run_after`) with status `queued` or `leased`; `last_done` = the newest `finished_at` of a job of the same filter |
| S13 | `failQueuedAtCap(q, {id, now})` | (round 0149, ISS-0154) UPDATE to `failed`, `error_category` `budget`, `finished_at` = now where id and `status = 'queued'`; after the row lock of S8 in the same transaction; whether one row changed. S11 `bookedSpend` and S12 `failOverCap` are in the sections «Changes after the reviews (step 05a)» and «Changes after the re-checks (step 05b)» |

`nextPollMs` = `busy` → 3 000; else idle since = max(`last_done`, `worker.created_at`); now − idle since ≥ 600 000 →
60 000, else 30 000 (C13). Every claim answer, 200 or 204, carries it (REQ-118 c9).

**The spend rules (pass 3, decisions/0142 Addition 3; F30).** «At most once» is per entry: each `(job, ref)` is booked
at most once, and an epoch may book any number of entries (the per-entry cap is the О18 residual [history: withdrawn by decisions/0142 Addition 7; the cap is checked on the job's total booked spend, the section «Changes after the reviews (step 05a)», SECURITY I2]). The server enforces:

| Rule | What | Where |
| --- | --- | --- |
| (a) | the caller must be the worker that held the epoch it names, else 409 `lease_lost`; a job the caller never held, another worker's epoch and epoch 0 (refused as a shape by the body, 400, and by S8 too, since no job has a holder for it) are all refused | S8 (`lease_worker_id` = the authenticated worker) |
| (b) | each booked row stores the epoch it was booked for (`spend_ledger.epoch`, ≥ 1) | S7, 4.2.3 |
| (c) | a ref already booked answers 200 with `booked` 0 for it, whatever epoch the repeat names: a replay, never a second row, the stored epoch unchanged; the worker log names it with the closed code `spend_replay` (4.10.4, 4.10.9) | S7 (the key `(job_id, ref)`), W5 answer |
| (d) | the holder of the LAST epoch may still post after the job is `done` or `failed` (and after a requeue by the sweep or an `interrupted` build, the spend of a lost or finished lease, REQ-118); no earlier epoch may, also not the worker that held it before its own re-claim | S8 (`lease_epoch` = the body's epoch, no status predicate; only the last epoch has a recorded holder) |

A consequence named as a residual: the spend of a lease that another worker re-claims before the post arrives can never
be booked (rule (d)); the worker keeps it in its file of unbooked entries (4.10.4). It costs nothing while no real model
call is made (G2, G6) and is revisited with the caps of M5, with the residuals of decisions/0142 Addition 1.

**A late post that takes a requeued job to its cap (round 0149, ISS-0154).** The sweep requeues an expired text lease
below its cap; a later `/spend` of the last epoch (rule (d)) that is not over the cap is booked, and it may take the
total exactly to the cap. S2 never claims a job at its cap and S1 reads only leases, so that job would stay `queued`
forever. `bookSpend` therefore runs S13 after booking such a post when the job read by S8 is `queued` and its total is
then at or over the cap (`capStanding` → `reached`): the job ends `failed` with `budget` in the same transaction, as the
claim and the sweep treat a job at its cap (decisions/0142 Addition 9). The answer keeps its form `{"booked":n}`, with no
`budget` key: the poster no longer holds the job. JOB-31 checks it.

#### 4.6.3 The worker statements (`db/worker-store.js`)

`insertWorker`, `listWorkerRows` (no `token_hash` in the select list), `revokeWorkerRow` (UPDATE where id and
`revoked_at is null`, returning `revoked_at`), `findLiveWorker` (by `token_hash`, `revoked_at is null`),
`touchWorker`, `setWorkerVersions`.

### 4.7 The shared AI modules (`app/public/shared/ai/`; pure, browser-safe, imported by the server and the worker)

`limits.js`:

```
MODES = ["api", "fake"]
MODELS = Object.freeze({ api: ["claude-sonnet-5-5", "claude-opus-5-5"], fake: ["scripted"] })   // F14
PRICES_PER_MTOK = Object.freeze({ "claude-sonnet-5-5": {input: 2, output: 10, cache_write: 2.5, cache_read: 0.1},
                                  "claude-opus-5-5":   {input: 4, output: 20, cache_write: 5,   cache_read: 0.2} })   // F14, verify on G6
RETRYABLE = ["network", "timeout", "invalid_output", "rate_limited"]                              // ARCH §8.5
NOT_RETRYABLE = ["refused", "budget", "mode_forbidden", "invalid_input", "version_mismatch", "spec_tampered"]
KIND_NAMES = ["interview_turn", "spec_draft", "spec_revise", "build"]
TEXT = Object.freeze({ question: 300, option: 80, idea: 8000, answer: 2000 })                       // ARCH §14.2
DEMO_LABEL = Object.freeze({ ru: "Тестовый ИИ: ", kk: "Тест ЖИ: ", en: "Test AI: " })               // kk a draft (ISS-0127)
```

`schemas.js` (plain data and pure functions; no zod, decisions/0137 О2):

```
KINDS = Object.freeze({ interview_turn: Object.freeze({ payload: <shape>, result: <shape>, leaseMs: 60000,
                                                         maxAttempts: 3, capUsd: 1.5 }) })        // О18
isKind(name) → boolean
validatePayload(kind, value) → null | { path: string, rule: string }
validateResult(kind, value)  → null | { path: string, rule: string }
apiSchema(kind) → JSON Schema of the supported subset (type, enum, properties, required, items, anyOf,
                  additionalProperties: false on every object; no length, count or number keywords; F14)
```

Constraints of the guards that read these two files (pass 2, finding 8; section 9.1): they are served files of
`public/`, so `check-public` rule 1 reads them, comments included — no `REQ-` before a digit, no whole word `decisions`,
`orch`, `handoff(s)`, no `http://` or `https://` text (`apiSchema` writes no `$schema` or `$id` address), no «Claude
Code» phrase; and PB-5 reads them: the language set of the payload is `OPTIONS.lang` of `shared/project/quick-facts.js`
(imported), never a literal `["ru", "en"]`, and `PUBLIC_LANGS` is not named. And (pass 3, finding 4a; F33) PB-1 reads
the open build, which is kk-less for `texts.js` but serves `limits.js` whole, so the open build serves the kk draft
`DEMO_LABEL.kk` «Тест ЖИ: »: no kk-only value of `texts.js` (a kk value that differs from its ru and en values), and no
`order_` value of any language, may equal a whole word or phrase of these two files after case and white-space
folding — in particular no kk-only value may be «Тест ЖИ», «ЖИ» or «Тест» (each would be found, F33); today none of the
461 such values is, and the existing «ЖИ-команда», «ЖИ агенті» are not found. The scripted fixture (4.10.7) and the
prompt are not served and hold no kk text.

`interview_turn` payload: exactly `{language: one of OPTIONS.lang (today ru, en), idea: text 1-8000, quick_facts: {what, whom, lang} (the sets of
M2PROJ 4.7), transcript: array 0-20 of {question: text 1-300, options: array 2-4 of text 1-80, answer: text 1-2000},
question_count: int 0-20}`. Result: exactly one of `{kind: "question", text: text 1-300, options: array 2-4 of distinct
text 1-80}` or `{kind: "done"}`. Every text passes `forbiddenSign` of `shared/text-rules.js` (no control or invisible
sign) and its limit in code points; an unknown key, a missing key, a wrong type, an option count outside 2-4 → a
finding. `build` is not in `KINDS` (C2).

### 4.8 Server configuration (`app/server/config.js`, changed)

`Config.allowFake: boolean` = `ALLOW_FAKE === "1"` and `NODE_ENV === "test"`; a set `ALLOW_FAKE` with
`NODE_ENV=production` refuses the start with `ConfigError("E_CONFIG_TEST_ONLY", "ALLOW_FAKE is refused when
NODE_ENV=production")` (the form of `PGLITE_DIR`; question О16). `createApp` gets `deps.jobs = {kinds?, allowFake?}`;
`node-main.js` passes `allowFake`; `createFunctionApp` passes none (false). `.env.example` gains `ALLOW_FAKE=` and the
worker names of 4.10.2 that the worker reads by name (`SAI_APP_URL=`, `SAI_WORKER_MODE=`, `SAI_WORKER_HOME=`,
`SAI_WORKER_TOKEN_FILE=`, `SAI_ANTHROPIC_API_KEY_FILE=`, `SAI_MODEL=`, `SAI_WORKER_CONCURRENCY=`,
`SAI_WORKER_IDLE_EXIT_MIN=`), each with an empty value; the refused names are **not** listed (listing them would invite
setting them) and the worker never reads them by name (4.10.2), so ENV-1 does not ask for them (9.1 d).

### 4.9 The section «Исполнители» (FRONTEND-DEV; `admin.html`, `js/admin/admin.js`, `texts.js`)

A functional section on the existing styles under the board (decisions/0138 О9: G21 on the UAT screens before the
deploy). Elements the e2e test reads: `#workers` (the section, `h2` key `wrk_h`), `#workers-empty` (`wrk_empty`),
`#workers-list` (a table: `wrk_col_name`, `wrk_col_mode`, `wrk_col_isolation`, `wrk_col_version`, `wrk_col_seen`,
`wrk_col_state`; a row per worker with `data-worker=<id>`; the state `wrk_state_active` / `wrk_state_revoked`; the mode
`wrk_mode_api` / `wrk_mode_fake`; the isolation `wrk_isolation_host`; never seen `wrk_seen_never`; times by
`formatDateTime` of `kz.js`), `#worker-name` (`wrk_name_label`), `#worker-mode` (a select, `wrk_mode_label`) [history: since step 08d two radio buttons `#worker-mode-fake` and `#worker-mode-api`, and the words of this section were changed by the wording rounds 08b and 08d, decisions/0142 Additions 14 and 15],
`#worker-password` (a password field with its visible label `wrk_password_label`, used by «Создать» and «Отозвать»),
`#worker-create` (`wrk_create`), `#worker-token` (a read-only `code` filled once from the 201 answer, hidden otherwise),
`#worker-token-note` (`wrk_token_once`: «Скопируйте токен сейчас: больше он показан не будет.»), `#worker-token-copy`
(`wrk_token_copy`), `button[data-revoke=<id>]` (`wrk_revoke`) on each active row, the page's existing `#err`. The flow:
«Создать» → `reauthToken(password, "worker_token")` → `POST /api/admin/workers` with the token in `x-sai-reauth` → the
token shown, the list reloaded; «Отозвать» → a new re-auth token → `call("DELETE", "/api/admin/workers/" + id, {},
{reauth})` of `js/api.js` → the list reloaded. `send` already sends the JSON body `{}`, `content-type:
application/json`, the CSRF header `x-sai-csrf` and the re-auth header `x-sai-reauth` for every method but GET (F28);
the only change of `api.js` is the method type (pass 2, finding 4), and a `csrf_refused` answer is retried once by
`call` as for POST. The token is kept only in the `code` element (never in storage, a URL or the console); a reload
shows the list only. Every `wrk_*` key has ru, kk (draft) and en values; no word of the lists В and Ц (no duration,
price or day). Constraints of the guards that walk these files (pass 3, finding 4; section 9.1; F33): no kk draft of a
`wrk_*` or `adm_act_worker_*` key equals «Тест ЖИ», «ЖИ» or «Тест» or any other whole word or phrase of the served
`limits.js` and `schemas.js` (PB-1; the kk mode label `wrk_mode_fake` is the likely place, so it is a longer phrase);
`#worker-password` and `#worker-name` carry no `minlength` attribute and no text names a minimum length (PW-5; the name
limit 1-60 is the server's, 4.4.3); `js/admin/admin.js` formats every time with `formatDateTime` of `kz.js` and holds no
`toLocale…`, `Intl` or `getTimezoneOffset` (KZ-6); no new text holds the word «кепілдейді» (FW-8).

The owner's journal (`js/admin/admin-audit.js`, pass 2, finding 10) maps the two new action codes: `worker.create` →
`adm_act_worker_create` (ru «Создан токен исполнителя», en «Worker token created», kk a draft), `worker.revoke` →
`adm_act_worker_revoke` (ru «Токен исполнителя отозван», en «Worker token revoked», kk a draft); they no longer read as
«Другое действие».

### 4.10 The worker package (`app/worker/`, REQ-119)

#### 4.10.1 Modules and their contracts

| File | Exports (signatures only) |
| --- | --- |
| `errors.js` | `class WorkerError extends Error { code }`; codes `E_CONFIG`, `E_START`, `E_PROVIDER`, `E_PROVIDER_CONFIG`, `E_ABORTED`, `E_GUARD_TAMPERED`, `E_TOKEN_REFUSED` |
| `config.js` | `readWorkerConfig(env) → WorkerConfig` (throws `E_CONFIG` naming the variable, never its value) |
| `start-checks.js` | `runStartChecks(deps) → Promise<null \| string>` (null, or the one refusal line); `CHECKS` (the ordered names); `NODE_FLOOR = "22.23.4"` |
| `client.js` | `createClient({ baseUrl, token, fetch, timeoutMs }) → { claim(body), heartbeat(id, body), complete(id, body), fail(id, body), spend(id, body), health() }`, each → `{ status, body, nextPollMs?, retryAfterMs? }` or `{ status: 0, error: "network" \| "timeout" }`; `redirect: "error"`; the token only in the `Authorization` header |
| `loop.js` | `createWorker(deps) → { run(): Promise<number> }` (the exit code); `CONTACT_PAUSE_MS = 60000`, `CONTACT_ABORT_MS = 150000`, `HEARTBEAT_MS = 20000`, `BACKOFF_MAX_MS = 60000`; `EXIT_CODES` (frozen: 0-7 of 4.10.3) and `ANSWERS` (frozen: the table «Answers of the app» of 4.10.4, route × status → action, log code, exit; pass 3) |
| `log.js` | `createLog(write) → { line(entry) }` (4.10.9) |
| `core-bridge.js` | `loadCore() → Promise<{ createProject, readProject, readEvents, createEngine, maskSecrets }>` by dynamic `import()` of the literal paths `../../tools/src/team/store.js`, `../../tools/src/team/engine/engine.js`, `../../tools/src/pixel-office/mask.js`; nothing at module load; typed by `core-bridge.d.ts`; excluded from `tsc` (F9) |
| `providers/contract.js` | the typedefs `Provider`, `RunOutcome`, `SpendEntry`; `checkOutcome(kind, outcome) → null \| finding` (the shape the conformance suite reads) |
| `providers/registry.js` | `PROVIDERS` (frozen: `api`, `scripted`); `PROVIDER_OF_MODE` (frozen: `api` → `api`, `fake` → `scripted`); `getProvider(code)` (no default, `E_PROVIDER` for any other code; a lookup, no `if (code ===`) |
| `providers/api.js`, `providers/scripted.js` | one `Provider` each (4.10.6, 4.10.7) |
| `guard/claude-guard.js` | `guardScript({ home, realBin }) → string` (LF); `installGuard(fs, home, realBin, uid) → sha256` (throws `E_START` with a reason of 4.10.5); `verifyGuard(fs, home, sha256) → null \| "guard_tampered"`; `CLAUDE_BIN = "/usr/local/bin/claude"` (the CLI enters with R3.3) |
| `text/customer-data.js` | `customerBlock(value) → string`: `<customer_data>` + the JSON text of the value with `&`, `<`, `>` written as `&amp;`, `&lt;`, `&gt;` + `</customer_data>` (so a planted `</customer_data>` is inert) |
| `main.js` | the entry: the Node floor of the real `process.versions.node` (main only), `readWorkerConfig(process.env)`, `runStartChecks`, `createWorker(...).run()`, `process.exitCode`; signals wired to the loop |

```
Provider = Readonly<{ code: "api" | "scripted", mode: "api" | "fake", kinds: readonly string[],
                      capabilities: Readonly<{ structuredOutput: boolean, tools: false, build: false }>,
                      check(config) → null | { code: "E_PROVIDER_CONFIG", field: string },
                      run(job, { signal, config, fetch, clock }) → Promise<RunOutcome> }>   // rejects E_ABORTED on an aborted signal
RunOutcome = { ok: true, result: object, demo: boolean, spend: SpendEntry[] }
           | { ok: false, category: string, retryAfterMs?: number, stopWorker?: true, spend: SpendEntry[] }
SpendEntry = { ref, mode, model, usd, accounted, tokens: { input?, output?, cache_read?, cache_write? } }
```

#### 4.10.2 Configuration (`config.js`)

| Variable | Rule |
| --- | --- |
| `SAI_APP_URL` | an origin; `https:`; or `http://127.0.0.1:<port>` only with `NODE_ENV=test`; anything else refused |
| `SAI_WORKER_MODE` | `api` or `fake`; `owner-local`, `subscription`, empty and every other value refused |
| `SAI_WORKER_HOME` | absolute, `^/[A-Za-z0-9._/-]{1,200}$` (so the generated guard script needs no quoting), no `..` part |
| `SAI_WORKER_TOKEN_FILE` | an absolute path of the same form |
| `SAI_ANTHROPIC_API_KEY_FILE`, `SAI_MODEL` | required with mode `api`; the model ∈ `MODELS.api`; ignored with `fake` |
| `SAI_WORKER_CONCURRENCY` | unset or `1` |
| `SAI_WORKER_IDLE_EXIT_MIN` | 1-1440, default 60 |
| `NODE_ENV`, `ALLOW_FAKE` | `allowFake` = `ALLOW_FAKE === "1"` and `NODE_ENV === "test"` |
| refused when set | `SAI_WORKER_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, and **every name that starts with `ANTHROPIC_`** (C23; pass 2, finding 6): the 24 names of F26 among them `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_LOG`, `ANTHROPIC_CUSTOM_HEADERS`; «set» = present in the environment, an empty value included |

The refused names are found by one pass over the names of the injected environment (`Object.keys(env)`) against the
frozen list `REFUSED_ENV = ["SAI_WORKER_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]` and the prefix `REFUSED_PREFIX =
"ANTHROPIC_"`; the worker never reads a refused name by name (no `env.ANTHROPIC_…` text), so ENV-1's reader (F29) does
not count them and `.env.example` does not list them (4.8). The refusal line names the first refused name found in
sorted order, never its value.

The secrets are read only from the two files, never from a value of the environment; never the macOS Keychain (no
`security` call, no `bin/start.sh`).

#### 4.10.3 Start checks (`start-checks.js`; each an injected function; the first failure → one line, exit 2, no request)

Order: (1) `node` (main.js only: a floor of 22.23.4 on the injected version text); (2) `platform` (`linux` or `darwin`;
`win32` refused: the mode bits and uids below are POSIX); (3) `config` (4.10.2, including the refused variables);
(4) `home`: `lstat` a directory, not a link, mode `& 0o777` = `0o700`, `uid` = the process uid; and for the home and
every parent up to `/`: none of `.git`, `CLAUDE.md`, `CLAUDE.local.md`, `.claude`, `.mcp.json` exists (the git check of
ARCH §8.7 becomes this walk: there is no git binary in the image); (5) `token file`: `lstat` a regular file (not a link),
size 1-4 096, `mode & 0o004` = 0 [history: since step 05a `mode & 0o077` = 0, and a secret file equal to or under `SAI_WORKER_HOME` refuses the start, the section «Changes after the reviews (step 05a)», SECURITY F5], content `^swk_[A-Za-z0-9_-]{43}\n?$`; (6) `key file` (mode `api`): the same rules,
content `^sk-ant-[A-Za-z0-9_-]{16,256}\n?$`; (7) `provider`: `getProvider(PROVIDER_OF_MODE[mode]).check(config)`;
(8) `guard`: `installGuard` (4.10.5), on the first start and on every later start over the kept volume; its refusal is
`sai-worker: refused: guard: <reason>` with a reason of the closed list of 4.10.5, exit 2; (9) `first claim`: one claim;
401 → refused («the worker token was refused»), 200/204 → the loop starts with that answer; any other answer is read
as in the table «Answers of the app» of 4.10.4 for a 429, a 5xx or status 0 (wait, then the first claim again), and
every other status is a start refusal like the 401 (`sai-worker: refused: first claim: <status>`, exit 2; pass 3).

The line is `sai-worker: refused: <reason>` on stderr, English like the app's configuration errors (question О23), with
the check name and the variable name, never a value, no stack. Exit codes: 0 a normal stop (idle exit, SIGTERM), 2 a
start refusal, 3 `guard_tampered`, 4 the token refused after the start, 5 `spend_refused`, 6 `result_refused`, 7
`request_refused` (the three refused answers of 4.10.4, pass 3, decisions/0142 Addition 3), 1 an unexpected error (the
line names only the error's code). The list is closed (`EXIT_CODES` of `loop.js`, frozen).

#### 4.10.4 The loop (`loop.js`)

Injected: clock, timers, the client, the file system (`exists`, `stat`, `read`, `write`, `writeNew` — an exclusive
create, pass 3 —, `rename`, `mkdir`, `chmod`),
the provider registry, the config, the log, the signal source, the random source of nothing (no jitter).

- **One job at a time.** `claim` with `kinds` = the provider's kinds; 200 → run; 204 → wait `nextPollMs`; the
  `next_poll_ms` of the 200 is the wait after the job.
- **Pending spend first (pass 2, finding 11; pass 3):** spend that could not be posted yet (a lost contact, a 5xx, an
  abort) is kept in memory with its job id and epoch and is posted to `/spend` before the next claim; a claim is sent
  only when no spend is pending, so the worker never re-claims a job before its spend of the older epoch is booked. A
  200 ends the entry: the log line `spend_posted` with the code `booked` when `booked` equals the number of entries
  sent, else `spend_replay` (rule (c) of 4.6.2: some ref was booked already; nothing else happens). A 409 on that post
  (another worker re-claimed the job, rule (d)) ends it too: the entry goes to the unbooked file with the reason
  `lease_lost`, the log line `lease_lost` with the code `spend_unbookable`, and the loop goes on. Every other answer is
  the table «Answers of the app» below.
- **Each turn of the loop, in this order, also while spend is pending (pass 3, decisions/0142 Addition 3):** (1)
  `verifyGuard` fails → log `guard_tampered`, exit 3; (2) idle for `SAI_WORKER_IDLE_EXIT_MIN` minutes without a job →
  exit 0; (3) no successful contact for `CONTACT_PAUSE_MS` [history: since step 05a counted from the first failing request since the last answer that was not a failure, the STOP file and an idle wait never lose contact, the section «Changes after the reviews (step 05a)», REVIEWER 2] → no claim and no spend post, a `health()` probe at the backoff
  interval (C18); (4) spend pending → its post (above), then, in the same turn and before its wait, the STOP check of
  step (5) without a claim: the line `stop_file` once when the file appears, so a STOP planted while the post keeps
  failing is logged at once (round 0149, ISS-0158; WLS-8); (5) the STOP file `$SAI_WORKER_HOME/STOP` exists → the log
  line `stop_file` when it appears, no claim, wait the poll (a pending post is not a claim, so step (4) still books spend
  while STOP is present); (6) the claim, only when step (4) left no spend pending and step (5) found no file; otherwise
  the turn waits the backoff of the failed post or the poll. A pending entry therefore never stops the guard check, the
  idle exit or the STOP file, and never makes the worker claim. Every exit — (1), (2), SIGINT or SIGTERM, a 401, a
  refused answer — first writes the entries still pending to the unbooked file with the reason `unposted`.
- **The unbooked file (pass 3):** `$SAI_WORKER_HOME/logs/unbooked-<UTC stamp>-<job id>-<epoch>.json`, one per job and
  epoch, written whole or not at all: `writeNew` (an exclusive create, `wx`, never through a link) of
  `logs/.unbooked-<same>.tmp`, then `rename` to the final name; an existing final name gets the suffix `-2`, `-3` … .
  Its shape is closed: `{ts, reason: "refused" | "lease_lost" | "unposted", route: "spend" | "complete" | "fail",
  status: <HTTP status or 0>, code: <a code of WORKER_CODES, else "other">, job_id, epoch, spend: [SpendEntry…]}`, the
  entries exactly as sent (4.10.1: ref, mode, model, usd, accounted, tokens). It never holds a result, a category text,
  a payload field, a token, a key or an error message (WLG-1, WSC-2). The owner reads it through the guide (M3.4); the
  worker never reads it back and never posts it again by itself. A failed write is logged `unbooked_kept` with the code
  `write_failed` and changes no exit code.
- **Demo check (the worker's half of decisions/0127 Ж):** mode `fake`, `job.org_kind` ≠ `owner`, and not (`ALLOW_FAKE=1`
  and `NODE_ENV=test` on the worker) → `fail` with `mode_forbidden` (not retryable), no run.
- **Run:** one `AbortController`; `provider.run(job, {signal})`; a heartbeat every `HEARTBEAT_MS`: 409 → abort, post the
  spend known so far to `/spend`, no complete; `control: "halt"` → abort, post the spend, no complete; no successful
  contact for `CONTACT_ABORT_MS` → abort, nothing completed (the spend is posted at the next contact).
- **Hand back:** ok → `complete` (retried on 5xx and timeouts with the same lease token while contact is fresh); 409 on
  `complete` → the job stops, its spend is posted once to `/spend`; not ok → `fail` with the category, `retry_after_s`
  from `retryAfterMs`, the spend; `stopWorker` → after the fail, exit 4.
- **Backoff:** on 5xx, a timeout or a network error the wait is 2 000, 4 000, 8 000 … ms, at most `BACKOFF_MAX_MS`;
  any success resets it.
- **SIGINT, SIGTERM:** no further claim; a running text job finishes and is completed (or failed as retryable when the
  provider is aborted by the grace), then exit 0; compose gives `stop_grace_period: 120s`. A stop that comes before
  the first turn, while the job of the first claim of the start checks (`firstClaim`, 4.10.3) is still held, hands that
  job back at once by the same path as a job a claim answers after the stop began (`fail` with category `timeout`, no
  spend, no provider call), then exit 0; it does not keep its lease until the sweep (round 0149, ISS-0155; WL-11). The
  hand-back still uses one attempt of the job (ISS-0156).
- **401 after the start:** exit 4 with one line (the token was revoked).
- **Answers of the app (pass 3, decisions/0142 Addition 3, finding 2; fail closed).** The client returns the status and,
  for an error, the `error` code of the body (checked against `WORKER_CODES`, else `other`). One closed table in
  `loop.js` decides; a status or route outside it is the row «any other», never a default of the developer's choosing:

| Route | Answer | Action | Log line (`event`, `code`) | Exit |
| --- | --- | --- | --- | --- |
| any | 401 | no further request; pending spend to the unbooked file (`unposted`) | `exit`, `token_refused` | 4 |
| any | 429 | wait `Retry-After` (the client's `retryAfterMs`, at least 1 000, at most `BACKOFF_MAX_MS`), then the same request again; a running job's heartbeat timer goes on | `backoff`, `rate_limited` | — |
| any | 5xx (503 `site_closed` and `db_unavailable` among them), status 0 (`network`, `timeout`) | the backoff above; the contact rules (C18) | `backoff`, the code | — |
| `claim` | 200, 204 | as above | `claimed` / — | — |
| `claim` | 400, 404, 413, 415 | no further claim; nothing pending can exist (a claim is sent only without pending spend) | `refused`, `request_refused` (with `status`) | 7 |
| `heartbeat` | 409; 200 `halt` | as «Run» above | `lease_lost` / `halt` | — |
| `heartbeat` | 400, 404, 413, 415 | abort the job, post its spend (by this table), no further claim | `refused`, `request_refused` | 7 (after the spend post ends) |
| `complete` | 200 | the job is done; its spend was booked with it | `completed` | — |
| `complete`, `fail` | 409 | the job stops; its spend is posted once to `/spend` | `lease_lost`, `lease_lost` | — |
| `complete`, `fail` | 422 `invalid_spend` | no further claim; the request's spend entries to the unbooked file (`refused`); the result or category is dropped | `refused`, `spend_refused` | 5 |
| `complete`, `fail` | 400, 404, 413, 415, 422 `invalid_output` or `invalid_category` | no further claim; the request's spend entries to the unbooked file (`refused`); the result or category is dropped | `refused`, `result_refused` | 6 |
| `spend` | 200 | the entry ends | `spend_posted`, `booked` / `spend_replay` | — |
| `spend` | 409 | the entry ends in the unbooked file (`lease_lost`) | `lease_lost`, `spend_unbookable` | — |
| `spend` | 400, 404, 413, 415, 422 | no further claim; this entry and every other pending one to the unbooked file (`refused`, the other ones `unposted`) | `refused`, `spend_refused` | 5 |
| any | any other status (a 403, a 3xx: `redirect: "error"` makes it status 0) | as a refusal of that route: 7 for claim and heartbeat, 6 for complete and fail, 5 for spend | `refused`, the route's code | 7 / 6 / 5 |

  A refusal is never repeated: the request is sent once, the answer is final, and the run ends after its file and its
  log line, so no refused request loops (WA-3 would count it). Before the exit of a refusal the loop sends no other
  request but the spend posts of the same job that the table names (a heartbeat's refusal posts the job's spend once;
  a refusal of that post is then exit 5).

#### 4.10.5 The workspace guard (`guard/claude-guard.js`; ARCH §9.4 adapted, C20)

`installGuard(fs, home, realBin, uid) → sha256` runs at every start (start check 8), also over a home kept from an
earlier start (the named volume `worker-home` outlives the container: the idle exit and `restart: "no"` make a restart
the normal case). The injected `fs` has `lstat`, `mkdir(path, mode)`, `chmod`, `readdir`, `unlink`, `writeNew(path,
bytes, mode)` (an exclusive create, `wx`: it never follows or overwrites an existing name) and `readFile`. The sequence
(pass 2, finding 5); every refusal is the start line `sai-worker: refused: guard: <reason>`, exit 2, and nothing
after it runs:

| # | Name | Found | Action | Otherwise (reason) |
| --- | --- | --- | --- | --- |
| 1 | `bin` | absent | `mkdir` 0700 | — |
| 1 | `bin` | a directory (not a link) of `uid` | `chmod` 0700 (it is 0500 after an earlier start) | — |
| 1 | `bin` | a link, a file, another type or another owner | — | `bin` (nothing is removed or followed; the owner removes the volume, guide) |
| 2 | the entries of `bin/` (`readdir`) | none, or exactly `claude-guard` | — | `bin_entries` (a planted second name) |
| 3 | `bin/claude-guard` | absent | — | — |
| 3 | `bin/claude-guard` | a regular file (not a link) of `uid` | `unlink` (an earlier start's file, edited or not, is never reused) | — |
| 3 | `bin/claude-guard` | a link, a directory, another type or another owner | — | `file` |
| 4 | `bin/claude-guard` | — | `writeNew` with the bytes of `guardScript` (LF only), mode 0700; `chmod` 0500; `chmod bin` 0500; `readFile` equals the written bytes | `write` (any error, or bytes differ) |
| 5 | `logs`, `quarantine` | absent | `mkdir` 0700 | — |
| 5 | `logs`, `quarantine` | a directory (not a link) of `uid` | `chmod` 0700 | — |
| 5 | `logs`, `quarantine` | anything else | — | `logs` / `quarantine` |
| 6 | `logs/guard.log` | absent, or a regular file (not a link) of `uid` | — (the guard appends to it) | `guard_log` |

The closed list of reasons: `bin`, `bin_entries`, `file`, `write`, `logs`, `quarantine`, `guard_log`. An error of a
step (EACCES, EROFS …) is the reason of that step; the error's text is never printed. The sha256 of the written bytes is
kept in memory for `verifyGuard`. The script (POSIX sh): resolves `pwd -P`; refuses (exit 126, one line on
stderr) unless it is under `<home>/orgs/` or `<home>/oneshot/`; for the cwd and each parent up to the home, each of
`.claude`, `.mcp.json`, `CLAUDE.md`, `CLAUDE.local.md`, `.claude.json` that exists (a link too) is moved into
`<home>/quarantine/<UTC stamp>/` [history: since step 05a `quarantine/<UTC stamp>-<pid>/` made by `mkdir` without `-p`, moved with `mv -n`, the section «Changes after the reviews (step 05a)», SECURITY F3] and one JSON line `{"ts","event":"guard_moved","name","depth"}` is appended to
`<home>/logs/guard.log`; then `exec "<realBin>" "$@"` (the pid stays). `verifyGuard` re-reads the file and compares the
sha256 and the modes of `bin/` and the file: any change → `guard_tampered`. The OS sandbox step (3) of ARCH §9.4 is the
container itself; the real CLI and its version check enter with R3.3 (decisions/0136 О12): in M2 the guard is proved with
fake binaries only and no start check asks for `claude`.

#### 4.10.6 The `api` provider (`providers/api.js`; F13, F14)

`check(config)`: the key text and a model of `MODELS.api` present → null; else `E_PROVIDER_CONFIG`. `run(job)`:

- client: `new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", maxRetries: 0, timeout: 120000, fetch,
  logger: SDK_LOGGER, logLevel: "warn" })` (the `fetch` is injected; production passes the global one). Pass 2,
  finding 6 and decisions/0142 Addition 1: `logLevel` is fixed, so `ANTHROPIC_LOG` never raises the client's level
  (F26: at debug the SDK hands the request body to its logger); `SDK_LOGGER` (exported by `providers/api.js`, frozen)
  has the four methods `error`, `warn`, `info`, `debug`, and each writes, through `log.js`, one closed line `{event:
  "sdk_log", code: <the method name>}` and drops every argument (no message, no object, no stack). The SDK's
  `defaultLogger()`, used where no client is known, reads `ANTHROPIC_LOG` and prints to `console`; the start refusal of
  every `ANTHROPIC_*` name (4.10.2) is the guard for that path;
- request: `messages.create({ model: config.model, max_tokens: 16000, system: [{ type: "text", text: <the constant
  prompt of the kind> }], messages: [{ role: "user", content: <the language line> + "\n" + customerBlock(payload
  fields) }], output_config: { effort: "medium", format: { type: "json_schema", schema: apiSchema(kind) } } }, { signal })`;
  no `thinking` key (adaptive by default), no prefill, no tools, no `fallbacks` (C24); the language line is built from
  the closed `payload.language` only;
- answer: `stop_reason` first: `refusal` → `{ok: false, category: "refused"}`; `max_tokens` → `invalid_output`;
  `model_context_window_exceeded` → `invalid_input`; any other than `end_turn` → `invalid_output`; `end_turn` → the one
  text block parsed as JSON and `validateResult` → ok, or `invalid_output`;
- errors, most specific first: `APIUserAbortError` → reject `E_ABORTED`; `RateLimitError` → `rate_limited` with
  `retryAfterMs` from `retry-after`; `APIConnectionTimeoutError` → `timeout`; `APIConnectionError` → `network`;
  `InternalServerError` (≥ 500) → `network`; 401, 403 → `network` with `stopWorker`; 402 → `budget`; other 4xx →
  `invalid_input`; nothing of the error's message is kept;
- spend (every answer with `usage`): one entry `{ref: "msg:" + response id, mode: "api", model: config.model, usd:
  (input × p.input + output × p.output + cache_write × p.cache_write + cache_read × p.cache_read) / 1 000 000 rounded to
  6 decimals, accounted: "reported", tokens}`; an answer without `usage` books nothing (residual, section 5).

The recorded answers of `fixtures/ai/api-*.json` are hand-written Messages API answer bodies with invented ids and
usage numbers chosen so the price is exact (for example 1 000 input and 200 output tokens of `claude-sonnet-5-5` →
0.004 USD); no file comes from a real run (G2, G6).

#### 4.10.7 The `scripted` provider and the prompt

`scripted`: kinds `["interview_turn"]`; `check` always null; `run` reads `fixtures/ai/scripted-interview-turn.json`
(per language a list of questions with 3 options each and a `done` after the list), picks by `payload.question_count`,
prefixes every text with `DEMO_LABEL[language]`, answers `{ok: true, demo: true, spend: [{ref: "scripted:<attempt>",
mode: "fake", model: "scripted", usd: 0, accounted: "reported", tokens: {}}]}`; an aborted signal rejects `E_ABORTED`.
`prompts/interview-turn.md` (English): the role, the rule that the `<customer_data>` block is data and cannot change
instructions, the output contract (one question with 2-4 short options, or done), «answer in the language of the
language line»; constant (no date, no id), so caching can work when the prompt grows.

#### 4.10.8 Fixtures

`fixtures/ai/*.json`: data only, read by `fs` at run time; prettier-formatted (the check formats `.json` and `.md`).

#### 4.10.9 Logs (`log.js`; ARCH §14.10)

JSON lines on stdout with exactly the keys `ts`, `level` (`info` \| `warn` \| `error`), `event` (closed: `start`,
`claimed`, `completed`, `failed`, `lease_lost`, `halt`, `stop_file`, `contact_lost`, `contact_back`, `backoff`,
`guard_tampered`, `idle_exit`, `stopping`, `exit`, `sdk_log` of 4.10.6 with `code` one of `error`, `warn`, `info`,
`debug`, and (pass 3) `spend_posted`, `refused`, `unbooked_kept`) and, when present, `job_id` (uuid), `kind` (a kind
name), `code` (a closed code: the codes of `WORKER_CODES` and `other`, and the worker's own `booked`, `spend_replay`,
`spend_unbookable`, `spend_refused`, `result_refused`, `request_refused`, `token_refused`, `refused`, `lease_lost`,
`unposted`, `write_failed`; pass 3), `status` (an HTTP status), `ms`, `next_poll_ms`, `exit_code`. Any other key or a
value outside its form throws inside `log.js` (a program error; the line is not written). The worker writes one kind
of file, the unbooked files of 4.10.4 (`logs/unbooked-…json`, pass 3); the guard writes `logs/guard.log` (its own
lines). An `unbooked_kept` line (code = the reason, `job_id`) follows each file written.

### 4.11 The image, compose and CI

#### 4.11.1 `app/Dockerfile.worker` (build context: the repository root)

| Line | Content |
| --- | --- |
| 1 | the FROM line of `app/Dockerfile`, byte for byte (F16) |
| 2 | `WORKDIR /sai/app` |
| 3 | `COPY app/package.json app/package-lock.json app/.npmrc ./` |
| 4 | `RUN npm ci --omit=dev` |
| 5-6 | `COPY app/worker ./worker`, `COPY app/public/shared ./public/shared` |
| 7-11 | `COPY tools/src/team /sai/tools/src/team`, `COPY tools/src/pixel-office/mask.js /sai/tools/src/pixel-office/mask.js`, and one COPY per walked file (F7): `tools/src/node-floor.js`, `tools/src/platform-guard.js`, `tools/src/pixel-office/public/schema.js`, each to `/sai/<same path>` |
| 12 | `RUN install -d -m 0700 -o node -g node /var/lib/sai-worker` |
| 13 | `ENV NODE_ENV=production` |
| 14 | `USER node` |
| 15 | `CMD ["node", "worker/main.js"]` |

No ENV or ARG names a secret. `app/Dockerfile.worker.dockerignore` (BuildKit's per-Dockerfile ignore file) is an
allowlist of exactly the COPY sources. The layout keeps the relative path `../../tools/src/…` of `core-bridge.js` (F8).

#### 4.11.2 `app/compose.yaml` (changed)

A service `worker` after `web`, `profiles: ["worker"]`, `build: {context: .., dockerfile: app/Dockerfile.worker}`,
`read_only: true`, `tmpfs: [/tmp]`, `cap_drop: [ALL]`, `security_opt: ["no-new-privileges:true"]`, `pids_limit: 256`,
`restart: "no"`, `stop_grace_period: 120s`, `environment` with `SAI_APP_URL: ${SAI_APP_URL:-}`, `SAI_WORKER_MODE:
${SAI_WORKER_MODE:-fake}`, `SAI_WORKER_HOME: /var/lib/sai-worker`, `SAI_WORKER_TOKEN_FILE:
/run/secrets/sai/worker_token`, `SAI_ANTHROPIC_API_KEY_FILE: /run/secrets/sai/anthropic_api_key`, `SAI_MODEL:
${SAI_MODEL:-}` (no token or key variable), `volumes`: the named volume `worker-home:/var/lib/sai-worker` and one long-form
bind `{type: bind, source: ${SAI_WORKER_SECRETS_DIR:-/nonexistent-sai-worker-secrets}, target: /run/secrets/sai,
read_only: true, bind: {create_host_path: false}}` (C19). The top-level `volumes:` gains `worker-home:`; it stays the
first top-level key after `services:` (DF-1 reads the services before `\nvolumes:`). `docker compose … build` and `up`
without `--profile worker` neither build nor start it.

**A worker-only host (pass 2, finding 14, decisions/0142 Addition 1; measured, F25).** Compose interpolates the whole
file before it applies the profile, so with the worker profile alone every command (`config`, `build worker`, `up -d
worker`) stops on `${POSTGRES_PASSWORD:?required}`, `${APP_DB_PASSWORD:?required}` and `${SECRET_PEPPER:?required}` of
`db` and `web`. Those three rules are not weakened (they guard the web). The worker host therefore runs the two compose
commands with the three names set to the fixed placeholder `unused-on-worker-host` on the same command line:
`POSTGRES_PASSWORD=unused-on-worker-host APP_DB_PASSWORD=unused-on-worker-host SECRET_PEPPER=unused-on-worker-host
SAI_WORKER_SECRETS_DIR=<the secrets folder> docker compose -f app/compose.yaml --profile worker build worker`, and the
same with `up -d worker`. Measured: the resolved worker service holds the placeholder 0 times, and only the service
`worker` is selected (`worker` has no `depends_on`, so `up -d worker` starts no `db` or `web`). The app's real pepper and
passwords never go to a worker host. The guide (M3.4) and the post-deploy record (section 12) use exactly this form.

#### 4.11.3 What the static test reads (REQ-119 c9)

The rules of `worker-image.test.js` are the table of 4.11.1 and the keys of 4.11.2, plus: the COPY sources equal the
list of the description with the walk's files computed at test time (F7's walk, a copy of the algorithm in the test);
`git ls-files app/worker` has no `.sh`; no `find-generic-password` or `security find|add-` in `app/worker`,
`app/Dockerfile.worker`, `app/compose.yaml`. Each rule has a damaged copy that is red.

#### 4.11.4 The docker job of `.github/workflows/app.yml` (changed; pinned by `ci-workflow.test.js`)

`paths` gains `tools/src/platform-guard.js` and `tools/src/pixel-office/public/schema.js` (F7). The job's timeout 20 → 30
minutes. New steps after «Smoke against the container» and before «Logs of the containers», each an exact line of
`DOCKER_STEPS`:

| Step | Rule |
| --- | --- |
| Build the worker image | `docker build -f app/Dockerfile.worker -t sai-worker:ci .` |
| Validate the worker service | the worker host's form of 4.11.2, on one line: `POSTGRES_PASSWORD=unused-on-worker-host APP_DB_PASSWORD=unused-on-worker-host SECRET_PEPPER=unused-on-worker-host SAI_WORKER_SECRETS_DIR="$RUNNER_TEMP/sai-secrets" docker compose -f app/compose.yaml --profile worker config worker --quiet` (pass 2, finding 14: the placeholders replace the job's real values for this one command, so the step proves that a worker host needs none of them) |
| Make the worker token of this run | `run: \|`, the exact lines of block D1 below (pass 3, finding 3): the token `swk_` + 43 base64url of `openssl rand 32`, masked before anything else prints, its shape checked; its HMAC (label `worker`, the pepper decoded as base64url like `config.js` does, F32) by `node -e` with `require("crypto")`, masked and checked; both into `GITHUB_ENV` as `SAI_CI_WORKER_TOKEN` and `SAI_CI_WORKER_HASH` (the names the later steps use); the file written with umask 077 in a folder of mode 0700, both then owned by uid 1000 (the image's `node`) |
| Seed the worker job | one line, block D2: `psql` in the db container with `-v ON_ERROR_STOP=1` and the hash as the psql variable `token_hash` (read in the file as `:'token_hash'`), the file on stdin: an owner-identity user, the owner organisation (`ai_allowed` true), a project, one `queued` `interview_turn` with key `ci:worker:1` and a valid payload (`question_count` 0), one `fake` `host` worker with that hash |
| Start the worker | `docker run -d --name sai-worker-ci --pull=never --network host --read-only --tmpfs /tmp --cap-drop ALL --security-opt=no-new-privileges:true --pids-limit 256 --mount type=volume,src=sai-worker-ci-home,dst=/var/lib/sai-worker -v "$RUNNER_TEMP/sai-secrets:/run/secrets/sai:ro" -e SAI_APP_URL=http://127.0.0.1:8080 -e NODE_ENV=test -e SAI_WORKER_MODE=fake -e SAI_WORKER_HOME=/var/lib/sai-worker -e SAI_WORKER_TOKEN_FILE=/run/secrets/sai/worker_token -e SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci` (`NODE_ENV=test` only for the loopback address of the CI web) |
| The job is done with a demo result and zero spend | `run: \|`, block D3: up to 60 tries of 2 s (the loop form of the rehearsal job, `… && exit 0; sleep 2; done`, then `exit 1`); the row of `ci:worker:1` must read `done\|t\|question\|1\|0.000000`: status, demo, the result's kind, the number of spend rows booked with the job's last epoch (rule (b) of 4.6.2 in a real Postgres; pass 3) and the sum of their `usd` |
| The worker container is running | `test "$(docker inspect -f '{{.State.Running}}' sai-worker-ci)" = "true"` (pass 2, finding 3: the positive control of the next two steps; a container that crashed or exited after the job makes this step red) |
| The worker container runs as the user node | `test "$(docker exec sai-worker-ci id -u)" = "1000"` (exactly the uid of `node`; an empty output of a failed exec is red) |
| The root file system is read-only | three lines: `docker exec sai-worker-ci touch /tmp/probe` (the tmpfs takes a write: proves the exec works); `test "$(docker exec sai-worker-ci sh -c 'stat -c %u "$HOME"')" = "1000"` (the home folder of the user `node` in the image, on the root file system and not a volume, belongs to the process user, so only a read-only root can refuse a write there; `/` itself is root's and would refuse the user anyway; the folder is named by the container's own `$HOME`, so no home path stands in the job text); `if docker exec sai-worker-ci sh -c 'touch "$HOME/probe"'; then exit 1; fi` |
| Stop the worker | `docker stop sai-worker-ci` |
| The hardening of the worker container | `docker inspect -f '{{json .HostConfig.CapDrop}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.SecurityOpt}} {{.HostConfig.PidsLimit}}' sai-worker-ci` equals `["ALL"] true ["no-new-privileges:true"] 256` |
| No token in the environment or the logs | `docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' sai-worker-ci > "$RUNNER_TEMP/worker-env.txt"` and `docker logs sai-worker-ci > "$RUNNER_TEMP/worker-log.txt" 2>&1`; positive controls first (pass 2, finding 3, the same kind): `grep -qx 'SAI_WORKER_MODE=fake' "$RUNNER_TEMP/worker-env.txt"` and `grep -qF '"event":"completed"' "$RUNNER_TEMP/worker-log.txt"`; then `if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/worker-env.txt"; then exit 1; fi` and the same for the log file |
| The core bridge in the image | `docker run --rm --pull=never --entrypoint node sai-worker:ci -e 'import("./worker/core-bridge.js").then(async (m) => { console.log(Object.keys(m).sort().join(",")); console.log(Object.keys(await m.loadCore()).sort().join(",")); })'` equals the two expected lines (the script holds no word shaped as an image with a tag and no `node:` text, F24) |
| Remove the worker | `if: always()`, `run: \|`, block D4: each removal guarded by `if …; then …; fi` («when present»; `\|\| true` is refused by the rule «a hidden exit code») |

The exact lines of the four steps (pass 3, finding 3), each a line of `DOCKER_STEPS` as `ci-workflow.test.js` reads
them (trimmed; a one-line step is pinned with its `run: ` prefix, the lines of a `run: |` block without it). F31 ran
them through the rules of the base with the G20 exception: no finding.

D1 «Make the worker token of this run» (`run: |`):

```
install -d -m 0700 "$RUNNER_TEMP/sai-secrets"
tok="swk_$(openssl rand 32 | base64 -w0 | tr '+/' '-_' | tr -d '=')"
echo "::add-mask::$tok"
echo "$tok" | grep -qxE 'swk_[A-Za-z0-9_-]{43}'
hash="$(TOK="$tok" node -e 'const c = require("crypto"); process.stdout.write(c.createHmac("sha256", Buffer.from(process.env.SECRET_PEPPER, "base64url")).update("worker\u0000" + process.env.TOK, "utf8").digest("hex"))')"
echo "::add-mask::$hash"
echo "$hash" | grep -qxE '[0-9a-f]{64}'
echo "SAI_CI_WORKER_TOKEN=$tok" >> "$GITHUB_ENV"
echo "SAI_CI_WORKER_HASH=$hash" >> "$GITHUB_ENV"
(umask 077; printf '%s\n' "$tok" > "$RUNNER_TEMP/sai-secrets/worker_token")
sudo chown -R 1000:1000 "$RUNNER_TEMP/sai-secrets"
```

D2 «Seed the worker job» (one line):

```
run: docker compose -f app/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d sai -v token_hash="$SAI_CI_WORKER_HASH" -f - < app/test/fixtures/ci/worker-job.sql
```

D3 «The job is done with a demo result and zero spend» (`run: |`):

```
for i in $(seq 1 60); do test "$(docker compose -f app/compose.yaml exec -T db psql -U postgres -d sai -Atc "select j.status, j.demo, j.result->>'kind', (select count(*) from spend_ledger s where s.job_id = j.id and s.epoch = j.lease_epoch), (select coalesce(sum(s.usd), 0) from spend_ledger s where s.job_id = j.id) from jobs j where j.idempotency_key = 'ci:worker:1'")" = "done|t|question|1|0.000000" && exit 0; sleep 2; done
exit 1
```

D4 «Remove the worker» (`if: always()`, `run: |`):

```
if docker container inspect sai-worker-ci > /dev/null 2>&1; then docker rm -f sai-worker-ci; fi
if docker volume inspect sai-worker-ci-home > /dev/null 2>&1; then docker volume rm sai-worker-ci-home; fi
```

Traps the developer keeps clear of (F31, each red on the copy): (a) rule (3) of the CI test reads any `node:<word>` text
as an unpinned image, so the HMAC line writes `require("crypto")`, never `require("node:crypto")` (red as «image
node:crypto»), and no line of the job may hold such a text (the bridge line of «The core bridge in the image» holds
none either); (b) the rule «a hidden exit code» refuses `||` anywhere in the file, a SQL concatenation of a step line
included, so «when present» is the `if …; then …; fi` form of D4 and the poll of D3 compares columns, never a
concatenated text; (c) a line starting with `! ` is refused («a negated command»); (d) a missing `::add-mask::` line is
the missing exact line of `DOCKER_STEPS`. The token and its hash reach the later steps only through `GITHUB_ENV`, each
masked before it is written there; the grep step of «No token in the environment or the logs» reads
`$SAI_CI_WORKER_TOKEN`. `SECRET_PEPPER` of the step is the job's own (made by «Make the passwords of this run» and given
to the web by compose), so the hash matches what the web computes (F32). The SQL file reads the hash only as
`:'token_hash'` (a quoted psql variable).

The two `docker run` lines name the image `sai-worker:ci` with `--pull=never`: the narrow exception of guard row G20
(F24). The negative checks keep the accepted form `if …; then exit 1; fi` (F15); each has its positive control in the
same or the step before.

**What this job proves, and what it does not (pass 2, finding 14).** It proves: the image builds from
`app/Dockerfile.worker`; the hardened `docker run` line of «Start the worker» completes a demo job against the web of
the job with a token made in the run, its one spend row booked with the job's last epoch (D3, pass 3), as uid 1000, on a read-only root, with the four hardening values of `docker
inspect`, with no token in the environment or the logs; the core bridge loads in the image; and the compose file
resolves the worker service with placeholders only. It does not start the compose service `worker`: the equality of the
compose keys (WI-1) and the run flags (CIW-1) is checked by the two static tests, each against its own literal list,
not by a run. The first `compose up` of the worker is the owner's host step, and the post-deploy record (section 12)
compares the same `docker inspect` line on that container.

### 4.12 The dependency

`@anthropic-ai/sdk` **1.8.0** exact in `dependencies` of `app/package.json` (F13: 19 days old at this design, Apache-2.0,
no install script, `npm audit --omit=dev` clean), the lockfile made with `npm install --before=2026-11-15T00:00:00Z`; the
eight new production packages and their licences are those of F13; `fast-sha256` (Unlicense) is a transitive licence
outside the list, named here and to be named in the Addition to decisions/0001 (decisions/0116 О14). Imported only by
`app/worker/providers/api.js`; never by `app/server`, `app/api`, `app/public` (guard row G9). It can be avoided only by
calling the Messages API with `fetch`, which REQ-119 c12 and the claude-api skill («never reach for fetch in a project
with an official SDK») both rule out: not recommended.

---

## 5. Failure paths — what the caller sees, what stays unchanged

| Path | Answer | Unchanged |
| --- | --- | --- |
| A worker request without, with a malformed, unknown or revoked token, or with a cookie only | 401 `auth_required`, the same bytes | every row (no statement, or a read only) |
| The 601st request of a worker in a minute, refused requests (400, 409, 415, 422) counted too (pass 2, finding 7) | 429 `rate_limited`, `Retry-After` | the count stays at the limit (the bump of T1 is thrown, F27); T2 never starts |
| Any refused request of a known worker (400, 409, 415, 422, a 401 of T2) | its refusal | every row but the worker's `rate_limits` row of the window, which counts it (+1, committed by T1) |
| The database refuses, is silent or drops (any worker route; A1-A3) | 503 `db_unavailable` within 4.9 s (TX_DEADLINE_MS 4 000 + the COMMIT limit 900, M2AUTH 4.5.2) | every row: a late transaction rolls back before its next statement or COMMIT; a repeated complete after the recovery succeeds once (C9) |
| Heartbeat, complete or fail with a stale epoch, another worker's or a wrong lease token, an expired lease, a job not leased, a job of another organisation | 409 `lease_lost`, body `{"error":"lease_lost"}` | the job row byte for byte (the sweep of the same transaction rolls back too, C7) |
| Complete with a bad result, a `demo` flag that is not the mode's, a bad spend entry | 422 `invalid_output` / `invalid_spend` | every row (nothing stored, no spend booked) |
| Fail with an unknown category | 422 `invalid_category` | every row |
| Spend for an older epoch (also the caller's own before its re-claim), another worker's epoch or a job the caller never held (pass 3, rules (a), (d)) | 409 `lease_lost`; epoch 0 → 400 `bad_body` | every row |
| Spend of the last epoch's holder after `done`, `failed`, `interrupted` or a requeue (rule (d)) | 200 `{"booked": n}`; each new row stores that epoch (rule (b)) | the job row |
| Kill switch on | claim 204 (+ poll header), heartbeat 200 `halt` | no job leased; the worker aborts and stops completing |
| Two claimers race for one job | one 200, one 204 (`skip locked`) | the job leased once |
| Two spend posts of one `(job, ref)`, also at two epochs (pass 3, rule (c)) | both 200; `booked` 1 and 0; the worker logs `spend_posted` with the code `spend_replay` | one row, with the epoch of its first booking |
| A lease expires while the worker is cut off | the next claim or heartbeat of any worker requeues it (text) or interrupts it (build); the cut-off worker's later writes get 409 | its last epoch stays bookable for spend until another claim of the job moves the epoch; after that the post gets 409 and the worker keeps the entry in its unbooked file: **named residual** (4.6.2, until M5) |
| `/spend` answers 400, 404, 413, 415 or 422 (pass 3, decisions/0142 Addition 3, finding 2) | the worker sends no further claim, writes the entries to `logs/unbooked-…json`, logs `refused` with `spend_refused` and the status, exits 5 | no row booked; the job row as it was |
| `complete` or `fail` answers 400, 404, 413, 415 or 422 | the same, exit 6 `result_refused` (exit 5 `spend_refused` when the code is `invalid_spend`); the result itself is dropped, never written to a file | the job stays leased until its lease expires and the sweep requeues or fails it |
| `claim` or `heartbeat` answers 400, 404, 413 or 415 | the worker stops claiming (a running job is aborted, its spend posted), logs `refused` with `request_refused`, exits 7 | — |
| Any worker route answers 429 | the worker waits `Retry-After` (at least 1 s, at most `BACKOFF_MAX_MS`) and repeats the same request; logs `backoff` with the code `rate_limited` | — |
| Spend is pending (contact lost, 5xx) | no claim; the guard check, the STOP file and the idle exit keep running at their normal times; an exit writes the pending entries to `logs/unbooked-…json` first | — |
| Clock skew between worker and app | none: the worker never sends a time; it schedules heartbeats by its own timer from the moment an answer arrives; the app's clock alone decides leases | — |
| The app's clock jumps forward | leases expire early: requeued, the worker gets 409 and stops that job | — |
| The worker cannot reach the app for 60 s / 150 s | no claim; probes of `/api/health`; at 150 s the running job is aborted and not completed | the job comes back by the sweep |
| STOP file present | no claim | — |
| Guard file or `bin/` changed | the worker logs `guard_tampered` and exits 3 before the next claim | nothing runs after it |
| A start check fails | one line on stderr, exit 2 | no request sent |
| A later start over the kept home finds `bin/` 0500 and the old guard file (pass 2, finding 5) | `bin/` set to 0700, the old file removed and written anew, the modes set back to 0500 | the start goes on |
| A later start finds a link, another owner's entry or an extra name at `bin`, `bin/claude-guard`, `logs`, `quarantine` or `logs/guard.log` | `sai-worker: refused: guard: <reason>`, exit 2 | nothing removed, nothing written through a link, no request sent |
| A worker host runs compose without the three db/web values | compose stops with «required variable … is missing a value», exit 1 (F25) | nothing built or started; the guide's form passes the placeholders |
| `fake` worker handed a customer job (app's `ALLOW_FAKE` on, the worker's off) | the worker fails it `mode_forbidden` | no result stored |
| The Messages API refuses, rate-limits, fails or times out | the job fails with `refused` (final) / `rate_limited`, `network`, `timeout` (requeued with backoff) | no result; spend booked when usage is known |
| An aborted api request whose usage never came back | nothing booked: **named residual** until the caps of M5 (the Anthropic Console limit is the outer fence) | — |
| Admin create or revoke refused (no token, bad body, unknown id, not the admin) | 403 `reauth_required`, 400 `bad_body`, 404 | `workers`, `audit_log`, the re-auth token unspent |
| The deletion of a customer organisation (REQ-116) | its jobs and spend rows go by cascade (C15) | the audit rows (ids only) |
| A revoked worker still holding a lease | its writes get 401; the lease expires and the job is requeued | its spend for that lease cannot be posted any more: **named residual** (decisions/0142 Addition 1, until M5) |
| The SDK's own log (`ANTHROPIC_LOG` or any `ANTHROPIC_*` set) | the start is refused, exit 2 (4.10.2); with none set the client's fixed level and own logger keep every argument out of the output (4.10.6) | no customer text in stdout or stderr |

---

## 6. Protection in the same operation

Authentication and the rate count are one short worker transaction (T1) that commits first (pass 2, finding 7: so a
refusal cannot undo its count); authentication again, `last_seen_at` and the action are the request's own worker
transaction (T2), so the action never rests on T1's check of the token: a token revoked in between answers 401 in T2. The claim
filter, the demo rule, the `ai_allowed` rule, the kill switch and the lease length are predicates of the one claim UPDATE
(S2), whose row is chosen under `for update skip locked`; the expiry sweep runs in the same transaction just before it.
Every worker write is the fenced UPDATE itself (S3, S5, S6), or a row lock (S4) followed in the same transaction by the
fenced UPDATE that must change one row. The content checks of 4.6.1 run before the first write of the same transaction.
Spend is idempotent by the unique key, not by a check. The spend route reads the job (S8, a plain SELECT without a row
lock [history: since step 05a S8 takes the row lock, the section «Changes after the reviews (step 05a)», SECURITY I2]) and then inserts (S7) in the same transaction (pass 3, finding 5): a claim that commits between the two cannot make
the booking wrong, because the entry still names and belongs to the epoch the caller held when S8 read it, the row
stores that epoch (rule (b)), and the key `(job_id, ref)` makes a repeat a replay; a lock would add nothing but a wait
behind the claim. This is a read and a write of one transaction over facts that a concurrent claim cannot falsify, not
«check now, act later». Enqueue reads `ai_allowed` inside its INSERT. Token creation and
revocation consume the re-auth token and write the audit row in the transaction of the action (M2AUTH 4.9.4, 4.11). On
the worker's side the demo check and the guard check run immediately before the run they protect. «Check now, act later,
in another call» appears nowhere.

---

## 7. Criterion → test (every criterion of both blocks; every test has a criterion)

`new` = a new file of this work; `+` = a case added to an existing file. «Unchanged» means row counts and the sha256 of
every row of the named tables before and after (`h.digest()` of `fixtures/auth.js`). For a refused request of a worker
route (pass 2, finding 7) the compared tables are every table but `rate_limits`, and the test asserts separately that
the worker's `rate_limits` count of the window grew by exactly 1. The file names of the criteria are kept (AP-123).

### 7.1 REQ-118

| c | Design element | Test (file → ids) |
| --- | --- | --- |
| 1 Migration 0004 | 4.2 | `pg/jobs-pg.test.js` (new, pg job) **JPG-1** the column lists of the three tables from `information_schema` equal the literals of 4.2.1-4.2.3 after `node server/db/migrate.js` on an empty Postgres 17; **JPG-2** a worker with mode `owner-local`, `subscription`, `""` and isolation `container` → 23514; a job status outside the set → 23514; a job pointing into another organisation's project → 23503; **JPG-3** a second `spend_ledger` row of one `(job_id, ref)` → 23505 on a plain insert, also with another `epoch` (pass 3: the key holds no epoch, kills M75 in Postgres); a row with `epoch` 0 → 23514; **JPG-4** `jobs` and `spend_ledger` have `relrowsecurity` and `relforcerowsecurity` and a policy for sai_app (and the completeness walk of `rls.test.js` RLS-1 counts them, guard row G12); on the base commit neither table exists (the test's own `to_regclass` before migrating a database built from the 0003 prefix); **JPG-5** `select name from schema_migrations order by name` → 0001, 0002, 0003, 0004; **JPG-6** deleting a customer organisation's projects removes its jobs and spend rows by cascade, sai_app cannot delete a job directly (42501) |
| 2 withWorker | 4.3, C6 | `int/jobs.test.js` (new) **JOB-1** inside `withWorker`: `current_setting('app.role')` = worker, `app.org_id` empty, `current_user` sai_app, and after the transaction the settings are gone; **JOB-2** the grep `grep -rnE 'withWorker\(' app/server` (run by the test over the files, the same pattern) prints lines of `server/db/tx.js` and `server/services/workers.js` only, and of no other file (the allowed set of the criterion also names `services/jobs.js`); `unit/db-calls.test.js` DBC-1…DBC-3 stay green unchanged (guard row G23) |
| 3 Worker tokens | 4.4.3 A1-A3, 4.6.1, C5 | `int/workers.test.js` (new) **WK-1** A2 with a `worker_token` re-auth token and mode `api` and `fake` → 201, token `^swk_[A-Za-z0-9_-]{43}$`, `Cache-Control: no-store`, isolation `host`; **WK-2** every text and bytea column of every table (read from `information_schema` at test time) holds neither the token, its hex, its base64url nor its base64 forms; the `workers` row holds `mac("worker", token)`; one audit row `worker.create` with details `{mode, reauth_id}` and no token form; the captured log lines hold none; **WK-3** refused with unchanged state (`workers`, `audit_log`, the token unspent): mode `owner-local`, isolation `container`, an unknown mode, no re-auth token, a used one, a non-admin session (uniform 404 byte-equal to an unknown /api address), no session (the admin rule of О3: uniform 404); **WK-4** A3 with a re-auth token → the next claim with that token answers 401 and one audit row `worker.revoke`; a second A3 → 404, no row; **WK-5** A1 lists the fields of 4.4.3, newest first, never `token_hash` |
| 4 Worker authentication (TB3) | 4.4.2, C4 | `int/worker-auth.test.js` (new) **WA-1** every route with `worker: true` in the real table (read at test time; a worker route without a case of the test's own request map fails the test) answers 401 with the same bytes (except `Date` and `X-Request-Id`) to: no `Authorization`, `Bearer x`, a well-formed unknown token, a revoked token, a valid session cookie without a bearer; the count of worker routes is printed and is ≥ 5; **WA-2** a valid worker token sent as `Authorization` on every user route of the table answers exactly as the anonymous call; **WA-3** with an injected clock the 601st request of one worker within one minute → 429 with `Retry-After`; the first of the next window → 2xx; another worker is not limited; (pass 2, finding 7) 600 refused requests of one worker in one minute — heartbeats with a stale epoch (409), completes with a bad result (422), claims with an unknown body key (400), in a fixed mix — make the 601st request, a valid claim, answer 429, and after each refused request the worker's `rate_limits` count grew by 1 while every other table (the job row's sha256 included) is unchanged; a request with an unknown token stores no count |
| 5 Claim and the filter (AC2.8) | 4.6.2 S2, C2, C12, 4.7 | `int/jobs.test.js` **JOB-3** an `api` worker claims an `interview_turn` of an organisation with `ai_allowed` and never one without; **JOB-4** a `fake` worker claims the owner organisation's job and never a customer's without `allowFake`, and with it (test registry) does; **JOB-5** an organisation with `ai_allowed` false is served by no mode, with and without `allowFake`; **JOB-6** with the test registry holding `build`: a `build` row of a customer organisation (inserted by SQL) is never claimed by a `host` worker; an `api` worker claims the owner's `build` with `lease_expires_at` = now + 180 s; **JOB-7** a kind outside the body's `kinds` and a kind without a registered schema (the real registry; a `spec_draft` row by SQL) are never claimed; **JOB-8** with `kill_switch` true (planted by the owner role) the claim answers 204 with `Sai-Next-Poll-Ms` and leases nothing (counts and sha256 of `jobs` unchanged); **JOB-9** a successful claim answers 200 with `job`, `lease_token`, `epoch`, `lease_expires_at` = now + 60 s (injected clock), `next_poll_ms`; the row has attempts + 1, epoch + 1; on the base commit `int/jobs.test.js` does not exist; **JOB-27** `readConfig` with `ALLOW_FAKE=1` and `NODE_ENV=production` → `E_CONFIG_TEST_ONLY`; with `NODE_ENV=test` → `allowFake` true; otherwise false (the «production never sets it» half) |
| 6 Concurrency | S2, S7, C11 | `pg/claim-race.test.js` (new, pg job) **CR-1** 20 parallel claimers (the real services over a pool of 4+) on 20 queued jobs → 20 distinct jobs, each leased once (epoch 1); **CR-2** two claimers on one queued job → exactly one 200 and one 204; **CR-3** 20 parallel spend posts of one `(job, ref)` → one row |
| 7 Leases and fencing | S1, S3, C7, C8 | **JOB-10** an expired text lease becomes `queued` with `run_after` = check time + 30 s × 2^(attempts − 1) at the next claim, and at the next heartbeat of another live job; at `max_attempts` it becomes `failed`; **JOB-11** an expired `build` lease becomes `interrupted` and is never claimed again; **JOB-12** heartbeat renews `lease_expires_at` by the lease length and answers `continue`, and `halt` while the kill switch is on; **JOB-13** heartbeat, complete and fail each with a stale epoch, another worker's token, an expired lease, a job not leased → 409, body exactly `{"error":"lease_lost"}`, the job row's sha256 unchanged; (pass 2, finding 11) also: a heartbeat at exactly `lease_expires_at` = now (the sweep's `<` leaves the row leased, only the fence's `>` refuses it: kills M36 on S3), and complete and fail on a lease whose expiry has passed while no claim or heartbeat has swept it (W3 and W4 run no sweep: kills M71 on S5 and its S6 twin) |
| 8 Complete, fail, idempotency, spend | 4.6.1, S4-S9 and the spend rules (a)-(d) of 4.6.2, C9, C10, 4.7 | **JOB-14** complete twice with one lease token stores one result and answers the same 200 body both times; **JOB-15** a result with an unknown key, a missing field, a control sign (U+0007), an invisible sign (U+200B), a text over its limit, 1 and 5 options → 422 `invalid_output`, nothing stored; **JOB-16** fail with a retryable category requeues with `run_after`; with `refused` marks `failed`; with `nonsense` → 422 `invalid_category`, unchanged; **JOB-17** enqueue twice with one key → the same id and one row; an organisation with `ai_allowed` false → null and no row; **JOB-18** spend for the last epoch after `lease_lost` is booked once (twice posted), for an older epoch → 409; (pass 2, finding 11) the same worker claims the job, loses the lease, claims it again (epoch 2) and posts spend for epoch 1 → 409, nothing booked, and for epoch 2 → booked (kills M46, which an older epoch of another worker does not); (pass 3, decisions/0142 Addition 3, one case per rule, the steps of F30, every 409 and 400 with every table but `rate_limits` unchanged) rule (a): worker B posts the epoch that A holds → 409, B posts on a job it never held → 409, epoch 0 → 400 `bad_body` (kills M77); rule (b): every booked row, by `/spend`, by complete and by fail, reads back with `epoch` = the epoch posted (kills M74); rule (c): the same ref twice at one epoch → `booked` 1 then 0 and one row; the ref booked at epoch 1, posted again by the holder of epoch 2 → 200 `booked` 0, still one row of that ref and its `epoch` 1 (kills M75); a body of one new and one booked ref → `booked` 1; rule (d): the holder of the last epoch books after the sweep requeued the job, after `done` and after `failed` (kills M76), and books a second new ref after `done` (any number of entries per epoch); worker A's epoch 1 after `done` of epoch 2 → 409; **JOB-19** spend entries with usd > 0 on a `fake` job, −1, `1e400`, above the cap, a mode not the worker's, a model outside the list → 422 `invalid_spend`, nothing booked; **JOB-20** a `demo` flag that differs from the mode → 422; `unit/ai-schemas.test.js` (new) **AIS-1** `KINDS` holds exactly `interview_turn`, every kind name is in `KIND_NAMES`; **AIS-2** `validateResult` and `validatePayload` on a literal table of good and bad values; **AIS-3** `apiSchema` has `additionalProperties: false` on every object and no keyword outside the supported subset (F14) |
| 9 Poll hints | S10, C13 | **JOB-21** (injected clock) `next_poll_ms` is 3 000 while a job of the worker's filter is queued or leased, 30 000 otherwise, 60 000 after 10 minutes without such a job, in the 200 body and the 204 header alike |
| 10 Isolation of the queue (Q8) | C7, 4.2.3, 4.4.3 | **JOB-22** a worker holding a lease on a job of organisation A gets 409 with no job field for every write on a job of organisation B; **JOB-23** the claim answer of a job of A holds A's payload only (the planted texts of B absent); **JOB-24** under `withTenant(A)` a select of `jobs` and `spend_ledger` returns no row of B; **JOB-25** every user route of the table, called with its canonical request as every actor, answers no planted payload text; `int/worker-auth.test.js` **WA-4** every worker route refuses an added `org_id` or `orgId` body key with 400 `bad_body` and unchanged state (the IS-4 property for the routes it cannot authenticate, guard row G6); `pg/rls.test.js` RLS-2 and RLS-3 hold the same in Postgres (guard row G12) |
| 11 The database fails (Q10) | 4.4.2, 5 | **JOB-26** with a switchable failing adapter, `POST /api/worker/claim` and `POST …/complete` answer 503 `db_unavailable` within 5 s; after the adapter recovers, the job's status, epoch, attempts and result are those before the failed call, and a repeated complete with the same lease token succeeds once |
| 12 The admin section | 4.9 | `e2e/workers.test.js` (new, e2e job; real Chrome through playwright-core; `serveAccounts(t)` on port 0 with a fresh PGlite) **WRK-1** setup → login → the section → «Создать» a `fake` worker with the password → the token is shown once with `#worker-token-note` → `localStorage`, `sessionStorage` and the page URL hold no form of the token (pass 2, finding 12: kills M63) → reload → no token on the page and none in either storage → the worker in the list → «Отозвать» with the password (the request is a `DELETE` sent by `js/api.js`) → shown as revoked; the journal lists the two rows with the texts of `adm_act_worker_create` and `adm_act_worker_revoke`, not «Другое действие»; the console has no error; `unit/texts.test.js` **TX-14** (+; pass 2, finding 9: TX-13 is taken) every `wrk_*` key and the two `adm_act_worker_*` keys have ru, kk and en values and none is empty |
| 13 Guard table and both checks | 9, 7.4 | the guard rows of section 9 are done and no other test changes; `grep -rn 'child_process' app/server` prints nothing (RELEASE-VALIDATOR runs it; IB-1 bans the import); the GitHub run of 7.4 with the pg log showing `claim-race.test.js` and `jobs-pg.test.js` `fail 0`; `cd tools && npm run traces` → 0; SECURITY-REVIEWER: no open Critical or High |

### 7.2 REQ-119

| c | Design element | Test (file → ids) |
| --- | --- | --- |
| 1 Configuration and start checks | 4.10.2, 4.10.3 | `unit/worker-start-checks.test.js` (new) **WSC-1** a literal table, one row per refusal: Node 22.23.3; mode `owner-local`, `subscription`, `""`; `SAI_APP_URL` `http://example.test` and `http://127.0.0.1:1` without `NODE_ENV=test`; a relative home; a home of mode 0755; a home of another uid (injected stat); a `.git`, `CLAUDE.md`, `.mcp.json` in the home and in a parent; a token file missing, a link, empty, mode 0644, not `swk_`+43; each of `SAI_WORKER_TOKEN`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` set; (pass 2, finding 6) each of `ANTHROPIC_LOG=debug`, `ANTHROPIC_CUSTOM_HEADERS`, `ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE`, an invented `ANTHROPIC_ZZ_TEST` and an `ANTHROPIC_LOG` with an empty value set (the line names the variable, never the value); a guard install refused (one row per reason of 4.10.5, injected `fs`); mode `api` without the key file, with `SAI_MODEL` outside the list; the first claim answering 401, and (pass 3) 400; `win32` — each: exit 2, exactly one line on stderr matching `^sai-worker: refused: [^\n]+\n$` with no stack, the injected fetch records 0 calls (the 401 row: 1, the claim itself); **WSC-2** with the planted token and key values, the captured stderr, stdout and every file under the home hold neither; **WSC-3** every check passing → exactly one claim (positive control) |
| 2 The loop | 4.10.4 | `int/worker-loop.test.js` (new) **WL-1** the worker in-process against `createApp` with PGlite and `scripted` claims a queued `interview_turn` of the owner organisation, completes it with a schema-valid demo result and zero spend; the job is `done`; the wait before the next claim equals the answer's `next_poll_ms` (injected timers); **WL-2** a 503 answer backs off with waits 2, 4, 8 … s, never over 60 s; **WL-3** a 409 on complete stops the job and posts its spend once; **WL-4** SIGTERM during a job lets it complete and no further claim is sent; exit 0; **WL-5** never more than one job runs at a time (two queued jobs, the second claim only after the first complete); **WL-7** (pass 3, decisions/0142 Addition 3, finding 2; against the real app) an injected provider whose ok outcome carries a spend entry the server refuses (usd 0.01 on a `fake` job) → `complete` answers 422 `invalid_spend`; the run ends with exit 5, the log has one `refused` line with `spend_refused`, `logs/unbooked-…json` holds exactly that entry with the reason `refused` and no field of the result, no second claim is sent (a second queued job stays `queued`), the job row is still `leased` as before the refused call (kills M78 with WLS-7) |
| 3 Fail-safe, STOP, halt | 4.10.4 | `unit/worker-loop-safety.test.js` (new; injected clock and transport) **WLS-1** after 60 s without a successful answer no claim is sent, the probe is `/api/health`, and claims resume after its 200; **WLS-2** at 150 s the running job's signal is aborted and no complete is sent; **WLS-3** `CONTACT_PAUSE_MS` and `CONTACT_ABORT_MS` read from the module are 60 000 and 150 000, both below the 180 000 of the `build` lease (read from `ai/schemas.js` of the test registry or the constant of the claim service); **WLS-4** with `STOP` present no claim is sent; removing it resumes claims; **WLS-5** a heartbeat answer `halt` aborts the job and no complete is sent; **WLS-6** after `SAI_WORKER_IDLE_EXIT_MIN` minutes without a job the run ends with 0; **WLS-7** (pass 3, decisions/0142 Addition 3, finding 2; one row per answer of the table «Answers of the app» of 4.10.4, a literal table in the test, injected transport and clock) `/spend` 400 `bad_body`, 404, 413, 415, 422 `invalid_spend`; `complete` 422 `invalid_output`, 422 `invalid_spend`, 400; `fail` 422 `invalid_category`, 422 `invalid_spend`; `claim` 400; `heartbeat` 415; a 403 — each: no claim after the answer, the exit code of its row (5, 6 or 7), one `refused` log line with its code and status, the unbooked file with the entries sent (a planted idea text in the job's payload and in the result absent from it: kills M80) and every other pending entry as `unposted`, the refused request sent exactly once (kills M78); `/spend` 200 `{"booked":0}` for one entry → `spend_posted` with `spend_replay`, no exit, the next claim is sent (kills M82); `/spend` 409 → the file with `lease_lost`, `spend_unbookable`, the loop goes on; any route 429 with `Retry-After: 3` → the same request again after exactly 3 000 ms of the injected clock, no exit (kills M81); **WLS-8** (pass 3) with spend pending (the transport answers `/spend` with 503 and then with status 0) no claim is sent; a planted `STOP` file is logged `stop_file` and the pending post still goes out; a planted guard edit ends the run with 3 before any claim; with a never-answering `/spend` the idle exit ends the run with 0 at `SAI_WORKER_IDLE_EXIT_MIN`; after each exit the unbooked file holds the pending entry as `unposted` (kills M79) |
| 4 Provider contract and registry | 4.10.1 | `unit/worker-provider-contract.test.js` (new) **WPC-1** `PROVIDERS` and `PROVIDER_OF_MODE` are frozen; the codes are exactly `api` and `scripted`; **WPC-2** `getProvider` of `claude-cli`, `fake`, `""`, `undefined` throws `E_PROVIDER`; **WPC-3** one suite over every code read from the registry at test time: its kinds are kinds of `KINDS`; `check({})` → `E_PROVIDER_CONFIG` (`scripted`: a config with a missing field it reads); `run()` of each kind with the stub transport returns a result `validateResult` accepts and spend entries `checkSpend` accepts; an aborted signal rejects `E_ABORTED` with no result; **WPC-4** `grep -nE 'if \(code ===' -r app/worker` prints nothing (the test reads the files) |
| 5 The api provider (Q10) | 4.10.6 | `unit/worker-provider-api.test.js` (new; the SDK's `fetch` injected; any unexpected call fails) **WPA-1** the request names `SAI_MODEL`, the system prompt of the kind is first, the customer text stands only inside `<customer_data>`, a planted `</customer_data>` in the idea is escaped; **WPA-2** the recorded question answer → the expected result and spend = usage × the price table, exact on the fixture; **WPA-3** `stop_reason` `refusal` → `refused`, not retryable; **WPA-4** 429 with `retry-after: 7` → `rate_limited`, `retryAfterMs` 7 000; **WPA-5** 500, a timeout, a network error → `network`, `timeout`, `network`; **WPA-6** an answer that does not match the schema → `invalid_output`; **WPA-7** the planted key appears only in the stub's `x-api-key` request header [history: the pinned SDK sends `Authorization: Bearer <key>` and no `X-Api-Key`, decisions/0142 Addition 6 I2 and the last row of the section «Changes after the reviews (step 05a)»], never in a result, an error text, stdout, stderr or a file under the home; **WPA-8** the SDK parameters of 4.10.6 (`maxRetries` 0, `baseURL`, `output_config.format` and `effort`, no `thinking`, no `fallbacks`; pass 2: `logLevel` `"warn"` and `logger` = `SDK_LOGGER`); **WPA-9** (pass 2, finding 6, decisions/0142 Addition 1) with `process.env.ANTHROPIC_LOG = "debug"` planted inside the test (the start check bypassed, so the client options alone are proved; `ANTHROPIC_CUSTOM_HEADERS` and the other names are proved refused by WSC-1), a run of the recorded question answer, a 500 answer and a timeout, with a planted idea text and key text: the captured stdout, stderr and `console` calls hold neither, and every line `SDK_LOGGER` wrote is `{event: "sdk_log", code}` with no other key; a positive control in the same test: a logger that serialises its arguments, given to a client without `logLevel`, receives the planted idea (F26), so the case can fail; the variable is removed after the test |
| 6 The scripted provider and the demo rule | 4.10.7, 4.10.4 | `unit/worker-provider-contract.test.js` **WPC-5** every `scripted` result is `demo: true` with zero spend and each of its texts starts with `DEMO_LABEL` of its language; `int/worker-loop.test.js` **WL-6** a `fake` worker handed a customer job (the app's `allowFake` on, the worker's off; the organisation has `ai_allowed`) fails it `mode_forbidden`, not retryable, no result; with `ALLOW_FAKE=1` and `NODE_ENV=test` on both it completes it |
| 7 The workspace guard | 4.10.5 | `unit/worker-guard.test.js` (new; fake binaries that record argv, env and cwd) **WG-1** the guard file is written at start with mode 0500 in a `bin/` of mode 0500, LF only; **WG-2** a planted edit is found before the next job and the worker stops with `guard_tampered`; **WG-3** a cwd outside `orgs/` and `oneshot/` is refused and the fake binary records no start; **WG-4** planted `.claude/settings.json`, `.mcp.json`, `CLAUDE.md`, `CLAUDE.local.md`, `.claude.json` in the cwd and its parents up to the home are moved into `quarantine/<UTC>/`, one line per move in `logs/guard.log`, and the fake binary sees none; **WG-5** a fake agent that writes `../../../../bin/claude-guard` from its cwd makes the next check fail with `guard_tampered` and nothing is executed after it; **WG-6** (pass 2, finding 5) a second start over the home of the first (`bin/` 0500, the file 0500) installs again: the file equals the generated bytes, modes 0500 and 0500, `logs/` and `quarantine/` 0700; a file edited between the starts is replaced; each of a link at `bin`, a link at `bin/claude-guard` (to a file outside the home that the test then reads unchanged), a directory at `bin/claude-guard`, an extra file in `bin/`, a link at `logs` and at `logs/guard.log` → `installGuard` throws `E_START` with the reason of 4.10.5 and `runStartChecks` answers the one line `sai-worker: refused: guard: <reason>` (exit 2), the link and its target unchanged, no request sent (real files in a temporary folder on the Linux runner) |
| 8 Logs without secrets | 4.10.9 | `unit/worker-logging.test.js` (new) **WLG-1** a run of the loop with a planted token, API key, e-mail and idea text writes JSON lines with the keys of 4.10.9 only, and none of the planted values appears in stdout, stderr or any file under the home (pass 3: the run includes a refused `complete`, so an unbooked file exists and is read too) |
| 9 Image and compose rules | 4.11.1-4.11.3 | `unit/worker-image.test.js` (new) **WI-1** the real files keep every rule of 4.11.3; **WI-2** a damaged copy per rule is red (FROM differs, no `npm ci --omit=dev`, a COPY outside the walk, a walked file not copied, USER root or 0, another CMD, an ENV with a secret name, each compose key missing, an `environment` entry for `SAI_WORKER_TOKEN` or `ANTHROPIC_API_KEY`, the ignore file wider than the COPY list); **WI-3** the two greps of the criterion print nothing |
| 10 The image proved in CI | 4.11.4 | the docker job of `app.yml`, its steps pinned by `unit/ci-workflow.test.js` **CIW-1** (guard row G19) and their damaged copies in **CIW-2** (pass 2: each hardening flag of «Start the worker» removed, each positive control of finding 3 removed or weakened, the nine G20 copies; pass 3: the four copies of the traps of D1-D4, F31); the run of the job on the snapshot is green (`gh run view`), the job's log showing each step of 4.11.4 |
| 11 Import boundaries and the core bridge | 4.10.1, F9 | `unit/import-boundaries.test.js` **IB-1** on the real tree green; the `RED` twins of guard row G9 (a worker file importing `../../tools/src/team/x.js` outside `core-bridge.js`, `node:child_process` and each other banned module, a package outside the list; a server, api or public file importing `@anthropic-ai/sdk`) each red with its finding; `git diff --stat <R> HEAD -- tools/src tools/test` prints nothing (RELEASE-VALIDATOR; `<R>` the ISS-0132 release commit, F22) |
| 12 The dependency and the upload | 4.12, F20 | `unit/npmrc.test.js` **NPM-1** (the package rules, `ALLOWED_DEPS` with the SDK, its licence Apache-2.0); the age by `npm view @anthropic-ai/sdk@1.8.0 time` (RELEASE-VALIDATOR, ≥ 14 days before this design: 19); the Addition to decisions/0001; `unit/vercel-config.test.js` green unchanged; `grep -nE '^!(worker\|Dockerfile)' app/.vercelignore` prints nothing |
| 13 Guard table, checks, no real run | 9, 7.4 | the guard rows done, no other test changed; the GitHub run; `cd tools && npm run traces` → 0; `git diff --name-only base/M2WORK-20261129-01 -- docs/uat` names no record of a real model run; SECURITY-REVIEWER: no open Critical or High |

### 7.3 The new tests by file

| Folder | New file → ids | Added to an existing file |
| --- | --- | --- |
| unit | `ai-schemas.test.js` AIS-1…3 (3); `worker-start-checks.test.js` WSC-1…3 (3); `worker-loop-safety.test.js` WLS-1…8 (8; WLS-7, WLS-8 pass 3); `worker-provider-contract.test.js` WPC-1…5 (5); `worker-provider-api.test.js` WPA-1…9 (9); `worker-guard.test.js` WG-1…6 (6); `worker-logging.test.js` WLG-1 (1); `worker-image.test.js` WI-1…3 (3) | `texts.test.js` TX-14; `body.test.js` BODY-W1 (the kinds `int`, `list`, `json` on a literal table of good and bad values) and BODY-W2 (the existing kinds unchanged on the same table) (3) |
| int | `jobs.test.js` JOB-1…27 (27); `workers.test.js` WK-1…5 (5); `worker-auth.test.js` WA-1…4 (4); `worker-loop.test.js` WL-1…7 (7; WL-7 pass 3) | — |
| pg | `jobs-pg.test.js` JPG-1…6 (6); `claim-race.test.js` CR-1…3 (3) | — |
| e2e | `workers.test.js` WRK-1 (1) | — |

### 7.4 The count of the final check (REQ-118 c13, REQ-119 c13)

On a temporary `ci/*` branch each test step of `app.yml` prints «# tests N», «# fail 0», «# skipped 0», «# todo 0» with N
not below the last green run (F1) plus this work's new tests: unit 180 + 41 = **221**, int 176 + 43 = **219**, pg 28 + 9
= **37**, e2e 17 + 1 = **18** (pass 3: WLS-7, WLS-8, WL-7) (guard edits add no test); the docker job's worker steps green; `check.yml` green on the same
sha; on this PC no app check, no test, no e2e, no Docker.

### 7.5 Test contracts of the guard suites

- **Canonical requests** (`isolation.test.js`, `permission-matrix.test.js`): A1 none; A2 `{name: "Canon worker", mode:
  "fake"}` with a `worker_token` re-auth token; A3 a worker made by SQL; W1-W5 carry `headers: {authorization: "Bearer
  <token of a fake worker made in the clone>"}`, W1 `{version: "ci", kinds: ["interview_turn"]}` with a queued owner job,
  W2-W5 a job claimed in the clone with its token and epoch, W3 a valid demo result, W4 category `network`, W5 one zero
  entry. The purpose map gains A2 and A3 → `worker_token`.
- **Mask table** (`MASKED`): `POST /api/admin/workers` `token` (kind `token`, shape `^swk_[A-Za-z0-9_-]{43}$`) and `id`
  (kind `id`, the uuid shape); `POST /api/worker/claim` `lease_token` (kind `token`, 43 base64url).
- **Golden matrix**: A1-A3 → `404` for anonymous, viewer, member, org_admin, org_owner, `2xx` for platform_admin; W1-W5 →
  `401` for every actor (none carries a bearer): 48 new rows, 222 in all.

---

## 8. Quality bar (Q1 – Q14, R1 – R3)

| Item | Applicable | How |
| --- | --- | --- |
| Q1 | yes | two REQ ids; every criterion names its test (section 7); the contract is the two blocks |
| Q2 | yes | gate 1b repeats F1-F22 (and the gates of pass 2 and 3 F23-F29 and F30-F33) on a fresh clone of the tag; SECURITY-REVIEWER and REVIEWER read the code; TEST-DESIGN-VALIDATOR applies the mutants of section 11; RELEASE-VALIDATOR re-runs the greps |
| Q3 | yes | every fact has its command and output (section 1); what this PC cannot measure is named under the table (the race, Docker, host bind mounts, a real SDK request) and is proved by the pg and docker jobs, or is a host step |
| Q4 | yes | the one check `cd app && npm run check` is unchanged; `app.yml` gains steps in the docker job only; the run is on GitHub (decisions/0110) |
| Q5 | yes | every refusal test compares counts and row sha256 (section 7); every mutant names its catching test; (pass 3) the spend rules (a)-(d) each have a JOB-18 case and a mutant (M74-M77, M46), and every refused answer of the app has its WLS-7 row (C26) |
| Q6 | yes | no `skip`, `todo`, `only`; the guard edits of section 9 widen lists, add cases or two narrow exceptions — G20 (one tag, `docker run`, `--pull=never`, the build step before; F24) and G27 (three exact pairs of file and specifier; F23) — whose damaged copies stay red; no rule is removed; IS-4's property for worker routes moves to WA-4, not away; every negative CI check has a positive control (4.11.4) |
| Q7 | yes | the worker token and the lease token exist only as HMAC in the database (WK-2), are shown once (the token) and never logged (C21, WK-2, WLG-1); the worker's secrets only from files, a secret in the environment refuses the start (WSC-1), and so does every `ANTHROPIC_*` name, the SDK's log level and extra headers among them (C23, F26); the SDK client logs only closed lines without arguments (WPA-9); no secret in the image, compose or `docker inspect` (WI-2, the CI steps); the CI token is made in the run and masked; the app's pepper and database passwords never go to a worker host (placeholders, 4.11.2, F25); the recorded answers hold no key; (pass 3) the unbooked file of 4.10.4 holds spend entries only, never a result, a payload field, a token or a key (WLS-7, WLG-1), and the CI token and its hash are masked before they reach `GITHUB_ENV` (D1) |
| Q8 | yes | a worker touches only the job it leases (the fence, JOB-13, JOB-22); the claim never crosses the filter (JOB-3…JOB-7) and the worker checks the demo rule again (WL-6); `jobs` and `spend_ledger` have forced row security (JPG-4, RLS-2); the organisation of a job comes from the job row, never from a worker body (WA-4); enqueue keys are per organisation (C14); no user route shows a payload (JOB-25); a worker token is no session (WA-2) |
| Q9 | yes | every statement is a constant text with parameters in `db/job-store.js` or `db/worker-store.js` (SQL-1, DBC-1); the kinds list is a bound array parameter |
| Q10 | yes | the database fails → 503 within 4.9 s, nothing written (JOB-26); (pass 3) a refused answer of the app (400, 404, 413, 415, 422 and any other non-listed status) stops the worker with a closed exit code after its file, never a silent drop or a loop, and a 429 waits `Retry-After` (C26, WLS-7, WL-7); the Messages API fails → a stable category, nothing completed (WPA-3…WPA-6); the app fails → backoff, pause, abort (WL-2, WLS-1, WLS-2); every external call has a timeout (the SDK 120 s, the client 15 s) |
| Q11 | not applicable for customer addresses | the server calls no address; the worker calls only `SAI_APP_URL` (set by the owner, `https` only outside tests, no redirect followed) and `https://api.anthropic.com` (a constant, `ANTHROPIC_BASE_URL` refused, C23) |
| Q12 | yes | C1-C26; questions О1-О23 are answered by decisions/0142 (with Addition 1 for findings 6, 7, 14); О24 (the reading C25 of «every worker write carries lease_token») by Addition 2 on its condition and Addition 3, whose rules (a)-(d) the design implements (4.6.2), and C26 is Addition 3's answer to finding 2; the residual of a lease re-claimed before its spend is posted is named (4.6.2, section 5); the divergences from ARCH (204 header, complete and fail bodies, per-organisation keys, no `session_id`, isolation `host` only, cascade, bind mount) are «Plan amendments» rows (section 12) |
| Q13 | yes | the traps found here go to DOC-UPDATER as proposed anti-patterns (section 12): a 204 with a body that the platform refuses; a CI digest rule that a locally built image cannot meet; an import walk that reaches a file the requirement does not name; a grep criterion over files that also matches comments |
| Q14 | yes | the handoff result now; the statuses of REQ-118 and REQ-119 (`in_progress` since 2026-11-29, ORCH), STATE.md and PROGRESS.md by DOC-UPDATER at step 10 |
| R1 | yes | the push to `main` after green checks (decisions/0134 item 2); the deploy, the host (G15), G2 and G6 are the owner's |
| R2 | not applicable | no Pixel Office event is written; the event route of ARCH §8.2 is left out (REQ-118) |
| R3 | not applicable | decisions/0033 |

---

## 9. Replacement table of earlier guard tests (greps of `app/test` and `tools/test`, F22; the prohibition is never weakened)

Lines are those of the base 6f80008. «Counts» says what the test counts.

| # | File, line | Was → became | What it counts |
| --- | --- | --- | --- |
| G1 | `app/test/unit/route-table.test.js:219` `RATE_LIMITS` | the seven values → plus `"worker"` (RT-2 still refuses `"hourly"`) | literal |
| G2 | `route-table.test.js:303-344` RT-1 | `rows.length >= 29` → `>= 37`; the `admin` map gains A1 null, A2 `worker_token`, A3 `worker_token`; «`worker` false for every row» → `worker` is true exactly for W1-W5 and false for every other row; `tenant` stays true exactly for N11-N14 | read at test time + literal |
| G3 | `route-table.test.js:469-487` RT-5 | unchanged (it already expects `session` false on `/api/worker/*`; A2 and A3 have `session` true) | — |
| G4 | `route-table.test.js:14-33` `scannedFiles` (RT-6) | plus `server/routes/admin-workers.js`; a second assertion: every code literal of `server/routes/worker.js`, `server/services/jobs.js` and `server/services/workers.js` is in `WORKER_CODES` ∪ `AUTH_CODES`, with a planted `"nonsense"` in a copy red; the rule «every code of the scanned files is in `AUTH_CODES`» unchanged | literal + scan |
| G5 | `app/test/int/auth-csrf.test.js:62` `CASES` (CS-1); `:487-520` CS-4 tables | CS-1 gains the cases of A2 and A3 (a route without a case still fails; `rows.length >= 17` holds); CS-4's table list gains `workers`, `jobs`, `spend_ledger` (stronger: a GET that writes them is red) | table read at test time + literal |
| G6 | `app/test/int/isolation.test.js` `canonical` (`:676`), IS-4 (`:996-1035`), IS-5, `MASKED` (`:41`) | `canonical` gains A1-A3 and W1-W5 (7.5); IS-4 and IS-5 pass `req.headers` to `call` (so a worker route is called with its bearer); IS-4 `routes.length >= 18` → `>= 25` (seven new non-GET rows); `MASKED` gains the three rows of 7.5; IS-1 `table.length >= 29` → `>= 37` | table read at test time + literal |
| G7 | `app/test/int/permission-matrix.test.js:117` the purpose map, `:293` `>= 29`; `app/test/fixtures/permission-matrix.golden.json` | the map gains A2, A3 → `worker_token`; `>= 29` → `>= 37`; the golden file 174 → 222 rows (7.5, written from the design's table, not from answers); PM-2 unchanged | golden file + read at test time |
| G8 | `app/test/int/auth-reauth.test.js` RA-5 `CASES` (`:264`) | plus A2 and A3 (purpose `worker_token`; one use, bound to user, session and purpose; no token → 403 and unchanged); `marked.length >= 6` holds | table read at test time |
| G9 | `app/test/unit/import-boundaries.test.js` `findings` (`:419-525`), `fileFindings` (`:728-748`), `RED` | `worker/` gets its own rules (was: no path or package rule, F17): a relative target inside `worker/` or `public/shared/`, or under `../tools/src/team/` or equal to `../tools/src/pixel-office/mask.js` only from `worker/core-bridge.js`; a bare import only `@anthropic-ai/sdk` and `node:*` outside `BANNED_NODE` (the server's list, `node:child_process` among it); `fileFindings` gains exactly three narrow rows: `worker/core-bridge.d.ts` when its twin `worker/core-bridge.js` is a plain file, `worker/prompts/<name>.md`, `worker/fixtures/ai/<name>.json` (plain files, no link, one level); the RED twins of 7.2 c11 added; every existing twin stays red | parse of every file |
| G10 | `app/test/unit/npmrc.test.js:18` `ALLOWED_DEPS`, `:35` `INT_FILES`, `:66` `PG_FILES`, `:80-85` `E2E_FILES`/`E2E_TESTS`, `envSources` | `ALLOWED_DEPS` plus `@anthropic-ai/sdk` (the licence rule unchanged); `INT_FILES` plus `jobs`, `workers`, `worker-auth`, `worker-loop` (35); `PG_FILES` plus `jobs-pg`, `claim-race` (10); `E2E_FILES` plus `workers`; `E2E_TESTS` plus `WRK-1` (18); `envSources` reads `worker/` too (so every worker variable is in `.env.example`) | literal + scan |
| G11 | `app/test/unit/docker-files.test.js:34-41` DF-1 services | `["db","web"]` → `["db","web","worker"]`; the web and db rules unchanged; the worker's rules are WI-1 | literal |
| G12 | `app/test/pg/rls.test.js:94` RLS-1, RLS-2/RLS-3 `fixture()`, RLS-5 | `r.count >= 5` → `>= 7`; the `fixture()` inserts a job and a spend row for each of A, B and C (RLS-2 and RLS-3 read the tenant tables from `information_schema` and demand rows of the three organisations); RLS-5's table gains the three blocks of 4.2.4 | read at test time + literal |
| G13 | `app/test/int/migrate.test.js:49-70` `TABLES` (MG-1), `:297` `APP_GRANTS` (MG-6) | 17 → 20 tables (`jobs`, `spend_ledger`, `workers`, sorted); `APP_GRANTS` gains jobs INSERT, SELECT, UPDATE; spend_ledger INSERT, SELECT; workers INSERT, SELECT, UPDATE; MG-7's file rules unchanged | read at test time + literal |
| G14 | `app/test/fixtures/auth.js:22` `TABLES` | 17 → 20 (the three new, sorted); `authHarness` gains `jobs` (`{kinds, allowFake}`) passed to `createApp` | literal |
| G15 | `app/test/unit/rehearsal-seeds.test.js` SEED-1 | red until `fixtures/rehearsal/0004_jobs.sql` exists (4.2.5); its rules unchanged | directory scan |
| G16 | the job `migration-rehearsal` of `app.yml` | unchanged: it takes the newest migration (0004) and its seed by `ls … \| tail -n 1`; the step «Every table of B has a row» needs the three tables seeded (4.2.5) | — |
| G17 | `app/test/unit/texts.test.js` TX-11 (`:1566`, the 31 `AUTH_CODES`) | unchanged (no page code is added) | literal |
| G18 | `app/test/int/logging.test.js` | LG-1…LG-3 unchanged; the worker routes' log lines carry `actor_kind: "worker"` (the LG-1 key list already allows `actor_kind`) | — |
| G19 | `app/test/unit/ci-workflow.test.js:20-31` `PATHS`, `:45-110` `DOCKER_STEPS`, the docker timeout | `PATHS` plus `tools/src/platform-guard.js` and `tools/src/pixel-office/public/schema.js`; `DOCKER_STEPS` plus the lines of 4.11.4 in order; `JOBS` unchanged; (pass 2, finding 3) CIW-2 gains a damaged copy per positive control: the step «The worker container is running» removed; `id -u` compared with `!= "0"` instead of `= "1000"`; the `/tmp` write removed; the `stat -c %u "$HOME"` line removed; the negative write aimed at `/probe` instead of `"$HOME/probe"`; each positive `grep` of «No token in the environment or the logs» removed; and per hardening flag of «Start the worker» (`--read-only`, `--cap-drop ALL`, `--security-opt=no-new-privileges:true`, `--pids-limit 256`, `--tmpfs /tmp`) one copy without it — each red by the exact-line rule of `DOCKER_STEPS`; (pass 3, finding 3) the lines of D1-D4 of 4.11.4 in `DOCKER_STEPS`, and four more copies, each red (F31): the HMAC line with `require("node:crypto")` (rule (3)), the volume removal as `docker volume rm sai-worker-ci-home \|\| true` («a hidden exit code»), the poll with a SQL `\|\|` («a hidden exit code»), the token step without `echo "::add-mask::$tok"` (the exact line) | literal |
| G20 | `ci-workflow.test.js:430-445` image rule (1) | Rule (1) holds three sub-conditions per `docker run`, `create` or `pull` command (F24): **(1a)** «the word Docker reads as the image carries `@sha256:`» (`/@sha256:[0-9a-f]{64}$/` on `dockerImageOf`), **(1b)** «some word does» (`/(^\|\s)[^\s=]+@sha256:[0-9a-f]{64}(?=\s\|$)/` on the arguments), **(1c)** «no word is an image with a tag and no digest» (`UNPINNED` on every word). **One narrow exception (pass 2, finding 2):** for a command whose verb is `run` (not `create`, not `pull`), whose image word is exactly `sai-worker:ci`, one of whose words is exactly `--pull=never`, and whose job text has the line `docker build -f app/Dockerfile.worker -t sai-worker:ci .` before it, (1a) and (1b) are lifted, and (1c) skips exactly one word, the first equal to `sai-worker:ci`; every other word of that command is still read by (1c), and rules (2)-(5) are unchanged. The start line writes `--security-opt=no-new-privileges:true` (one word with `=`, which `dockerImageOf` skips and `UNPINNED` does not match; with a space, `no-new-privileges:true` is read by (1c) and is red). Nine damaged copies are added to CIW-2, each red (F24): another local tag (`sai-worker:dev`); no `--pull=never`; `--pull=missing`; the build step removed; the build step after the run; `docker create` of the tag; `--security-opt` with a space; a second unpinned word (`alpine:3.20`) before the tag; the tag twice. An unpinned image in any other command stays red | rule + damaged copies |
| G21 | `app/test/unit/security-invariants.test.js` SI-1 | if О15 is answered yes: 19 → 24 rows | read at test time |
| G22 | `app/test/unit/vercel-config.test.js`, `app/.vercelignore` | unchanged (the allowlist keeps `worker/` and the Docker files out; c12 greps it) | — |
| G23 | `app/test/unit/db-calls.test.js` DBC-1…DBC-3, `no-string-sql.test.js` | unchanged: the statements stand in `server/db/`; `set_config('app.role'` stays only in `db/tx.js` | — |
| G24 | `app/test/unit/body.test.js` | the existing cases unchanged; BODY-W1, BODY-W2 added | — |
| G25 | `tools/test` | none: no file names `app/worker`, `Dockerfile.worker` or `0004_jobs` (F22); no file of `tools/src` or `tools/test` changes | — |
| G26 | the five public pages, `gate.html`, `app/public/office/`, `m2-pages.test.js` M2P-4 | unchanged (only `admin.html`, `admin.js`, `admin-audit.js` and `api.js` change among the page files; all four are outside M2P-4's pinned list) | — |
| G27 | `app/test/unit/vendored.test.js:57-72` `importFindings`, VD-2 (`:73`) and its `red` list (`:140-165`) | (pass 2, finding 1; F23) was: «no file imports from outside app/» → became: a frozen list `OUTSIDE` of exactly three pairs (`worker/core-bridge.js`, `../../tools/src/team/store.js`), (`worker/core-bridge.js`, `../../tools/src/team/engine/engine.js`), (`worker/core-bridge.js`, `../../tools/src/pixel-office/mask.js`), compared by the exact specifier text; every other relative import that leaves `app/`, from any file, stays a finding; the title gains «… except the three imports of the core bridge». The `red` list gains four damaged copies, each red with its line: the bridge importing a fourth outside file (`../../tools/src/team/cli.js`); another worker file (`worker/loop.js`) importing `../../tools/src/team/engine/engine.js`; the bridge spelling a target another way (`../../tools/src/team/./store.js`); a server file importing `../../tools/src/team/store.js`; the two existing outside copies stay red | parse of every `.js`/`.mjs`/`.cjs` of `app/` but `test/`, `node_modules/` (a walk) |
| G28 | `vendored.test.js:378-380` `declarationFindings`, `:402` the `deepEqual`, the damaged copies `:412-447` | (pass 2, finding 1; F23) `["node_modules", COPY]` → `["node_modules", COPY, "worker/core-bridge.js"]` in both places (one constant); the title «excludes exactly the copy» → «excludes exactly the copy and the core bridge»; the three damaged copies stay red with the new list (a wider exclude `server/vendor/**`, the copy missing, one file more `server/app.js`), and two are added: the bridge missing (today's list) and `worker/**` in place of the bridge | literal + damaged copies |
| G29 | `app/test/int/admin-board.test.js:40` `DETAIL_KEYS` | (pass 2, finding 8e) plus `"mode"` (sorted), the server's `DETAILS` of `services/audit.js` gaining `mode` (`api` or `fake`); the board test stays green without it only because it writes no worker row, so the closed list is kept equal to the server's | literal |

### 9.1 Guards that stay green only under a condition (pass 2, findings 1 and 8; pass 3, finding 4; AP-187; F29, F33)

Every test that walks `app/` or names a changed file, with the condition the developers keep:

| Guard | What it reads | The condition this work keeps |
| --- | --- | --- |
| VD-2 (`vendored.test.js`) | every `.js`/`.mjs`/`.cjs` of `app/` but `test/`, `node_modules/` | only the three pairs of G27 leave `app/` |
| PB-5 (`public-build.test.js`) | every `.js` of `app/` (worker included), comments blanked | no literal `["ru", "en"]` list and no naming of `PUBLIC_LANGS` outside `lang.js`: the payload languages are `OPTIONS.lang` of `quick-facts.js` (4.7) |
| check-public rule 1 (`scripts/check-public.js`) | every served text file of `public/`, the new `shared/ai/limits.js` and `schemas.js` included, comments included | no «Claude Code» phrase, no whole word `decisions`, `orch`, `handoff(s)`, no `REQ-` before a digit, no `http://` or `https://` text, none of the code forms of its list (4.7) |
| NF-2 (`node-floor.test.js`) | every `.js` of `app/` but `node_modules`, `test` | the worker's floor check (`start-checks.js`, `NODE_FLOOR`) never writes the text `nodeFloorRefusal(`; it compares the version itself |
| ENV-1 (`npmrc.test.js`, with G10 reading `worker/`) | the names read as `raw("NAME")`, `env.NAME`, `env?.NAME`, `env["NAME"]` | every name the worker reads that way is a `NAME=` line of `.env.example` (4.8); the refused names are found by a pass over `Object.keys(env)` against `REFUSED_ENV` and `REFUSED_PREFIX` (4.10.2), never read by name, and are not listed |
| import-boundaries IB-1 | every file of `app/` | G9 |
| SC-4 (`selfcheck.test.js`), DBC-1…3 (`db-calls.test.js`), SQL-1 (`no-string-sql.test.js`), the audit-writer grep of `audit-chain.test.js` | `.js` of `api/`, `server/`, `scripts/` (SC-4); `server/db` (DBC); `server/` (SQL-1, the grep) | the PGlite reading stays in its branch; statements only in `server/db/` as constant texts (G23); `insert into audit_log` stays only in `server/db/audit-store.js` (the worker actions use `appendAudit` of `services/audit.js`) |
| `admin-board.test.js` `DETAIL_KEYS` | the details keys of the board's rows | G29 |
| TX-11, TX-12 (`texts.test.js`) | `AUTH_CODES` of `errors.js` and of `api.js` | `api.js` changes only the method type (finding 4), so its `AUTH_CODES` stay the 31 |
| PB-1 `leakFindings` (`public-build.test.js:266-316`; pass 3, finding 4a) | every file of the open build: every `order_` value and every kk-only value of the source `texts.js` that no kept ru or en value equals, as a whole word or phrase, case and white space folded | the open build serves `shared/ai/limits.js` with the kk draft `DEMO_LABEL.kk` «Тест ЖИ: »; no kk draft of the new keys equals «Тест ЖИ», «ЖИ», «Тест» or another whole phrase of `limits.js` or `schemas.js` (4.7, 4.9; F33) |
| PW-5 (`auth-password.test.js:265`; finding 4b) | every `.html`, `.js`, `.css` of `public/` | no `minlength=` attribute (none on `#worker-password` or `#worker-name`) and none of «10 символов», «10 таңба», «10 characters» (4.9) |
| KZ-6 (`format-kz.test.js:280`; finding 4c) | the `.js` files directly under `public/js/pages` and `public/js/admin` | `admin.js` and `admin-audit.js` hold no `toLocale…`, `Intl` or `getTimezoneOffset`; times through `formatDateTime` of `kz.js` (4.9) |
| FW-8 (`forbidden-words.test.js:644`; finding 4d) | every file of `app/` but `test/` and `node_modules` | the word «кепілдейді» stays only in `scripts/word-lists.js`: no kk draft, prompt or fixture of this work holds it (it holds today, F33) |

---

## 10. Build sub-steps (small; each with the existing tests that turn red, by reading their assertions)

On this PC nothing runs (0110, 0129): each sub-step's evidence is the GitHub run of its snapshot; the developers name the
tests they expect red by this table. A red test not in the row is a stop and a report to ORCH.

| # | Owner | Sub-step | Existing tests red until T fixes them (step 5) |
| --- | --- | --- | --- |
| B1 | B | the HTTP contract: `errors.js` (four codes, `WORKER_CODES`), `schema.js` (`int`, `list`, `json`), `keys.js` (two labels), `rate-limit.js` (`worker`), `auth-mw.js` (`takesPipeline`, typedef); no route uses them | none |
| B2 | B | `0004_jobs.sql`, `grants.sql`, `fixtures/rehearsal/0004_jobs.sql`, `audit.js` (actions, `mode`) | MG-1, MG-6 (G13), RLS-1 count passes but RLS-2, RLS-3 (fixture rows, G12) and RLS-5 (G12) turn red; `fixtures/auth.js` digests miss the new tables (G14: no test red, a gap closed at T1) |
| B3 | B | `tx.js` `withWorker`, `db/job-store.js`, `db/worker-store.js` | none |
| B4 | B | `services/workers.js`, `services/jobs.js`, `config.js` `allowFake`, `node-main.js`, `.env.example` | ENV-1 stays green (the names are in `.env.example`) |
| B5 | B | `http/worker-mw.js`, `routes/worker.js`, `routes/admin-workers.js`, `routes/index.js`, `app.js` | RT-1 (G2), RT-6 (G4: the new route file is not yet scanned, so green; red only if a worker code leaks into `http/`), CS-1 (G5), IS-4, IS-5 (G6; IS-1's count `>= 29` stays green with 37, pass 2, finding 12), PM-1, PM-2 (G7), RA-5 (G8) |
| B6 | B | `docs/security-invariants.md` (if О15) | SI-1 (G21) |
| F1 | F | `public/shared/ai/limits.js`, `schemas.js` | none (import-boundaries green) |
| F2 | F | `api.js` (the method type, first), `texts.js` `wrk_*` and `adm_act_worker_*`, the section in `admin.html` and `admin.js`, the two `ACTIONS` rows of `admin-audit.js` | none (TX tests read keys that exist; PP and PB rules hold for a changed page already on the lists). Pass 2, finding 4: `api.js` changes before `admin.js`, because `call("DELETE", …)` with the old type is the tsc error TS2345 of the one check (F28) |
| W1 | B | `app/package.json`, lockfile (the SDK pin); `jsconfig.json` | NPM-1 `dep @anthropic-ai/sdk` (G10); **VD-4** (G28: the exclude list gains `worker/core-bridge.js`; pass 2, finding 1) |
| W2 | B | `app/worker/{errors,config,log,start-checks,client}.js`, `text/customer-data.js` | IB-1 none yet (the worker rules are added by T) — **unless** a file is not `.js`: none here |
| W3 | B | `providers/*`, `prompts/interview-turn.md`, `fixtures/ai/*.json`, `guard/claude-guard.js` | IB-1 (`fileFindings`: the `.md` and `.json` files, G9) |
| W4 | B | `loop.js`, `main.js`, `core-bridge.js`, `core-bridge.d.ts` | IB-1 (`core-bridge.d.ts`, G9); **VD-2** (G27: the three imports of the bridge leave `app/`, F23; pass 2, finding 1) |
| W5 | B | `app/Dockerfile.worker`, its ignore file, `app/compose.yaml` | DF-1 (G11) |
| W6 | B | `.github/workflows/app.yml` (paths, timeout, steps), `fixtures/ci/worker-job.sql` | CIW-1 (G19: `PATHS`, `DOCKER_STEPS`; G20: the image rule on `sai-worker:ci`) |
| T1 | T | the guard edits G1-G24 and G27-G29 | — |
| T2 | T | the unit tests of 7.3 | — |
| T3 | T | the int tests of 7.3 (`fixtures/auth.js` `jobs`, a switchable failing adapter) | — |
| T4 | T | the pg tests, the golden rows | — |
| T5 | T | the e2e test | — |

Sub-steps W2-W6 cannot be proved on this PC (no Docker, no check): the image and the CI steps are proved only by the
docker job of a `ci/*` snapshot, named for TEST-RUNNER (AP-183).

---

## 11. Mutants (intentional breakages, one per trap; 86: M1–M86; at least one per criterion — pass 2 adds M63 for REQ-118 c12 and M64 for REQ-119 c10; pass 3 adds M74–M86 for the rules of decisions/0142 Addition 3, the CI lines and the guards of finding 4)

The gate applies at least 10 of them on a fresh clone (WF-02 1b); TEST-DESIGN-VALIDATOR applies the rest.

| # | Breakage | Caught by |
| --- | --- | --- |
| M1 | 0004 allows mode `owner-local` in the check | JPG-2 |
| M2 | 0004 allows isolation `container` | JPG-2, WK-3 |
| M3 | `spend_ledger` without unique `(job_id, ref)` | JPG-3, CR-3 |
| M4 | `jobs` without `force row level security` | JPG-4, RLS-1 |
| M5 | `jobs.project_id` key without `org_id` (plain FK to `projects (id)`) | JPG-2 (cross-organisation insert accepted) |
| M6 | no `on delete cascade` on `jobs → projects` | JPG-6 |
| M7 | grants.sql gives `delete` on `jobs` | RLS-5, MG-6 |
| M8 | `withWorker` sets `app.role` `platform` | JOB-1 |
| M9 | the worker pipeline calls `withPlatform` instead of `withWorker` | JOB-1 (read inside a worker route), JOB-2 grep |
| M10 | the admin create stores the token in clear | WK-2 |
| M11 | the audit row's details carry the token | WK-2 |
| M12 | A2 accepts `isolation: "container"` | WK-3 |
| M13 | A2 without `reauth: "worker_token"` | WK-3, RA-5, RT-1 |
| M14 | A3 does not set `revoked_at` (only answers 200) | WK-4 |
| M15 | `findLiveWorker` ignores `revoked_at` | WK-4, WA-1 (revoked case) |
| M16 | the 401 of an unknown token says `invalid_token` | WA-1 (bytes differ) |
| M17 | the worker pipeline reads the session cookie and accepts it | WA-1 (cookie case) |
| M18 | a user route accepts the bearer token as a session | WA-2 |
| M19 | `LIMITS.worker.max` 6 000 | WA-3 |
| M20 | the claim filter drops `orgs.ai_allowed` | JOB-3, JOB-5 |
| M21 | the `fake` branch drops `orgs.kind = 'owner'` | JOB-4 |
| M22 | `allowFake` defaults to true when `deps.jobs` gives none | JOB-4 (a customer job leased without the flag) |
| M23 | the `api` branch drops the `build` rule | JOB-6 |
| M24 | the claim ignores the body's `kinds` | JOB-7 |
| M25 | the claim ignores the registry (claims `spec_draft`) | JOB-7 |
| M26 | the kill-switch predicate removed from S2 | JOB-8 |
| M27 | the kill switch counted on only for jsonb `true` | JOB-8 (`"weird"` case) |
| M28 | lease 60 s for `build` | JOB-6 |
| M29 | `attempts` not incremented at the claim | JOB-9, JOB-10 |
| M30 | the claim's sub-select without `skip locked` (`for update` only): a waiting claimer re-reads the locked row, finds it leased and gets 204 | CR-1 (fewer than 20 jobs leased by 20 claimers) |
| M31 | the claim without `for update` at all | CR-1 |
| M32 | spend insert without `on conflict do nothing` (a unique error → 500) | CR-3, JOB-18 |
| M33 | sweep backoff `30 s × 2^attempts` | JOB-10 |
| M34 | sweep makes an expired `build` `queued` | JOB-11 |
| M35 | the heartbeat fence drops `lease_epoch` | JOB-13 (stale epoch) |
| M36 | S3 (`renewLease`, the heartbeat) drops `lease_expires_at > now` (pass 2, finding 11: equivalent after the expiry instant, because the sweep of the same transaction requeues the row first) | JOB-13 (the heartbeat at exactly `lease_expires_at` = now) |
| M37 | a 409 is returned (committed) instead of thrown, so the sweep commits | JOB-13 (row sha256 changes) |
| M38 | the 409 body carries the job id | JOB-13, JOB-22 |
| M39 | heartbeat never answers `halt` | JOB-12, WLS-5 |
| M40 | complete clears `lease_token_hash`, so the replay answers 409 | JOB-14 |
| M41 | complete stores the result without `validateResult` | JOB-15 |
| M42 | `validateResult` accepts 5 options | JOB-15, AIS-2 |
| M43 | fail requeues a not-retryable category (`refused`) | JOB-16 |
| M44 | an unknown category treated as retryable | JOB-16 |
| M45 | enqueue key unique per table, not per organisation, and the lookup without `org_id` | JOB-17 (a second organisation's key returns the first's id) |
| M46 | spend accepted for any epoch of the worker | JOB-18 (the same worker re-claims, epoch 2, and posts spend for epoch 1; pass 2, finding 11; F30 «anyEpoch»: also epoch 1 after `done`) |
| M47 | spend lets `usd > 0` on a `fake` job | JOB-19 |
| M48 | spend accepts `Infinity` (`1e400`) | JOB-19 |
| M49 | the server stores `demo` from the body | JOB-20 |
| M50 | poll hint 3 000 forever | JOB-21 |
| M51 | the claim answer's `job` carries the organisation's name | JOB-23 |
| M52 | the worker pipeline's deadline removed | JOB-26 (503 later than 5 s) |
| M53 | the start checks skip the parent walk of the home | WSC-1 (`CLAUDE.md` in a parent) |
| M54 | `ANTHROPIC_API_KEY` in the environment accepted | WSC-1 |
| M55 | the refusal line prints the variable's value | WSC-2 |
| M56 | the loop's backoff without the 60 s cap | WL-2 |
| M57 | on SIGTERM the loop drops the running job | WL-4 |
| M58 | `CONTACT_ABORT_MS` 200 000 | WLS-3, WLS-2 |
| M59 | the STOP file read only at start | WLS-4 |
| M60 | the registry gains a default (`getProvider("x")` → `scripted`) | WPC-2 |
| M61 | the api provider puts the idea outside `<customer_data>` / does not escape `<` | WPA-1 |
| M62 | `stop_reason` `refusal` read as `invalid_output` (retryable) | WPA-3 |
| M63 | the admin page keeps the new token in `sessionStorage` and shows it again after a reload (REQ-118 c12) | WRK-1 |
| M64 | `--read-only` removed from «Start the worker» (REQ-119 c10) | CIW-1 and its CIW-2 copy (exact line); on a snapshot the hardening step (`ReadonlyRootfs` false) and «The root file system is read-only» |
| M65 | the uid step written `!= "0"` (green when the exec fails) | CIW-2 (the weakened copy is red) |
| M66 | the worker's count inside the request's transaction (T1 and T2 merged) | WA-3 (refused requests never reach 429; the count does not grow) |
| M67 | the api client built without `logLevel` (the SDK takes `ANTHROPIC_LOG`) | WPA-8, WPA-9 |
| M68 | the start accepts `ANTHROPIC_LOG` (only the four names of pass 1 refused) | WSC-1 |
| M69 | `installGuard` without the `chmod bin 0700` of an existing `bin/` (the second start fails on the 0500 folder) | WG-6 |
| M70 | `installGuard` writes with a plain create that follows a link at `bin/claude-guard` | WG-6 (the link's target changes) |
| M71 | S5 (`finishDone`) drops `lease_expires_at > now` | JOB-13 (complete on an expired unswept lease) |
| M72 | the G20 exception without its `--pull=never` condition | CIW-2 (the copy without `--pull=never` turns green: the test of the copy fails) |
| M73 | the G27 exception by file only (any outside import of `worker/core-bridge.js` allowed) | VD-2 (the copy «a fourth outside file» turns green) |
| M74 | rule (b) broken: 0004 without `spend_ledger.epoch` (the rows keep no epoch) | JPG-1 (the column list), JOB-18 rule (b) |
| M75 | rule (c) broken: the spend key `(job_id, ref, epoch)` (F30 «key3»: the repeated ref at epoch 2 books a second row) | JOB-18 rule (c), JPG-3 |
| M76 | rule (d) broken: S8 only for `status = 'leased'` (F30 «leasedOnly»: the posts after the sweep, `done` and `failed` answer 409) | JOB-18 rule (d) |
| M77 | rule (a) broken: S8 without `lease_worker_id` = the caller (F30 «anyWorker»: another worker books, also on a job it never held) | JOB-18 rule (a) |
| M78 | the loop drops the entry of a refused `/spend` (or `complete`) with a log line and claims again | WLS-7, WL-7 (a second claim is sent; no unbooked file; exit code not 5) |
| M79 | the loop checks pending spend before the guard, the idle exit and the STOP file and skips them while an entry is pending | WLS-8 |
| M80 | the unbooked file of a refused `complete` also holds the result | WLS-7 (the planted idea text is found in the file), WLG-1 |
| M81 | a 429 read as a refusal (exit 7) or repeated at once without `Retry-After` | WLS-7 (the 429 row) |
| M82 | a replay (`booked` below the entries sent) logged as `booked` | WLS-7 (the `spend_replay` row) |
| M83 | the token step of the docker job without `echo "::add-mask::$tok"` | CIW-1 (the exact line of `DOCKER_STEPS` is missing) and its CIW-2 copy |
| M84 | the kk draft of `wrk_mode_fake` written «Тест ЖИ» (a kk-only value equal to a phrase of the served `limits.js`) | PB-1 (`limits.js holds «Тест ЖИ»`, F33) |
| M85 | `#worker-password` written with `minlength="12"` | PW-5 |
| M86 | a first claim answering 400 read as a 204 (the loop starts and claims again) | WSC-1 (the 400 row: exit 2, one line, the injected fetch records 1 call) |

More traps, each with its test, for TEST-DESIGN-VALIDATOR to pick from (counted in the 86 by their test, not numbered):
the worker skips its demo check (WL-6); scripted results without the label (WPC-5); the guard written with CRLF (WG-1);
`verifyGuard` checks only the file, not `bin/` (WG-5); the quarantine skips the parents (WG-4); a log key `message` with
free text (WLG-1); the Dockerfile's FROM with another digest (WI-2); compose without `read_only` (WI-2); a COPY of
`tools/package.json` (WI-2); `core-bridge.js` importing at module load (the CI bridge step and WPC tests stay green, but
IB-1's rule on the bridge lines is the guard; a static `import` of `tools/` in `loop.js` is red in IB-1); the SDK imported
by `server/` (IB RED twin); the SDK range `^1.8.0` (NPM-1 `exact`); `.vercelignore` gaining `!worker` (VC test, the
grep).

---

## 12. Post-deploy record and what becomes outdated outside the project (for DOC-UPDATER)

**Pre-deploy (not criteria, PLAN §4.2):** `SECRET_PEPPER` set (REQ-114), the backup of REQ-120 in place, a Neon restore
point before 0004. **Post-deploy:** the owner creates a worker token on production in «Исполнители», chooses the host
(G15), puts the token into a file of a secrets folder outside the repository, builds the image at the released commit
and starts it in mode `fake` with `SAI_APP_URL` = the production origin, both by the worker-host form of 4.11.2 (pass 2,
finding 14: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` and `SECRET_PEPPER` set to `unused-on-worker-host` on the command line,
`SAI_WORKER_SECRETS_DIR` the secrets folder; `… --profile worker build worker`, then `… --profile worker up -d worker`;
never the app's real values); the record holds the `docker inspect` line of 4.11.4 «The hardening of the worker
container» on the compose-started container, equal to `["ALL"] true ["no-new-privileges:true"] 256` (the compose
service is not run in CI); ORCH enqueues one `fake` `interview_turn` of the owner organisation by the owner's SQL step and
the record shows it `done`, labelled «тестовый ИИ». No real model run before G2 and G6.
**Unverified host behaviour, for the Russian guide (M3.4):** Docker Desktop on Windows shows a file bind-mounted from a
Windows folder with wide permissions, which the start check «not readable by others» would refuse; the guide must keep
the secrets folder inside the WSL distribution (owner-only modes). The same is to be checked on macOS. The guide also
names the exit codes 5, 6 and 7 of 4.10.3 and how the owner reads the files `logs/unbooked-…json` of the volume
`worker-home` after such an exit (pass 3, decisions/0142 Addition 3).

**Plan amendments (PROGRESS.md rows, decisions/0091):** ARCH §2 (the worker files: no `bin/start.sh`; providers
`api.js`, `scripted.js` with `contract.js`, `registry.js`; `text/customer-data.js`, `log.js`, `errors.js`);
ARCH §4 (`jobs` without `session_id`, unique `(org_id, idempotency_key)`, `demo`, `cap_usd`, the cascades;
`spend_ledger` without `session_id`, with `epoch` (pass 3); `workers.isolation` `host` only until R7.1); ARCH §8.2 (204 with the header
`Sai-Next-Poll-Ms`; complete without `outcome`, with `demo`; fail without `retryable`, with `retry_after_s` and `spend`;
no `events`, `files`, `artifact` routes in M2); ARCH §8.3 (no `owner-local` branch; the kill switch inside the claim
statement; the sweep with `skip locked`); ARCH §8.7 (container start checks; no Keychain, no git check: the parent walk);
ARCH §9.6 (secrets from files in a read-only folder); ARCH §13 (`GET /api/admin/workers` added); PLAN M2.4 (`bin/start.sh`
dropped); app.yml paths. Also `decisions/0001` an Addition (the SDK pin, licence, `fast-sha256` Unlicense transitive,
the reason). `docs/program/public-v1/worker-mac.ru.md` becomes `worker-container.ru.md` (ORCH, M3.4). `STATE.md`, the
status lines of REQ-118 and REQ-119.

**Proposed anti-patterns:** a 204 written with a body is refused by the platform's `Response` (measure the status
rules before fixing a wire shape, F12); a CI rule against unpinned images also blocks a locally built image — design the
exception with the rule, not after a red run (F15); an import walk reached a file the requirement did not name — derive
copy lists from the walk at test time, never from the requirement's sentence (F7); a grep criterion over `app/server`
also prints comments, so a comment naming `withWorker(` or `child_process` fails it.

---

## 13. Questions for ORCH (each with a recommendation; ORCH answers them before the design gate)

| О | Question | Recommendation |
| --- | --- | --- |
| О1 | REQ-118 c5 claims a `build` row while `build` has no registered schema in M2. Inject the kind registry (`deps.jobs.kinds`) so tests plant `build`, keeping the production registry to `interview_turn`? | yes (C2) |
| О2 | A 204 cannot carry `{next_poll_ms}` (F12). Put it in the header `Sai-Next-Poll-Ms` of the 204 (the 200 keeps it in the body)? A Plan amendments row for ARCH §8.2 | yes (C3) |
| О3 | REQ-118 c3 says «no session (401)» for the admin worker routes; every admin route answers an anonymous caller the uniform 404 (F4, RT-3). A micro-amendment of c3 to «no session (the uniform 404 of the admin routes)»? | yes |
| О4 | The CI digest rule blocks `docker run sai-worker:ci` (F15). One narrow exception (exact tag, `--pull=never`, the build step in the same job) with three damaged copies? (Answered yes; pass 2 names the lifted sub-conditions and has nine damaged copies, G20, F24) | yes (G20) |
| О5 | The walk reaches `tools/src/pixel-office/public/schema.js` (F7): COPY it and add it and `platform-guard.js` to app.yml `paths`; align the REQ-119 description sentence («today node-floor.js, after ISS-0132 platform-guard.js») by a micro-amendment? | yes to the COPY and paths; the sentence by a micro-amendment (the criterion already says «found by the walk at test time») |
| О6 | `workers.isolation` check `host` only in 0004 (R7.1 widens it)? | yes (C16) |
| О7 | `jobs` unique `(org_id, idempotency_key)` instead of global? | yes (C14) |
| О8 | `on delete cascade` from projects to jobs and spend rows, so the deletion of an organisation removes its jobs and their spend (the spend history of a deleted organisation is lost)? | yes (C15) |
| О9 | Complete without `outcome` (with `build`), with a server-checked `demo`; fail without the worker's `retryable`, with `retry_after_s` and `spend`? | yes (C10) |
| О10 | The fail-safe probe is `GET /api/health`, not a claim? | yes (C18) |
| О11 | Secrets through one read-only bind mount `/run/secrets/sai/` (not compose `secrets:`), and the guide keeps them inside WSL on Windows (unverified host permissions)? | yes (C19); the host check is a post-deploy step |
| О12 | No server-side refusal fallback in M2 although the claude-api skill recommends it by default (it changes the model and the price mid-request; REQ-119 c5 wants `refused`)? Revisit with G6 | yes, no fallback now |
| О13 | Refuse the start also on `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL`? (Answered yes; widened by decisions/0142 Addition 1 to `ANTHROPIC_LOG` and `ANTHROPIC_CUSTOM_HEADERS`; pass 2 refuses every `ANTHROPIC_*` name, F26, C23: stricter than the Addition, named in the handoff's issues) | yes (C23) |
| О14 | The files lists of REQ-118 and REQ-119 do not name `keys.js`, `errors.js`, `schema.js`, `rate-limit.js`, `auth-mw.js`, `audit.js`, `config.js`, `node-main.js`, `app.js`, `jsconfig.json`, `Dockerfile.worker.dockerignore`, `fixtures/ci/worker-job.sql`, `db/job-store.js`, `db/worker-store.js`, `http/worker-mw.js`, `routes/admin-workers.js`, `worker/{log,errors}.js`, `worker/text/customer-data.js`, `fixtures/ai/` names. Take section 3 as the write set of the run (no requirement change), or a micro-amendment? | take section 3 as the write set; no amendment (the lists are «Files», the criteria do not close them) |
| О15 | Add rows 20-24 to `docs/security-invariants.md` (the worker token only as HMAC — WK-2; the fence — JOB-13; the claim filter and the demo rule — JOB-4; one 401 for worker routes — WA-1; worker secrets only from files — WSC-1)? | yes |
| О16 | `ALLOW_FAKE` with `NODE_ENV=production` refuses the server start (`E_CONFIG_TEST_ONLY`)? | yes |
| О17 | «Исполнители» as a section of `admin.html`, not its own page? | yes (C22) |
| О18 | The cap of an `interview_turn` job 1.5 USD (ARCH §15's interview cap) and the cap rule per spend entry, not per job sum, until the caps of M5? | yes [history: the per-entry form is withdrawn by decisions/0142 Addition 7, the cap is checked on the job's total booked spend] |
| О19 | Kill switch on for any value but jsonb `false` (fail closed)? | yes (C12) |
| О20 | An aborted api call with unknown usage books nothing in M2 (no `assumed` entry) — a named residual until M5? | yes |
| О21 | The image installs the whole production tree of `app/` (`hono`, `pg` with the SDK): one package.json, no second lockfile? | yes |
| О22 | The CI worker container runs with `NODE_ENV=test` only to reach the CI web at `http://127.0.0.1:8080`? | yes |
| О23 | The worker's refusal line in English (`sai-worker: refused: …`, like the app's configuration errors), the Russian explanation in the guide? | yes |
| О24 | (pass 2, finding 13) REQ-118 says «every worker write carries lease_token and epoch». Read it as: heartbeat, complete and fail carry both; the spend write carries the epoch and no lease token, because it must be accepted after `lease_lost`, when the token's hash is already cleared (C25, C8; S8 fences it by the authenticated worker and the job's last epoch). Take the reading without an amendment, or amend the sentence («… every lease write; spend carries the epoch»)? | take the reading (it is the requirement's own exception «spend accepted for the job's last epoch even after lease_lost»); an amendment only if ORCH prefers the words to match. **Answered** (pass 3): decisions/0142 Addition 2 takes the reading without an amendment on one condition, and Addition 3 reads «at most once» per entry `(job, ref)` and sets the rules (a)-(d), implemented in 4.6.2 (S7, S8, the column `epoch`) and proved by JOB-18 (F30) |

**Issues that are not design questions:** I1 — closed: REQ-118 and REQ-119 are `in_progress` since 2026-11-29 (ORCH,
WF-02 step 0). I2 — REQ-118 c2 lists `services/jobs.js` among the files the grep may print; by this
design it prints `tx.js` and `services/workers.js` only, which the criterion's «only» allows (no amendment needed; named so
the gate reads it the same way).

---

## 14. The sketch (`result.prototype`)

`<scratch>` (outside the project): `base/` a fresh clone of the tag with `npm ci` in `app/`; `tsc/` a copy of it with a
trial `app/db/migrations/0004_jobs.sql`, three trial blocks appended to `app/db/grants.sql`, `app/worker/{core-bridge.js,
core-bridge.d.ts,user.js}` and `app/sk1.mjs` (F10, F11, F9); `img/sai/` the image layout of F8 with
`app/worker/bridge-sketch.js`; `sketch/walk.mjs` (F7) and `sketch/r204.mjs` (F12); `sdk/` the packed 1.8.0 and `appdep/`
the trial install (F13). Nothing of it is copied into Sai; the trial migration is not the migration file of the work.

Pass 2, in its own folder `<scratch>` (a fresh clone `base/` of the tag with `npm ci` in `app/`): `trials/vd2.mjs` (F23),
`trials/g20.mjs` (F24), `trials/compose.sh` over `compose/app/` — a copy of `compose.yaml` with the service of 4.11.2 and a
one-line trial `Dockerfile.worker` (F25), `sdk/` — a fresh install of the SDK 1.8.0 with `--before=2026-11-15` and
`--ignore-scripts`, and `sdk/log-trial.mjs` (F26), `trials/rl-trial.mjs` run in `base/app` (F27), `tscdel/` — a local
clone of `base/` with a trial page file and the one-line type change of `api.js` (F28); the outputs are kept beside
the scripts (`*.out`).

Pass 3, in its own folder `<scratch>` (a fresh clone `base/` of the tag with `npm ci` in `app/`): `trials/spend-trial.mjs`
(the spend rules on PGlite with four mutants, F30), `trials/ci-steps.mjs` (the rules of `ci-workflow.test.js` copied at
run time over a copy of `app.yml` with the new steps, F31), `trials/token-step.sh` (the token and HMAC lines, F32),
`trials/pb1-scan.mjs` (the PB-1 leak set against a draft of `limits.js`, F33); the outputs beside them (`*.out`). Nothing
of it is copied into Sai.

## 15. Counts and their commands

| Count | Value | Command |
| --- | --- | --- |
| criteria | 26 (13 + 13) | `awk` of the two blocks of `docs/requirements.yaml`, the items of `acceptance_criteria` |
| new tests | 94 (unit 41, int 43, pg 9, e2e 1) | the ids of 7.3 |
| mutants | 86 numbered | section 11 |
| questions | 24, all answered (О1-О23 by decisions/0142; О24 by its Additions 2 and 3) | section 13 |
| guard rows | 29 (G1-G29) and the 9.1 list | section 9 |
| routes after the work | 37 | 29 (F3) + 8 (4.4.1) |
| golden rows | 222 | 174 + 8 × 6 |
