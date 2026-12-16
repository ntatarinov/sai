import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { KINDS } from "../../public/shared/ai/schemas.js";
import { WorkerError } from "../../worker/errors.js";
import {
  installGuard,
  verifyGuard,
  verifyGuardSync,
} from "../../worker/guard/claude-guard.js";
import { claimKinds } from "../../worker/jobs/registry.js";
import {
  CONTACT_ABORT_MS,
  CONTACT_PAUSE_MS,
  HEARTBEAT_MS,
} from "../../worker/loop.js";
import { tempDir } from "../fixtures/helpers.js";
import {
  HOME,
  JOB_ID,
  PLANTED,
  claim200,
  claim204,
  failProvider,
  fakeEntry,
  fakeSeams,
  hangProvider,
  okProvider,
  providerOf,
  refused,
  runLoop,
} from "../fixtures/worker/kit.js";

// REQ-119 criterion 3 (the code design M2WORK, 4.10.4 and 7.2; decisions/0142 Additions 3, 7 and 9): the fail-safe
// of the loop of app/worker/loop.js on an injected transport and a virtual clock — the contact pause after 60 s of
// failing requests (counted from the first failure), the abort at 150 s, the STOP file, the heartbeat halt, the idle
// exit, the closed table of the app's answers (fail closed: exit 5, 6 or 7 with the unbooked file), the order of
// the checks of a turn while spend is pending, and the stop path below the 120 s grace of compose. The expected
// times are the test's own literals (60 000, 150 000, 15 000 …), not read from the code; only WLS-3 reads the two
// constants, as the criterion asks.

const ok200 = { status: 200, body: { ok: true } };

/** The entries ref scripted:1 … scripted:n. */
const entries = (n) =>
  Array.from({ length: n }, (_, i) => fakeEntry(`scripted:${i + 1}`));

/** The index of the first call of `route` that `pick` accepts. */
const indexOf = (r, route, pick = () => true) =>
  r.calls.findIndex((c) => c.route === route && pick(c));

/** Whether no planted text stands in any file the run wrote. */
const noPlantedInFiles = (r) =>
  [...r.files.values()].every(
    (text) =>
      !text.includes(PLANTED.idea) &&
      !text.includes(PLANTED.email) &&
      !text.includes(PLANTED.result) &&
      !text.includes("Planted"),
  );

test("WLS-1 after 60 s of failing requests no claim is sent, the probe is /api/health, and claims resume after its 200", async () => {
  let healthy = false;
  const r = await runLoop({
    first: claim204(1000),
    idle: 30,
    answers: {
      claim: [
        () => (healthy ? claim204(30000) : refused(503, "db_unavailable")),
      ],
      health: [
        refused(503, "db_unavailable"),
        refused(503, "db_unavailable"),
        refused(0, "network"),
        () => {
          healthy = true;
          return ok200;
        },
      ],
    },
  });
  assert.equal(r.code, 0);
  const firstFail = r.calls[0];
  assert.equal(firstFail.route, "claim");
  const firstHealth = indexOf(r, "health");
  assert.ok(firstHealth > 0, "a health probe was sent");
  const failing = r.calls.slice(0, firstHealth);
  assert.ok(failing.every((c) => c.route === "claim"));
  assert.equal(
    failing.length,
    5,
    "claims while the failing time is below 60 s",
  );
  for (const c of failing) assert.ok(c.at - firstFail.at < 60000);
  assert.ok(r.calls[firstHealth].at - firstFail.at >= 60000);
  const backHealth = indexOfLastHealth(r);
  assert.ok(backHealth > firstHealth);
  assert.deepEqual(
    r.calls.slice(firstHealth, backHealth + 1).map((c) => c.route),
    ["health", "health", "health", "health"],
    "no claim while the contact is lost",
  );
  assert.equal(
    r.calls[backHealth + 1].route,
    "claim",
    "claims resume after the 200",
  );
  assert.equal(r.events.filter((e) => e === "contact_lost").length, 1);
  assert.equal(r.events.filter((e) => e === "contact_back").length, 1);
  assert.ok(
    r.events.indexOf("contact_lost") < r.events.indexOf("contact_back"),
  );
  const waits = r.lines.filter((l) => l.event === "backoff").map((l) => l.ms);
  assert.deepEqual(waits.slice(0, 5), [2000, 4000, 8000, 16000, 32000]);
  assert.ok(
    waits.every((ms) => ms <= 60000),
    "never over 60 s",
  );
  assert.ok(
    r.lines.some(
      (l) => l.event === "backoff" && l.code === "network" && l.status === 0,
    ),
    "no answer reads as status 0 with the code network",
  );
});

/** The index of the last health call of a run. */
function indexOfLastHealth(r) {
  let last = -1;
  r.calls.forEach((c, i) => {
    if (c.route === "health") last = i;
  });
  return last;
}

test("WLS-2 when the heartbeats have failed for 150 s the running job's signal is aborted, nothing is completed, and its spend is posted after the contact is back", async () => {
  const r = await runLoop({
    provider: hangProvider([fakeEntry("abort:1")]),
    idle: 10,
    answers: { heartbeat: [refused(503, "db_unavailable")] },
  });
  assert.equal(r.code, 0);
  const beats = r.calls.filter((c) => c.route === "heartbeat");
  assert.ok(beats.length >= 2);
  for (let i = 1; i < beats.length; i += 1)
    assert.equal(
      beats[i].at - beats[i - 1].at,
      20000,
      "a heartbeat every 20 s",
    );
  assert.equal(r.h.abortedAt - beats[0].at, 150000);
  assert.equal(r.n("complete"), 0);
  assert.equal(r.n("fail"), 0);
  const spendAt = indexOf(r, "spend");
  assert.ok(spendAt > 0);
  assert.deepEqual(r.calls[spendAt].body, {
    epoch: 1,
    spend: [fakeEntry("abort:1")],
  });
  assert.equal(r.n("spend"), 1);
  assert.ok(r.calls[spendAt].at >= r.h.abortedAt);
  assert.ok(
    r.calls.slice(0, spendAt).every((c) => c.route !== "claim"),
    "no claim before the pending spend is posted",
  );
  assert.ok(
    r.events.indexOf("contact_back") < r.events.indexOf("spend_posted:booked"),
  );
  assert.equal(r.unbooked.length, 0);
});

test("WLS-3 CONTACT_PAUSE_MS and CONTACT_ABORT_MS read from the module are 60 000 and 150 000, both below the 180 s lease of a build, and a heartbeat comes well within the 60 s lease of interview_turn and of spec_draft", () => {
  // The 180 s lease of a build is ARCH §8.4 and the code design M2WORK, C12 (the kind joins the registry with R3.3).
  const BUILD_LEASE_MS = 180000;
  assert.equal(CONTACT_PAUSE_MS, 60000);
  assert.equal(CONTACT_ABORT_MS, 150000);
  assert.ok(CONTACT_PAUSE_MS < CONTACT_ABORT_MS);
  assert.ok(CONTACT_ABORT_MS < BUILD_LEASE_MS);
  assert.equal(KINDS.interview_turn.leaseMs, 60000);
  assert.ok(HEARTBEAT_MS * 2 < KINDS.interview_turn.leaseMs);
  // The ТЗ draft of the code design M3IV (4.5.7, question О19): the same 60 s lease and the 20 s heartbeat.
  assert.equal(KINDS.spec_draft.leaseMs, 60000);
  assert.ok(HEARTBEAT_MS * 2 < KINDS.spec_draft.leaseMs);
});

test("WLS-4 with $SAI_WORKER_HOME/STOP present no request is sent for 10 minutes (no contact_lost), and removing it resumes the claims", async () => {
  const r = await runLoop({
    first: claim204(30000),
    idle: 30,
    stopFile: (h) => h.now < h.start + 600000,
  });
  assert.equal(r.code, 0);
  assert.equal(
    r.calls.filter((c) => c.at < r.h.start + 600000).length,
    0,
    "no claim and no probe while STOP stands",
  );
  assert.equal(r.events.filter((e) => e === "stop_file").length, 1);
  const first = r.calls[0];
  assert.equal(first.route, "claim");
  assert.ok(first.at >= r.h.start + 600000 && first.at < r.h.start + 630000);
  assert.ok(!r.events.includes("contact_lost"));
  assert.equal(r.n("health"), 0);
});

test("WLS-5 a heartbeat answer halt aborts the job: no complete and no fail is sent, its spend goes to /spend", async () => {
  const r = await runLoop({
    provider: hangProvider([fakeEntry("abort:1")]),
    idle: 1,
    answers: {
      heartbeat: [
        { status: 200, body: { control: "halt", lease_expires_at: "x" } },
      ],
    },
  });
  assert.equal(r.code, 0);
  assert.equal(r.n("heartbeat"), 1);
  assert.equal(r.h.abortedAt, r.calls[indexOf(r, "heartbeat")].at);
  assert.ok(r.lines.some((l) => l.event === "halt" && l.job_id === JOB_ID));
  assert.equal(r.n("complete"), 0);
  assert.equal(r.n("fail"), 0);
  assert.equal(r.n("spend"), 1);
  assert.ok(r.events.includes("spend_posted:booked"));
});

