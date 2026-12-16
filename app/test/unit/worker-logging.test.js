import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { createClient } from "../../worker/client.js";
import { FINDING_RULES } from "../../public/shared/ai/limits.js";
import { CODES, createLog, EVENTS, OWN_CODES } from "../../worker/log.js";
import { createWorker } from "../../worker/loop.js";
import { apiProvider } from "../../worker/providers/api.js";
import { tempDir } from "../fixtures/helpers.js";
import { apiStub, recorded } from "../fixtures/worker/api-stub.js";
import {
  captureStdio,
  JOB_ID,
  LEASE,
  LOG_KEYS,
  PLANTED,
  payloadOf,
} from "../fixtures/worker/kit.js";

// REQ-119 criterion 8 (ARCH §14.10; the code design M2WORK, 4.10.9; decisions/0142 Additions 3 and 7): the log of
// the worker is JSON lines of closed keys and closed values. WLG-1 runs the loop of app/worker/loop.js with the real
// client (its token planted), the real api provider (its key planted, the Messages API a stand-in that echoes the
// planted idea), a job whose payload holds the planted idea and e-mail, ANTHROPIC_LOG=debug, and an app that
// refuses the complete, so an unbooked file is written; then stdout, stderr and every file under the home are read.

/** The events of 4.10.9, the test's own list. */
const EVENT_LIST = [
  "start",
  "claimed",
  "completed",
  "failed",
  "lease_lost",
  "halt",
  "stop_file",
  "contact_lost",
  "contact_back",
  "backoff",
  "guard_tampered",
  "idle_exit",
  "stopping",
  "exit",
  "sdk_log",
  "spend_posted",
  "refused",
  "unbooked_kept",
  "result_invalid",
];

/** The rules a finding may name (the code design M3IV, 4.5.7; guard row G28), the test's own list of 18. */
const FINDING_RULE_LIST = [
  "type",
  "unknown_key",
  "missing_key",
  "sign",
  "length",
  "value",
  "range",
  "count",
  "distinct",
  "form",
  "kind",
  "size",
  "duplicate_id",
  "language",
  "source",
  "ref",
  "total",
  "render",
];

/** The worker's own codes of 4.10.9 with the additions of step 05a (key_refused) and the categories network and
 * timeout it logs itself, the test's own list (step 06b, F6). */
const OWN_CODE_LIST = [
  "other",
  "network",
  "timeout",
  "booked",
  "spend_replay",
  "spend_unbookable",
  "spend_refused",
  "result_refused",
  "request_refused",
  "token_refused",
  "key_refused",
  "refused",
  "lease_lost",
  "unposted",
  "write_failed",
  // REQ-124 (the code design M3BUILD, 4.13; guard row G10): the codes of a running build.
  "capped",
  "events_refused",
  "events_dropped",
];

/** Every code a line may carry, sorted: the app's codes, the own codes, the failure categories (budget among
 * them) and the method names of sdk_log; the test's own list (step 06b, F6). */
const CODE_LIST = [
  "auth_required",
  "bad_body",
  "bad_json",
  "body_too_large",
  "booked",
  "budget",
  "capped",
  "db_unavailable",
  "debug",
  "error",
  "events_dropped",
  "events_refused",
  "info",
  "invalid_category",
  "invalid_input",
  "invalid_output",
  "invalid_spend",
  "key_refused",
  "lease_lost",
  "mode_forbidden",
  "network",
  "not_found",
  "other",
  "rate_limited",
  "refused",
  "request_refused",
  "result_refused",
  "server_config",
  "server_error",
  "site_closed",
  "spec_tampered",
  "spend_refused",
  "spend_replay",
  "spend_unbookable",
  "timeout",
  "token_refused",
  "unposted",
  "unsupported_type",
  "version_mismatch",
  "warn",
  "write_failed",
];

