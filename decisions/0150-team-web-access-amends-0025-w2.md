# 0150 — The page of Sai Team needs the access link: an amendment of `decisions/0025` W2 after ISS-0122

Status: **accepted** (ORCH, 2026-12-06, round `decisions/0149`; ISS-0138 item ARCH-TEAM-01).

## What changes

`decisions/0025` W2 names as an accepted residual risk that any process on the computer can open
`GET /`, read the page key and read and change every project of Sai Team through the API. Since the
fix of ISS-0122 (commit 8d8b59b) this is no longer so:

1. **The page and every read need the access cookie of this start of the server.** Only the link
   `/?k=<access key>` that the start command prints sets it. A request without the cookie gets 401
   and no data; `GET /` without it gives no page key.
2. **A write needs, as before, `Host`, `Origin`, the JSON type and the page key** (W2 items 1-3 stay
   as written).
3. **The residual risk is narrower.** A process of this computer that does not see the printed link
   (the terminal of the start, the history of that terminal) cannot read the page key or the data. A
   process that runs as the same user and reads that terminal or the browser's cookies still can. A
   cookie is not tied to a port, so any other server on 127.0.0.1 that this browser opens receives the
   access cookie too and can use it while this start runs. The trust boundary stays the user of this
   computer, as for Pixel Office. Accounts stay a separate requirement (REQ-018).

The rest of `decisions/0025` stands. The header comment of `tools/src/web/server.js` and the design
`docs/design/REQ-011-team-web.md` (sections 2, 4.1-4.3 and 5.1) are brought to this text in the same
round.

## Basis

ISS-0122 «Закрыто» (commit 8d8b59b); ISS-0138 (AUD-002, ARCH-TEAM-01: «no decision amends W2»);
`decisions/0025` W2; `decisions/0149` item 1.
