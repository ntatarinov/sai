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
