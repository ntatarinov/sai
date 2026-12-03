# 0145 — The owner's answers of 2026-12-03: the API key plan and the «meeting → ТЗ» trial

Status: **accepted** (the owner's words, 2026-12-03, chat).

## Question

ORCH asked two blocks of three questions each. On the API key for a closed trial with his future clients: where the worker runs (а) BIOS virtualization on his PC, (б) a small server, (в) later; whether to go in two stages (а) guests get only the AI interview and the ТЗ first, builds for guests after the credential proxy, (б) builds for guests at once; whom to invite first (а) acquaintances with their consent, before the lawyer's answer, (б) wait for the lawyer. On the «meeting → ТЗ» concept (docs/owner-requests/2026-12-03-meeting-to-spec-concept.md): what to do with the AI interview (а) replace it by the meeting analysis, (б) both, (в) first try the prototype on people and decide after 28 January; how a recording reaches Sai (а) a ready text, (б) dictation on the page, (в) a sound recording with a separate transcription; whom to try it with (а) acquaintance freelancers, (б) a studio, (в) the owner himself first, on his own meetings.

## Owner's words (verbatim)

> Про ключ к ИИ:
> 1 = Б
> 2 = F
> 3 = а
> -----
> 1 = В
> 2 =  В
> 3 = В

## Decision

1. **The worker runs on a small server** (not on the owner's PC). ORCH researches two or three options (price, location — the data are stored in Germany, Frankfurt — and what the owner must do himself) and gives him exact steps one at a time; he buys it and enters every secret himself (decisions/0139 item 3).
2. **Two stages** («F» read as «а»: the key F types «а» on the Russian keyboard layout — ORCH's reading, recorded as an assumption the owner can correct). Stage 1: invited guests get the AI interview and the ТЗ on the real API; builds stay for the owner's own projects. Stage 2: builds for guests only after the credential proxy (decisions/0136 О3, 0143 lane B О5).
3. **The first guests are acquaintances who give their explicit consent, invited before the lawyer's answer.** This is the owner's permission for a narrow closed trial: acquaintances only, explicit consent, test ideas without personal data. It changes the invitation gate that today allows only the owner's own identities (G7 «а», REQ-116): a requirement amendment and its build come before the first guest is invited. The lawyer's answers stay open and come before any wider invitation.
4. **«Meeting → ТЗ»: the prototype is tried on people first; the decision about the AI interview comes after 28 January.** Until then the AI interview and the ТЗ (REQ-122, REQ-123) are built as gated, because stage 1 of item 2 needs them in any case.
5. **Recordings: a sound recording with a separate transcription.** For the trial ORCH researches two or three ways to turn a recording into text (Russian and Kazakh speech, price, where the audio goes) and shows them to the owner; nothing is built into Sai for it before the decision of item 4.
6. **The owner tries it himself first, on his own meetings** (only his recordings or recordings of people who agreed, decisions as in his request).
7. **Money:** the real API is used only for showing to live people, under the 5-dollar cap of his request; the per-job caps of Sai stay (1.5 USD an interview, 5 USD a build).

## Basis

The owner's chat messages of 2026-12-03 (his request docs/owner-requests/2026-12-03-meeting-to-spec-concept.md and the answers above); ORCH's two question blocks of 2026-12-03; decisions/0133, 0134, 0136, 0139, 0141, 0143.

## Addition 1 — ORCH's answers to the open questions of REQ-126 (closed-trial guests, run G7ACQ-20261203-01 step 01), 2026-12-03

The recommendation is taken for every question: О1 REQ-116's description and criteria 1-2 get a one-phrase micro-amendment after this gate; О2 the existing `owner_identity` re-auth is reused; О3 at most 3 guest organisations; О4 no per-guest project limit in Sai, the owner sets the money limit on his API account and turns the AI on for a guest only for a showing (the 5-dollar cap of his request, decisions/0145 item 7); О5 a «Plan amendments» row in PROGRESS.md (written by ORCH now) records that ARCH §8.3 D18 and PLAN §4.8 item 14 are narrowed by decisions/0145 items 2-3 for closed-trial guests only; О6 no early withdrawal of an unused invite; О7 the AI is turned on for a guest only once the real `api` worker runs; О8 the closed-trial consent sentence is shown to the owner before the build and goes to the lawyer next to question 8 of the brief. REQ-126's code design starts after REQ-122 and REQ-123 are built on the work line.
- (REQ-126 gate pass 1, FAIL) one rework takes all seven findings: F1 every red guard named (TX-11 and `public/js/api.js`, RT-1, JPG-5, the orgs grant for the AI switch and the deletion step with MG-6, MG-7, RLS-5 and the RLS-2 writes entry, and the conditional INV-3, page lists and permission-matrix cases); F2 criterion 6 switches the guest's AI on before the deletion; F3 lock 2 described as it is (a `fake` worker with ALLOW_FAKE, refused in production); F4 the switch refusal names its code and status; F5 lock 1 tested for an UPDATE of `org_id` too; F6 the pg race says its rows are planted; F7 the one-phrase micro-amendment of REQ-116 (description, criteria 1-2, the post-deploy line) is made in the same step.
- (REQ-126 rework 01b) I2 is decided in the requirement, not left to the design: no tenant transaction may ever change `orgs.ai_allowed` (or the trial-guest mark) — only the platform role through the owner's switch; the grant is column-limited or a trigger refuses it, and a criterion tests that a guest's own session, a member and a tenant-settings transaction are each refused with the row unchanged. I1 (both places of the REQ-116 description amended), I3 (409 `not_trial_guest`), I4, I5 taken.
- (REQ-126 gate pass 2, FAIL on F8; the next pass is the last) **one means, chosen by ORCH now:** option (i) — `sai_app` gets a column grant `UPDATE (ai_allowed)` on `orgs` and nothing else on that table (no table-level UPDATE), plus a restrictive UPDATE policy on `orgs` that admits only the platform role. So no other column (name, kind, created_by, created_at, the trial-guest mark) can be updated by `sai_app` at all, and `ai_allowed` only under platform settings. Option (ii) is dropped. Row (13) says exactly what each guard sees under (i): MG-6 and RLS-5 read table-level privileges and stay unchanged; a new oracle reads the column privileges (`information_schema.column_privileges` or the column ACL) and pins exactly `UPDATE (ai_allowed)` for `sai_app` on `orgs`, red for a wider grant; MG-7's rule admits exactly that one column-grant line and both of its swap cases (lines 586-590 and 606-611) are named. Criterion 11 tests: an UPDATE of any other column of `orgs` is refused by privilege; an UPDATE of `ai_allowed` under tenant or worker settings changes 0 rows; under platform settings it succeeds.