test("WLS-6 after SAI_WORKER_IDLE_EXIT_MIN minutes without a job the run ends with 0, counted from the end of the last job", async () => {
  const idle = await runLoop({ first: claim204(30000), idle: 2 });
  assert.equal(idle.code, 0);
  assert.equal(idle.h.now - idle.h.start, 120000);
  assert.deepEqual(idle.events.slice(-2), ["idle_exit", "exit"]);
  assert.equal(idle.lines.at(-1).exit_code, 0);
  assert.equal(idle.n("claim"), 3);
  const one = await runLoop({ first: claim204(30000), idle: 1 });
  assert.equal(one.h.now - one.h.start, 60000);
  // A job resets the idle time: the exit comes 2 minutes after the job ended, not after the start.
  const late = await runLoop({
    first: claim204(30000),
    idle: 2,
    answers: {
      claim: [claim204(30000), claim204(30000), claim200(), claim204(30000)],
    },
  });
  const done = late.calls.findIndex((c) => c.route === "complete");
  assert.ok(done > 0);
  assert.ok(late.h.now - late.calls[done].at >= 120000);
  assert.ok(late.h.now - late.calls[done].at < 120000 + 30000);
  assert.ok(late.events.includes("idle_exit"));
});

/**
 * The rows of the table «Answers of the app» that refuse (4.10.4): the label, the options of the run, the exit
 * code, the log code of the one refused line, the route and status refused, and the file the refusal writes
 * (route, app code, number of entries) or null.
 */
const REFUSALS = [
  ...[
    [400, "bad_body"],
    [404, "not_found"],
    [413, "body_too_large"],
    [415, "unsupported_type"],
    [422, "invalid_spend"],
    [403, "other"],
  ].map(([status, code]) => [
    `/spend ${status} ${code}`,
    {
      provider: okProvider(entries(21)),
      answers: {
        complete: [refused(409, "lease_lost")],
        spend: [refused(status, code)],
      },
    },
    5,
    "spend_refused",
    "spend",
    status,
    { route: "spend", code, n: 20 },
  ]),
  ...[
    [422, "invalid_output", 6, "result_refused"],
    [422, "invalid_spend", 5, "spend_refused"],
    [400, "bad_body", 6, "result_refused"],
    [404, "not_found", 6, "result_refused"],
    [413, "body_too_large", 6, "result_refused"],
    [415, "unsupported_type", 6, "result_refused"],
    [403, "other", 6, "result_refused"],
  ].map(([status, code, exit, line]) => [
    `complete ${status} ${code}`,
    { answers: { complete: [refused(status, code)] } },
    exit,
    line,
    "complete",
    status,
    { route: "complete", code, n: 1 },
  ]),
  ...[
    [422, "invalid_category", 6, "result_refused"],
    [422, "invalid_spend", 5, "spend_refused"],
    [400, "bad_body", 6, "result_refused"],
    [418, "other", 6, "result_refused"],
  ].map(([status, code, exit, line]) => [
    `fail ${status} ${code}`,
    {
      provider: failProvider("network"),
      answers: { fail: [refused(status, code)] },
    },
    exit,
    line,
    "fail",
    status,
    { route: "fail", code, n: 1 },
  ]),
  ...[
    [400, "bad_body"],
    [404, "not_found"],
    [413, "body_too_large"],
    [415, "unsupported_type"],
    [403, "other"],
  ].map(([status, code]) => [
    `claim ${status} ${code}`,
    { first: claim204(1000), answers: { claim: [refused(status, code)] } },
    7,
    "request_refused",
    "claim",
    status,
    null,
  ]),
  [
    "claim 200 without a lease token (a body outside its form)",
    {
      first: claim204(1000),
      answers: {
        claim: [
          (() => {
            const a = claim200();
            delete a.body.lease_token;
            return a;
          })(),
        ],
      },
    },
    7,
    "request_refused",
    "claim",
    200,
    null,
  ],
  ...[
    [415, "unsupported_type"],
    [400, "bad_body"],
    [403, "other"],
  ].map(([status, code]) => [
    `heartbeat ${status} ${code}`,
    {
      provider: hangProvider([fakeEntry("abort:1")]),
      answers: { heartbeat: [refused(status, code)] },
    },
    7,
    "request_refused",
    "heartbeat",
    status,
    null,
  ]),
];

test("WLS-7a every refused answer of the table: no claim after it, the exit code of its row, one refused line with its code and status, the request sent once, the unbooked file with the entries sent and no result or idea", async () => {
  assert.equal(REFUSALS.length, 26);
  for (const [label, opts, exit, lineCode, route, status, file] of REFUSALS) {
    const r = await runLoop({ idle: 5, ...opts });
    assert.equal(r.code, exit, label);
    const lines = r.lines.filter((l) => l.event === "refused");
    assert.equal(lines.length, 1, label);
    assert.equal(lines[0].code, lineCode, label);
    assert.equal(lines[0].status, status, label);
    assert.equal(r.lines.at(-1).event, "exit", label);
    assert.equal(r.lines.at(-1).exit_code, exit, label);
    const sent = r.calls.filter((c) => c.route === route);
    assert.equal(sent.length, 1, `${label}: the refused request is sent once`);
    const at = r.calls.indexOf(sent[0]);
    assert.equal(
      r.calls.slice(at + 1).filter((c) => c.route === "claim").length,
      0,
      `${label}: no claim after the refusal`,
    );
    assert.ok(noPlantedInFiles(r), `${label}: no planted text in a file`);
    if (route === "heartbeat") {
      assert.equal(r.n("complete") + r.n("fail"), 0, label);
      assert.equal(r.n("spend"), 1, `${label}: the job's spend posted once`);
      assert.ok(r.calls.indexOf(sent[0]) < indexOf(r, "spend"), label);
    }
    if (file === null) {
      assert.equal(r.unbooked.length, 0, label);
      continue;
    }
    const kept = r.unbooked.filter((f) => f.json.reason === "refused");
    assert.equal(kept.length, 1, label);
    const f = kept[0].json;
    assert.deepEqual(
      Object.keys(f).sort(),
      ["code", "epoch", "job_id", "reason", "route", "spend", "status", "ts"],
      label,
    );
    assert.equal(f.route, file.route, label);
    assert.equal(f.status, status, label);
    assert.equal(f.code, file.code, label);
    assert.equal(f.job_id, JOB_ID, label);
    assert.equal(f.epoch, 1, label);
    assert.equal(f.spend.length, file.n, label);
    assert.deepEqual(
      f.spend,
      sent[0].body.spend,
      `${label}: the entries as sent`,
    );
    assert.match(
      kept[0].path,
      /^\/var\/lib\/sai-worker\/logs\/unbooked-\d{8}T\d{6}Z-0f0f0f0f-0000-4000-8000-000000000001-1\.json$/,
      label,
    );
    if (route === "spend") {
      // The one entry that was still pending is written too, as unposted.
      const left = r.unbooked.filter((x) => x.json.reason === "unposted");
      assert.equal(left.length, 1, label);
      assert.deepEqual(left[0].json.spend, [fakeEntry("scripted:21")], label);
    } else assert.equal(r.unbooked.length, 1, label);
    assert.ok(
      [...r.files.keys()].every((p) => !p.endsWith(".tmp")),
      `${label}: no temporary file left`,
    );
  }
});

test("WLS-7b /spend 200 with booked below the entries is spend_replay, booked equal is booked, and a 409 keeps the entry in the file as lease_lost; the loop goes on in each", async () => {
  const replay = await runLoop({
    idle: 1,
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [{ status: 200, body: { booked: 0 } }],
    },
  });
  assert.equal(replay.code, 0);
  assert.ok(replay.events.includes("spend_posted:spend_replay"));
  assert.ok(!replay.events.includes("spend_posted:booked"));
  assert.ok(
    replay.calls
      .slice(indexOf(replay, "spend") + 1)
      .some((c) => c.route === "claim"),
  );
  assert.equal(replay.unbooked.length, 0);
  const two = await runLoop({
    idle: 1,
    provider: okProvider(entries(2)),
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [{ status: 200, body: { booked: 1 } }],
    },
  });
  assert.ok(
    two.events.includes("spend_posted:spend_replay"),
    "one of two booked",
  );
  const booked = await runLoop({
    idle: 1,
    answers: { complete: [refused(409, "lease_lost")] },
  });
  assert.ok(booked.events.includes("spend_posted:booked"));
  assert.ok(booked.events.includes("lease_lost:lease_lost"));
  const lost = await runLoop({
    idle: 1,
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [refused(409, "lease_lost")],
    },
  });
  assert.equal(lost.code, 0);
  assert.equal(lost.n("spend"), 1);
  assert.ok(lost.events.includes("lease_lost:spend_unbookable"));
  assert.equal(lost.unbooked.length, 1);
  assert.equal(lost.unbooked[0].json.reason, "lease_lost");
  assert.equal(lost.unbooked[0].json.route, "spend");
  assert.equal(lost.unbooked[0].json.status, 409);
  assert.equal(lost.unbooked[0].json.code, "lease_lost");
  assert.deepEqual(lost.unbooked[0].json.spend, [fakeEntry()]);
  assert.ok(
    lost.calls
      .slice(indexOf(lost, "spend") + 1)
      .some((c) => c.route === "claim"),
  );
  assert.ok(lost.events.includes("unbooked_kept:lease_lost"));
});

