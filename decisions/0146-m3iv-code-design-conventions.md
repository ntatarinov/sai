# 0146 — ORCH's answers to the open questions of the code design of the AI interview and the ТЗ versions (REQ-122, REQ-123)

Status: **accepted** (ORCH, 2026-12-03, under decisions/0134 and 0140 item 3).

## Question

The design `docs/design/M3IV-interview-spec.md` (run `M3IV-20261203-01`, step 01) ends with twenty questions О1 … О20, each with a recommendation; О1 blocks the gate.

## Decision

The recommendation is taken for every question, as written in the design:

- **О1 — version 1, its audit row and the stage move.** The audit writer stays under platform settings (decisions/0137 Addition 4 SEC F1 holds; REQ-115 is not widened). A second, platform transaction inside the same worker `complete` request writes version 1, its audit row and the stage move together, safe to repeat when the worker retries `complete`; with the repair rule of О15: a draft still without its version 60 s after its job finished reads as failed and «Повторить» starts a new job.
- **О2:** `turn:<n>` is read as the answer to question n (questions at odd seq, answers at even seq); no amendment of REQ-123.
- **О3:** the reason's JSON text is at most 8 002 bytes (else 400 `bad_body`), so an edit request with the largest ТЗ stays under 65 536 bytes (decisions/0143 H1); the 56 000-byte ТЗ limit stays.
- **О5:** GUI-DESIGN-ANALYST writes the description of the look of the three new pages from the approved sample (`docs/design/samples/picker-v3-approved-2026-10-26/`) beside the design gate (step 01g); FRONTEND-DEV's sub-step B9 waits for it.
- **О4, О6 … О20:** taken as the design recommends (error codes, audit rows, minimum item counts, the status-label picks, the loop checks every result before `complete`, the job effects, `shape.js`, Web Crypto for sha256, the interview statuses, the `spec_versions` columns, the answer body, who writes the seed and the security-invariants rows, the three pages, the `spec_draft` lease of 60 s, the `MAX_TOKENS` residual named).
- **The Plan amendments rows** of design section 12 are written by DOC-UPDATER at step 10.

## Basis

`docs/design/M3IV-interview-spec.md` section of questions and `handoffs/M3IV-20261203-01/step-01-code-designer.json`; decisions/0137, 0142, 0143, 0145.

## Addition 1 — ORCH's answers to the look description (step 01g, docs/design/M3IV-ui.md), 2026-12-03

- **I1:** the texts the look needs and the code design lacks (`iv_answers`, «Продолжить опрос», «Открыть ТЗ», the field labels of the edit form and the change card, the «one entry per line» hint, the author name of an AI-written version) are added by FRONTEND-DEV with the pages, plain ru, en natural, kk drafts; the text rules and the fresh reader apply to them.
- **I2:** with no interview the interview page sends the person to the project page; with no version yet the ТЗ page sends to the interview page — taken.
- **I3:** REQ-122's «the first desk» is read as «the analyst's desk»: the existing analyst figure of the office (desk 2) is used; no office file changes (decisions/0143 О9).
- **I4:** the file name of the write set (`docs/design/M3IV-ui.md`) stands; the code design's mention is corrected by DOC-UPDATER.
- **I5:** the waiting line is announced once, not every second; the edit form has no «Отмена» — taken.
- **I6:** the known differences from the sample (no office scene, no «Назад», no progress pips, no digit keys, no pictures on cards, a reduced bar) are shown to the owner on the side-by-side page before the release (G21).