/** Every file under a folder, with its text. */
const filesUnder = (/** @type {string} */ dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .map((f) => ({ f, text: fs.readFileSync(path.join(dir, f), "utf8") }));

test("WLG-1 a run of the loop with a planted token, API key, e-mail and idea text writes JSON lines of the design's keys only, and none of the planted values reaches stdout, stderr or any file under the home (the refused complete's unbooked file included)", async (t) => {
  process.env.ANTHROPIC_LOG = "debug";
  t.after(() => {
    delete process.env.ANTHROPIC_LOG;
  });
  const home = tempDir(t);
  fs.mkdirSync(path.join(home, "logs"), { mode: 0o700 });
  // The app: one job, then 204; the complete refused 422 invalid_output; every request recorded.
  /** @type {{ path: string, headers: Record<string, string>, body: string }[]} */
  const requests = [];
  let claims = 0;
  const json = (/** @type {number} */ status, /** @type {unknown} */ body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  /** @type {typeof fetch} */
  const appFetch = async (url, init = {}) => {
    const p = new URL(String(url)).pathname;
    requests.push({
      path: p,
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: String(init.body ?? ""),
    });
    if (p === "/api/worker/claim") {
      claims += 1;
      if (claims > 1)
        return new Response(null, {
          status: 204,
          headers: { "Sai-Next-Poll-Ms": "30000" },
        });
      return json(200, {
        job: {
          id: JOB_ID,
          kind: "interview_turn",
          org_kind: "owner",
          attempt: 1,
          payload: payloadOf("ru"),
        },
        lease_token: LEASE,
        epoch: 1,
        lease_expires_at: "2026-11-30T09:01:00.000Z",
        next_poll_ms: 3000,
      });
    }
    if (p.endsWith("/heartbeat"))
      return json(200, { control: "continue", lease_expires_at: "x" });
    if (p.endsWith("/complete")) return json(422, { error: "invalid_output" });
    return json(200, { booked: 1 });
  };
  const client = createClient({
    baseUrl: "https://sai.example",
    token: PLANTED.token,
    fetch: appFetch,
  });
  const stub = apiStub(PLANTED.key);
  const base = recorded("api-interview-turn-question.json");
  stub.set({
    message: {
      ...base,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            kind: "question",
            text: `${PLANTED.result} ${PLANTED.idea.slice(0, 40)}`,
            options: [PLANTED.email, "Two"],
          }),
        },
      ],
    },
  });
  let now = Date.UTC(2026, 10, 30, 9, 0, 0);
  // Every write to stdout and stderr is captured; under node --test only the runner's own frames to its parent are
  // kept apart (runnerFrames of the kit), so `written` is all the rest, the worker's lines and any stray write.
  const {
    value: code,
    text: written,
    frames,
  } = await captureStdio(async () => {
    const worker = createWorker({
      config: Object.freeze({
        appUrl: "https://sai.example",
        mode: "api",
        home,
        tokenFile: "/run/secrets/sai/worker_token",
        keyFile: "/run/secrets/sai/anthropic_api_key",
        model: "claude-sonnet-5-5",
        idleExitMin: 1,
        allowFake: false,
        test: false,
      }),
      client,
      provider: apiProvider,
      providerConfig: Object.freeze({
        mode: "api",
        model: "claude-sonnet-5-5",
        apiKey: PLANTED.key,
      }),
      fetch: stub.fetch,
      clock: () => now,
      timers: {
        sleep: async (ms, signal) => {
          await new Promise((r) => setImmediate(r));
          if (!signal.aborted) now += ms;
        },
      },
      fs: {
        exists: (p) =>
          fsp.lstat(p).then(
            () => true,
            (e) => e?.code !== "ENOENT",
          ),
        writeNew: (p, text) =>
          fsp.writeFile(p, text, { flag: "wx", mode: 0o600 }),
        rename: (a, b) => fsp.rename(a, b),
      },
      log: createLog(
        (text) => {
          process.stdout.write(text);
        },
        () => now,
      ),
      verifyGuard: async () => null,
    });
    return worker.run();
  });
  assert.equal(code, 6, "the refused complete ends the run with 6");
  // The planted values were in play: the token in the Authorization header of the app, the key in the stand-in's.
  assert.ok(
    requests.every(
      (r) => r.headers.authorization === `Bearer ${PLANTED.token}`,
    ),
  );
  assert.equal(stub.seen.length, 1);
  assert.equal(stub.seen[0].headers.authorization, `Bearer ${PLANTED.key}`);
  assert.ok(
    requests
      .find((r) => r.path.endsWith("/complete"))
      ?.body.includes(PLANTED.result),
  );
  const lines = written
    .join("")
    .split("\n")
    .filter((l) => l !== "");
  assert.ok(lines.length >= 5);
  for (const l of lines) {
    const e = JSON.parse(l);
    for (const k of Object.keys(e))
      assert.ok(LOG_KEYS.includes(k), `${k} in ${l}`);
    assert.ok(EVENT_LIST.includes(e.event), l);
    assert.match(e.ts, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(["info", "warn", "error"].includes(e.level));
  }
  const events = lines.map((l) => JSON.parse(l).event);
  assert.deepEqual(events.slice(0, 2), ["start", "claimed"]);
  assert.ok(events.includes("refused") && events.includes("unbooked_kept"));
  const files = filesUnder(home);
  const unbooked = files.filter(({ f }) => /unbooked-.*\.json$/.test(f));
  assert.equal(
    unbooked.length,
    1,
    "the unbooked file of the refused complete exists",
  );
  assert.equal(
    JSON.parse(unbooked[0].text).spend[0].ref,
    "msg:msg_fixture_question_0001",
  );
  // The runner's frames kept apart are searched too: no planted value may ride on them either.
  const everything = [
    written.join(""),
    JSON.stringify(frames),
    ...files.map((x) => x.text),
  ].join("\n");
  for (const [name, v] of [
    ["token", PLANTED.token],
    ["key", PLANTED.key],
    ["e-mail", PLANTED.email],
    ["idea", PLANTED.idea.slice(0, 20)],
    ["result", PLANTED.result],
    ["planted", "Planted"],
    ["lease token", LEASE],
  ])
    assert.ok(!everything.includes(v), `${name} found`);
});