test("WLS-7c a 429 of any route waits its Retry-After (at least 1 s, at most 60 s) and sends the same request again, with no exit", async () => {
  const after = (ms) => refused(429, "rate_limited", { retryAfterMs: ms });
  const cases = [
    [
      "complete",
      {
        answers: {
          complete: [after(3000), { status: 200, body: { ok: true } }],
        },
      },
      3000,
    ],
    [
      "fail",
      {
        provider: failProvider(),
        answers: {
          fail: [
            after(3000),
            { status: 200, body: { requeued: true, run_after: null } },
          ],
        },
      },
      3000,
    ],
    [
      "claim",
      {
        first: claim204(1000),
        answers: { claim: [after(3000), claim204(30000)] },
      },
      3000,
    ],
    [
      "spend",
      {
        answers: {
          complete: [refused(409, "lease_lost")],
          spend: [after(3000), { status: 200, body: { booked: 1 } }],
        },
      },
      3000,
    ],
    [
      "heartbeat",
      {
        provider: hangProvider(),
        answers: {
          heartbeat: [
            after(3000),
            { status: 200, body: { control: "halt", lease_expires_at: "x" } },
          ],
        },
      },
      3000,
    ],
    [
      "complete",
      {
        answers: { complete: [after(0), { status: 200, body: { ok: true } }] },
      },
      1000,
    ],
    [
      "complete",
      {
        answers: {
          complete: [after(600000), { status: 200, body: { ok: true } }],
        },
      },
      60000,
    ],
    [
      "complete",
      {
        answers: {
          complete: [
            refused(429, "rate_limited"),
            { status: 200, body: { ok: true } },
          ],
        },
      },
      1000,
    ],
  ];
  for (const [route, opts, wait] of cases) {
    const r = await runLoop({ idle: 1, ...opts });
    const label = `${route} 429 → ${wait}`;
    assert.equal(r.code, 0, label);
    const sent = r.calls.filter((c) => c.route === route);
    assert.ok(sent.length >= 2, label);
    assert.equal(sent[1].at - sent[0].at, wait, label);
    if (route !== "claim" && route !== "heartbeat")
      assert.deepEqual(
        sent[1].body,
        sent[0].body,
        `${label}: the same request`,
      );
    assert.ok(
      r.lines.some(
        (l) =>
          l.event === "backoff" &&
          l.code === "rate_limited" &&
          l.status === 429 &&
          l.ms === wait,
      ),
      label,
    );
    assert.ok(!r.events.some((e) => e.startsWith("refused")), label);
  }
});

test("WLS-7d a 401 of any route ends the run with 4 and the exit line token_refused; spend still pending goes to the unbooked file as unposted", async () => {
  const claim = await runLoop({
    first: claim204(1000),
    answers: { claim: [refused(401, "auth_required")] },
  });
  assert.equal(claim.code, 4);
  assert.equal(claim.lines.at(-1).code, "token_refused");
  assert.equal(claim.lines.at(-1).exit_code, 4);
  assert.equal(claim.calls.length, 1, "no request after the 401");
  const complete = await runLoop({
    answers: { complete: [refused(401, "auth_required")] },
  });
  assert.equal(complete.code, 4);
  assert.equal(complete.calls.at(-1).route, "complete");
  assert.equal(complete.unbooked.length, 1);
  assert.equal(complete.unbooked[0].json.reason, "unposted");
  assert.deepEqual(complete.unbooked[0].json.spend, [fakeEntry()]);
  const spend = await runLoop({
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [refused(401, "auth_required")],
    },
  });
  assert.equal(spend.code, 4);
  assert.equal(spend.n("spend"), 1);
  assert.equal(spend.unbooked.length, 1);
  assert.equal(spend.unbooked[0].json.reason, "unposted");
  assert.equal(spend.unbooked[0].json.status, 401);
  assert.equal(spend.unbooked[0].json.code, "auth_required");
  const beat = await runLoop({
    provider: hangProvider([fakeEntry("abort:1")]),
    answers: { heartbeat: [refused(401, "auth_required")] },
  });
  assert.equal(beat.code, 4);
  assert.equal(
    beat.n("complete") + beat.n("fail") + beat.n("spend") + beat.n("claim"),
    0,
  );
  assert.deepEqual(beat.unbooked[0].json.spend, [fakeEntry("abort:1")]);
});

test("WLS-8 with spend pending (the /spend answers 503, then no answer) no claim is sent and the post goes on while a STOP file stands, logged as stop_file once in the first turn after it appears; a guard edit ends the run with 3, the idle exit ends it with 0, and each exit writes the entry as unposted", async () => {
  let plantedAt = null;
  const r = await runLoop({
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [refused(503, "db_unavailable"), refused(0, "timeout")],
    },
    onSleep: ({ h }) => {
      if (plantedAt === null && h.n("spend") >= 2) {
        plantedAt = h.now;
        h.files.set(`${HOME}/STOP`, "");
      }
      if (h.n("spend") >= 5) h.tamper();
    },
  });
  assert.equal(r.code, 3);
  assert.equal(r.n("claim"), 0);
  assert.ok(plantedAt !== null);
  assert.ok(
    r.calls.filter((c) => c.route === "spend" && c.at > plantedAt).length >= 3,
    "the pending post goes out while STOP stands",
  );
  // ISS-0158: the STOP file is logged in the first turn after it appears (the turn of the first post after it),
  // once, before the guard exit, while the post goes on.
  const firstAfter = r.calls.find(
    (c) => c.route === "spend" && c.at > plantedAt,
  );
  const stopLines = r.lines.filter((l) => l.event === "stop_file");
  assert.equal(stopLines.length, 1);
  assert.equal(Date.parse(stopLines[0].ts), firstAfter.at);
  assert.ok(r.events.indexOf("stop_file") < r.events.indexOf("guard_tampered"));
  assert.ok(
    r.calls.filter((c) => c.route === "spend" && c.at > firstAfter.at).length >=
      2,
    "the post goes on after the stop_file line",
  );
  assert.ok(r.events.includes("guard_tampered"));
  assert.equal(r.lines.at(-1).exit_code, 3);
  assert.equal(r.unbooked.length, 1);
  assert.equal(r.unbooked[0].json.reason, "unposted");
  assert.deepEqual(r.unbooked[0].json.spend, [fakeEntry()]);
  // The post that STOP did not hold back books the entry; then STOP keeps the claims off and is logged.
  let stopAt = null;
  const booked = await runLoop({
    idle: 10,
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [
        refused(503, "db_unavailable"),
        { status: 200, body: { booked: 1 } },
      ],
    },
    onSleep: ({ h }) => {
      if (stopAt === null && h.n("spend") === 1) {
        stopAt = h.now;
        h.files.set(`${HOME}/STOP`, "");
      }
    },
  });
  assert.equal(booked.code, 0);
  assert.equal(booked.n("spend"), 2);
  assert.ok(booked.calls.find((c) => c.route === "spend" && c.at > stopAt));
  assert.ok(booked.events.includes("spend_posted:booked"));
  assert.ok(booked.events.includes("stop_file"));
  assert.equal(booked.n("claim"), 0);
  const never = await runLoop({
    idle: 2,
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [refused(0, "timeout")],
    },
  });
  assert.equal(never.code, 0);
  assert.equal(never.n("claim"), 0);
  assert.ok(never.events.includes("idle_exit"));
  assert.ok(never.h.now - never.h.start >= 120000);
  assert.equal(never.unbooked.length, 1);
  assert.equal(never.unbooked[0].json.reason, "unposted");
  // A guard edit while spend is pending is found before the post.
  const guard = await runLoop({
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [refused(503, "db_unavailable")],
    },
    verifyGuard: async (h) => (h.n("complete") === 1 ? "guard_tampered" : null),
  });
  assert.equal(guard.code, 3);
  assert.equal(guard.n("spend"), 0);
  assert.equal(guard.n("claim"), 0);
  assert.equal(guard.unbooked.length, 1);
  assert.equal(guard.unbooked[0].json.reason, "unposted");
});

test("WLS-9 the contact is counted from the first failing request: an idle worker on 204 answers for 20 minutes and a STOP file after a good answer never lose it; a STOP file after a failure loses it once, then one probe brings it back", async () => {
  const idle = await runLoop({ first: claim204(60000), idle: 20 });
  assert.equal(idle.code, 0);
  assert.ok(idle.n("claim") >= 19);
  assert.equal(idle.n("health"), 0);
  assert.ok(!idle.events.includes("contact_lost"));
  const tenMinutes = (when) => {
    let from = null;
    return (h) => {
      if (!when(h)) return false;
      from ??= h.now;
      return h.now - from < 600000;
    };
  };
  const claims = [
    refused(503, "db_unavailable"),
    claim204(3000),
    claim204(3000),
    refused(401, "auth_required"),
  ];
  const p1 = await runLoop({
    first: null,
    idle: 30,
    answers: { claim: [...claims] },
    stopFile: tenMinutes((h) => h.n("claim") === 2),
  });
  assert.equal(p1.code, 4);
  assert.ok(p1.events.includes("stop_file"));
  assert.equal(p1.n("health"), 0);
  assert.ok(!p1.events.includes("contact_lost"));
  const p1b = await runLoop({
    first: null,
    idle: 30,
    answers: { claim: [...claims] },
    stopFile: tenMinutes((h) => h.n("claim") === 1),
  });
  assert.equal(p1b.code, 4);
  assert.equal(p1b.n("health"), 1);
  assert.equal(p1b.events.filter((e) => e === "contact_lost").length, 1);
  assert.equal(p1b.events.filter((e) => e === "contact_back").length, 1);
});

