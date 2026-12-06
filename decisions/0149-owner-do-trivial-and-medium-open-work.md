# 0149 — The owner's request of 2026-12-06: do the trivial and the medium open work and finish it

Status: **accepted** (the owner's words, 2026-12-06, chat; ORCH's reading below).

## Owner's words (verbatim)

> Делай тривиальные задачи и средние. Заверши их если они есть

## Decision

1. **What the round takes.** The open defects that the team can fix without an owner word, a date or a
   new requirement:
   - the Medium defects ISS-0024, ISS-0025, ISS-0040 (the team engine: the files a check and a
     dependent task get), ISS-0057 (the README says there is no branch protection), ISS-0136 (the demo
     route and page; the split of `mountSurvey` is left out, see item 3) and ISS-0138 (decision 0025 W2
     and the test of a failure on the second file of a result set);
   - the Low remainders of AUD-003 (ISS-0172);
   - the Low defects that a read of all open defects finds trivial (a small change, no requirement
     change, no owner choice) or already fixed by later work. An already fixed defect is closed with the
     commit or the file that fixed it.
2. **How.** As `decisions/0148` item 2: a fixer agent with a regression test in its own clone, an
   independent review agent, the full checks on GitHub on a `ci/*` snapshot of the exact tree
   (`decisions/0130`), then `main` fast-forward (`decisions/0134` item 2). A requirement text that pins
   a wrong fact (REQ-030 criterion 5 for ISS-0057; REQ-014 and REQ-038 for the traces rules of ISS-0172)
   gets a micro-amendment in the same round, named in its status comment; the status stays.
3. **What stays out, and why.** ISS-0131 (a force push, the owner's word); ISS-0137 (the fixed versions
   may be pinned from 2026-12-12); ISS-0170 (item 2 is a requirement change, item 1 is a rule that
   already holds); ISS-0058, ISS-0097 and ISS-0045 (one design of `mask.js`; ISS-0097 waits for the
   owner's choice, `decisions/0102` item 35); the split of `mountSurvey` (ISS-0136) and the refactor
   items of ISS-0138 (a refactor with the whole e2e suite as the guard, not a fix); the Low defects that
   need a native speaker, the owner's look or a requirement change.

## Basis

The owner's chat message of 2026-12-06 quoted above; `decisions/0130`, `0134`, `0140` item 3 («дальше
сам делай»), `0148`; the open defects in `docs/issues/`.
