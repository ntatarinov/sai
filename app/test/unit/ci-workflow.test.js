import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { migrate } from "../../server/db/migrate.js";
import { openPglite } from "../../server/db/pglite.js";
import { validatePayload } from "../../public/shared/ai/schemas.js";
import { createProjector } from "../../public/shared/office/project-events.js";
import { specSha256 } from "../../public/shared/spec/canonical.js";
import { buildPayload } from "../fixtures/ci/build-payload.js";
import { createStub, verifyRecord } from "../fixtures/ci/build-stub.js";
import { APP, readRoot, tempDir } from "../fixtures/helpers.js";

// REQ-108 criteria 11 and 12 (the checks of the docker job), REQ-109 criterion 6 (the smoke step) and REQ-111
// criteria 11 and 12 (the e2e job, the paths of the picker, the layout and the sim of the office, the demo
// step of the docker job; code design 4.13), REQ-115 guard row (3) (the docker step of the migration rows)
// and REQ-120 criterion 3 (the job migration-rehearsal; the code design M2AUTH, 6.3 and the guard edits A12,
// A13) and REQ-124 criterion 15 (the fake build of the docker job; the code design M3BUILD, 4.14, steps C-1 to
// C-11). Line rules over .github/workflows/app.yml.
//
// The named limit (the scope decided for this round by the session that leads the program in ORCH's role).
// The rules guard the forms an author writes in good faith; deliberate obfuscation is outside what text
// rules can read, and the SECURITY-REVIEWER reads every change for it. These forms are not read, each shown
// by one example:
// - shell indirection that names docker through a variable or a command: `D=docker; $D run alpine:3.20`,
//   or `"$(command -v docker)" run alpine:3.20`;
// - image tools other than docker: `podman run alpine:3.20`, `nerdctl run alpine:3.20`,
//   `skopeo copy docker://alpine:3.20 dir:x`, `crane pull alpine:3.20 x.tar`.

const PATHS = [
  "app/**",
  "docs/runbooks/**",
  "tools/package.json",
  "tools/src/team/**",
  "tools/src/pixel-office/mask.js",
  "tools/src/pixel-office/public/layout.js",
  "tools/src/pixel-office/public/office-sim.js",
  "tools/src/picker/**",
  "tools/src/node-floor.js",
  // M2.4 (guard row G19 of the code design M2WORK, F7): the files the import walk of the worker image reaches.
  "tools/src/platform-guard.js",
  "tools/src/pixel-office/public/schema.js",
  ".github/workflows/app.yml",
];

// The jobs of the file, in this order (REQ-111 criterion 11: e2e joins check, pg and docker; REQ-120
// criterion 3: migration-rehearsal stands after docker; e2e stays the last job).
const JOBS = ["check", "pg", "docker", "migration-rehearsal", "e2e"];

// The first step of the e2e job (decisions/0124 О7): it prints the path and the version of the Chrome that
// the browser tests open, so a runner without it is red at once.
const CHROME_STEP = [
  "- name: Chrome path and version",
  "run: ls -l /opt/google/chrome/chrome && /opt/google/chrome/chrome --version",
];

// The row of the fake build that the docker job waits for (REQ-124 criterion 15; the code design M3BUILD, 4.14,
// step C-7): status, demo, outcome, checks passed, checks total, spend rows, spent dollars. The sixth field is
// the number of engine runs of the build fixture; CIW-5 derives it from the fixture's plan.
const BUILD_ROW = "done|t|built|8|8|8|0.000000";

// A line that stands in more than one step is not searched for: it is the line right after the entry before it.
const EXIT_LINE = "exit 1";