test("WLS-10 the stop path ends below the 120 s grace of compose when every request takes the client's full 15 s", async () => {
  // (a) SIGTERM while a claim is under way that answers 204 with 60 000: the exit follows that claim at once.
  const a = await runLoop({
    first: null,
    reqMs: 15000,
    answers: {
      claim: [
        ({ h }) => {
          h.stopAt = h.now;
          h.stop();
          return claim204(60000);
        },
      ],
    },
  });
  assert.equal(a.code, 0);
  assert.equal(a.n("claim"), 1);
  assert.equal(a.h.now - a.h.stopAt, 15000);
  // (b) SIGTERM during a job whose heartbeats and fail answer 503: exactly one fail (category timeout), the spend
  // in the unbooked file as unposted, the exit within 115 s of the stop.
  const stopInRun = (spend) =>
    providerOf((job, { signal }, h) => {
      h.stopAt = h.now;
      h.stop();
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => {
          h.abortedAt = h.now;
          reject(new WorkerError("E_ABORTED", "aborted", { spend }));
        }),
      );
    });
  const b = await runLoop({
    reqMs: 15000,
    provider: stopInRun([fakeEntry("abort:1")]),
    answers: {
      heartbeat: [refused(503, "db_unavailable")],
      fail: [refused(503, "db_unavailable")],
    },
  });
  assert.equal(b.code, 0);
  assert.equal(b.n("fail"), 1);
  assert.equal(
    b.calls.find((c) => c.route === "fail").body.category,
    "timeout",
  );
  assert.equal(
    b.h.abortedAt - b.h.stopAt,
    100000,
    "the grace of a running job",
  );
  assert.ok(b.h.now - b.h.stopAt <= 115000, `${b.h.now - b.h.stopAt} ms`);
  assert.ok(b.calls.every((c) => c.at + 15000 <= b.h.stopAt + 115000));
  assert.equal(b.unbooked.length, 1);
  assert.equal(b.unbooked[0].json.reason, "unposted");
  assert.deepEqual(b.unbooked[0].json.spend, [fakeEntry("abort:1")]);
  assert.equal(b.n("claim"), 0);
  // (c) the same with the grace fail refused 422 invalid_spend: exit 5, the refused file, still within 115 s.
  const c = await runLoop({
    reqMs: 15000,
    provider: stopInRun([fakeEntry("abort:1")]),
    answers: {
      heartbeat: [refused(503, "db_unavailable")],
      fail: [refused(422, "invalid_spend")],
    },
  });
  assert.equal(c.code, 5);
  assert.ok(c.h.now - c.h.stopAt <= 115000);
  assert.equal(c.unbooked.length, 1);
  assert.equal(c.unbooked[0].json.reason, "refused");
  assert.equal(c.unbooked[0].json.route, "fail");
  // (d) SIGTERM with a 429 on complete: one complete, no wait of the Retry-After, the spend unposted in the file.
  const d = await runLoop({
    answers: {
      complete: [
        ({ h }) => {
          h.stop();
          return refused(429, "rate_limited", { retryAfterMs: 30000 });
        },
      ],
    },
  });
  assert.equal(d.code, 0);
  assert.equal(d.n("complete"), 1);
  assert.equal(d.h.now, d.h.start, "no wait after the stop");
  assert.equal(d.unbooked.length, 1);
  assert.equal(d.unbooked[0].json.reason, "unposted");
  // (e) SIGTERM during a job whose complete answers 503: the hand-back is sent once and not repeated, the spend
  // goes to the unbooked file as unposted.
  const e = await runLoop({
    provider: providerOf(async (job, ctx, h) => {
      h.stop();
      return {
        ok: true,
        result: { kind: "done" },
        demo: true,
        spend: [fakeEntry()],
      };
    }),
    answers: { complete: [refused(503, "db_unavailable")] },
  });
  assert.equal(e.code, 0);
  assert.equal(e.n("complete"), 1);
  assert.equal(e.unbooked.length, 1);
  assert.equal(e.unbooked[0].json.reason, "unposted");
});

test("WLS-11 a job that a claim answers after the stop began is handed back at once by a fail of category timeout with no spend, without a provider call", async () => {
  const stopThenJob = ({ h }) => {
    h.stop();
    return claim200();
  };
  const r = await runLoop({
    first: null,
    provider: hangProvider(),
    answers: { claim: [stopThenJob] },
  });
  assert.equal(r.code, 0);
  assert.deepEqual(r.events, [
    "start",
    "stopping",
    "claimed",
    "failed:timeout",
    "exit",
  ]);
  assert.equal(r.runs.length, 0);
  const fails = r.calls.filter((c) => c.route === "fail");
  assert.equal(fails.length, 1);
  assert.deepEqual(fails[0].body, {
    lease_token: "L".repeat(43),
    epoch: 1,
    category: "timeout",
    spend: [],
  });
  assert.equal(r.h.now, r.h.start);
  const down = await runLoop({
    first: null,
    provider: hangProvider(),
    answers: { claim: [stopThenJob], fail: [refused(503, "db_unavailable")] },
  });
  assert.equal(down.code, 0);
  assert.equal(down.n("fail"), 1, "no repeat after the stop");
  assert.equal(down.runs.length, 0);
  assert.equal(down.unbooked.length, 0);
  assert.equal(down.n("claim"), 1);
});

test("WLS-12 a hand-back or spend post answered 200 with budget: true is logged with the code budget and the loop goes on (no exit 5, no file)", async () => {
  const budget = { status: 200, body: { ok: true, budget: true } };
  const complete = await runLoop({ idle: 1, answers: { complete: [budget] } });
  assert.equal(complete.code, 0);
  assert.ok(complete.events.includes("failed:budget"));
  assert.equal(complete.lines.find((l) => l.event === "failed").level, "warn");
  assert.ok(!complete.events.includes("completed"));
  assert.ok(
    complete.calls
      .slice(indexOf(complete, "complete") + 1)
      .some((c) => c.route === "claim"),
  );
  assert.equal(complete.unbooked.length, 0);
  const fail = await runLoop({
    idle: 1,
    provider: failProvider("network"),
    answers: {
      fail: [
        {
          status: 200,
          body: { requeued: false, run_after: null, budget: true },
        },
      ],
    },
  });
  assert.equal(fail.code, 0);
  assert.ok(fail.events.includes("failed:budget"));
  assert.ok(!fail.events.includes("failed:network"));
  assert.ok(
    fail.calls
      .slice(indexOf(fail, "fail") + 1)
      .some((c) => c.route === "claim"),
  );
  const spend = await runLoop({
    idle: 1,
    answers: {
      complete: [refused(409, "lease_lost")],
      spend: [{ status: 200, body: { booked: 1, budget: true } }],
    },
  });
  assert.equal(spend.code, 0);
  assert.ok(spend.events.includes("spend_posted:budget"));
  assert.equal(spend.unbooked.length, 0);
  for (const r of [complete, fail, spend])
    assert.ok(!r.events.some((e) => e.startsWith("refused")));
});

test("WLS-13 an outcome with stopWorker (the Messages API refused the key) is failed once, then the run ends with 4 and the exit line key_refused", async () => {
  const r = await runLoop({
    provider: providerOf(async () => ({
      ok: false,
      category: "network",
      stopWorker: true,
      spend: [],
    })),
  });
  assert.equal(r.code, 4);
  assert.equal(r.n("fail"), 1);
  assert.equal(
    r.calls.find((c) => c.route === "fail").body.category,
    "network",
  );
  assert.equal(r.lines.at(-1).event, "exit");
  assert.equal(r.lines.at(-1).code, "key_refused");
  assert.equal(r.n("claim"), 0);
  const plain = await runLoop({
    idle: 1,
    provider: failProvider("network", []),
  });
  assert.equal(plain.code, 0, "without stopWorker the loop goes on");
  assert.ok(plain.events.includes("failed:network"));
});

test("WLS-14 the unbooked file keeps each entry only in its closed form: exactly ref, mode, model, usd, accounted and tokens, a text outside its form as null, only the four token keys", async () => {
  const planted = {
    ref: "e:3",
    mode: "fake",
    model: `PLANTED-MODEL ${PLANTED.idea}`,
    usd: 0,
    accounted: "assumed",
    tokens: { input: 1, note: `${PLANTED.email}`, output: Number.NaN },
    note: `${PLANTED.idea} ${PLANTED.token}`,
  };
  const bad = {
    ref: `bad ref ${PLANTED.email}`,
    mode: "other",
    model: "scripted",
    usd: "1",
    accounted: "x",
    tokens: "y",
  };
  const r = await runLoop({
    provider: okProvider([planted, bad]),
    answers: { complete: [refused(422, "invalid_output")] },
  });
  assert.equal(r.code, 6);
  assert.equal(r.unbooked.length, 1);
  const [e, f] = r.unbooked[0].json.spend;
  assert.deepEqual(Object.keys(e), [
    "ref",
    "mode",
    "model",
    "usd",
    "accounted",
    "tokens",
  ]);
  assert.deepEqual(e, {
    ref: "e:3",
    mode: "fake",
    model: null,
    usd: 0,
    accounted: "assumed",
    tokens: { input: 1, output: null },
  });
  assert.deepEqual(f, {
    ref: null,
    mode: null,
    model: "scripted",
    usd: null,
    accounted: null,
    tokens: {},
  });
  const text = r.unbooked[0].text;
  for (const v of [PLANTED.idea, PLANTED.email, PLANTED.token, "PLANTED"])
    assert.ok(!text.includes(v), v);
});

