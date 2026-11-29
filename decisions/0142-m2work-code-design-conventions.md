# 0142 — ORCH's answers to the twenty-three open questions of the M2.4 code design (the job queue and the worker container)

Status: **accepted** (ORCH, 2026-11-29, under decisions/0134 and 0140 item 3).

## Question

The design `docs/design/M2WORK-queue-worker.md` (run `M2WORK-20261129-01`, step 01, CODE-DESIGNER) for REQ-118 and REQ-119 ends with twenty-three questions for ORCH (section 13), each with a recommendation, to be answered before the design gate.

## Decision

The recommendation is taken for every question, О1 … О23, as written in section 13 of the design. The ones with a cost or a residual are named here so the gate and the owner read them the same way:

1. **О3 and О5 change requirement text.** REQ-118 criterion 3 («no session (401)» → the uniform 404 of the admin routes) and the REQ-119 description sentence about the files the core walk reaches are micro-amendments (decisions/0079 item 5 form) by REQ-ANALYST with a REQ-VALIDATOR gate, step 01a of this run; they wait until the parallel rework of REQ-121 has finished writing `docs/requirements.yaml`.
2. **О2** (`Sai-Next-Poll-Ms` on the 204) and **О4** (one narrow CI exception for the locally built image `sai-worker:ci`, `--pull=never`, same job) are dated rows of «Plan amendments» in `docs/program/public-v1/PROGRESS.md`, written by DOC-UPDATER at step 10.
3. **О8** (cascade from projects to jobs and spend rows): accepted for the closed test, where every spend is zero. The loss of the spend history of a deleted organisation is a named residual to be revisited before the first paid run (G2), together with M5's spend caps.
4. **О12** (no server-side refusal fallback) and **О20** (an aborted api call with unknown usage books nothing): residuals named until G6 and M5. No real model call is made before the owner's G2 and G6, so neither can cost money now.
5. **The new dependency** `@anthropic-ai/sdk` (exact version, at least 14 days old, Apache-2.0, `npm audit` clean) and its transitive `fast-sha256` under the Unlicense, outside the allowed licence list: allowed by a dated Addition to decisions/0001 written by DOC-UPDATER with the release, naming both packages and the licence. Calling the API by hand-written `fetch` instead is not taken (REQ-119 criterion 12).
6. **О11** (secrets through one read-only bind mount, kept inside WSL on Windows): the host permission check is a step of the owner's worker guide and of the post-deploy record; no secret passes through ORCH or a file of the repository (decisions/0139 item 3).
7. **О16, О19, О22** fail closed: `ALLOW_FAKE` with `NODE_ENV=production` refuses the start; the kill switch is on for any value except `false`; `NODE_ENV=test` is used only by the CI worker container.
8. **Issues of the design.** I1: REQ-118 and REQ-119 move to `in_progress` (WF-02 step 0, ORCH) when the REQ-121 rework has finished writing `docs/requirements.yaml`. I2: read as the design says (no amendment). I3: the gate judges it.

## Basis

`docs/design/M2WORK-queue-worker.md` section 13 and `handoffs/M2WORK-20261129-01/step-01-code-designer.json`; decisions/0001, 0079, 0110, 0134, 0136, 0139, 0140.

## Addition 1 — ORCH's answers after the CODE-DESIGN-VALIDATOR FAIL (step 01b, pass 1), 2026-11-29

- **Finding 6 (the SDK's own logger).** Both guards: the worker passes its own `logger` (the worker log, which never prints a request or answer body) and a fixed `logLevel` in the client options, AND the start check refuses when `ANTHROPIC_LOG` or `ANTHROPIC_CUSTOM_HEADERS` is set, next to `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL` (О13). A test plants each variable and a debug level and finds no customer text in the captured output.
- **Finding 7 (refused worker requests are not counted).** Refused requests count: the per-worker limit of 600 a minute is taken outside the transaction of the request (or in its own short transaction that commits before the request's work), so a worker looping on 409 or 422 is limited. WA-3 gets that case.
- **I3 (residuals not named here).** Added to item 3 and 4: the cap of an `interview_turn` job is checked per spend entry, not per job sum, until M5 (О18); the spend a revoked worker reports after its revocation is refused and so not booked, a named residual until M5. Both cost nothing while no real model call is made (G2, G6).
- **Finding 14 (compose on a worker-only host).** The designer measures `docker compose config` with only the worker profile and an unset `SECRET_PEPPER`, and either fixes the compose file so a worker-only host needs none of the db/web secrets or names it in the guide; not left unmeasured.