// The steps of the docker job (REQ-108 criterion 12, REQ-109 criterion 6), each an exact line of the job,
// in this order: the build and `up --wait`, then every check of the running containers, the smoke last; then
// the worker container (REQ-119) and the fake build (REQ-124).
const DOCKER_STEPS = [
  ["docker build", "run: docker compose -f app/compose.yaml build"],
  ["docker up", "run: docker compose -f app/compose.yaml up -d --wait"],
  [
    "docker node -v",
    "run: docker compose -f app/compose.yaml exec -T web node -v",
  ],
  [
    "docker / 200",
    "curl -sS -o page.html -w '%{http_code}\\n' http://127.0.0.1:8080/ | grep -qx 200",
  ],
  ["docker / bytes", "cmp page.html app/public/index.html"],
  [
    "docker /nope 404",
    "curl -sS -o nope.html -w '%{http_code}\\n' http://127.0.0.1:8080/nope | grep -qx 404",
  ],
  ["docker /nope bytes", "cmp nope.html app/public/404.html"],
  [
    "docker uniform 404",
    `test "$(curl -sS http://127.0.0.1:8080/api/x/y)" = '{"error":"not_found"}'`,
  ],
  [
    "docker preview 307",
    `test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -H 'Host: localhost:8080' http://127.0.0.1:8080/x)" = "307 http://127.0.0.1:8080/x"`,
  ],
  [
    "docker demo questionnaire",
    `run: test "$(curl -sS -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8080/api/demo/questionnaire?lang=ru')" = "200"`,
  ],
  [
    "docker uid",
    'run: test "$(docker compose -f app/compose.yaml exec -T web id -u)" != "0"',
  ],
  // Every migration file is recorded, in name order: the names of app/db/migrations, read by the step itself
  // when it runs (REQ-115 guard row (3)).
  [
    "docker migration rows",
    `run: test "$(docker compose -f app/compose.yaml exec -T db psql -U postgres -d sai -Atc 'select name from schema_migrations order by name')" = "$(ls app/db/migrations | sort)"`,
  ],
  [
    "docker probe health",
    "curl -sS -o /dev/null http://127.0.0.1:8080/api/health",
  ],
  [
    "docker probe rows",
    `rows="$(docker compose -f app/compose.yaml exec -T db psql -U postgres -d sai -Atc "select usename from pg_stat_activity where datname = 'sai' and backend_type = 'client backend' and pid <> pg_backend_pid()")"`,
  ],
  ["docker probe sai_app_login", 'echo "$rows" | grep -qx sai_app_login'],
  [
    "docker probe no postgres",
    'if echo "$rows" | grep -qx postgres; then exit 1; fi',
  ],
  [
    "docker smoke",
    "run: node app/scripts/smoke.js --base http://127.0.0.1:8080 --preview http://localhost:8080",
  ],
  // The worker container (REQ-119 criterion 10; guard row G19 of the code design M2WORK, 4.11.4): the image built
  // in the job and run by its local tag only, a token made and masked in the run (blocks D1-D4), one fake job
  // done, then the checks of the running container, each with its positive control, and the removal.
  [
    "worker build",
    "run: docker build -f app/Dockerfile.worker -t sai-worker:ci .",
  ],
  [
    "worker compose config",
    'run: POSTGRES_PASSWORD=unused-on-worker-host APP_DB_PASSWORD=unused-on-worker-host SECRET_PEPPER=unused-on-worker-host SAI_WORKER_SECRETS_DIR="$RUNNER_TEMP/sai-secrets" docker compose -f app/compose.yaml --profile worker config worker --quiet',
  ],
  ["worker token folder", 'install -d -m 0700 "$RUNNER_TEMP/sai-secrets"'],
  [
    "worker token",
    `tok="swk_$(openssl rand 32 | base64 -w0 | tr '+/' '-_' | tr -d '=')"`,
  ],
  ["worker token mask", 'echo "::add-mask::$tok"'],
  ["worker token shape", `echo "$tok" | grep -qxE 'swk_[A-Za-z0-9_-]{43}'`],
  [
    "worker token hash",
    `hash="$(TOK="$tok" node -e 'const c = require("crypto"); process.stdout.write(c.createHmac("sha256", Buffer.from(process.env.SECRET_PEPPER, "base64url")).update("worker\\u0000" + process.env.TOK, "utf8").digest("hex"))')"`,
  ],
  ["worker hash mask", 'echo "::add-mask::$hash"'],
  ["worker hash shape", `echo "$hash" | grep -qxE '[0-9a-f]{64}'`],
  ["worker token env", 'echo "SAI_CI_WORKER_TOKEN=$tok" >> "$GITHUB_ENV"'],
  ["worker hash env", 'echo "SAI_CI_WORKER_HASH=$hash" >> "$GITHUB_ENV"'],
  [
    "worker token file",
    `(umask 077; printf '%s\\n' "$tok" > "$RUNNER_TEMP/sai-secrets/worker_token")`,
  ],
  ["worker token owner", 'sudo chown -R 1000:1000 "$RUNNER_TEMP/sai-secrets"'],
  [
    "worker seed",
    'run: docker compose -f app/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d sai -v token_hash="$SAI_CI_WORKER_HASH" -f - < app/test/fixtures/ci/worker-job.sql',
  ],
  [
    "worker start",
    'run: docker run -d --name sai-worker-ci --pull=never --network host --read-only --tmpfs /tmp --cap-drop ALL --security-opt=no-new-privileges:true --pids-limit 256 --mount type=volume,src=sai-worker-ci-home,dst=/var/lib/sai-worker -v "$RUNNER_TEMP/sai-secrets:/run/secrets/sai:ro" -e SAI_APP_URL=http://127.0.0.1:8080 -e NODE_ENV=test -e SAI_WORKER_MODE=fake -e SAI_WORKER_HOME=/var/lib/sai-worker -e SAI_WORKER_TOKEN_FILE=/run/secrets/sai/worker_token -e SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci',
  ],
  [
    "worker job done",
    `for i in $(seq 1 60); do test "$(docker compose -f app/compose.yaml exec -T db psql -U postgres -d sai -Atc "select j.status, j.demo, j.result->>'kind', (select count(*) from spend_ledger s where s.job_id = j.id and s.epoch = j.lease_epoch), (select coalesce(sum(s.usd), 0) from spend_ledger s where s.job_id = j.id) from jobs j where j.idempotency_key = 'ci:worker:1'")" = "done|t|question|1|0.000000" && exit 0; sleep 2; done`,
  ],
  ["worker job done exit", EXIT_LINE],
  [
    "worker running",
    `run: test "$(docker inspect -f '{{.State.Running}}' sai-worker-ci)" = "true"`,
  ],
  ["worker uid", 'run: test "$(docker exec sai-worker-ci id -u)" = "1000"'],
  ["worker tmp write", "docker exec sai-worker-ci touch /tmp/probe"],
  [
    "worker home owner",
    `test "$(docker exec sai-worker-ci sh -c 'stat -c %u "$HOME"')" = "1000"`,
  ],
  [
    "worker read-only root",
    `if docker exec sai-worker-ci sh -c 'touch "$HOME/probe"'; then exit 1; fi`,
  ],
  ["worker stop", "run: docker stop sai-worker-ci"],
  [
    "worker hardening",
    `run: test "$(docker inspect -f '{{json .HostConfig.CapDrop}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.SecurityOpt}} {{.HostConfig.PidsLimit}}' sai-worker-ci)" = '["ALL"] true ["no-new-privileges:true"] 256'`,
  ],
  [
    "worker env file",
    `docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' sai-worker-ci > "$RUNNER_TEMP/worker-env.txt"`,
  ],
  [
    "worker log file",
    'docker logs sai-worker-ci > "$RUNNER_TEMP/worker-log.txt" 2>&1',
  ],
  [
    "worker env control",
    `grep -qx 'SAI_WORKER_MODE=fake' "$RUNNER_TEMP/worker-env.txt"`,
  ],
  [
    "worker log control",
    `grep -qF '"event":"completed"' "$RUNNER_TEMP/worker-log.txt"`,
  ],
  [
    "worker no token in env",
    'if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/worker-env.txt"; then exit 1; fi',
  ],
  [
    "worker no token in log",
    'if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/worker-log.txt"; then exit 1; fi',
  ],
  [
    "worker core bridge",
    `out="$(docker run --rm --pull=never --entrypoint node sai-worker:ci -e 'import("./worker/core-bridge.js").then(async (m) => { console.log(Object.keys(m).sort().join(",")); console.log(Object.keys(await m.loadCore()).sort().join(",")); })')"`,
  ],
  [
    "worker core bridge names",
    `test "$out" = "$(printf '%s\\n%s' loadCore createEngine,createProject,findSecrets,maskSecrets,readEvents,readProject)"`,
  ],
  [
    "build pin version",
    `ver="$(node --input-type=module -e 'import { CLAUDE_VERSION } from "./app/worker/config.js"; process.stdout.write(CLAUDE_VERSION)')"`,
  ],
  [
    "build pin version env",
    'echo "SAI_CI_CLAUDE_VERSION=$ver" >> "$GITHUB_ENV"',
  ],
  [
    "build pin wrapper",
    `test "$(npm view "@anthropic-ai/claude-code@$ver" dist.integrity)" = "$(node --input-type=module -e 'import { CLAUDE_INTEGRITY } from "./app/worker/config.js"; process.stdout.write(CLAUDE_INTEGRITY.wrapper)')"`,
  ],
  [
    "build pin platform",
    `test "$(npm view "@anthropic-ai/claude-code-linux-x64@$ver" dist.integrity)" = "$(node --input-type=module -e 'import { CLAUDE_INTEGRITY } from "./app/worker/config.js"; process.stdout.write(CLAUDE_INTEGRITY.linux_x64)')"`,
  ],
  [
    "build cli version",
    `run: test "$(docker run --rm --pull=never --read-only --tmpfs /tmp --cap-drop ALL -e HOME=/tmp --entrypoint /usr/local/bin/claude sai-worker:ci --version | cut -d' ' -f1)" = "$SAI_CI_CLAUDE_VERSION"`,
  ],
  [
    "build cli help",
    'docker run --rm --pull=never --read-only --tmpfs /tmp --cap-drop ALL -e HOME=/tmp --entrypoint /usr/local/bin/claude sai-worker:ci --help > "$RUNNER_TEMP/claude-help.txt"',
  ],
  [
    "build cli flags",
    `flags="$(grep -o '"--[A-Za-z-]*"' tools/src/team/executors/claude-cli.js | tr -d '"' | sort -u)"`,
  ],
  ["build cli flags found", 'test -n "$flags"'],
  [
    "build cli flags listed",
    'for f in $flags --bare; do grep -qF -- "$f" "$RUNNER_TEMP/claude-help.txt"; done',
  ],
  [
    "build stub start",
    'nohup node app/test/fixtures/ci/build-stub.js --listen 127.0.0.1:18081 --target http://127.0.0.1:8080 --record "$RUNNER_TEMP/build-stub.jsonl" > "$RUNNER_TEMP/build-stub.log" 2>&1 &',
  ],
  ["build stub pid", 'echo "$!" > "$RUNNER_TEMP/build-stub.pid"'],
  [
    "build stub up",
    "for i in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:18081/stub/health && exit 0; sleep 1; done",
  ],
  ["build stub up exit", EXIT_LINE],
  [
    "build seed",
    'run: docker compose -f app/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d sai -v payload="$(node app/test/fixtures/ci/build-payload.js)" -f - < app/test/fixtures/ci/build-job.sql',
  ],
  [
    "build worker start",
    'run: docker run -d --name sai-worker-build-ci --pull=never --network host --read-only --tmpfs /tmp --cap-drop ALL --security-opt=no-new-privileges:true --pids-limit 256 --mount type=volume,src=sai-worker-build-ci-home,dst=/var/lib/sai-worker -v "$RUNNER_TEMP/sai-secrets:/run/secrets/sai:ro" -e SAI_APP_URL=http://127.0.0.1:18081 -e NODE_ENV=test -e SAI_WORKER_MODE=fake -e SAI_WORKER_HOME=/var/lib/sai-worker -e SAI_WORKER_TOKEN_FILE=/run/secrets/sai/worker_token -e SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci',
  ],
  [
    "build done",
    `for i in $(seq 1 90); do test "$(docker compose -f app/compose.yaml exec -T db psql -U postgres -d sai -Atc "select j.status, j.demo, j.result->>'outcome', j.result->'checks'->>'passed', j.result->'checks'->>'total', (select count(*) from spend_ledger s where s.job_id = j.id), (select coalesce(sum(s.usd), 0) from spend_ledger s where s.job_id = j.id) from jobs j where j.idempotency_key = 'ci:build:1'")" = "${BUILD_ROW}" && exit 0; sleep 2; done`,
  ],
  ["build done exit", EXIT_LINE],
  [
    "build stub verify",
    'run: node app/test/fixtures/ci/build-stub.js --verify "$RUNNER_TEMP/build-stub.jsonl"',
  ],
  [
    "build spec file",
    `test "$(docker exec sai-worker-build-ci sh -c 'stat -c "%u %a %h" /var/lib/sai-worker/orgs/c2000000-0000-4000-8000-000000000001/*/work/SPEC.md')" = "1000 444 1"`,
  ],
  [
    "build site file",
    "docker exec sai-worker-build-ci sh -c 'test -f /var/lib/sai-worker/orgs/c2000000-0000-4000-8000-000000000001/*/work/site/index.html'",
  ],
  ["build uid", 'test "$(docker exec sai-worker-build-ci id -u)" = "1000"'],
  [
    "build hardening",
    `test "$(docker inspect -f '{{json .HostConfig.CapDrop}} {{.HostConfig.ReadonlyRootfs}} {{json .HostConfig.SecurityOpt}} {{.HostConfig.PidsLimit}}' sai-worker-build-ci)" = '["ALL"] true ["no-new-privileges:true"] 256'`,
  ],
  [
    "build env file",
    `docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' sai-worker-build-ci > "$RUNNER_TEMP/build-env.txt"`,
  ],
  [
    "build log file",
    'docker logs sai-worker-build-ci > "$RUNNER_TEMP/build-log.txt" 2>&1',
  ],
  [
    "build env control",
    `grep -qx 'SAI_WORKER_MODE=fake' "$RUNNER_TEMP/build-env.txt"`,
  ],
  [
    "build log control",
    `grep -qF '"event":"completed"' "$RUNNER_TEMP/build-log.txt"`,
  ],
  [
    "build no token in env",
    'if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/build-env.txt"; then exit 1; fi',
  ],
  [
    "build no token in log",
    'if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/build-log.txt"; then exit 1; fi',
  ],
  [
    "build no token in record",
    'if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/build-stub.jsonl"; then exit 1; fi',
  ],
  [
    "build no token in stub log",
    'if grep -qF "$SAI_CI_WORKER_TOKEN" "$RUNNER_TEMP/build-stub.log"; then exit 1; fi',
  ],
  ["worker remove", "- name: Remove the worker"],
  [
    "worker remove container",
    "if docker container inspect sai-worker-ci > /dev/null 2>&1; then docker rm -f sai-worker-ci; fi",
  ],
  [
    "worker remove volume",
    "if docker volume inspect sai-worker-ci-home > /dev/null 2>&1; then docker volume rm sai-worker-ci-home; fi",
  ],
  ["build remove", "- name: Remove the build worker and the stub"],
  [
    "build remove stub",
    'if [ -f "$RUNNER_TEMP/build-stub.pid" ]; then kill "$(cat "$RUNNER_TEMP/build-stub.pid")"; fi',
  ],
  [
    "build remove container",
    "if docker container inspect sai-worker-build-ci > /dev/null 2>&1; then docker rm -f sai-worker-build-ci; fi",
  ],
  [
    "build remove volume",
    "if docker volume inspect sai-worker-build-ci-home > /dev/null 2>&1; then docker volume rm sai-worker-build-ci-home; fi",
  ],
];

// The one narrow exception of rule (1) (guard row G20 of the code design M2WORK, F24): the image of the worker,
// built in the same job by this line before it is run, is run by its local tag with `--pull=never`.
const LOCAL_TAG = "sai-worker:ci";
const LOCAL_BUILD = "docker build -f app/Dockerfile.worker -t sai-worker:ci .";