test("WLS-15 the worker's half of the demo rule and the kind check run before the provider: a fake worker fails a customer's job mode_forbidden without a run unless ALLOW_FAKE=1 with NODE_ENV=test; a kind it does not serve is failed invalid_input", async () => {
  const customer = claim200({ orgKind: "customer" });
  const off = await runLoop({ idle: 1, first: customer, allowFake: false });
  assert.equal(off.runs.length, 0);
  const fail = off.calls.find((c) => c.route === "fail");
  assert.deepEqual(fail.body, {
    lease_token: "L".repeat(43),
    epoch: 1,
    category: "mode_forbidden",
    spend: [],
  });
  assert.ok(off.events.includes("failed:mode_forbidden"));
  assert.equal(off.n("complete"), 0);
  const on = await runLoop({ idle: 1, first: customer, allowFake: true });
  assert.equal(on.runs.length, 1);
  assert.equal(on.n("complete"), 1);
  const api = await runLoop({
    idle: 1,
    first: customer,
    mode: "api",
    provider: okProvider([], "api"),
  });
  assert.equal(api.runs.length, 1, "the rule is of mode fake only");
  const kind = await runLoop({
    idle: 1,
    first: claim200({ kind: "spec_revise" }),
  });
  assert.equal(kind.runs.length, 0);
  assert.equal(
    kind.calls.find((c) => c.route === "fail").body.category,
    "invalid_input",
  );
});

test("WLS-16 SIGTERM during a text job lets it finish and complete; no further claim is sent and the run ends with 0", async () => {
  const r = await runLoop({
    idle: 10,
    provider: providerOf(async (job, ctx, h) => {
      h.stop();
      return {
        ok: true,
        result: { kind: "done" },
        demo: true,
        spend: [fakeEntry()],
      };
    }),
  });
  assert.equal(r.code, 0);
  assert.equal(r.n("complete"), 1);
  assert.equal(r.n("claim"), 0);
  assert.equal(r.n("fail"), 0);
  assert.ok(r.events.indexOf("stopping") < r.events.indexOf("completed"));
  assert.equal(r.events.at(-1), "exit");
});

// REQ-124 criterion 1 (the code design M3BUILD, 4.2): the job handlers of the loop. A handler here only records its
// jobs: no engine runs.

/** A handler of the kind build that records each job and its context and answers a paused build. */
function recordingHandler() {
  /** @type {{ job: any, ctx: any }[]} */
  const seen = [];
  const handler = Object.freeze({
    kind: "build",
    run: async (/** @type {any} */ job, /** @type {any} */ ctx) => {
      seen.push({ job, ctx });
      return {
        ok: true,
        result: { outcome: "paused" },
        demo: true,
        spend: [],
      };
    },
  });
  return { seen, handlers: { build: handler } };
}

test("WLS-17 with a build handler every claim names interview_turn and build once each, and an owner's build job goes to the handler, never to the provider", async () => {
  const rec = recordingHandler();
  const r = await runLoop({
    idle: 1,
    first: claim200({ kind: "build" }),
    handlers: rec.handlers,
    ...fakeSeams(),
  });
  assert.equal(r.code, 0);
  const claims = r.calls.filter((c) => c.route === "claim");
  assert.ok(claims.length > 0);
  for (const c of claims)
    assert.deepEqual(c.body.kinds, ["interview_turn", "build"]);
  assert.equal(rec.seen.length, 1);
  assert.equal(rec.seen[0].job.id, JOB_ID);
  assert.equal(rec.seen[0].job.kind, "build");
  assert.ok(rec.seen[0].ctx.signal instanceof AbortSignal);
  assert.equal(r.runs.length, 0, "the provider is not asked");
  assert.equal(r.lines.find((l) => l.event === "claimed").kind, "build");
  assert.equal(r.n("fail"), 0);
  assert.deepEqual(r.calls.find((c) => c.route === "complete").body.result, {
    outcome: "paused",
  });
  // A kind that a provider and a handler both serve is named once.
  assert.deepEqual(
    claimKinds({ kinds: ["interview_turn", "build"] }, rec.handlers),
    ["interview_turn", "build"],
  );
});

test("WLS-18 with a build handler an interview_turn job still goes to the provider, and the handler is not asked", async () => {
  const rec = recordingHandler();
  const r = await runLoop({
    idle: 1,
    handlers: rec.handlers,
    ...fakeSeams(),
  });
  assert.equal(r.code, 0);
  assert.equal(r.runs.length, 1);
  assert.equal(rec.seen.length, 0);
  assert.equal(r.n("complete"), 1);
  assert.equal(r.n("fail"), 0);
});

test("WLS-19 a kind that neither the provider nor a handler serves is failed invalid_input, and neither is asked", async () => {
  const rec = recordingHandler();
  const r = await runLoop({
    idle: 1,
    first: claim200({ kind: "spec_revise" }),
    handlers: rec.handlers,
    ...fakeSeams(),
  });
  assert.equal(r.code, 0);
  assert.equal(r.runs.length, 0);
  assert.equal(rec.seen.length, 0);
  assert.equal(r.n("complete"), 0);
  assert.equal(
    r.calls.find((c) => c.route === "fail").body.category,
    "invalid_input",
  );
  assert.equal(r.lines.find((l) => l.event === "claimed").kind, undefined);
});

test("WLS-29 a loop with a handler and without syncFs or without verifyGuardSync is refused E_CONFIG handler_deps before any claim; with both it runs; with no handlers it claims the provider's kinds only", async () => {
  const { handlers } = recordingHandler();
  for (const missing of ["syncFs", "verifyGuardSync"]) {
    let claims = 0;
    const seams = fakeSeams();
    delete seams[missing];
    await assert.rejects(
      runLoop({
        idle: 1,
        first: null,
        handlers,
        ...seams,
        answers: {
          claim: [
            () => {
              claims += 1;
              return claim204();
            },
          ],
        },
      }),
      (err) =>
        err instanceof WorkerError &&
        err.code === "E_CONFIG" &&
        err.reason === "handler_deps",
      missing,
    );
    assert.equal(claims, 0, missing);
  }
  const both = await runLoop({
    idle: 1,
    first: null,
    handlers,
    ...fakeSeams(),
  });
  assert.equal(both.code, 0);
  assert.ok(both.n("claim") > 0);
  const none = await runLoop({ idle: 1, first: null });
  assert.equal(none.code, 0);
  const claims = none.calls.filter((c) => c.route === "claim");
  assert.ok(claims.length > 0);
  for (const c of claims) assert.deepEqual(c.body.kinds, ["interview_turn"]);
});

// REQ-124 (the code design M3BUILD, 4.2): what the loop gives to a handler for one job. A handler here is a script of
// the test on the injected transport and clock: no engine runs.

/** The default answer of a handler's script: a paused build with no spend. */
const paused = (spend = []) => ({
  ok: true,
  result: { outcome: "paused" },
  demo: true,
  spend,
});

/** The entries of a job that ends by the abort of its signal. */
const aborted = (spend = []) =>
  new WorkerError("E_ABORTED", "aborted", { spend });

