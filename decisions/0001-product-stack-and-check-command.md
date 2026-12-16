# 0001 — Product stack and one check command (PUBLIC-V1)

Status: **accepted** (ORCH, 2026-10-28, on the owner's words of 2026-10-27 in `docs/owner-requests/2026-10-27-public-launch-plan.md` «…готовый сайт продукт был публичным на vercel а потом мы переедем на другой хостинг и домен…» and the launch line appended to that file as the start word; the owner may cancel). Fills the row reserved since the start of the project.

## Question

Which stack and which one check command does product code outside `tools/` use (quality bar Q4)?

## Options

- A (chosen): a new top-level folder `app/`, one npm package, Node 22 and plain JavaScript with JSDoc checked by `tsc`, few pinned dependencies, host-specific code behind adapters.
- B (rejected): grow the product inside `tools/src/team/` and `tools/src/web/`; those are the owner's local tools (decision 0003, 0015, 0024) and are never deployed (decision 0092 item 8).

## Decision

1. All product code lives in the top-level folder `app/`, one npm package (ARCH §2).
2. The stack, the pinning rule and the one check command are those of ARCH §3: Node 22.x ≥ 22.23.4, JavaScript with JSDoc, `hono`, `@hono/node-server`, `pg`, PGlite, `zod`, `fflate`, `@anthropic-ai/sdk` in the worker only, `playwright-core`; dev: `typescript` for `tsc`, `eslint`, `prettier`. Each dependency is listed in the first `app/` requirement's design with licence and reason. `ignore-scripts=true`; any exception is named in that design and added here as an "Addition". CI `app.yml` is green before any deploy.
3. Host-specific code sits only behind the adapters of ARCH §3.
4. The results of spikes S1–S3 are appended here as "Addition".

## Why

Portability (the owner's words above), a small auditable surface, and Q4: product code cannot become `done` without one check command.

## Boundary

`tools/` keeps decision 0002; `check.yml` is unchanged; no done requirement changes. Narrows decision 0015 for product code of the public site (it no longer lives in `tools/src/team/`; the team core there remains the engine the worker runs).

## Basis

`docs/owner-requests/2026-10-27-public-launch-plan.md` (quoted above, with the launch line); quality bar Q4; decisions 0002, 0015; `docs/program/public-v1/ARCHITECTURE.md` §2, §3.

## Addition 2026-11-18 (ORCH, the design of M1.3, `decisions/0118` О15)

The pins of `app/` measured by the design `docs/design/REQ-108-109-app-skeleton.md` (section 5; each version at least 14 days old, the lockfile from npmjs only, made with `npm install --before`): runtime `hono` 4.13.16, `@hono/node-server` 2.1.6, `pg` 8.23.1 (the production tree 16 packages, MIT/ISC; `npm audit --omit=dev` empty on 2026-11-17); development `@electric-sql/pglite` 0.5.15, `typescript` 6.0.3, `@types/node` 22.20.5, `@types/pg` 8.23.1, and the eslint and prettier versions of `tools/`. The two `@types` packages are added to the list of allowed development dependencies. TypeScript 7.0.2 is not taken (measured: 15 errors from type-checking JavaScript inside node_modules). The browser-test tool of `app/` is `playwright-core` (`decisions/0118` О1), added with the first browser test of `app/` (R1.2) with its own Addition here.

## Addition 2026-11-21 (DOC-UPDATER, run `M1CODE-20261119-01`, step 10: the pin of `playwright-core`, REQ-111 criterion 11; `decisions/0118` О1, `0123` О10, `0124` О7 and О12)

The browser-test tool of `app/` is `playwright-core`, the dependency that the first line of this record lists in item 2 and that `decisions/0118` О1 said would be pinned here with its first browser test (the e2e tests of R1.2, `app/test/e2e/landing.test.js` and `stage.test.js`).

- **Pin.** `playwright-core` **1.64.1**, exact (no range), in `devDependencies` of `app/package.json` only (line 32); the lockfile entry is `node_modules/playwright-core` 1.64.1, `"dev": true`, resolved from `registry.npmjs.org`, `"license": "Apache-2.0"`, no `dependencies` key, no `hasInstallScript` flag (no package of this lockfile has one; `ignore-scripts=true` of `app/.npmrc` stays), `engines.node` ≥ 20 (Sai runs 22.23.4 or newer).
- **Age.** Published 2026-10-14T11:54:58Z (read from the npm registry by the design, fact F16, and again by RELEASE-VALIDATOR at step 9), 38 days before the release commit, over the 14 days of the pinning rule of item 2 and `decisions/0118`.
- **Why this tool and not the own kit.** Sai has its own pure-Node Chrome kit in `tools/test/e2e/kit/` (`decisions/0107`, `0108`) and it stays the tool of `tools/`. The kit refuses the address `localhost`, which the protected preview host of `app/` needs, so the browser tests of `app/` use `playwright-core` (`decisions/0118` О1; planned in `docs/program/public-v1/ARCHITECTURE.md` §3 and §18). Nothing in `tools/` imports it.
- **Where it is used.** Only the test side: the one import of the package is `app/test/fixtures/browser.js` (`chromium`, `errors`); the e2e tests and their helpers name it in type comments only. It is not imported by `app/server`, `app/api`, `app/public`, `app/scripts` or `app/worker`, so it is not in the production tree (`npm ci --omit=dev` does not install it). The package ships no browser: the test launches the Chrome of the machine (`channel: "chrome"`); on the GitHub runner the job `e2e` of `.github/workflows/app.yml` prints the Chrome path and version first and then runs `npm run test:e2e` (`decisions/0124` О7: Chrome 157.0.8103.78 at `/opt/google/chrome/chrome`, measured at step 6 of the run).
- **How it was proved.** On GitHub, on the snapshot `ci/m1-landing-4` (commit f4ac340): `app.yml` run 44908361054 success with the job `e2e` «# tests 15, # pass 15, # fail 0, # skipped 0, # todo 0»; `check.yml` run 44908360975 success on the same commit.
- **The static part of REQ-111 criterion 11, closed by a search** (read-only, on the working folder at the time of writing): `grep -n '"playwright-core"' app/package.json` prints one line, 32, `"playwright-core": "1.64.1",` (inside `devDependencies`, after `globals`, before `prettier`); the lockfile entry above is at lines 1034–1042; `grep -rn "from \"playwright-core\"" app --include=*.js --exclude-dir=node_modules` prints one line, `app/test/fixtures/browser.js:6`; `grep -rln "playwright-core" app/server app/api app/public app/scripts` prints nothing.
- **What was not run.** The check in a pruned shallow clone (`git clone --depth 1`, every path outside the list of `app.yml` removed, `cd app && npm ci && npm run check`) that criterion 11 names is **not run on the owner's Windows PC**, by the owner's rule that the check commands run on GitHub only. Its two things are covered otherwise: the checkouts of `app.yml` are shallow and ran green on GitHub (above), and RELEASE-VALIDATOR proved by a search that every file of `app/` reading a path outside `app/` reads one that the list holds (step 9, criterion 11). The pruned run itself stays to be made on a machine where it is allowed, or accepted by the owner as covered by the GitHub runs; this is recorded in the status comment of REQ-111.

Boundary: no code, test or requirement changes with this Addition; the records above are not rewritten.

## Addition 2026-11-30 (DOC-UPDATER, run `M2WORK-20261129-01`, step 10: the pin of `@anthropic-ai/sdk` for the worker and its transitive `fast-sha256` under the Unlicense; REQ-119 criterion 12; `decisions/0142` item 5, `decisions/0116` О14)

The worker of `app/` (REQ-119) calls the Messages API through the official SDK, the dependency that item 2 of this record names as «`@anthropic-ai/sdk` in the worker only».

- **Pin.** `@anthropic-ai/sdk` **1.8.0**, exact (no range), in `dependencies` of `app/package.json` (line 21); the lockfile entry `node_modules/@anthropic-ai/sdk` 1.8.0 is resolved from `registry.npmjs.org`, `"license": "Apache-2.0"`, with no install script (no package of the lockfile has `hasInstallScript`; `ignore-scripts=true` of `app/.npmrc` stays).
- **Age.** Published 2026-11-10T16:38:44Z (`npm view @anthropic-ai/sdk@1.8.0 time`, read by the design fact F13, by RELEASE-VALIDATOR at step 9 and again by DOC-UPDATER on 2026-11-30), 19 days before the code design of 2026-11-29, over the 14 days of the pinning rule of item 2 (1.9.0 was 13 days old then and not taken). The lockfile was made with `npm install --before=2026-11-15T00:00:00Z` (design 4.12).
- **What it brings.** Eight production packages, read from `app/package-lock.json`: `@anthropic-ai/sdk` 1.8.0 Apache-2.0, `@opentelemetry/api` 1.10.0 Apache-2.0, `json-schema-to-ts` 3.1.1 MIT, `@babel/runtime` 7.29.14 MIT, `ts-algebra` 2.0.0 MIT, `standardwebhooks` 1.1.1 MIT, `@stablelib/base64` 1.0.1 MIT and **`fast-sha256` 1.3.0 under the Unlicense** (published 2020-01-16T15:52:26Z by `npm view fast-sha256 time`; a dependency of `standardwebhooks`).
- **The licence exception.** The Unlicense is outside the allowed list of item 2 and ARCH §3 (MIT, ISC, BSD, Apache-2.0). It is allowed here for this one transitive package and this version, by `decisions/0142` item 5: the Unlicense puts the code in the public domain with no condition, so it adds no duty that the allowed licences do not; the package is not imported by Sai code, only by `standardwebhooks` inside the SDK; and the alternative, calling the API by hand-written `fetch`, is ruled out by REQ-119 criterion 12 and by the guidance for an official SDK. The licence test `app/test/unit/npmrc.test.js` (NPM-1) binds the direct dependencies, as `decisions/0116` О14 decided; a new transitive package outside the list needs its own Addition here.
- **Where it is used.** The one import is `app/worker/providers/api.js`; `app/server`, `app/api` and `app/public` never import it (`app/test/unit/import-boundaries.test.js`, guard row G9). `app/.vercelignore` keeps `worker/` and the Docker files out of the upload (`app/test/unit/vercel-config.test.js` green; `grep -nE '^!(worker|Dockerfile)' app/.vercelignore` prints nothing), so the SDK never runs on Vercel; it reaches the production tree of the worker image only (`app/Dockerfile.worker`, `npm ci --omit=dev`).
- **How it was proved.** On GitHub, on the snapshot `ci/m2work-3` (`7ce31b1`, its tree equal to the work line `71d28ad`): `app.yml` run 46337332270 success in all five jobs, its `check` job ran `npm audit --omit=dev --audit-level=high` with success; `check.yml` run 46337332230 success (`handoffs/M2WORK-20261129-01/step-09-release-validator.json`). No real model call was made: the api provider is tested on recorded answers only (G2, G6).

Boundary: no code, test or requirement changes with this Addition; the records above are not rewritten.

## Addition 2026-12-16 (DOC-UPDATER, run `M3BUILD-20261215-01`, step 10: the Claude Code CLI in the worker image and its licence; REQ-124 rule 9; `decisions/0136` О12, `decisions/0143` lane B О4, `decisions/0152` O4 and Addition 1)

The image of the worker (`app/Dockerfile.worker`) holds the Claude Code CLI, which the team engine starts in the mode `api`.

- **Pin.** `@anthropic-ai/claude-code` **2.1.332**, exact, with its platform package `@anthropic-ai/claude-code-linux-x64` of the same version, installed by one line `RUN npm install --global --ignore-scripts --no-audit --no-fund @anthropic-ai/claude-code@2.1.332` and a link to `/usr/local/bin/claude`. It is not a dependency of `app/package.json` and has no lock file.
- **Age.** Published 2026-11-24T22:06:38Z (`npm view @anthropic-ai/claude-code time`, design fact F19, read again by DOC-UPDATER on 2026-12-16), 21 days before the base of the run, over the 14 days of the pinning rule of item 2.
- **Integrity.** `CLAUDE_VERSION` and `CLAUDE_INTEGRITY` (the registry's `dist.integrity` of the wrapper and of the linux-x64 package) stand in `app/worker/config.js`; the docker job of `app.yml` compares them with the registry on every run. What the comparison does not close is the residual R7 of `docs/design/M3BUILD-build-handler.md`. The package is outside the `npm audit` step and outside Dependabot (residual R12).
- **Licence: proprietary, not one of the allowed four.** The wrapper's `license` field is «SEE LICENSE IN README.md», the platform package's is «SEE LICENSE IN LICENSE.md» (`npm view … license`, 2026-12-16). The wrapper's `LICENSE.md` reads «© Anthropic PBC. All rights reserved. Use is subject to the Legal Agreements outlined here: https://code.claude.com/docs/en/legal-and-compliance.»; its README points to Anthropic's Commercial Terms of Service and Privacy Policy. Read from the wrapper's tarball of 2.1.332, outside the project; the platform tarball was not downloaded. The list of item 2 and ARCH §3 (MIT, ISC, BSD, Apache-2.0) does not hold it.
- **Why it is allowed.** For this one CLI in the worker image, by `decisions/0136` О12 and `decisions/0143` lane B О4 (ORCH's decisions): the build runs on it, and no package under the allowed licences replaces it. It is not an exception from the quality bar.
- **What this Addition does not cover.** No job of `.github/workflows` pushes the image to a registry; publishing it or handing it to a third party would pass Anthropic's software on, and the terms must be read for that first. Builds for customers on it wait for the owner's gate G17 «Anthropic confirmation».
- **How it was proved.** On GitHub: `app.yml` run 49772207183 (`ci/m3build-mutants`, 76989ab; `app/`, `tools/` and `app.yml` equal to those of the released work), docker job green, with the version check and the list of long flags of the core; `-p` is not asserted by that step (release validation F5, `docs/issues/ISS-0175-*.md`). No real model call was made (G2, G6), and no paid run has happened.

Boundary: no code, test or requirement changes with this Addition; the records above are not rewritten.
