# ISS-0150 — Low points of security and privacy left by the run M2PROJ-20261124-01 (invitations, projects, owner board)

Серьёзность: LOW. Статус: open. Найдено: CODE-DESIGN-VALIDATOR (шаг 1b), SECURITY-REVIEWER (шаги 03, 03c, 03e), TEST-DESIGN-VALIDATOR (шаг 05c) и RELEASE-VALIDATOR (шаг 9b, список для DOC-UPDATER); заведено DOC-UPDATER, 2026-11-29T08:47:29Z, под следующим свободным номером (grep), run M2PROJ-20261124-01, шаг 10. Пункт планки: Q7, Q8. Точки заведены записью (Q14); ни одна не нарушает критерий.
Требования: REQ-116, REQ-117 (все критерии выполнены по записи RELEASE-VALIDATOR, шаг 9b); `decisions/0138` (Additions 1 и 3).

## Что не так

- **(a) N4, design gate step 1b.** Deleting an `org_owner` of an organisation that still has other members leaves that organisation without an owner (for M3; `decisions/0138` Addition 1).
- **(b) N5, design gate step 1b.** `app.purge_org` can be set by a statement run as the app role; the purge should later move into a SECURITY DEFINER function.
- **(c) F3, step 03.** The admin's list of deletion requests shows names and e-mail addresses with no audit row for the read (owner's question О6 chose reads of the card only).
- **(d) L1, step 03c.** `GET /api/admin/audit` still returns the full `target_id` and `details` to the platform admin, although the audit page shows neither.
- **(e) F6, step 05c.** The hidden username field of the re-auth form has no value and no name, so a password manager may save the password against an empty identity.
- **(f) Note, step 03e.** The active-only filter of the owner's card (the fix of 03d) means the real address of a disabled account no longer shows on the card. The owner confirms this choice (open owner question).

## Доказательство

`handoffs/M2PROJ-20261124-01/step-09b-release-validator.json` (summary.for_doc_updater.low_points_to_record_as_defects), and the step handoffs named at each point: the design gate 1b (`step-01b-code-design-validator.json`, N4 and N5), `step-03-security-reviewer.json` (F3), `step-03c-security-reviewer.json` (L1), `step-05c-test-design-validator.json` (F6), `step-03e-security-reviewer.json` (the note).

## Как исправить

1. (a) Refuse the deletion of the last `org_owner` while members remain, or hand the organisation over first (a decision for M3).
2. (b) Move the purge into a SECURITY DEFINER function so that the setting cannot be made from the app role; add a test.
3. (c) Write one audit row per read of the deletion-request list, or record the owner's decision that it is not needed.
4. (d) Return the same shape the page shows (no `target_id` and `details`), or document why the admin API keeps them.
5. (e) Give the hidden field the user name as its value and a name, with a test.
6. (f) The owner answers; then record the answer in the design of the card.

## Маршрут

WF-03, before the first invitation of anyone but the owner's own identities (G7 «б») or with M3, whichever comes first; LOW because only the owner's identities can be invited while G7 is «а».