test("WLG-2 the log refuses any other key or a value outside its form with a TypeError and writes nothing; its events and codes are closed lists (network, timeout, key_refused and budget among the codes); the event result_invalid carries only a rule of FINDING_RULES; only failed and completed carry a reason, of BUILD_REASONS", () => {
  assert.deepEqual([...EVENTS], EVENT_LIST);
  assert.equal(EVENT_LIST.length, 19);
  assert.deepEqual([...FINDING_RULES], FINDING_RULE_LIST);
  assert.ok(Object.isFrozen(FINDING_RULES));
  assert.deepEqual([...OWN_CODES], OWN_CODE_LIST);
  assert.deepEqual([...CODES].sort(), CODE_LIST);
  for (const c of [
    "network",
    "timeout",
    "key_refused",
    "token_refused",
    "budget",
    "booked",
    "spend_replay",
    "spend_unbookable",
    "spend_refused",
    "result_refused",
    "request_refused",
    "unposted",
    "write_failed",
    "lease_lost",
    "rate_limited",
    "db_unavailable",
    "invalid_spend",
    "mode_forbidden",
    "other",
  ])
    assert.ok(CODES.includes(c), c);
  const out = [];
  const log = createLog(
    (l) => out.push(l),
    () => Date.UTC(2026, 10, 30, 9, 0, 0),
  );
  const bad = [
    { event: "start", message: "free text" },
    { event: "start", error: "x" },
    { event: "nope" },
    { event: "backoff", code: "free text" },
    { event: "backoff", code: PLANTED.email },
    { event: "claimed", job_id: "not-a-uuid" },
    { event: "claimed", kind: "a kind" },
    { event: "exit", exit_code: 8 },
    { event: "exit", exit_code: -1 },
    { event: "backoff", status: 600 },
    { event: "backoff", ms: 1.5 },
    { event: "backoff", next_poll_ms: "3000" },
    { event: "sdk_log", code: "booked" },
    { event: "sdk_log" },
    { level: "debug", event: "start" },
    { event: "result_invalid", level: "warn", rule: "free text" },
    { event: "result_invalid", level: "warn", rule: PLANTED.email },
    { event: "result_invalid", level: "warn", rule: "$.goals[0]" },
    { event: "result_invalid", level: "warn", job_id: JOB_ID },
    { event: "failed", rule: "toString" },
    { event: "claimed", reason: "internal" },
    { event: "exit", reason: "internal" },
    { event: "refused", reason: "payload" },
    { event: "failed", reason: "engine_error" },
    { event: "failed", reason: PLANTED.email },
    { event: "completed", reason: "toString" },
    null,
    "start",
  ];
  for (const e of bad)
    assert.throws(
      () => log.line(/** @type {any} */ (e)),
      TypeError,
      JSON.stringify(e),
    );
  assert.equal(out.length, 0, "a refused entry writes nothing");
  log.line({
    event: "failed",
    level: "warn",
    code: "budget",
    job_id: JOB_ID,
    kind: "interview_turn",
  });
  log.line({
    event: "exit",
    level: "error",
    exit_code: 4,
    code: "key_refused",
  });
  log.line({ event: "backoff", code: "network", status: 0, ms: 2000 });
  log.line({ event: "sdk_log", code: "debug" });
  log.line({
    reason: "sha_mismatch",
    code: "spec_tampered",
    event: "failed",
    level: "warn",
  });
  log.line({ event: "completed", reason: "plan_failed" });
  log.line({
    rule: "source",
    kind: "spec_draft",
    job_id: JOB_ID,
    level: "warn",
    event: "result_invalid",
  });
  assert.deepEqual(
    out.map((l) => JSON.parse(l)),
    [
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "warn",
        event: "failed",
        job_id: JOB_ID,
        kind: "interview_turn",
        code: "budget",
      },
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "error",
        event: "exit",
        code: "key_refused",
        exit_code: 4,
      },
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "info",
        event: "backoff",
        code: "network",
        status: 0,
        ms: 2000,
      },
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "info",
        event: "sdk_log",
        code: "debug",
      },
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "warn",
        event: "failed",
        code: "spec_tampered",
        reason: "sha_mismatch",
      },
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "info",
        event: "completed",
        reason: "plan_failed",
      },
      {
        ts: "2026-11-30T09:00:00.000Z",
        level: "warn",
        event: "result_invalid",
        job_id: JOB_ID,
        kind: "spec_draft",
        rule: "source",
      },
    ],
  );
  // The written keys keep the order of the log's keys, `rule` last.
  assert.deepEqual(Object.keys(JSON.parse(out[out.length - 1])), [
    "ts",
    "level",
    "event",
    "job_id",
    "kind",
    "rule",
  ]);
  assert.ok(
    out.every((l) => l.endsWith("}\n") && !l.slice(0, -1).includes("\n")),
  );
});
