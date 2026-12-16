# ISS-0175 — The build handler (REQ-124): shortfalls to close before the first paid run, and the Low points of its reviews

Серьёзность: LOW. Статус: open. Найдено: SECURITY-REVIEWER, REVIEWER, CODE-FIXER, RELEASE-VALIDATOR and REQ-VALIDATOR прогонов `M3BUILD-20261215-01` и `REQ124AMEND-20261216-01`; заведено DOC-UPDATER, 2026-12-16T11:36:22Z, шаг 10. Пункты планки: Q7, Q10, Q12.
Требования: REQ-124 (done 2026-12-16; none of the points makes a criterion unmet).

The severity is LOW because no real build runs today: nothing enqueues a build before M4 and there is no API key (G2, G6). Part A is judged again, and closed or accepted by name, **before the first paid run**.

## Что не так

### A. Before the first paid run

1. **Spend of a run still going after the 2 s stop bound never reaches the app's ledger.** After an abort the handler stops waiting for the engine after 2 s; a CLI that ignores SIGTERM is killed after 3 s, so its spend entry arrives after the hand-over, stays in the project journal and is not posted (`decisions/0152` Addition 11; design R14). Rule (7) of REQ-124 («exactly one spend entry») is not met for that entry. Related, R15: after the job's cap ended a job, the entries its post did not carry are only in the unbooked file under `logs/` of the worker home.
2. **A secret as a file or folder name with several further suffixes passes rule (9a)** (`<token>.min.js`, `v1.<token>.txt`; a token of three parts through dots inside a longer name, `<jwt>.module.css`) and goes into the manifest; the content is still scanned. A home path with escaped slashes in a JSON text is not found (`app/worker/build/scan.js`; review finding 5, security L4).
3. **The cut of a run on a changed guard can lag behind requests without contact.** «Without contact a turn can stand behind a rows flush and then a spend post, each up to REQUEST_TIMEOUT_MS (15 s), so the cut can come later than the sentence says. Measured with requests of 5 s: the stop was asked 3.4 s after the change. The guarded run starts no other process meanwhile.» (security L7).
4. **The CLI's confinement is not proved by behaviour:** that Read, Glob and Grep outside `work/` are refused by `--restricted` on the pinned 2.1.332 (security L3, the part that stays; R10).
5. **Whether the CLI starts in the mode `api` inside this container is not measured:** the user's home folder is read only and the engine environment sets no `CLAUDE_CONFIG_DIR` (security step 03, I2).
6. **The real key is in the build child** until the credential proxy (R3; the owner's question `decisions/0143` lane B О5).

### B. Low points, no time bound

- A tree whose files are all empty passes the scan, is uploaded and marked `ready`, then the job fails `invalid_output` because `bytes` < 1 (review finding 3).
- A correct script with an upper-case extension (`.JS`, `.MJS`) passes C2 and is reported `syntax_error` by C7 (review finding 4).
- C7: a `.js` file that is a valid classic script but not a valid module passes even when the page loads it with `type=module`; a `package.json` of `type: commonjs` or a folder `node_modules/` in the site makes a good ES module `syntax_error`; `type: module` does the same to a sloppy-mode classic script (fix round I3; code review pass 2, finding 2; design R2).
- A genuine `wa.me` link longer than 2 048 characters is refused as `external_url` (security pass 2, I1).
- `verifyGuardSync` in the pump stands outside a `try`: a throw would leave the engine running and the spend queue unemptied; not reachable with the product's check (security L6, review pass 3).
- A guard change made after `run()` ended, while the last posts are under way, is still answered `paused`; the loop verifies the guard before the next job.
- The gate hashes the guard file about ten times a second for the whole build and each pump turn adds reactions to two long-lived promises (review finding 7).
- `app.yml`: the integrity comparisons pass if both sides print nothing, and `if grep` passes on a missing file (review finding 8).
- `app.yml`, «The flags of the core are in the help of the CLI»: the step looks for long flags only, `-p` is not asserted (release validation F5; RELEASE-VALIDATOR checked `-p` itself on the published 2.1.332).
- The header of `app/worker/build/spend.js` does not name the third way an entry leaves the queue; under a umask such as 0077 every build ends `spec_tampered` (review finding 9).
- On an arm64 build host the link to the linux-x64 binary dangles and `ln` still exits 0 (security step 03, I1).
- The comment at `app/test/fixtures/jobs.js` line 48 («build is not a registered kind in M2») is outdated; left alone on purpose (REQ-VALIDATOR of the amendment, finding 3).

Not here: `payload.org_id` against the job row's organisation is a requirement of M4 (`docs/program/public-v1/PROGRESS.md`, «Plan amendments» and «Open problems»); the flaky tests of the run are `ISS-0083`, `ISS-0017` and `ISS-0174`.

## Доказательство

`handoffs/M3BUILD-20261215-01/`: `step-03-security-reviewer.json`, `step-03b-security-reviewer-r2.json`, `step-04-reviewer.json`, `step-04b-code-fixer-review.json`, `step-04c-reviewer-r2.json`, `step-05c-security-reviewer-r3.json`, `step-05d-reviewer-r3.json`, `step-09-release-validator.json`; `handoffs/REQ124AMEND-20261216-01/step-02-req-validator.json`; `decisions/0152` Additions 10-12; `docs/design/M3BUILD-build-handler.md` section 12.

## Как исправить

Part A: before the first paid run, one WF-02 or WF-03 run that closes points 1-5 (point 1: candidate, the next start of the worker posts the journal's unposted entries; point 2: test every dot-suffix cut of every segment) and records the owner's answer to point 6. Part B: with the next change of the files named; each fix with a case that fails before it (Q5).

## Маршрут

WF-03 (or WF-02 with its own requirement block for part A).