// The steps of the job migration-rehearsal (REQ-120 criterion 3; the code design M2AUTH, 6.3): the 18 kinds,
// in this order. Each kind is one step of the job that holds these lines (exact trimmed lines, or a pattern)
// in this order; a kind that is missing, out of place or changed is red with its label. The passwords are
// made in the run and masked before they reach GITHUB_ENV; the database addresses stand only in the
// environment of the commands, never as an argument of db-verify; the dump is removed at the end, also after
// a failure (`if: always()`).
/** @type {Array<[string, Array<string | RegExp>]>} */
const REHEARSAL_STEPS = [
  [
    "rehearsal passwords",
    [
      "for name in POSTGRES_PASSWORD APP_DB_PASSWORD SECRET_PEPPER; do",
      'pw="$(openssl rand -hex 32)"',
      'echo "::add-mask::$pw"',
      'echo "$name=$pw" >> "$GITHUB_ENV"',
    ],
  ],
  [
    "rehearsal postgres",
    [
      /^docker run -d --name sai-reh -e POSTGRES_PASSWORD -p 127\.0\.0\.1:5433:5432 postgres:17@sha256:[0-9a-f]{64}$/,
      "for i in $(seq 1 60); do docker exec sai-reh pg_isready -U postgres -d postgres -h 127.0.0.1 && exit 0; sleep 1; done",
      "exit 1",
    ],
  ],
  [
    "rehearsal databases",
    [
      "docker exec sai-reh createdb -U postgres a",
      "docker exec sai-reh createdb -U postgres b",
    ],
  ],
  [
    "rehearsal previous set",
    [
      'mkdir "$RUNNER_TEMP/prev"',
      'for name in $(ls app/db/migrations | sort | head -n -1); do cp "app/db/migrations/$name" "$RUNNER_TEMP/prev/$name"; done',
    ],
  ],
  [
    "rehearsal migrate A",
    [
      "working-directory: app",
      'run: MIGRATIONS_DIR="$RUNNER_TEMP/prev" DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/a" node server/db/migrate.js',
    ],
  ],
  [
    "rehearsal seed A",
    [
      'for name in $(ls "$RUNNER_TEMP/prev" | sort); do',
      'docker exec -i sai-reh psql -v ON_ERROR_STOP=1 -U postgres -d a -f - < "app/test/fixtures/rehearsal/$name"',
    ],
  ],
  ["rehearsal openssl", ["run: docker exec sai-reh openssl version"]],
  [
    "rehearsal pg_dump",
    [
      "run: docker exec sai-reh pg_dump --format=custom --no-owner --no-acl -U postgres -d a -f /tmp/a.dump",
    ],
  ],
  [
    "rehearsal pg_restore",
    [
      "run: docker exec sai-reh pg_restore --no-owner --no-acl -U postgres -d b /tmp/a.dump",
    ],
  ],
  [
    "rehearsal db-verify same",
    [
      "working-directory: app",
      'run: SAI_VERIFY_A_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/a" SAI_VERIFY_B_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/b" node scripts/db-verify.js',
    ],
  ],
  [
    "rehearsal migrate B",
    [
      "working-directory: app",
      'run: DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/b" node server/db/migrate.js',
    ],
  ],
  [
    "rehearsal seed B",
    [
      'name="$(ls app/db/migrations | sort | tail -n 1)"',
      'docker exec -i sai-reh psql -v ON_ERROR_STOP=1 -U postgres -d b -f - < "app/test/fixtures/rehearsal/$name"',
    ],
  ],
  [
    "rehearsal db-verify previous",
    [
      "working-directory: app",
      'run: SAI_VERIFY_A_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/a" SAI_VERIFY_B_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/b" node scripts/db-verify.js --previous-schema',
    ],
  ],
  [
    "rehearsal every table filled",
    [
      /^run: docker exec sai-reh psql -v ON_ERROR_STOP=1 -U postgres -d b -c 'do \$do\$ [^']* end \$do\$'$/,
    ],
  ],
  [
    "rehearsal start app",
    [
      "working-directory: app",
      'NODE_ENV=production PORT=18080 HOST=127.0.0.1 DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/b" APP_ORIGIN=http://127.0.0.1:18080 PREVIEW_ORIGIN=http://localhost:18080 nohup node server/node-main.js > "$RUNNER_TEMP/app.log" 2>&1 &',
      'echo "$!" > "$RUNNER_TEMP/app.pid"',
    ],
  ],
  [
    "rehearsal selfcheck",
    [
      "for i in $(seq 1 30); do",
      `if curl -fsS http://127.0.0.1:18080/api/health | grep -q '"role":"ok"'; then exit 0; fi`,
      "sleep 1",
      "done",
      "exit 1",
    ],
  ],
  [
    "rehearsal smoke",
    [
      "working-directory: app",
      "run: node scripts/smoke.js --base http://127.0.0.1:18080 --preview http://localhost:18080",
    ],
  ],
  [
    "rehearsal stop and remove",
    [
      "if: always()",
      'if [ -f "$RUNNER_TEMP/app.pid" ]; then kill "$(cat "$RUNNER_TEMP/app.pid")"; fi',
      "if docker inspect sai-reh > /dev/null 2>&1; then docker exec sai-reh rm -f /tmp/a.dump; docker rm -f sai-reh; fi",
    ],
  ],
];

/**
 * The steps of a job: the trimmed lines of each `- ` entry under `steps:` (the leading `- ` removed), blank
 * lines left out.
 * @param {string} body
 * @returns {string[][]}
 */
export const stepsOf = (body) =>
  body
    .split(/^ {6}(?=- )/m)
    .slice(1)
    .map((s) =>
      s
        .split("\n")
        .map((l) => l.trim().replace(/^- /, ""))
        .filter(Boolean),
    );

/**
 * The labels of REHEARSAL_STEPS whose step the job does not hold, in order.
 * @param {string[][]} steps
 * @returns {string[]}
 */
export function rehearsalFindings(steps) {
  const out = [];
  let at = -1;
  /** @param {string[]} lines @param {Array<string | RegExp>} want */
  const holds = (lines, want) => {
    let k = -1;
    for (const w of want) {
      const i = lines.findIndex(
        (l, j) => j > k && (typeof w === "string" ? l === w : w.test(l)),
      );
      if (i < 0) return false;
      k = i;
    }
    return true;
  };
  for (const [label, want] of REHEARSAL_STEPS) {
    const i = steps.findIndex((s, j) => j > at && holds(s, want));
    if (i < 0) out.push(label);
    else at = i;
  }
  return out;
}

// The options of `docker run`, `docker create` and `docker pull` that take no value (Docker's CLI
// reference, read, not measured). Any other option is read as taking the next word, so the word read as
// the image is the first word that no option takes.
const DOCKER_RUN_FLAGS = [
  "-d",
  "--detach",
  "-i",
  "--interactive",
  "-t",
  "--tty",
  "-P",
  "--publish-all",
  "-q",
  "--quiet",
  "--rm",
  "--init",
  "--privileged",
  "--read-only",
  "--no-healthcheck",
  "--oom-kill-disable",
  "--disable-content-trust",
  "--sig-proxy",
];
const DOCKER_PULL_FLAGS = [
  "-a",
  "--all-tags",
  "-q",
  "--quiet",
  "--disable-content-trust",
];
// A word shaped like an image with a tag and no digest (`alpine:3.20`, `localhost:5000/x:1`).
const UNPINNED =
  /^(?:[a-z0-9.-]+(?::[0-9]+)?\/)?[a-z0-9][a-z0-9._/-]*:[A-Za-z0-9][\w.-]*$/;

/**
 * The word of the arguments of `docker run`, `create` or `pull` that Docker reads as the image, or "".
 * @param {string} command
 * @param {string} args
 */
export function dockerImageOf(command, args) {
  const flags = command === "pull" ? DOCKER_PULL_FLAGS : DOCKER_RUN_FLAGS;
  const words = args
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/^["']+|["']+$/g, ""));
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("-")) return w;
    if (w.includes("=")) continue;
    const cluster =
      /^-[A-Za-z]+$/.test(w) &&
      [...w.slice(1)].every((c) => flags.includes(`-${c}`));
    if (!flags.includes(w) && !cluster) i++;
  }
  return "";
}

/** @param {string} text */
export function jobsOf(text) {
  const lines = text.split("\n");
  const at = lines.indexOf("jobs:");
  /** @type {Record<string, string>} */
  const jobs = {};
  let name = "";
  for (const l of lines.slice(at + 1)) {
    const m = /^ {2}([a-z][a-z0-9_-]*):$/.exec(l);
    if (m) {
      name = m[1];
      jobs[name] = "";
    } else if (name && (l.startsWith("    ") || l.trim() === ""))
      jobs[name] += `${l}\n`;
    else if (name && /^\S/.test(l)) break;
  }
  return jobs;
}

