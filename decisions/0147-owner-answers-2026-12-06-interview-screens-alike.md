# 0147 — The owner's answer of 2026-12-06: the interview and ТЗ screens «похоже», the design may change later

Status: **accepted** (the owner's words, 2026-12-06, chat).

## Question

After the design QA of run `M3IV-20261203-01` (step 07c PASS) ORCH asked the owner two things:

- G21 «похоже / не похоже» on the fourteen screens of `docs/uat/M3IV-20261203-01-g21/index.html`: the interview entry on the project page, the interview page, and the ТЗ, edit and comparison pages, each beside the nearest screen of the approved sample;
- whether the bottom bar of the interview page, with the button «Хватит — составьте ТЗ», should stay light in the dark theme on phones or turn dark.

## Owner's words (verbatim)

> да похоже , но возможно потом поменяем дизайн

## Decision

1. **G21 on the fourteen screens: «похоже».** He gave one word for the whole page. ORCH reads it as the answer for every screen of it, so G21 for REQ-122 and REQ-123 is in force. It does not cover the deploy, which stays his.
2. **«Возможно потом поменяем дизайн».** This is not a change request now. The release goes ahead with the screens as shown. A later design change of these pages starts as a new requirement, or a new section of `docs/design/M3IV-ui.md`, with its own G21. Nothing is redesigned without his word.
3. **The light bottom bar in the dark theme on phones.** He did not answer the second question. Under decisions/0140 item 3 («дальше сам делай») ORCH keeps it as built and as shown on the page he called «похоже». It is one of the places the page listed as not in the sample. It is easy to change later under item 2.
4. **Next.** RELEASE-VALIDATOR (WF-02 step 9) and DOC-UPDATER (step 10) of run `M3IV-20261203-01`. After them comes a full check on GitHub of the exact tree. Then `main` is pushed fast-forward, as authorized (decisions/0140, 0141).
5. **What it does not change.** The deploy, deletion of data or branches, G2 (real model runs, money), G6 (the API key) and G7 «б» stay his.

## Basis

The owner's chat message of 2026-12-06 quoted above; decisions/0140, 0141, 0146.