/** Lets every wait that is already due end, the loop's own wait among them. */
const settle = async () => {
  for (let i = 0; i < 3; i += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

/**
 * One owner's build job run by a handler whose run is `script(ctx, h, job)` (h: the handle of runLoop).
 * @param {(ctx: any, h: any, job: any) => Promise<any>} script
 * @param {Record<string, any>} [options] the options of runLoop
 */
async function buildRun(script, options = {}) {
  /** @type {any} */
  let h = null;
  return runLoop({
    idle: 1,
    first: claim200({ kind: "build" }),
    handlers: {
      build: Object.freeze({
        kind: "build",
        run: (/** @type {any} */ job, /** @type {any} */ ctx) =>
          script(ctx, h, job),
      }),
    },
    // The loop asks its guard before every run: the handle of the run is taken there.
    verifyGuard: async (handle) => {
      h = handle;
      return null;
    },
    ...fakeSeams(),
    ...options,
  });
}

/** The four requests of a handler's context, each with the route it goes to. */
const REQUESTS = [
  ["events", (ctx) => ctx.send.events({ events: [] })],
  ["file", (ctx) => ctx.send.file({ path: "index.html" })],
  ["artifact", (ctx) => ctx.send.artifact({ manifest: [] })],
  ["spend", (ctx) => ctx.spend([fakeEntry()])],
];

/** A 200 that each of the four requests reads as ok. */
const stored = { status: 200, body: { booked: 1 } };

test("WLS-20 the context of a handler holds the loop's own parts, and its view reads the STOP file, the stop and the failing time at the moment it is asked", async () => {
  let stop = false;
  /** @type {string[]} */
  const asked = [];
  const verifyGuardSync = () => null;
  const env = { PATH: "/usr/bin" };
  const r = await buildRun(
    async (ctx, h, job) => {
      assert.equal(job.id, JOB_ID);
      assert.equal(ctx.signal.aborted, false);
      assert.equal(ctx.config.home, HOME);
      assert.equal(ctx.providerConfig.mode, "fake");
      assert.deepEqual(ctx.env, env);
      assert.equal(ctx.verifyGuardSync, verifyGuardSync);
      assert.equal(ctx.clock(), h.now);
      assert.equal(typeof ctx.timers.sleep, "function");
      assert.equal(typeof ctx.log.line, "function");
      assert.deepEqual(ctx.view(), {
        stopFile: false,
        stopping: false,
        failingForMs: 0,
      });
      stop = true;
      assert.equal(ctx.view().stopFile, true);
      stop = false;
      assert.equal(ctx.view().stopFile, false);
      await ctx.send.events({ events: [] });
      h.now += 5000;
      assert.equal(ctx.view().failingForMs, 5000);
      h.now += 1000;
      assert.equal(ctx.view().failingForMs, 6000);
      h.stop();
      assert.equal(ctx.view().stopping, true);
      return paused();
    },
    {
      env,
      verifyGuardSync,
      syncFs: {
        exists: (/** @type {string} */ p) => {
          asked.push(p);
          return stop;
        },
      },
      answers: { events: [refused(503, "db_unavailable")] },
    },
  );
  assert.equal(r.code, 0);
  assert.equal(r.n("complete"), 1);
  assert.ok(asked.length > 0);
  assert.ok(asked.every((p) => p === `${HOME}/STOP`));
  // With no env the handler gets an empty one.
  const none = await buildRun(
    async (ctx) => {
      assert.deepEqual(ctx.env, {});
      return paused();
    },
    { env: undefined },
  );
  assert.equal(none.n("complete"), 1);
});

test("WLS-21 a request of a handler is read as ok, retry or refused by its status, goes out with the job's lease and ends nothing", async () => {
  const rows = [
    [stored, { kind: "ok", status: 200, body: { booked: 1 } }],
    [
      refused(0, "network"),
      { kind: "retry", status: 0, code: "network", waitMs: 2000 },
    ],
    [
      refused(0, "timeout"),
      { kind: "retry", status: 0, code: "timeout", waitMs: 2000 },
    ],
    [
      refused(500, "server_error"),
      { kind: "retry", status: 500, code: "server_error", waitMs: 2000 },
    ],
    [
      refused(503, "db_unavailable"),
      { kind: "retry", status: 503, code: "db_unavailable", waitMs: 2000 },
    ],
    [
      refused(429, "rate_limited", { retryAfterMs: 3000 }),
      { kind: "retry", status: 429, code: "rate_limited", waitMs: 3000 },
    ],
    ...[
      [400, "bad_body"],
      [403, "other"],
      [404, "not_found"],
      [413, "body_too_large"],
      [415, "unsupported_type"],
      [422, "invalid_output"],
    ].map(([status, code]) => [
      refused(status, code),
      { kind: "refused", status, code },
    ]),
  ];
  for (const [route, request] of REQUESTS) {
    for (const [answer, expected] of rows) {
      const label = `${route} ${answer.status}`;
      let seen = 0;
      const r = await buildRun(
        async (ctx) => {
          assert.deepEqual(await request(ctx), expected, label);
          assert.equal(ctx.signal.aborted, false, label);
          seen += 1;
          return paused();
        },
        { answers: { [route]: [answer] } },
      );
      assert.equal(seen, 1, label);
      assert.equal(r.code, 0, label);
      assert.equal(r.n(route), 1, `${label}: one request`);
      assert.equal(r.n("complete"), 1, label);
      assert.ok(!r.events.some((e) => e.startsWith("refused")), label);
    }
  }
  // The bodies: the lease token and the epoch of the job over whatever the handler wrote; a spend post has the
  // epoch only.
  const r = await buildRun(async (ctx) => {
    await ctx.send.events({ events: [], lease_token: "x", epoch: 9 });
    await ctx.send.file({ path: "index.html" });
    await ctx.send.artifact({ manifest: [] });
    await ctx.spend([fakeEntry()]);
    return paused();
  });
  const sent = (route) => r.calls.find((c) => c.route === route);
  const lease = { lease_token: "L".repeat(43), epoch: 1 };
  assert.deepEqual(sent("events").body, { events: [], ...lease });
  assert.deepEqual(sent("file").body, { path: "index.html", ...lease });
  assert.deepEqual(sent("artifact").body, { manifest: [], ...lease });
  assert.deepEqual(sent("spend").body, { epoch: 1, spend: [fakeEntry()] });
  for (const [route] of REQUESTS) assert.equal(sent(route).id, JOB_ID);
  assert.ok(r.events.includes("spend_posted:booked"));
  // A spend post answered 200 with no count of the booked entries is not read as booked.
  const bare = await buildRun(
    async (ctx) => {
      assert.deepEqual(await ctx.spend([fakeEntry()]), {
        kind: "refused",
        status: 200,
        code: "other",
      });
      return paused();
    },
    { answers: { spend: [{ status: 200, body: {} }] } },
  );
  assert.ok(!bare.events.some((e) => e.startsWith("spend_posted")));
});

test("WLS-22 a 409 on a request of a handler ends the job as lease_lost and a 401 ends the run with 4: the signal is aborted, nothing is completed or failed, no heartbeat follows and the spend is kept", async () => {
  for (const [route, request] of REQUESTS) {
    for (const ending of ["throws", "returns"]) {
      const label = `${route} ${ending}`;
      const r = await buildRun(
        async (ctx) => {
          assert.deepEqual(await request(ctx), { kind: "aborted" }, label);
          assert.equal(ctx.signal.aborted, true, label);
          // The handler takes a while: the loop's wait ends first.
          await settle();
          if (ending === "throws") throw aborted([fakeEntry("abort:1")]);
          return paused([fakeEntry("abort:1")]);
        },
        {
          answers: {
            [route]: [
              refused(409, "lease_lost"),
              { status: 200, body: { booked: 1 } },
            ],
          },
        },
      );
      assert.equal(r.code, 0, label);
      assert.equal(r.n("complete") + r.n("fail"), 0, label);
      assert.equal(r.n("heartbeat"), 0, label);
      assert.equal(
        r.events.filter((e) => e === "lease_lost:lease_lost").length,
        1,
        label,
      );
      const posts = r.calls.filter((c) => c.route === "spend");
      assert.deepEqual(
        posts.at(-1).body,
        { epoch: 1, spend: [fakeEntry("abort:1")] },
        label,
      );
      assert.equal(posts.length, route === "spend" ? 2 : 1, label);
    }
    const token = await buildRun(
      async (ctx) => {
        assert.deepEqual(await request(ctx), { kind: "aborted" }, route);
        assert.equal(ctx.signal.aborted, true, route);
        throw aborted([fakeEntry("abort:1")]);
      },
      { answers: { [route]: [refused(401, "auth_required")] } },
    );
    assert.equal(token.code, 4, route);
    assert.equal(token.n("complete") + token.n("fail"), 0, route);
    assert.equal(token.n("claim"), 0, route);
    assert.equal(token.lines.at(-1).code, "token_refused", route);
    assert.deepEqual(
      token.unbooked[0].json.spend,
      [fakeEntry("abort:1")],
      route,
    );
  }
});

test("WLS-23 a spend post of a handler answered budget: true ends the job as capped: the post is answered aborted, nothing is completed, failed or posted again, and the loop goes on", async () => {
  const budget = { status: 200, body: { booked: 1, budget: true } };
  for (const ending of ["throws", "returns"]) {
    const r = await buildRun(
      async (ctx) => {
        assert.deepEqual(await ctx.spend([fakeEntry()]), { kind: "aborted" });
        assert.equal(ctx.signal.aborted, true, ending);
        await settle();
        if (ending === "throws") throw aborted([fakeEntry()]);
        return paused([fakeEntry()]);
      },
      { answers: { spend: [budget] } },
    );
    assert.equal(r.code, 0, ending);
    assert.equal(r.n("complete") + r.n("fail"), 0, ending);
    assert.equal(r.n("heartbeat"), 0, ending);
    assert.equal(r.n("spend"), 1, ending);
    assert.equal(r.unbooked.length, 0, ending);
    assert.ok(r.events.includes("spend_posted:capped"), ending);
    assert.ok(r.n("claim") > 0, `${ending}: the loop goes on`);
  }
  // The heartbeat that is under way when the cap ends the job answers 409 afterwards: the cap stays the reason.
  /** @type {((a: any) => void) | null} */
  let release = null;
  const late = await buildRun(
    async (ctx) => {
      while (release === null) await settle();
      await ctx.spend([fakeEntry()]);
      release(refused(409, "lease_lost"));
      await settle();
      throw aborted([fakeEntry()]);
    },
    {
      answers: {
        spend: [budget],
        heartbeat: [
          () =>
            new Promise((resolve) => {
              release = resolve;
            }),
        ],
      },
    },
  );
  assert.equal(late.code, 0);
  assert.equal(late.n("heartbeat"), 1);
  assert.equal(late.n("spend"), 1);
  assert.equal(late.n("complete") + late.n("fail"), 0);
  assert.ok(!late.events.includes("lease_lost:lease_lost"));
  // The control: budget: false ends nothing.
  const under = await buildRun(
    async (ctx) => {
      const a = await ctx.spend([fakeEntry()]);
      assert.equal(a.kind, "ok");
      assert.equal(ctx.signal.aborted, false);
      return paused();
    },
    { answers: { spend: [{ status: 200, body: { booked: 1 } }] } },
  );
  assert.equal(under.n("complete"), 1);
});

test("WLS-24 an outcome guardTampered ends the run with 3: nothing is handed back or claimed, and the spend of the outcome and the entries left to the loop are kept", async () => {
  const r = await buildRun(async (ctx) => {
    ctx.keepSpend([fakeEntry("kept:1")]);
    return {
      ok: false,
      guardTampered: true,
      spend: [fakeEntry("guard:1")],
    };
  });
  assert.equal(r.code, 3);
  assert.equal(r.calls.length, 0, "no request");
  const line = r.lines.find((l) => l.event === "guard_tampered");
  assert.equal(line.level, "error");
  assert.equal(r.lines.at(-1).exit_code, 3);
  assert.deepEqual(
    r.unbooked.map((f) => [f.json.reason, f.json.spend]),
    [
      ["unposted", [fakeEntry("kept:1")]],
      ["unposted", [fakeEntry("guard:1")]],
    ],
  );
  // Entries left to the loop by a job that completes are posted by the loop, 20 to a post.
  const left = await buildRun(async (ctx) => {
    ctx.keepSpend(entries(21));
    return paused();
  });
  assert.equal(left.code, 0);
  assert.deepEqual(
    left.calls.filter((c) => c.route === "spend").map((c) => c.body),
    [
      { epoch: 1, spend: entries(20) },
      { epoch: 1, spend: [fakeEntry("scripted:21")] },
    ],
  );
});

test("WLS-25 the closed reason of a failed build is on its failed or completed line, never in the body of a fail and never on another line", async () => {
  const fail = (reason) => ({
    ok: false,
    category: "spec_tampered",
    reason,
    spend: [],
  });
  const failedResult = {
    ok: true,
    result: { outcome: "failed", reason: "plan_failed" },
    demo: true,
    spend: [],
  };
  const reasons = (r) =>
    r.lines.filter((l) => "reason" in l).map((l) => [l.event, l.reason]);
  const failed = await buildRun(async () => fail("spec_changed"));
  assert.deepEqual(reasons(failed), [["failed", "spec_changed"]]);
  assert.deepEqual(failed.calls.find((c) => c.route === "fail").body, {
    lease_token: "L".repeat(43),
    epoch: 1,
    category: "spec_tampered",
    spend: [],
  });
  const completed = await buildRun(async () => failedResult);
  assert.deepEqual(reasons(completed), [["completed", "plan_failed"]]);
  const capped = await buildRun(async () => failedResult, {
    answers: {
      complete: [{ status: 200, body: { ok: true, budget: true } }],
    },
  });
  assert.deepEqual(reasons(capped), [["failed", "plan_failed"]]);
  for (const outcome of [
    paused(),
    fail(undefined),
    fail("a code outside the list"),
  ]) {
    const r = await buildRun(async () => outcome);
    assert.equal(r.code, 0);
    assert.deepEqual(reasons(r), []);
    assert.equal(r.n("complete") + r.n("fail"), 1);
  }
});

/** The reads of the guard over an in-memory tree (path → entry), once with promises and once answering at once. */
function guardReads(tree) {
  const get = (p) => {
    const e = tree.get(p);
    if (!e) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    if (e.type === "error")
      throw Object.assign(new Error("EIO"), { code: "EIO" });
    return e;
  };
  const sync = {
    lstat: (p) => {
      const e = get(p);
      return {
        isDirectory: () => e.type === "dir",
        isFile: () => e.type === "file",
        isSymbolicLink: () => e.type === "link",
        mode: e.mode,
        uid: e.uid,
      };
    },
    readdir: (p) =>
      get(p).list ??
      [...tree.keys()]
        .filter((k) => path.posix.dirname(k) === p)
        .map((k) => path.posix.basename(k)),
    readFile: (p) => get(p).bytes,
  };
  const later = {
    lstat: async (p) => sync.lstat(p),
    readdir: async (p) => sync.readdir(p),
    readFile: async (p) => sync.readFile(p),
  };
  return { sync, later };
}

test("WLS-26 the guard check that answers at once gives the answer of verifyGuard: null for an honest home, guard_tampered for every change of its table, in memory and on real files (POSIX)", async (t) => {
  const bytes = Buffer.from("#!/bin/sh\nexec true\n");
  const sha = createHash("sha256").update(bytes).digest("hex");
  const BIN = `${HOME}/bin`;
  const FILE = `${BIN}/claude-guard`;
  const LOGS = `${HOME}/logs`;
  const LOG = `${LOGS}/guard.log`;
  const QUARANTINE = `${HOME}/quarantine`;
  const entry = (type, mode) => ({ type, mode, uid: 1000, bytes });
  const honest = () =>
    new Map([
      [BIN, entry("dir", 0o500)],
      [FILE, entry("file", 0o500)],
      [LOGS, entry("dir", 0o700)],
      [LOG, entry("file", 0o600)],
      [QUARANTINE, entry("dir", 0o700)],
    ]);
  const both = async (reads, home, expected, answer, name) => {
    assert.equal(
      await verifyGuard(reads.later, home, expected),
      answer,
      `verifyGuard: ${name}`,
    );
    assert.equal(
      verifyGuardSync(reads.sync, home, expected),
      answer,
      `verifyGuardSync: ${name}`,
    );
  };

  // On real files: the home installGuard leaves, and how each change is made on it (null: it needs another user,
  // or an error that no real file gives here).
  const at = (h, ...names) => path.join(h, ...names);
  const guardOf = (h) => at(h, "bin", "claude-guard");
  /** Changes what bin/ holds and sets its mode back. */
  const inBin = (h, change) => {
    fs.chmodSync(at(h, "bin"), 0o700);
    change();
    fs.chmodSync(at(h, "bin"), 0o500);
  };
  const moveAndLink = (from, to) => {
    fs.renameSync(from, to);
    fs.symlinkSync(to, from);
  };

  /** @type {Array<[string, (x: Map<string, any>) => unknown, ((h: string) => unknown) | null]>} */
  const table = [
    [
      "bin is a link",
      (x) => (x.get(BIN).type = "link"),
      (h) => moveAndLink(at(h, "bin"), at(h, "bin.real")),
    ],
    [
      "bin is a regular file",
      (x) => (x.get(BIN).type = "file"),
      (h) => {
        fs.chmodSync(at(h, "bin"), 0o700);
        fs.rmSync(at(h, "bin"), { recursive: true });
        fs.writeFileSync(at(h, "bin"), "x");
        fs.chmodSync(at(h, "bin"), 0o500);
      },
    ],
    [
      "mode of bin is 0700",
      (x) => (x.get(BIN).mode = 0o700),
      (h) => fs.chmodSync(at(h, "bin"), 0o700),
    ],
    [
      "a second name in bin",
      (x) => x.set(`${BIN}/other`, entry("file", 0o500)),
      (h) => inBin(h, () => fs.writeFileSync(at(h, "bin", "other"), "x")),
    ],
    [
      "the one name is not the guard file's name",
      // Only the listing differs, so that nothing but the rule of the name can see it.
      (x) => (x.get(BIN).list = ["other"]),
      (h) => inBin(h, () => fs.renameSync(guardOf(h), at(h, "bin", "other"))),
    ],
    [
      "the guard file is a link",
      (x) => (x.get(FILE).type = "link"),
      (h) => inBin(h, () => moveAndLink(guardOf(h), at(h, "guard.real"))),
    ],
    [
      "the guard file is a folder",
      (x) => (x.get(FILE).type = "dir"),
      (h) =>
        inBin(h, () => {
          fs.rmSync(guardOf(h));
          fs.mkdirSync(guardOf(h));
          fs.chmodSync(guardOf(h), 0o500);
        }),
    ],
    [
      "mode of the guard file is 0700",
      (x) => (x.get(FILE).mode = 0o700),
      (h) => fs.chmodSync(guardOf(h), 0o700),
    ],
    [
      "one byte of the guard file differs",
      (x) => (x.get(FILE).bytes = Buffer.from("#!/bin/sh\nexec tru3\n")),
      (h) => {
        const changed = fs.readFileSync(guardOf(h));
        changed[changed.length - 1] ^= 1;
        fs.chmodSync(guardOf(h), 0o700);
        fs.writeFileSync(guardOf(h), changed);
        fs.chmodSync(guardOf(h), 0o500);
      },
    ],
    [
      "logs is a link",
      (x) => (x.get(LOGS).type = "link"),
      (h) => moveAndLink(at(h, "logs"), at(h, "logs.real")),
    ],
    [
      "quarantine is a regular file",
      (x) => (x.get(QUARANTINE).type = "file"),
      (h) => {
        fs.rmdirSync(at(h, "quarantine"));
        fs.writeFileSync(at(h, "quarantine"), "x");
        fs.chmodSync(at(h, "quarantine"), 0o700);
      },
    ],
    [
      "mode of logs is 0755",
      (x) => (x.get(LOGS).mode = 0o755),
      (h) => fs.chmodSync(at(h, "logs"), 0o755),
    ],
    [
      "quarantine has another owner than bin",
      (x) => (x.get(QUARANTINE).uid = 1001),
      null,
    ],
    [
      "logs/guard.log is a link",
      (x) => (x.get(LOG).type = "link"),
      (h) => {
        fs.writeFileSync(at(h, "real.log"), "");
        fs.symlinkSync(at(h, "real.log"), at(h, "logs", "guard.log"));
      },
    ],
    [
      "logs/guard.log is a folder",
      (x) => (x.get(LOG).type = "dir"),
      (h) => fs.mkdirSync(at(h, "logs", "guard.log")),
    ],
    ["logs/guard.log has another owner", (x) => (x.get(LOG).uid = 1001), null],
    [
      "bin is missing",
      (x) => [x.delete(BIN), x.delete(FILE)],
      (h) => {
        fs.chmodSync(at(h, "bin"), 0o700);
        fs.rmSync(at(h, "bin"), { recursive: true });
      },
    ],
    [
      "lstat of logs/guard.log fails with another error than missing",
      (x) => (x.get(LOG).type = "error"),
      null,
    ],
  ];
  assert.equal(table.length, 18);

  await both(guardReads(honest()), HOME, sha, null, "honest, with a log");
  const noLog = honest();
  noLog.delete(LOG);
  await both(guardReads(noLog), HOME, sha, null, "honest, without a log");
  for (const [name, change] of table) {
    const tree = honest();
    change(tree);
    await both(guardReads(tree), HOME, sha, "guard_tampered", name);
  }

  const real = {
    later: {
      lstat: (p) => fsp.lstat(p),
      mkdir: (p, mode) => fsp.mkdir(p, { mode }),
      chmod: (p, mode) => fsp.chmod(p, mode),
      readdir: (p) => fsp.readdir(p),
      unlink: (p) => fsp.unlink(p),
      writeNew: (p, data, mode) => fsp.writeFile(p, data, { flag: "wx", mode }),
      readFile: (p) => fsp.readFile(p),
    },
    sync: {
      lstat: (p) => fs.lstatSync(p),
      readdir: (p) => fs.readdirSync(p),
      readFile: (p) => fs.readFileSync(p),
    },
  };
  const root = fs.realpathSync(tempDir(t));
  const uid = process.getuid?.() ?? -1;
  let homes = 0;
  /** A fresh installed home; its folders of mode 0500 get the write bit back, so the folder can be removed. */
  const onHome = async (use) => {
    homes += 1;
    const h = path.join(root, `home${homes}`);
    fs.mkdirSync(h, { mode: 0o700 });
    try {
      await use(
        h,
        await installGuard(real.later, h, "/usr/local/bin/claude", uid),
      );
    } finally {
      for (const name of ["bin", "bin.real"]) {
        const dir = at(h, name);
        if (fs.existsSync(dir) && fs.statSync(dir).isDirectory())
          fs.chmodSync(dir, 0o700);
      }
    }
  };
  await onHome(async (h, installed) => {
    await both(real, h, installed, null, "real, without a log");
    fs.writeFileSync(at(h, "logs", "guard.log"), "");
    await both(real, h, installed, null, "real, with a log");
  });
  for (const [name, , change] of table) {
    if (change === null) continue;
    await onHome(async (h, installed) => {
      change(h);
      await both(real, h, installed, "guard_tampered", `real: ${name}`);
    });
  }
});

test("WLS-27 after the grace of a stop the loop hands back one fail timeout with the handler's spend, at most 103 s after the signal when the handler needs 3 s to end", async () => {
  for (const [ends, needsMs] of [
    ["at once", 0],
    ["in 3 s", 3000],
    ["with an outcome", 0],
  ]) {
    let stopAt = 0;
    let abortedAt = 0;
    const r = await buildRun(async (ctx, h) => {
      stopAt = h.now;
      h.stop();
      await new Promise((resolve) =>
        ctx.signal.addEventListener("abort", resolve),
      );
      abortedAt = h.now;
      if (needsMs > 0)
        await ctx.timers.sleep(needsMs, new AbortController().signal);
      if (ends === "with an outcome") return paused([fakeEntry("abort:1")]);
      throw aborted([fakeEntry("abort:1")]);
    });
    assert.equal(r.code, 0, ends);
    assert.equal(abortedAt - stopAt, 100000, ends);
    assert.equal(r.n("complete"), 0, ends);
    assert.equal(r.n("fail"), 1, ends);
    const sent = r.calls.find((c) => c.route === "fail");
    assert.equal(sent.body.category, "timeout", ends);
    assert.deepEqual(sent.body.spend, [fakeEntry("abort:1")], ends);
    assert.equal(sent.at - stopAt, 100000 + needsMs, ends);
    assert.ok(sent.at - stopAt <= 103000, ends);
  }
});

test("WLS-28 the outcome of a handler is handed back again while the requests have been failing for less than 60 s, and after that its spend is kept for /spend", async () => {
  const outcome = paused([fakeEntry()]);
  const down = refused(503, "db_unavailable");
  const r = await buildRun(async () => outcome, {
    answers: { complete: [down] },
  });
  assert.equal(r.code, 0);
  const sent = r.calls.filter((c) => c.route === "complete");
  assert.ok(sent.length > 1, "sent again");
  assert.ok(sent.at(-2).at - sent[0].at < 60000);
  assert.ok(sent.at(-1).at - sent[0].at >= 60000);
  assert.deepEqual(r.calls.find((c) => c.route === "spend").body, {
    epoch: 1,
    spend: [fakeEntry()],
  });
  // The requests of the handler count for the same window: after 61 s of failing the outcome is sent once.
  const late = await buildRun(
    async (ctx, h) => {
      await ctx.send.events({ events: [] });
      h.now += 61000;
      return outcome;
    },
    { answers: { events: [down], complete: [down] } },
  );
  assert.equal(late.code, 0);
  assert.equal(late.n("complete"), 1);
  assert.deepEqual(late.calls.find((c) => c.route === "spend").body, {
    epoch: 1,
    spend: [fakeEntry()],
  });
});

test("WLS-30 every request of a handler counts for the contact: a failing one starts the failing time, a good one ends it", async () => {
  for (const [route, request] of REQUESTS) {
    const down = refused(503, "db_unavailable");
    let done = false;
    const r = await buildRun(
      async (ctx, h) => {
        await request(ctx);
        h.now += 5000;
        assert.equal(ctx.view().failingForMs, 5000, route);
        await request(ctx);
        h.now += 1000;
        assert.equal(ctx.view().failingForMs, 6000, route);
        await request(ctx);
        h.now += 1000;
        assert.equal(ctx.view().failingForMs, 0, route);
        done = true;
        return paused();
      },
      { answers: { [route]: [down, down, stored] } },
    );
    assert.ok(done, route);
    assert.equal(r.code, 0, route);
  }
});

test("WLS-31 after a capped spend post every other entry of the job goes to one unposted unbooked file, once each, and none is posted", async () => {
  const [a, k, e] = ["a:1", "k:1", "e:1"].map((ref) => fakeEntry(ref));
  const many = entries(21);
  const cases = [
    {
      name: "E_ABORTED, entries left by keepSpend, a booked and a doubled ref",
      kept: [k],
      end: () => {
        throw aborted([a, e, k]);
      },
      file: [k, e],
    },
    {
      name: "the outcome paused, keepSpend not called",
      kept: null,
      end: () => paused([a, e]),
      file: [e],
    },
    {
      name: "the outcome paused after keepSpend",
      kept: [k],
      end: () => paused([a, e]),
      file: [k, e],
    },
    {
      name: "over 20 entries are one file",
      kept: many,
      end: () => paused([a]),
      file: many,
    },
  ];
  for (const c of cases) {
    const r = await buildRun(
      async (ctx) => {
        assert.deepEqual(await ctx.spend([a]), { kind: "aborted" }, c.name);
        if (c.kept !== null) ctx.keepSpend(c.kept);
        return c.end();
      },
      {
        answers: {
          spend: [{ status: 200, body: { booked: 1, budget: true } }],
        },
      },
    );
    assert.equal(r.code, 0, c.name);
    assert.deepEqual(
      r.calls.filter((call) => call.route === "spend").map((call) => call.body),
      [{ epoch: 1, spend: [a] }],
      c.name,
    );
    assert.equal(r.n("complete") + r.n("fail"), 0, c.name);
    assert.equal(r.unbooked.length, 1, c.name);
    const { reason, route, status, job_id, epoch, spend } = r.unbooked[0].json;
    assert.deepEqual(
      { reason, route, status, job_id, epoch, spend },
      {
        reason: "unposted",
        route: "spend",
        status: 0,
        job_id: JOB_ID,
        epoch: 1,
        spend: c.file,
      },
      c.name,
    );
    assert.ok(r.events.includes("unbooked_kept:unposted"), c.name);
    assert.ok(r.n("claim") > 0, `${c.name}: the loop goes on`);
  }
});