/** @param {string} text @returns {string[]} */
export function ciFindings(text) {
  const out = [];
  const lines = text.split("\n");
  const indent = (/** @type {string} */ l) => l.length - l.trimStart().length;
  /** The lines of the block under the exact line `head`, trimmed, blank lines left out. */
  const block = (/** @type {string} */ head) => {
    const i = lines.indexOf(head);
    if (i < 0) return [];
    const acc = [];
    for (const l of lines.slice(i + 1)) {
      if (l.trim() === "") continue;
      if (indent(l) <= indent(head)) break;
      acc.push(l.trim());
    }
    return acc;
  };
  /** The entries of the block under the exact line `head`: its lines indented less than `child`. */
  const entries = (/** @type {string} */ head, /** @type {number} */ child) => {
    const i = lines.indexOf(head);
    if (i < 0) return [];
    const acc = [];
    for (const l of lines.slice(i + 1)) {
      if (l.trim() === "" || l.trim().startsWith("#")) continue;
      if (indent(l) <= indent(head)) break;
      if (indent(l) < child) acc.push(l.trim());
    }
    return acc;
  };
  // The only trigger is push: one `on:` block whose only entry is `push:`, and push has exactly the
  // branches and the paths (a `tags:` beside them would run on any tag).
  if (
    lines.filter((l) => /^["']?on["']?\s*:/.test(l)).length !== 1 ||
    JSON.stringify(entries("on:", 4)) !== '["push:"]'
  )
    out.push("trigger");
  if (JSON.stringify(entries("  push:", 6)) !== '["branches:","paths:"]')
    out.push("push keys");
  if (
    JSON.stringify(block("    branches:")) !==
    JSON.stringify(["- main", '- "ci/**"'])
  )
    out.push("branches");
  if (
    JSON.stringify(block("    paths:")) !==
    JSON.stringify(PATHS.map((p) => `- "${p}"`))
  )
    out.push("paths");
  if (
    JSON.stringify(block("permissions:")) !== JSON.stringify(["contents: read"])
  )
    out.push("permissions");
  if (/^ {4}permissions:/m.test(text)) out.push("job permissions");
  for (const bad of ["pull_request_target", "secrets.", "${{ github.event"])
    if (text.includes(bad)) out.push(`text ${bad}`);
  for (const m of text.matchAll(/uses:\s*(\S+)/g))
    if (!/@[0-9a-f]{40}$/.test(m[1])) out.push(`uses ${m[1]}`);
  // Every image by digest, by five rules. The docker rules read the text with its shell line continuations
  // joined. (1) Each `docker run`, `create` and `pull` command (also as `docker image …` or `docker
  // container …`, after global options such as `--debug`, and with the word `docker` quoted): the word
  // Docker reads as the image carries `@sha256:`, some word does, and no word is an image with a tag and no
  // digest. (2) Each value of an `image:` or `container:` key (a job container or a service), the key
  // quoted or not, in block or flow style (`{ image: … }`). (3) Kept from the first step: every
  // other `postgres:<tag>` or `node:<tag>` text, such as a `--build-arg` of `docker buildx`. (4) Every
  // `--build-arg` value shaped like an image with a tag, quoted or not. (5) The image of every line of an
  // inline Dockerfile (a heredoc or an `echo` fed to `docker build -`): each word after `FROM` (and an
  // optional `--platform=…`), and after `from` in any letter case at the start of a line or right after a
  // quote, carries `@sha256:`, and so does every `docker-image://` source of a build context; after `from`
  // elsewhere, a word shaped like an image with a tag is red. Rules (4) and (5) read the joined text twice:
  // as it is, and with the quoting of bash removed (a `$` before a quote, a `\` before a character, every
  // quote), so a word that bash joins again (`"BASE"=alpine:3.20`, `al"pine:3.20"`, `$'alpine:3.20'`,
  // `alpine\:3.20`, `"FROM" "alpine:3.20"`) is read as the word docker gets.
  const joined = text.replace(/\\\n\s*/g, " ");
  const unquoted = joined.replace(/\$(?=["'])|\\(?=\S)|["']/g, "");
  // The one exception (guard row G20): a `docker run` (not create, not pull) whose image word is exactly the
  // local tag, one of whose words is exactly `--pull=never`, and whose job holds the build line of that tag
  // before it, is excused from (1a) and (1b); (1c) skips exactly one word, the first equal to the tag, and
  // reads every other word of the command.
  const jobStarts = [...joined.matchAll(/^ {2}[a-z][a-z0-9_-]*:$/gm)].map(
    (j) => j.index ?? 0,
  );
  const builtBefore = (/** @type {number} */ at) => {
    const start = Math.max(0, ...jobStarts.filter((s) => s < at));
    return joined
      .slice(start, at)
      .split("\n")
      .some((l) => [LOCAL_BUILD, `run: ${LOCAL_BUILD}`].includes(l.trim()));
  };
  for (const m of joined.matchAll(
    /\bdocker["']?\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*(?:(?:image|container)\s+)?(run|create|pull)\b([^\n;&|]*)/g,
  )) {
    const words = m[2]
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.replace(/^["']+|["']+$/g, ""));
    if (
      m[1] === "run" &&
      dockerImageOf(m[1], m[2]) === LOCAL_TAG &&
      words.includes("--pull=never") &&
      builtBefore(m.index ?? 0)
    ) {
      const rest = [...words];
      rest.splice(rest.indexOf(LOCAL_TAG), 1);
      if (rest.some((w) => UNPINNED.test(w)))
        out.push(`image of docker ${m[1]}`);
      continue;
    }
    if (
      !/@sha256:[0-9a-f]{64}$/.test(dockerImageOf(m[1], m[2])) ||
      !/(^|\s)[^\s=]+@sha256:[0-9a-f]{64}(?=\s|$)/.test(m[2]) ||
      m[2]
        .split(/\s+/)
        .some((w) => UNPINNED.test(w.replace(/^["']+|["']+$/g, "")))
    )
      out.push(`image of docker ${m[1]}`);
  }
  for (const m of text.matchAll(
    /(?:^\s*(?:-\s+)?|[{,]\s*)["']?(?:image|container)["']?\s*:[ \t]*([^\s,{}][^\n]*?)\s*(?=$|,|\})/gm,
  ))
    if (!/@sha256:[0-9a-f]{64}["']?$/.test(m[1])) out.push(`image ${m[1]}`);
  for (const m of joined.matchAll(/\b(postgres|node):[A-Za-z0-9][^\s"']*/g))
    if (!/@sha256:[0-9a-f]{64}$/.test(m[0])) out.push(`image ${m[0]}`);
  for (const read of [joined, unquoted]) {
    for (const m of read.matchAll(
      /--build-arg[=\s]+["']?[A-Za-z_][A-Za-z0-9_]*=["']?([^\s"']+)/g,
    ))
      if (UNPINNED.test(m[1])) out.push(`image ${m[1]}`);
    for (const m of [
      ...read.matchAll(
        /(?:^|[\s"'])FROM\s+(?:--platform=\S+\s+)?([^\s"';&|)]+)/gm,
      ),
      ...read.matchAll(
        /(?:^[ \t]*|["'][ \t]*)from[ \t]+(?:--platform=\S+[ \t]+)?([^\s"';&|)]+)/gim,
      ),
      ...read.matchAll(/docker-image:\/\/([^\s"',;&|)]+)/g),
    ])
      if (!/@sha256:[0-9a-f]{64}$/.test(m[1])) out.push(`image ${m[1]}`);
    for (const m of read.matchAll(
      /(?:^|[\s"'])from\s+(?:--platform=\S+\s+)?([^\s"';&|)]+)/gim,
    ))
      if (UNPINNED.test(m[1])) out.push(`image ${m[1]}`);
  }
  const jobs = jobsOf(text);
  if (JSON.stringify(Object.keys(jobs)) !== JSON.stringify(JOBS))
    out.push("jobs");
  for (const [name, body] of Object.entries(jobs)) {
    if (!/^ {4}timeout-minutes: \d+$/m.test(body)) out.push(`${name} timeout`);
    const versions = [...body.matchAll(/node-version: "([^"]*)"/g)].map(
      (m) => m[1],
    );
    if (versions.length === 0) out.push(`${name} setup-node`);
    for (const v of versions) {
      const m = /^22\.(\d+)\.(\d+)$/.exec(v);
      if (!m || Number(m[1]) < 23 || (Number(m[1]) === 23 && Number(m[2]) < 4))
        out.push(`${name} node-version ${v}`);
    }
    if (!/run: node -v$/m.test(body)) out.push(`${name} node -v`);
  }
  const check = jobs.check ?? "";
  if (!/working-directory: tools\n\s+run: npm ci\n/.test(check))
    out.push("check tools npm ci");
  for (const step of [
    "npm ci",
    "npm run check",
    "npm audit --omit=dev --audit-level=high",
  ])
    if (
      !new RegExp(
        `working-directory: app\\n\\s+run: ${step.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n`,
      ).test(check)
    )
      out.push(`check app ${step}`);
  if (
    !/run: npm run test:pg\n/.test(jobs.pg ?? "") ||
    !/postgres:17@sha256:[0-9a-f]{64}/.test(jobs.pg ?? "")
  )
    out.push("pg job");
  // The e2e job: its first step is the Chrome line, and it installs with `npm ci` and runs
  // `npm run test:e2e`, each in app/, in this order.
  const e2e = jobs.e2e ?? "";
  const e2eSteps = e2e
    .split(/^ {6}(?=- )/m)
    .slice(1)
    .map((s) =>
      s
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    );
  if (JSON.stringify(e2eSteps[0]) !== JSON.stringify(CHROME_STEP))
    out.push("e2e chrome step");
  const e2eRun = (/** @type {string} */ command) =>
    e2e.search(
      new RegExp(
        `working-directory: app\\n\\s+run: ${command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n`,
      ),
    );
  if (e2eRun("npm ci") < 0) out.push("e2e npm ci");
  if (e2eRun("npm run test:e2e") < 0) out.push("e2e npm run test:e2e");
  if (e2eRun("npm ci") >= 0 && e2eRun("npm run test:e2e") < e2eRun("npm ci"))
    out.push("e2e order");
  // The steps of the docker job, in order; a step that is missing or out of place is red with its label.
  const docker = (jobs.docker ?? "").split("\n").map((l) => l.trim());
  let at = -1;
  for (const [label, line] of DOCKER_STEPS) {
    let i = docker.indexOf(line, at + 1);
    if (line === EXIT_LINE && i !== at + 1) i = -1;
    if (i < 0) out.push(label);
    else at = i;
  }
  // The removal of the worker runs also after a failure: `if: always()` is the line right after its name.
  const removal = docker.indexOf("- name: Remove the worker");
  if (removal < 0 || docker[removal + 1] !== "if: always()")
    out.push("worker remove always");
  const buildRemoval = docker.indexOf(
    "- name: Remove the build worker and the stub",
  );
  if (buildRemoval < 0 || docker[buildRemoval + 1] !== "if: always()")
    out.push("build remove always");
  // The job migration-rehearsal: its install in app/ before its first step on the database, its 18 kinds of
  // steps in order, and the one image, that of the pg job.
  const rehearsal = jobs["migration-rehearsal"] ?? "";
  const install = rehearsal.search(/working-directory: app\n\s+run: npm ci\n/);
  if (install < 0 || install > rehearsal.indexOf("sai-reh"))
    out.push("rehearsal npm ci");
  out.push(...rehearsalFindings(stepsOf(rehearsal)));
  const pgImage = (jobs.pg ?? "").match(/postgres:17@sha256:[0-9a-f]{64}/)?.[0];
  const images = [
    ...rehearsal.matchAll(/(?:^|\s)(postgres:[^\s"'$/][^\s"']*)/g),
  ].map((m) => m[1]);
  if (!pgImage || images.length !== 1 || images[0] !== pgImage)
    out.push("rehearsal image");
  if (/\|\||continue-on-error|set \+e/.test(text))
    out.push("a hidden exit code");
  if (/^\s+! /m.test(text)) out.push("a negated command");
  return out;
}

// The text `b` goes in by a replacement function: in a replacement string `$'` would insert the text after
// the match, and `$&` the match itself.
const change = (
  /** @type {string} */ t,
  /** @type {string} */ a,
  /** @type {string} */ b,
) => {
  const n = t.replace(a, () => b);
  assert.notEqual(n, t, `the change did not apply: ${a}`);
  assert.ok(n.includes(b), `the change is not in the copy: ${b}`);
  return n;
};

/** The text without the line whose trimmed text is `line`. */
const dropLine = (/** @type {string} */ t, /** @type {string} */ line) => {
  const lines = t.split("\n");
  const i = lines.findIndex((l) => l.trim() === line);
  assert.ok(i >= 0, `the line is not in app.yml: ${line}`);
  return [...lines.slice(0, i), ...lines.slice(i + 1)].join("\n");
};

/** The text without the first line of the docker job whose trimmed text is `line` (another job may hold it too). */
const dropDocker = (/** @type {string} */ t, /** @type {string} */ line) => {
  const from = t.indexOf("\n  docker:\n");
  const to = t.indexOf("\n  migration-rehearsal:\n");
  assert.ok(
    from > 0 && to > from,
    "app.yml has no docker job before the rehearsal",
  );
  return t.slice(0, from) + dropLine(t.slice(from, to), line) + t.slice(to);
};

/** The text without the line of the docker job that stands right after the line whose trimmed text is `line`. */
const dropAfterDocker = (
  /** @type {string} */ t,
  /** @type {string} */ line,
) => {
  const lines = t.split("\n");
  const job = lines.indexOf("  docker:");
  const i = lines.findIndex((l, j) => j > job && l.trim() === line);
  assert.ok(job > 0 && i > job, `the line is not in the docker job: ${line}`);
  assert.equal(lines[i + 1].trim(), EXIT_LINE);
  return [...lines.slice(0, i + 1), ...lines.slice(i + 2)].join("\n");
};

/** The pinned line of the docker job with this label. */
const pinnedLine = (/** @type {string} */ label) => {
  const step = DOCKER_STEPS.find(([name]) => name === label);
  assert.ok(step, `no pinned line ${label}`);
  return step[1];
};

test("CIW-1 the real app.yml keeps every rule", () => {
  assert.deepEqual(ciFindings(readRoot(".github/workflows/app.yml")), []);
});

test("CIW-2 each damaged copy is red with the finding of the rule it breaks", () => {
  const t = readRoot(".github/workflows/app.yml");
  const pinned = t.match(/postgres:17@sha256:[0-9a-f]{64}/)?.[0] ?? "";
  const lastPath = '      - ".github/workflows/app.yml"\n';
  const audit = "      - name: Audit the production dependencies\n";
  const checkJob = "  check:\n    runs-on: ubuntu-24.04\n";
  const demo = `run: test "$(curl -sS -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8080/api/demo/questionnaire?lang=ru')" = "200"\n`;
  const smoke =
    "run: node app/scripts/smoke.js --base http://127.0.0.1:8080 --preview http://localhost:8080\n";
  // A digest of 64 hex digits, built from parts, and a copy with one more step before the audit.
  const hex = "a".repeat(64);
  const step = (/** @type {string} */ run) =>
    change(t, audit, `      - name: Extra\n        run: ${run}\n${audit}`);
  // A copy whose extra step builds an image from a Dockerfile given on stdin by a heredoc.
  const heredoc = (/** @type {string} */ line) =>
    change(
      t,
      audit,
      `      - name: Extra\n        run: |\n          docker build -t x - <<'EOF'\n          ${line}\n          EOF\n${audit}`,
    );
  // The e2e job is the last job of the file: a copy changes only its own text, so a rule of the other jobs
  // cannot be what turns a copy red.
  const e2eAt = t.indexOf("\n  e2e:\n");
  assert.ok(e2eAt > 0, "app.yml has no e2e job");
  const beforeE2e = t.slice(0, e2eAt);
  const e2eText = t.slice(e2eAt);
  const inE2e = (/** @type {string} */ a, /** @type {string} */ b) =>
    beforeE2e + change(e2eText, a, b);
  const chromeStep =
    "      - name: Chrome path and version\n        run: ls -l /opt/google/chrome/chrome && /opt/google/chrome/chrome --version\n";
  const checkoutStep =
    "      - name: Get the code\n        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n";
  const e2eInstall =
    "      - name: Install the app dependencies\n        working-directory: app\n        run: npm ci\n";
  const e2eRunStep =
    "      - name: Run the browser tests\n        working-directory: app\n        run: npm run test:e2e\n";
  // The job migration-rehearsal stands between docker and e2e: a copy changes only its text.
  const rehAt = t.indexOf("\n  migration-rehearsal:\n");
  assert.ok(
    rehAt > 0 && rehAt < e2eAt,
    "app.yml has no rehearsal job before e2e",
  );
  const rehText = t.slice(rehAt, e2eAt);
  const inReh = (/** @type {string} */ a, /** @type {string} */ b) =>
    t.slice(0, rehAt) + change(rehText, a, b) + t.slice(e2eAt);
  /** The whole line of the rehearsal job that starts (trimmed) with `start`, with its newline. */
  const rehLine = (/** @type {string} */ start) => {
    const line = rehText.split("\n").find((l) => l.trim().startsWith(start));
    assert.ok(line, `the rehearsal job has no line ${start}`);
    return `${line}\n`;
  };
  /** The whole step of the rehearsal job named `name`, with its lines. */
  const rehStep = (/** @type {string} */ name) => {
    const at = rehText.indexOf(`      - name: ${name}\n`);
    assert.ok(at > 0, `the rehearsal job has no step ${name}`);
    const end = rehText.indexOf("\n      - ", at + 1);
    return rehText.slice(at, end < 0 ? undefined : end + 1);
  };
  /** A copy with `a` replaced by `b` inside the pinned line with this label. */
  const inStep = (
    /** @type {string} */ label,
    /** @type {string} */ a,
    /** @type {string} */ b,
  ) => change(t, pinnedLine(label), change(pinnedLine(label), a, b));
  // The stub step moved behind the start of the build worker.
  const stubAt = t.indexOf(
    "      - name: Start the stub of the build routes\n",
  );
  const seedAt = t.indexOf("      - name: Seed the build job\n");
  assert.ok(stubAt > 0 && seedAt > stubAt, "app.yml has no stub step");
  const stubStep = t.slice(stubAt, seedAt);
  const stubLast = change(
    change(t, stubStep, ""),
    "      - name: The build is done with 8 of 8 checks and zero spend\n",
    `${stubStep}      - name: The build is done with 8 of 8 checks and zero spend\n`,
  );
  /** @type {Array<[string, string]>} */
  const cases = [
    ["trigger", change(t, "on:\n  push:", "on:\n  pull_request:\n  push:")],
    ["trigger", change(t, lastPath, `${lastPath}  workflow_call:\n`)],
    [
      "trigger",
      change(
        t,
        lastPath,
        `${lastPath}  issue_comment:\n    types: [created]\n`,
      ),
    ],
    ["trigger", change(t, lastPath, `${lastPath}  "repository_dispatch":\n`)],
    ["trigger", `${t}\non:\n  workflow_dispatch:\n`],
    ["push keys", change(t, "    paths:\n", '    tags: ["**"]\n    paths:\n')],
    ["branches", change(t, '      - "ci/**"\n', "")],
    ["branches", change(t, "      - main\n", "")],
    ["paths", change(t, '      - "docs/runbooks/**"\n', "")],
    // Each of the four entries of REQ-111 criterion 11 (the picker, the node floor it imports, the layout and
    // the sim of the office), and the order of the list.
    [
      "paths",
      change(t, '      - "tools/src/pixel-office/public/layout.js"\n', ""),
    ],
    [
      "paths",
      change(t, '      - "tools/src/pixel-office/public/office-sim.js"\n', ""),
    ],
    ["paths", change(t, '      - "tools/src/picker/**"\n', "")],
    ["paths", change(t, '      - "tools/src/node-floor.js"\n', "")],
    [
      "paths",
      change(
        t,
        '      - "tools/src/picker/**"\n',
        '      - "tools/src/picker/*"\n',
      ),
    ],
    [
      "paths",
      change(
        change(t, '      - "tools/src/picker/**"\n', ""),
        '      - "tools/src/node-floor.js"\n',
        '      - "tools/src/node-floor.js"\n      - "tools/src/picker/**"\n',
      ),
    ],
    [
      "paths",
      change(
        t,
        '      - "tools/src/node-floor.js"\n',
        '      - "tools/src/node-floor.js"\n      - "tools/**"\n',
      ),
    ],
    ["permissions", change(t, "  contents: read", "  contents: write")],
    [
      "job permissions",
      change(
        t,
        "    runs-on: ubuntu-24.04\n    timeout-minutes: 15\n    steps:",
        "    runs-on: ubuntu-24.04\n    permissions:\n      contents: write\n    timeout-minutes: 15\n    steps:",
      ),
    ],
    ["text pull_request_target", `${t}\n# pull_request_target\n`],
    ["text secrets.", `${t}\n# \${{ secrets.X }}\n`],
    ["text ${{ github.event", `${t}\n# \${{ github.event.issue.title }}\n`],
    [
      "uses actions/checkout@v7",
      change(t, "@3d3c42e5aac5ba805825da76410c181273ba90b1", "@v7"),
    ],
    ["image of docker run", change(t, pinned, "postgres:17")],
    ["image of docker run", change(t, pinned, "postgres:latest")],
    [
      "image of docker run",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker run --rm alpine:3.20 true\n${audit}`,
      ),
    ],
    [
      "image of docker pull",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker pull node:lts\n${audit}`,
      ),
    ],
    // `docker image pull`, red by the command rule and by the image text rule, each on its own.
    [
      "image of docker pull",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker image pull postgres:17\n${audit}`,
      ),
    ],
    [
      "image postgres:17",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker image pull postgres:17\n${audit}`,
      ),
    ],
    [
      "image node:22",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker buildx build --build-arg BASE=node:22 -t x app\n${audit}`,
      ),
    ],
    [
      "image of docker pull",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker --debug pull node:lts\n${audit}`,
      ),
    ],
    [
      "image of docker create",
      change(
        t,
        audit,
        `      - name: Extra\n        run: docker container create alpine:3.20\n${audit}`,
      ),
    ],
    // A tag that is a word, a digest on a word that is not the image (with the image tagged or not), a
    // tagged image beside the pinned one, a command continued with `\`, and an image in any build-arg.
    [
      "image node:lts",
      step(`docker buildx build --build-arg BASE=node:lts -t x app`),
    ],
    [
      "image node:lts",
      change(
        t,
        audit,
        `      - name: Extra\n        env:\n          BASE: node:lts\n        run: docker buildx build -t x app\n${audit}`,
      ),
    ],
    [
      "image of docker run",
      step(`docker run --rm --label x@sha256:${hex} alpine:3.20 true`),
    ],
    [
      "image of docker run",
      step(`docker run --rm alpine:3.20 echo node@sha256:${hex}`),
    ],
    [
      "image of docker run",
      step(`docker run --rm --label x@sha256:${hex} alpine true`),
    ],
    [
      "image of docker run",
      step(`docker run --rm alpine echo x@sha256:${hex}`),
    ],
    [
      "image of docker run",
      step(`docker run --rm ${pinned} sh -c "docker pull alpine:3.20"`),
    ],
    [
      "image of docker pull",
      change(
        t,
        audit,
        `      - name: Extra\n        run: |\n          docker \\\n            pull alpine:3.20\n${audit}`,
      ),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE=alpine:3.20 -t x app`),
    ],
    // A quoted --build-arg value, an inline Dockerfile (a heredoc, an `echo`, a lower-case `from`, a FROM
    // without a tag) and a `docker-image://` build context.
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE='alpine:3.20' -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE="alpine:3.20" -t x app`),
    ],
    [
      "image ubuntu:24.04",
      step(`docker buildx build --build-arg=BASE='ubuntu:24.04' -t x app`),
    ],
    ["image alpine:3.20", heredoc("FROM alpine:3.20")],
    [
      "image alpine:3.20",
      step(`echo "FROM alpine:3.20" | docker build -t x -`),
    ],
    // The quoting of bash inside a word: bash hands docker BASE=alpine:3.20 and FROM alpine:3.20 for each.
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg "BASE"=alpine:3.20 -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg 'BASE'='alpine:3.20' -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE=al"pine:3.20" -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE=alpine":3.20" -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE=$'alpine:3.20' -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE=$"alpine:3.20" -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`docker buildx build --build-arg BASE=alpine\\:3.20 -t x app`),
    ],
    [
      "image alpine:3.20",
      step(`echo "FROM" "alpine:3.20" | docker build -t x -`),
    ],
    [
      "image alpine:3.20",
      step(`echo 'FROM' alpine:3.20 | docker build -t x -`),
    ],
    ["image alpine:3.20", heredoc("from --platform=linux/amd64 alpine:3.20")],
    ["image alpine", heredoc("FROM alpine")],
    ["image alpine:3.20", step(`echo from alpine:3.20 | docker build -t x -`)],
    [
      "image alpine:3.20",
      step(
        `docker buildx build --build-context base=docker-image://alpine:3.20 -t x app`,
      ),
    ],
    [
      "image ubuntu:24.04",
      change(t, checkJob, `${checkJob}    container: ubuntu:24.04\n`),
    ],
    [
      "image redis:7",
      change(
        t,
        checkJob,
        `${checkJob}    services:\n      cache:\n        image: redis:7\n`,
      ),
    ],
    // The key quoted, the flow style, and the word `docker` quoted.
    [
      "image redis:7",
      change(
        t,
        checkJob,
        `${checkJob}    services:\n      cache:\n        "image": redis:7\n`,
      ),
    ],
    [
      "image ubuntu:24.04",
      change(t, checkJob, `${checkJob}    'container': ubuntu:24.04\n`),
    ],
    [
      "image alpine:3.20",
      change(
        t,
        checkJob,
        `${checkJob}    services: { cache: { image: alpine:3.20 } }\n`,
      ),
    ],
    [
      "image ubuntu:24.04",
      change(
        t,
        checkJob,
        `${checkJob}    container: { image: ubuntu:24.04 }\n`,
      ),
    ],
    ["image of docker run", step(`"docker" run --rm alpine:3.20 true`)],
    // An added job of another name is red, before the others and after the last; so is a file without the
    // e2e job, and one with the e2e job moved before the docker job.
    [
      "jobs",
      change(t, "jobs:\n", "jobs:\n  extra:\n    runs-on: ubuntu-24.04\n"),
    ],
    ["jobs", `${t.trimEnd()}\n\n  extra:\n    runs-on: ubuntu-24.04\n`],
    ["jobs", beforeE2e],
    [
      "jobs",
      change(
        beforeE2e,
        "\n  docker:\n",
        `${e2eText.replace(/^\n/, "")}\n  docker:\n`,
      ),
    ],
    // The e2e job (REQ-111 criterion 11, code design 4.13): its Chrome step first and exactly this line; the
    // install and the run of the browser tests, each in app/ and in this order; and the rules every job has
    // (a timeout, the node version, `node -v`, no hidden exit code), each shown on this job.
    ["e2e chrome step", inE2e(chromeStep, "")],
    [
      "e2e chrome step",
      inE2e(chromeStep, "").replace(
        checkoutStep,
        `${checkoutStep}${chromeStep}`,
      ),
    ],
    [
      "e2e chrome step",
      inE2e(
        "run: ls -l /opt/google/chrome/chrome && /opt/google/chrome/chrome --version",
        "run: /opt/google/chrome/chrome --version",
      ),
    ],
    [
      "e2e chrome step",
      inE2e(
        "run: ls -l /opt/google/chrome/chrome && /opt/google/chrome/chrome --version",
        "run: ls -l /opt/google/chrome/chrome",
      ),
    ],
    [
      "e2e chrome step",
      inE2e("- name: Chrome path and version", "- name: Chrome"),
    ],
    ["e2e npm ci", inE2e(e2eInstall, "")],
    [
      "e2e npm ci",
      inE2e(
        e2eInstall,
        "      - name: Install the app dependencies\n        run: npm ci\n",
      ),
    ],
    [
      "e2e npm ci",
      inE2e(
        e2eInstall,
        "      - name: Install the app dependencies\n        working-directory: app\n        run: npm install\n",
      ),
    ],
    ["e2e npm run test:e2e", inE2e(e2eRunStep, "")],
    [
      "e2e npm run test:e2e",
      inE2e("run: npm run test:e2e\n", "run: npm run test:unit\n"),
    ],
    [
      "e2e npm run test:e2e",
      inE2e(
        e2eRunStep,
        "      - name: Run the browser tests\n        run: npm run test:e2e\n",
      ),
    ],
    [
      "e2e order",
      inE2e(e2eRunStep, "").replace(e2eInstall, `${e2eRunStep}${e2eInstall}`),
    ],
    ["e2e timeout", inE2e("    timeout-minutes: 20\n", "")],
    [
      "e2e node-version 22.23.3",
      inE2e('node-version: "22.23.4"', 'node-version: "22.23.3"'),
    ],
    ["e2e setup-node", inE2e('          node-version: "22.23.4"\n', "")],
    [
      "e2e node -v",
      inE2e("      - name: Node version\n        run: node -v\n", ""),
    ],
    [
      "a hidden exit code",
      inE2e("run: npm run test:e2e\n", "run: npm run test:e2e || true\n"),
    ],
    [
      "a hidden exit code",
      inE2e(
        "    timeout-minutes: 20\n",
        "    timeout-minutes: 20\n    continue-on-error: true\n",
      ),
    ],
    [
      "a negated command",
      inE2e(
        "run: npm run test:e2e\n",
        "run: |\n          ! npm run test:e2e\n",
      ),
    ],
    // The docker job's timeout is 30 minutes since M2.4 (the worker steps; guard row G19).
    ["docker timeout", change(t, "    timeout-minutes: 30\n", "")],
    // M2.4 (guard rows G19 and G20 of the code design M2WORK). The positive controls weakened (pass 2,
    // finding 3): the uid compared with `!= "0"`, the negative write aimed at `/probe`.
    [
      "worker uid",
      change(
        t,
        'run: test "$(docker exec sai-worker-ci id -u)" = "1000"',
        'run: test "$(docker exec sai-worker-ci id -u)" != "0"',
      ),
    ],
    [
      "worker read-only root",
      change(
        t,
        `if docker exec sai-worker-ci sh -c 'touch "$HOME/probe"'; then exit 1; fi`,
        `if docker exec sai-worker-ci sh -c 'touch /probe'; then exit 1; fi`,
      ),
    ],
    // Each hardening flag of «Start the worker» removed.
    ...[
      " --read-only",
      " --cap-drop ALL",
      " --security-opt=no-new-privileges:true",
      " --pids-limit 256",
      " --tmpfs /tmp",
    ].map(
      (flag) =>
        /** @type {[string, string]} */ ([
          "worker start",
          change(t, `${flag} --`, " --"),
        ]),
    ),
    // The nine copies of the exception of rule (1) (G20, F24), each red by the image rule.
    [
      "image of docker run",
      change(
        t,
        "SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci",
        "SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:dev",
      ),
    ],
    [
      "image of docker run",
      change(t, "--name sai-worker-ci --pull=never ", "--name sai-worker-ci "),
    ],
    [
      "image of docker run",
      change(
        t,
        "--name sai-worker-ci --pull=never ",
        "--name sai-worker-ci --pull=missing ",
      ),
    ],
    ["image of docker run", dropLine(t, `run: ${LOCAL_BUILD}`)],
    [
      "image of docker run",
      change(
        change(
          t,
          `      - name: Build the worker image\n        run: ${LOCAL_BUILD}\n`,
          "",
        ),
        "      - name: Remove the worker\n",
        `      - name: Build the worker image\n        run: ${LOCAL_BUILD}\n      - name: Remove the worker\n`,
      ),
    ],
    [
      "image of docker create",
      change(
        t,
        "      - name: Start the worker\n",
        "      - name: Create the worker\n        run: docker create --pull=never sai-worker:ci\n      - name: Start the worker\n",
      ),
    ],
    [
      "image of docker run",
      change(
        t,
        "--security-opt=no-new-privileges:true",
        "--security-opt no-new-privileges:true",
      ),
    ],
    [
      "image of docker run",
      change(
        t,
        "SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci",
        "SAI_WORKER_IDLE_EXIT_MIN=5 alpine:3.20 sai-worker:ci",
      ),
    ],
    [
      "image of docker run",
      change(
        t,
        "SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci",
        "SAI_WORKER_IDLE_EXIT_MIN=5 sai-worker:ci sai-worker:ci",
      ),
    ],
    // The traps of the blocks D1-D4 (pass 3, finding 3; F31): `node:crypto` (rule (3)), `|| true` on the volume
    // removal and a SQL `||` in the poll (a hidden exit code), the token step without its mask line.
    [
      "image node:crypto",
      change(
        t,
        'const c = require("crypto");',
        'const c = require("node:crypto");',
      ),
    ],
    [
      "a hidden exit code",
      change(
        t,
        "if docker volume inspect sai-worker-ci-home > /dev/null 2>&1; then docker volume rm sai-worker-ci-home; fi",
        "docker volume rm sai-worker-ci-home || true",
      ),
    ],
    [
      "a hidden exit code",
      change(
        t,
        "select j.status, j.demo, j.result->>'kind',",
        "select j.status || '|' || j.demo, j.result->>'kind',",
      ),
    ],
    ["worker token mask", dropDocker(t, 'echo "::add-mask::$tok"')],
    [
      "worker remove always",
      change(
        t,
        "      - name: Remove the worker\n        if: always()\n",
        "      - name: Remove the worker\n",
      ),
    ],

    // The fake build of the docker job (REQ-124 criterion 15; the code design M3BUILD, 4.14): a step weakened,
    // bypassed or out of place.
    [
      "build pin wrapper",
      inStep("build pin wrapper", ".wrapper)", ".linux_x64)"),
    ],
    [
      "build pin platform",
      inStep("build pin platform", ".linux_x64)", ".wrapper)"),
    ],
    [
      "build cli version",
      inStep("build cli version", '"$SAI_CI_CLAUDE_VERSION"', '"2.1.332"'),
    ],
    ["image of docker run", inStep("build cli version", " --pull=never", "")],
    [
      "build cli flags",
      change(t, pinnedLine("build cli flags"), 'flags="--model --tools"'),
    ],
    ["build cli flags listed", inStep("build cli flags listed", " --bare", "")],
    ["build worker start", stubLast],
    ["build seed", inStep("build seed", " -v ON_ERROR_STOP=1", "")],
    ...[
      " --read-only",
      " --cap-drop ALL",
      " --security-opt=no-new-privileges:true",
      " --pids-limit 256",
      " --tmpfs /tmp",
    ].map(
      (flag) =>
        /** @type {[string, string]} */ ([
          "build worker start",
          inStep("build worker start", flag, ""),
        ]),
    ),
    // The build worker sent to the web itself, past the stub.
    [
      "build worker start",
      inStep("build worker start", "127.0.0.1:18081", "127.0.0.1:8080"),
    ],
    ["image of docker run", inStep("build worker start", " --pull=never", "")],
    // Another count of spend rows, another outcome, a result that is not marked as a demo.
    [
      "build done",
      inStep("build done", BUILD_ROW, "done|t|built|8|8|5|0.000000"),
    ],
    [
      "build done",
      inStep("build done", BUILD_ROW, "done|t|failed|8|8|8|0.000000"),
    ],
    [
      "build done",
      inStep("build done", BUILD_ROW, "done|f|built|8|8|8|0.000000"),
    ],
    ["build spec file", inStep("build spec file", "1000 444 1", "1000 644 1")],
    ["build uid", inStep("build uid", '= "1000"', '!= "0"')],
    ["build hardening", inStep("build hardening", '["ALL"]', "null")],
    [
      "build no token in record",
      inStep("build no token in record", "then exit 1", "then echo found"),
    ],
    [
      "a hidden exit code",
      inStep("build stub verify", '.jsonl"', '.jsonl" || true'),
    ],
    [
      "build remove always",
      change(
        t,
        "      - name: Remove the build worker and the stub\n        if: always()\n",
        "      - name: Remove the build worker and the stub\n",
      ),
    ],

    [
      "check node-version 22.23.3",
      change(t, 'node-version: "22.23.4"', 'node-version: "22.23.3"'),
    ],
    [
      "check node-version 22",
      change(t, 'node-version: "22.23.4"', 'node-version: "22"'),
    ],
    ["check setup-node", change(t, '          node-version: "22.23.4"\n', "")],
    [
      "check node -v",
      change(t, "      - name: Node version\n        run: node -v\n", ""),
    ],
    [
      "check tools npm ci",
      change(
        t,
        "working-directory: tools\n        run: npm ci\n",
        "working-directory: tools\n        run: npm install\n",
      ),
    ],
    [
      "check app npm ci",
      change(
        t,
        "      - name: Install the app dependencies\n        working-directory: app\n        run: npm ci\n      - name: Run the app check\n",
        "      - name: Run the app check\n",
      ),
    ],
    [
      "check app npm run check",
      change(t, "run: npm run check\n", "run: npm run test:unit\n"),
    ],
    [
      "check app npm audit --omit=dev --audit-level=high",
      change(
        t,
        "run: npm audit --omit=dev --audit-level=high",
        "run: npm audit",
      ),
    ],
    ["pg job", change(t, "run: npm run test:pg", "run: npm run test:unit")],
    ...DOCKER_STEPS.map(
      ([label, line], i) =>
        /** @type {[string, string]} */ ([
          label,
          line === EXIT_LINE
            ? dropAfterDocker(t, DOCKER_STEPS[i - 1][1])
            : dropDocker(t, line),
        ]),
    ),
    [
      "docker smoke",
      // The smoke moved before `up --wait`.
      change(
        change(
          t,
          `      - name: Smoke against the container\n        ${smoke}`,
          "",
        ),
        "      - name: Start db and web\n",
        `      - name: Smoke against the container\n        ${smoke}      - name: Start db and web\n`,
      ),
    ],
    // The demo step of the docker job (REQ-111 criterion 11): moved before the preview step, another status,
    // another language, no status at all.
    [
      "docker demo questionnaire",
      change(
        change(
          t,
          `      - name: The demo questionnaire answers 200\n        ${demo}`,
          "",
        ),
        "      - name: The closed page, the 404 page, the uniform 404 and the preview redirect\n",
        `      - name: The demo questionnaire answers 200\n        ${demo}      - name: The closed page, the 404 page, the uniform 404 and the preview redirect\n`,
      ),
    ],
    [
      "docker demo questionnaire",
      change(
        t,
        'questionnaire?lang=ru\')" = "200"',
        'questionnaire?lang=ru\')" = "201"',
      ),
    ],
    [
      "docker demo questionnaire",
      change(t, "questionnaire?lang=ru", "questionnaire?lang=en"),
    ],
    [
      "docker demo questionnaire",
      change(t, "api/demo/questionnaire", "api/health"),
    ],
    ["a hidden exit code", change(t, smoke, `${smoke.slice(0, -1)} || true\n`)],
    [
      "a hidden exit code",
      change(
        t,
        "    timeout-minutes: 20\n",
        "    timeout-minutes: 20\n    continue-on-error: true\n",
      ),
    ],
    [
      "a hidden exit code",
      change(
        t,
        "        run: |\n          pw=",
        "        run: |\n          set +e\n          pw=",
      ),
    ],
    [
      "a negated command",
      change(
        t,
        '          if echo "$rows" | grep -qx postgres; then exit 1; fi\n',
        '          ! echo "$rows" | grep -qx postgres\n',
      ),
    ],
    // The job migration-rehearsal (REQ-120 criterion 3): the damaged copies the criterion names (no pg_dump,
    // an unpinned image, an unmasked password, db-verify removed), and each kind of step missing, changed or
    // out of place.
    ["rehearsal passwords", inReh(rehLine('echo "::add-mask::'), "")],
    [
      "rehearsal passwords",
      inReh('pw="$(openssl rand -hex 32)"', 'pw="fixed-test-password"'),
    ],
    ["rehearsal postgres", inReh(rehLine("docker run -d --name sai-reh"), "")],
    ["image of docker run", inReh(pinned, "postgres:17")],
    ["rehearsal postgres", inReh(pinned, "postgres:17")],
    ["rehearsal image", inReh(pinned, "postgres:latest")],
    ["rehearsal image", inReh(pinned, `postgres:17@sha256:${hex}`)],
    [
      "rehearsal postgres",
      inReh(
        "-e POSTGRES_PASSWORD -p",
        "-e POSTGRES_PASSWORD=fixed-test-password -p",
      ),
    ],
    [
      "rehearsal databases",
      inReh(rehLine("docker exec sai-reh createdb -U postgres b"), ""),
    ],
    ["rehearsal previous set", inReh("| sort | head -n -1)", "| sort)")],
    ["rehearsal migrate A", inReh('MIGRATIONS_DIR="$RUNNER_TEMP/prev" ', "")],
    [
      "rehearsal seed A",
      inReh(
        rehLine(
          "docker exec -i sai-reh psql -v ON_ERROR_STOP=1 -U postgres -d a",
        ),
        "",
      ),
    ],
    ["rehearsal openssl", inReh(rehStep("openssl is in the pinned image"), "")],
    ["rehearsal pg_dump", inReh(rehStep("pg_dump of A"), "")],
    [
      "rehearsal pg_dump",
      inReh(
        "--format=custom --no-owner --no-acl",
        "--format=custom --no-owner",
      ),
    ],
    ["rehearsal pg_restore", inReh(rehStep("pg_restore into B"), "")],
    [
      "rehearsal pg_restore",
      inReh(rehStep("pg_dump of A"), "").replace(
        rehStep("pg_restore into B"),
        `${rehStep("pg_restore into B")}${rehStep("pg_dump of A")}`,
      ),
    ],
    ["rehearsal db-verify same", inReh(rehStep("db-verify A and B"), "")],
    [
      "rehearsal db-verify same",
      inReh(
        'SAI_VERIFY_B_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5433/b" node scripts/db-verify.js\n',
        "node scripts/db-verify.js postgres://a postgres://b\n",
      ),
    ],
    [
      "rehearsal db-verify previous",
      inReh(rehStep("db-verify A and B in the previous-schema mode"), ""),
    ],
    [
      "rehearsal db-verify previous",
      inReh(
        "node scripts/db-verify.js --previous-schema",
        "node scripts/db-verify.js",
      ),
    ],
    [
      "rehearsal migrate B",
      inReh(rehStep("Migrate B to the newest migration"), ""),
    ],
    ["rehearsal seed B", inReh(rehStep("Seed B with the newest seed"), "")],
    [
      "rehearsal every table filled",
      inReh(rehStep("Every table of B has a row"), ""),
    ],
    // The quoting of REVIEWER F1 (rework 02b): the block is quoted `$do$ … $do$`, never `$$`, and psql stops
    // on its error.
    ["rehearsal every table filled", inReh("-c 'do $do$", "-c 'do $$")],
    ["rehearsal every table filled", inReh("end $do$'", "end $$'")],
    [
      "rehearsal every table filled",
      inReh(
        "psql -v ON_ERROR_STOP=1 -U postgres -d b -c",
        "psql -U postgres -d b -c",
      ),
    ],
    ["rehearsal start app", inReh("NODE_ENV=production ", "")],
    ["rehearsal start app", inReh(rehLine('echo "$!" >'), "")],
    [
      "rehearsal selfcheck",
      inReh(`grep -q '"role":"ok"'`, `grep -q '"ok":true'`),
    ],
    ["rehearsal smoke", inReh(rehStep("Smoke against the app on B"), "")],
    [
      "rehearsal stop and remove",
      inReh("docker exec sai-reh rm -f /tmp/a.dump; ", ""),
    ],
    ["rehearsal stop and remove", inReh(rehLine("if: always()"), "")],
    [
      "rehearsal npm ci",
      inReh(
        "working-directory: app\n        run: npm ci\n",
        "working-directory: app\n        run: npm install\n",
      ),
    ],
    ["migration-rehearsal timeout", inReh("    timeout-minutes: 20\n", "")],
    ["migration-rehearsal node -v", inReh("        run: node -v\n", "")],
    // The job moved after e2e, or before docker.
    ["jobs", `${t.slice(0, rehAt)}${t.slice(e2eAt).trimEnd()}\n${rehText}`],
    [
      "jobs",
      change(t.slice(0, rehAt), "\n  docker:\n", `${rehText}\n  docker:\n`) +
        t.slice(e2eAt),
    ],
  ];
  for (const [label, copy] of cases)
    assert.ok(
      ciFindings(copy).includes(label),
      `${label}: ${JSON.stringify(ciFindings(copy))}`,
    );
  // A pinned image after options that take a value, on a continued line, in a quoted --build-arg, an inline
  // Dockerfile and a build context, stays green.
  for (const copy of [
    step(`docker run --rm --entrypoint sh -e A=1 -v x:/y ${pinned} -c true`),
    step(`docker buildx build --build-arg BASE='${pinned}' -t x app`),
    step(`docker buildx build --build-arg "BASE"=$'${pinned}' -t x app`),
    step(`echo "FROM" "${pinned}" | docker build -t x -`),
    heredoc(`FROM --platform=linux/amd64 ${pinned}`),
    step(
      `docker buildx build --build-context base=docker-image://${pinned} -t x app`,
    ),
    change(
      t,
      audit,
      `      - name: Extra\n        run: |\n          docker \\\n            run -it --rm ${pinned} true\n${audit}`,
    ),
  ])
    assert.deepEqual(ciFindings(copy), []);
});

test("CIW-3 the do block of the step «Every table of B has a row» raises on a database with an empty public table and passes when every table has a row", async () => {
  const jobs = jobsOf(readRoot(".github/workflows/app.yml"));
  const line = (jobs["migration-rehearsal"] ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) =>
      l.startsWith(
        "run: docker exec sai-reh psql -v ON_ERROR_STOP=1 -U postgres -d b -c '",
      ),
    );
  assert.ok(line, "the step's line");
  // The text psql gets: the single-quoted argument of -c (it holds no single quote of its own).
  const sql = /-c '([^']*)'$/.exec(line)?.[1] ?? "";
  assert.match(sql, /^do \$do\$ .* end \$do\$$/);
  const db = new PGlite();
  try {
    await db.exec(
      "create table filled (x integer); create table other (y text); insert into filled values (1)",
    );
    await assert.rejects(db.exec(sql), /a public table has no row/);
    await db.exec("insert into other values ('a')");
    await db.exec(sql);
    // A table of another schema is not read.
    await db.exec("create schema side; create table side.empty (z integer)");
    await db.exec(sql);
  } finally {
    await db.close();
  }
});

/** Listens on a port of 127.0.0.1 the system chooses, closes after the test, gives the origin. */
async function loopback(
  /** @type {import("node:test").TestContext} */ t,
  /** @type {http.Server} */ server,
) {
  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(undefined)),
  );
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = /** @type {import("node:net").AddressInfo} */ (
    server.address()
  );
  return `http://127.0.0.1:${port}`;
}

/** One request with a bearer; the answer's status, poll hint and body. */
async function call(
  /** @type {string} */ url,
  /** @type {string} */ method,
  /** @type {object | string | undefined} */ body,
) {
  const res = await fetch(url, {
    method,
    headers: {
      authorization: "Bearer bait-bearer-value",
      "content-type": "application/json",
    },
    body: typeof body === "object" ? JSON.stringify(body) : body,
  });
  return {
    status: res.status,
    poll: res.headers.get("sai-next-poll-ms"),
    body: await res.json(),
  };
}

const STUB = path.join(APP, "test", "fixtures", "ci", "build-stub.js");

/** The script of the stub as the job runs it, with its arguments. */
const stubRun = (/** @type {string[]} */ ...args) =>
  spawnSync(process.execPath, [STUB, ...args], {
    encoding: "utf8",
    timeout: 20000,
  });

test("CIW-4 the build stub forwards the other requests, answers the three routes, records no header and no lease, and --verify is red on each damaged record", async (t) => {
  /** @type {any[]} */
  const seen = [];
  const web = http.createServer((req, res) => {
    /** @type {Buffer[]} */
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const { method, url, headers } = req;
      const body = Buffer.concat(chunks).toString("utf8");
      seen.push({ method, url, headers, body });
      res.writeHead(201, {
        "content-type": "application/json",
        "sai-next-poll-ms": "7",
      });
      res.end('{"from":"the web"}');
    });
  });
  const target = await loopback(t, web);
  const dir = tempDir(t);
  const record = path.join(dir, "stub.jsonl");
  const stub = await loopback(t, createStub({ target, record }));
  const job = `${stub}/api/worker/jobs/c4000000-0000-4000-8000-000000000002`;
  const lease = { lease_token: "bait-lease-value", epoch: 1 };

  assert.equal(
    (await call(`${stub}/stub/health`, "GET", undefined)).status,
    200,
  );
  assert.equal(fs.readFileSync(record, "utf8"), "");

  // a forwarded request: the same method, path, body and bearer, the target's host; its answer goes back
  const spend = JSON.stringify({ ...lease, spend: [] });
  const forwarded = await call(`${job}/spend`, "POST", spend);
  assert.deepEqual(forwarded, {
    status: 201,
    poll: "7",
    body: { from: "the web" },
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].url, new URL(`${job}/spend`).pathname);
  assert.equal(seen[0].body, spend);
  assert.equal(seen[0].headers.authorization, "Bearer bait-bearer-value");
  assert.equal(seen[0].headers.host, new URL(target).host);

  // the three routes are answered by the stub
  const row = createProjector().checksRow({
    passed: 8,
    total: 8,
    srcSeq: 12,
    ts: "2026-11-29T09:00:00.000Z",
  });
  const events = await call(`${job}/events`, "POST", {
    ...lease,
    events: [{ ...row, src_seq: 3 }, row],
  });
  assert.deepEqual(events.body, { accepted_through_seq: 12 });
  const none = await call(`${job}/events`, "POST", { ...lease, events: [] });
  assert.deepEqual(none.body, { accepted_through_seq: 0 });
  const manifest = [];
  for (const [name, text] of [
    ["index.html", "<!doctype html>"],
    ["css/site.css", "body {}"],
  ]) {
    const bytes = Buffer.from(text);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    manifest.push({ path: name, bytes: bytes.length, sha256 });
    const put = await call(`${job}/files`, "PUT", {
      ...lease,
      path: name,
      sha256,
      content_b64: bytes.toString("base64"),
    });
    assert.deepEqual([put.status, put.body], [200, { stored: true }]);
  }
  const artifact = await call(`${job}/artifact`, "POST", {
    ...lease,
    manifest,
    checks: { passed: 8, total: 8, items: [] },
    status: "ready",
  });
  assert.deepEqual(
    [artifact.status, artifact.body],
    [200, { status: "ready" }],
  );
  assert.equal(seen.length, 1, "nothing of the three routes reaches the web");

  // the record: one line per request, no header, no lease, no content
  const text = fs.readFileSync(record, "utf8");
  for (const bait of ["bait-bearer-value", "bait-lease-value", "content_b64"])
    assert.ok(!text.includes(bait), bait);
  const entries = text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    entries.map((e) => [e.n, e.route, e.status]),
    [
      [1, "forward", 201],
      [2, "events", 200],
      [3, "events", 200],
      [4, "files", 200],
      [5, "files", 200],
      [6, "artifact", 200],
    ],
  );
  assert.deepEqual(Object.keys(entries[0]), [
    "n",
    "route",
    "method",
    "path",
    "status",
    "bytes",
  ]);
  assert.equal(entries[0].bytes, Buffer.byteLength(spend));
  assert.deepEqual(
    [entries[3].body.content_bytes, entries[3].body.sha_ok],
    [15, true],
  );

  // the verdict on the record, and each rule red on a damaged copy
  assert.equal(verifyRecord(text), null);
  assert.equal(stubRun("--verify", record).status, 0);
  const damaged = (/** @type {(list: any[]) => any[] | void} */ edit) => {
    const list = structuredClone(entries);
    return (edit(list) ?? list).map((e) => `${JSON.stringify(e)}\n`).join("");
  };
  /** @type {Array<[string, (list: any[]) => any[] | void]>} */
  const copies = [
    ["V1", (l) => void (l[4].body.sha_ok = false)],
    ["V1", (l) => l.filter((e) => e.route !== "files")],
    ["V2", (l) => void (l[5].body.status = "partial")],
    ["V2", (l) => [...l, l[5]]],
    ["V3", (l) => void l[5].body.manifest.pop()],
    ["V3", (l) => void (l[5].body.manifest[0].path = "other.html")],
    ["V4", (l) => void (l[5].body.checks.passed = 7)],
    ["V5", (l) => [l[0], l[1], l[2], l[3], l[5], l[4]]],
    ["V6", (l) => l.filter((e) => e.route !== "events")],
    ["V6", (l) => void (l[1].body.events[0].text = "a note")],
    ["V6", (l) => void (l[1].body.events[0].kind = "chat")],
    ["V6", (l) => void (l[1].body.events = Array(201).fill(row))],
    ["V7", (l) => void (l[3].body.lease_token = "x")],
  ];
  for (const [rule, edit] of copies)
    assert.match(String(verifyRecord(damaged(edit))), new RegExp(`^${rule}:`));
  const bad = path.join(dir, "bad.jsonl");
  fs.writeFileSync(bad, damaged(copies[6][1]));
  const red = stubRun("--verify", bad);
  assert.equal(red.status, 1);
  assert.match(red.stderr, /^build-stub: V4: [^\n]*\n$/);

  // a file of another hash and a manifest file that was never stored
  const other = path.join(dir, "other.jsonl");
  const second = await loopback(t, createStub({ target, record: other }));
  const its = `${second}/api/worker/jobs/x`;
  await call(`${its}/files`, "PUT", {
    path: "a.txt",
    sha256: "0".repeat(64),
    content_b64: "YQ==",
  });
  assert.equal(JSON.parse(fs.readFileSync(other, "utf8")).body.sha_ok, false);
  for (const entry of [
    manifest[0],
    { path: "a.txt", sha256: "0".repeat(64) },
  ]) {
    const refused = await call(`${its}/artifact`, "POST", {
      manifest: [entry],
      status: "ready",
    });
    assert.deepEqual(
      [refused.status, refused.body],
      [422, { error: "manifest_mismatch" }],
    );
  }

  // bad input and a target that is down are answered; only 127.0.0.1 is served and reached
  assert.equal((await call(`${its}/events`, "POST", "{")).status, 400);
  const down = await loopback(
    t,
    createStub({
      target: "http://127.0.0.1:1",
      record: path.join(dir, "down.jsonl"),
    }),
  );
  const lost = await call(`${down}/api/worker/claim`, "POST", {});
  assert.deepEqual([lost.status, lost.body], [502, { error: "stub_target" }]);
  assert.throws(() =>
    createStub({ target: "http://example.test:80", record: other }),
  );
  for (const [listen, to] of [
    ["0.0.0.0:0", target],
    ["127.0.0.1:0", "http://example.test:80"],
  ]) {
    const run = stubRun("--listen", listen, "--target", to, "--record", other);
    assert.equal(run.status, 1);
  }
});

test("CIW-5 the seed of the build job: the payload validates, the schema takes the seed, and the pinned spend count is 2 + 2 × the tasks of the fixture's plan", async () => {
  const fixture = (/** @type {string} */ name) =>
    JSON.parse(readRoot(`app/worker/fixtures/build/${name}`));
  const payload = await buildPayload();
  assert.equal(validatePayload("build", payload), null);
  assert.deepEqual(payload.body, fixture("approved-spec.json"));
  assert.equal(payload.sha256, await specSha256(payload.body));
  const printed = spawnSync(
    process.execPath,
    [path.join(APP, "test", "fixtures", "ci", "build-payload.js")],
    { encoding: "utf8", timeout: 20000 },
  );
  assert.equal(printed.status, 0);
  assert.deepEqual(JSON.parse(printed.stdout), payload);

  // the two seeds of the job, in its order, on the migrated schema; psql's quoted variable is a literal
  const adapter = await openPglite(null);
  try {
    await migrate({
      adapter,
      dir: path.join(APP, "db", "migrations"),
      password: null,
    });
    const seed = (
      /** @type {string} */ name,
      /** @type {string} */ variable,
      /** @type {string} */ value,
    ) => {
      const sql = readRoot(`app/test/fixtures/ci/${name}`);
      assert.ok(sql.includes(`:'${variable}'`), name);
      const literal = `'${value.replaceAll("'", "''")}'`;
      return adapter.exec(sql.replaceAll(`:'${variable}'`, () => literal));
    };
    await seed("worker-job.sql", "token_hash", "0".repeat(64));
    await seed("build-job.sql", "payload", printed.stdout);
    const { rows } = await adapter.query(
      "select j.kind, j.status, j.priority, j.attempts, j.max_attempts, j.cap_usd::text as cap, j.org_id, o.kind as org_kind, p.stage, j.payload from jobs j join orgs o on o.id = j.org_id join projects p on p.org_id = j.org_id and p.id = j.project_id where j.idempotency_key = 'ci:build:1'",
      [],
    );
    assert.equal(rows.length, 1);
    const { payload: held, ...job } = /** @type {any} */ (rows[0]);
    assert.deepEqual(job, {
      kind: "build",
      status: "queued",
      priority: 100,
      attempts: 0,
      max_attempts: 1,
      cap: "5.000000",
      org_id: payload.org_id,
      org_kind: "owner",
      stage: "approved",
    });
    assert.deepEqual(held, payload);
  } finally {
    await adapter.close();
  }

  // an entry of the scenario serves any number of runs, so the runs come from the plan, not from `runs`
  const scenario = fixture("scenario-site.json");
  const of = (/** @type {string} */ purpose) =>
    scenario.runs.filter(
      (/** @type {any} */ run) => run.match.purpose === purpose,
    );
  assert.equal(of("plan").length, 1);
  const engineRuns = 2 + 2 * of("plan")[0].result.answer.tasks.length;
  assert.equal(engineRuns, 8);
  assert.equal(BUILD_ROW.split("|")[5], String(engineRuns));
  for (const purpose of ["review", "goal_check"]) {
    assert.ok(of(purpose).length > 0, purpose);
    for (const run of of(purpose))
      assert.equal(run.result.answer.passed, true, purpose);
  }
});
