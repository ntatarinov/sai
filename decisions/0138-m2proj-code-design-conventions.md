# 0138 — ORCH's answers to the open questions of the M2.3 code design (REQ-116, REQ-117; run M2PROJ-20261124-01); the audit append of a tenant action

Status: **accepted** (ORCH, 2026-11-24, WF-02 step 1a, under the owner's delegation of technical decisions, decisions/0134; the owner can cancel each answer by a word).

## Question

CODE-DESIGNER wrote `docs/design/M2PROJ-invites-projects.md` (step 01 of the run M2PROJ-20261124-01) and listed ten open questions О1–О10 in `handoffs/M2PROJ-20261124-01/step-01-code-designer.json` (result.issues). It also settled О11 of decisions/0137 (C1).

## Decision

- **C1 (О11 of 0137), the audit append of a tenant action.** A tenant route that writes gets a «plan» stored beside its route row (`app/server/http/plan.js`). The pipeline runs the plan on the platform part of the one request transaction, appends the audit row the plan returns (organisation, actor and address taken from the session and the request, never from the plan), and only then switches to tenant settings and runs the handler under row-level security. One transaction, no way back from tenant to platform; the audit row, the project and the idea version commit together and roll back together. This is the rule for every later tenant route.
- **О1** The statements of projects live in `app/server/db/project-store.js` (the rule DBC-1 stays); `services/projects.js` orchestrates. REQ-117 criteria 3 and 9 name `services/projects.js` for the statements: a micro-amendment (REQ-ANALYST, then REQ-VALIDATOR, the form of decisions/0079 item 5) changes only the file names before step 2.
- **О2** Invite creation consumes the `owner_identity` re-auth purpose on every invite; a new purpose `user_delete` is added for account deletion.
- **О3** The owner types the name of a new client organisation on the invite; the admin invite names an existing organisation by the key `organisation` (`org_id` and `orgId` stay refused by the isolation suite).
- **О4** A minimal stage-transition table (20 of the 121 pairs); every other pair is refused with a stable code and unchanged state.
- **О5** Consent is accepted only in languages whose five sentences the served texts hold: kk is refused on production (G9).
- **О6** The audit page audits the card read only, not the board list.
- **О7** Stale unused invites are cleaned after 30 days; the e-mail is scrubbed from used invites on deletion.
- **О8** The platform admin's own deletion request is refused with 403.
- **О9** The client pages are functional forms on the existing styles. G21 (the owner's «похоже / не похоже») is asked on the screens of the UAT record before the deploy of M2.3, not before the push to `main` (decisions/0137 О6 stays: G21 comes with the client-facing pages).
- **О10** A small idea-edit form on the client project page is included.

## Basis

`handoffs/M2PROJ-20261124-01/step-01-code-designer.json` (result.issues); `docs/design/M2PROJ-invites-projects.md`; decisions/0100, 0127, 0134, 0135, 0136, 0137; REQ-116, REQ-117.

## Addition 1 — the design gate 1b (FAIL, P1-P3, N1-N7), 2026-11-24

CODE-DESIGN-VALIDATOR gave FAIL on three small edits of the design (`handoffs/M2PROJ-20261124-01/step-01b-code-design-validator.json`): P1 the replacement table (G2) misses RA-5 of `auth-reauth.test.js` (the two new re-auth purposes need their CASES); P2 the red-test list of sub-step B2 misses RLS-2, RLS-3 and the fixture rows of the two new tables; P3 step 9a of the pipeline (§4.4) must build the audit entry from the session first, take exactly `action`, `targetKind`, `targetId` and `details` from the plan, and throw a `TypeError` on any other key (test TP-5). The designer fixes them and the notes below, then a short pass 2:

- **N1** the lazy cleanup of stale invites runs from a platform route only; the RL-5 case goes through it.
- **N2, N3, N6, N7** fixed in the design (the M44 test names; the consent sentences are linted as the exception names them, also in the page tests; B5 and F4 are split into sub-steps that can be checked alone; the two wording slips).
- **N4** deleting an `org_owner` of an organisation that keeps other members can leave it without an owner: accepted for V1 (one membership per user; the platform admin invites every member) and recorded as a LOW defect for M3, not a requirement change.
- **N5** the purge setting stays settable by a statement run as the app role; the residual is named in the design and the post-deploy record; a SECURITY DEFINER purge function is a LOW defect for later.

## Addition 2 — the review gates of step 3 and 4, 2026-11-24

SECURITY-REVIEWER gave PASS (one medium, three low) and REVIEWER gave PASS (five low) on the code at e656e6c. ORCH has these fixed before the tests are written (rework 02b of BACKEND-DEV):

- **SEC F1 (medium)** `deleteAccount` removes every unused invite for the deleted account's e-mail (by `email_norm`), not only the ones it used, and the acceptance of an invite deletes the e-mail's other unused invites after the claim: no address stays in clear after a deletion and no old invite can create the account again. This is fixed before the G7 gate is ever flipped to «б».
- **SEC F2 (low)** N13 returns a mark («the platform») instead of the platform admin's user id and name as an author.
- **SEC F4 (low)** the purge refuses an organisation of kind `owner` (a guard in the store, with its test).
- **SEC F3 (low)** N5 lists names and e-mails to the admin with no audit row, as decisions/0138 О6 chose (only the card read is audited); recorded as a LOW defect, not changed now.
- **REVIEWER F1-F5 (low)** `keysOf` copied three times and the role list twice (the gate constant sits in `services/orgs.js`); the design text `planCreate(ctx, req)`; the `site.css` form rules beyond the design's list (the forms look slightly different from login and setup: covered by G21 at the UAT screens); the duplicate and unordered imports; helpers with no product caller (interface for the tests): recorded as LOW defects, not changed now.

## Addition 3 — the texts of the acceptance (step 8), 2026-11-28

UAT-RUNNER gave PASS on every flow (`docs/uat/M2PROJ-20261124-01.md`) and listed 16 text items under the owner's rule of 2026-11-29 «чтобы проект не был нейрослопом». ORCH has them fixed before G21, so the owner judges the real texts:

- **T-1** the audit page shows plain words: each action code has a short label in ru and en (a closed table in texts.js), the actor is «Владелец Sai» / «Клиент» (never the English words admin/user on a ru page), the target is its kind and a short reference, not a full id.
- **T-2** the gate refusal shown to the owner says what to do: tick that the invitation is for his own account (the G7 «а» rule), not «only the owner may invite».
- **T-3** every password field has a visible label.
- **T-4, T-5, T-8, T-14, T-15, T-16** plain wording: no word-for-word translation, the owner's card does not address him as «вы» in the labels, the consent tick is gender-neutral («Даю согласие» instead of «Да, я согласен»), one spelling «E-mail» in en, one name for the projects page, no vague «рабочий инструмент».
- **T-6, T-7** the stage strip shows the main path only; «Возвращено на доработку» and «В архиве» appear only when they are the current stage, not as steps; the first stage is «Новая заявка» on the client side, matching the board column «Новые».
- **T-11** after a deletion request the page says what happens next and hides the form.
- **T-12** the TOTP page shows only the action that applies.
- **T-13** the invitation link has a copy button and wraps at 390 px.
- **T-9, T-10** the consent sentences are fixed word for word by REQ-116; their wording goes to the owner and his lawyer as a question, not changed now.
- **M-3** a re-auth step that only asks for the code must not be recorded or counted as a failure: BACKEND-DEV checks it and fixes it if it is so.
- **M-2** the first real client needs the owner's G7 answer; it is his question in the report.

The changed texts are then read by a fresh reader without context (the pack form of decisions/0131) before the UAT re-check.

## Addition 4 — the fresh reader of the texts (step 08b), 2026-11-28

A fresh reader without context read all 38 screens (`docs/uat/M2PROJ-20261124-01.md`, section «Fresh reader of the texts after rework 02f»): 5 clear, 33 small fix, none unclear. ORCH has one more text round made before G21 (rework 02g), so the owner judges texts a person would write:

- the audit row «Пароль или код не подошёл» for a step that only asked for the code is gone with M-3 (no row is written any more);
- the banner says what is true: closed test, entry by invitation only, paid orders not yet taken (a client does place a request);
- the invite page names the field as the address the invitation was sent to and says what to do if unsure; the TOTP enrolment asks for the 6-digit code from the app (backup codes exist only after it);
- the owner's card labels the client's facts as what the client wants, and shows who the client is (the organisation name and the member's name and e-mail, platform admin only; the card read is already audited);
- the missing next steps: after the backup codes; on the empty board (go to «Приглашения»); the link's 7-day term; after a project is created (who acts now); that the client sees the owner's version signed «Команда Sai»; what the client can do until the deletion and that the request cannot be undone by the page; a warning before an admin deletion that the projects go too and it cannot be undone;
- the English buttons and labels in natural English (no Russian word order, no stray articles);
- the footer names Anthropic in the USA, as the consent does.

The consent sentences stay as REQ-116 fixes them; the reader's remarks on sentences 2 and 5 (technical words; the 15 days: of what; ru and en saying different things) go to the owner and his lawyer.

## Addition 5 — the banner of the released public pages, 2026-11-29

Rework 02g changed the shared banner key `test_mode`, which the released public pages (index, how, demo, examples, 404) also show and REQ-111 criterion 2 pins. A released public text changes only through its requirement and the owner's G21. So: the public pages keep `test_mode` as released; the pages of M2 (setup, login, reset, admin-totp, invite, account, projects, project-new, project and the admin pages) show a new key `test_mode_m2` with the new sentence («Sai в закрытом тесте: вход только по приглашению, платные заказы пока не принимаем.»). The footer of the M2 pages names Anthropic in the USA by a micro-amendment of REQ-117 (pending, so no released text changes). Whether the public banner should get the same sentence is a question for the owner.
