import assert from "node:assert/strict";
import { test } from "node:test";
import { FINDING_RULES } from "../../public/shared/ai/limits.js";
import { validateResult } from "../../public/shared/ai/schemas.js";
import { WorkerError } from "../../worker/errors.js";
import { scriptedProvider } from "../../worker/providers/scripted.js";
import { LOG_KEYS } from "../fixtures/worker/kit.js";
import { workerWorld } from "../fixtures/worker/world.js";

// REQ-119 criteria 2 and 6 (the code design M2WORK, 4.10.4 and 7.2; decisions/0142 Additions 3, 7 and 9): the
// worker loop of app/worker/loop.js in-process against createApp of REQ-118 with PGlite, the real client and the
// scripted provider (or a provider of the test with the same shape), on one virtual clock shared by the app and the
// worker. No port, no network, no model.

const LABEL_RU = "Тестовый ИИ: ";

/** The scripted provider with a run of the test's own around it. */
const around = (/** @type {(job: any, ctx: any) => Promise<any>} */ run) =>
  Object.freeze({ ...scriptedProvider, run });

/** The wait the loop took right after the first request of `route` (the next number of the timeline). */
const waitAfter = (
  /** @type {(string | number)[]} */ timeline,
  /** @type {string} */ route,
  nth = 1,
) => {
  let seen = 0;
  for (let i = 0; i < timeline.length; i += 1)
    if (timeline[i] === route && (seen += 1) === nth)
      return timeline.slice(i + 1).find((x) => typeof x === "number");
  return undefined;
};

test("WL-1 the worker claims a queued interview_turn of the owner organisation, completes it with a schema-valid demo result and zero spend, the job is done, and the answer's next_poll_ms is the wait before the next claim", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl1" });
  const wk = await w.worker("fake");
  const r = await w.runWorker({
    token: wk.token,
    provider: scriptedProvider,
    idle: 1,
  });
  assert.equal(r.code, 0);
  assert.equal(r.first.status, 200);
  const row = await w.row("wl1");
  assert.equal(row.status, "done");
  assert.equal(row.demo, true);
  assert.equal(validateResult("interview_turn", row.result), null);
  assert.equal(row.result.kind, "question");
  assert.ok(row.result.text.startsWith(LABEL_RU));
  for (const o of row.result.options) assert.ok(o.startsWith(LABEL_RU));
  assert.deepEqual(await w.ledger("wl1"), [
    {
      ref: "scripted:1",
      usd: "0.000000",
      epoch: 1,
      mode: "fake",
      model: "scripted",
    },
  ]);
  assert.equal(r.n("complete"), 1);
  assert.equal(r.n("spend"), 0, "the spend was booked with the complete");
  assert.equal(waitAfter(r.timeline, "complete"), r.first.body.next_poll_ms);
  const claims = r.calls.filter((c) => c.route === "claim");
  assert.ok(claims.length >= 1);
  assert.equal(claims[0].status, 204);
  assert.ok([30000, 60000].includes(/** @type {number} */ (claims[0].hint)));
  // The exact hints (step 06b, F7): 3 000 in the claim's 200 (its own job is leased), 30 000 in the 204 after it.
  assert.equal(r.first.body.next_poll_ms, 3000);
  assert.equal(claims[0].hint, 30000);
  assert.equal(
    waitAfter(r.timeline, "claim"),
    claims[0].hint,
    "the 204's poll hint is the wait",
  );
  assert.deepEqual(r.events.slice(0, 3), ["start", "claimed", "completed"]);
  assert.ok(r.events.includes("idle_exit"));
});

test("WL-2 while the app answers 503 the worker backs off 2, 4, 8 … s and never waits over 60 s; when the app is back it claims and completes the job", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  const wk = await w.worker("fake");
  const start = w.clock.now;
  const r = await w.runWorker({
    token: wk.token,
    provider: scriptedProvider,
    idle: 30,
    onStart: () => {
      w.down.on = true;
    },
    onSleep: async () => {
      if (w.down.on && w.clock.now - start >= 8 * 60000) {
        w.down.on = false;
        await w.job(w.OWNER, p, { key: "wl2" });
      }
    },
  });
  assert.equal(r.code, 0);
  const backoffs = r.lines
    .filter((l) => l.event === "backoff")
    .map((l) => l.ms);
  assert.deepEqual(backoffs.slice(0, 5), [2000, 4000, 8000, 16000, 32000]);
  assert.ok(
    backoffs.every((ms) => ms <= 60000),
    String(backoffs),
  );
  assert.ok(backoffs.includes(60000), "the cap is reached");
  assert.ok(r.calls.some((c) => c.status === 503));
  assert.ok(
    r.lines.some(
      (l) =>
        l.event === "backoff" &&
        l.code === "db_unavailable" &&
        l.status === 503,
    ),
  );
  assert.equal((await w.row("wl2")).status, "done");
});

test("WL-3 a 409 lease_lost on complete stops the job and posts its spend once to /spend, booked for the last epoch; that lease completes nothing", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl3" });
  const wk = await w.worker("fake");
  /** @type {any} */
  let atSpend = null;
  const r = await w.runWorker({
    token: wk.token,
    idle: 1,
    provider: around(async (job, ctx) => {
      const out = await scriptedProvider.run(job, ctx);
      // The first attempt outlives its lease (the app's clock moves past the 60 s lease).
      if (job.attempt === 1) w.clock.now += 61000;
      return out;
    }),
    onRequest: async (route) => {
      if (route === "spend" && atSpend === null) atSpend = await w.row("wl3");
    },
  });
  assert.equal(r.code, 0);
  const complete = r.calls.filter((c) => c.route === "complete");
  assert.ok(complete.length >= 1);
  assert.equal(complete[0].status, 409);
  assert.deepEqual(complete[0].body, { error: "lease_lost" });
  const spend = r.calls.filter((c) => c.route === "spend");
  assert.equal(spend.length, 1, "posted once");
  assert.deepEqual(spend[0].sent, {
    epoch: 1,
    spend: [
      {
        ref: "scripted:1",
        mode: "fake",
        model: "scripted",
        usd: 0,
        accounted: "reported",
        tokens: {},
      },
    ],
  });
  assert.deepEqual(spend[0].body, { booked: 1 });
  assert.ok(
    r.timeline
      .slice(r.timeline.indexOf("complete") + 1, r.timeline.indexOf("spend"))
      .every((x) => typeof x === "number"),
    "posted after the 409 before any other request",
  );
  assert.equal(atSpend.result, null, "the lost lease stored no result");
  assert.ok(r.events.includes("lease_lost:lease_lost"));
  assert.ok(r.events.includes("spend_posted:booked"));
  const ledger = await w.ledger("wl3");
  assert.deepEqual(
    ledger.find((x) => x.ref === "scripted:1"),
    {
      ref: "scripted:1",
      usd: "0.000000",
      epoch: 1,
      mode: "fake",
      model: "scripted",
    },
  );
  assert.equal(ledger.filter((x) => x.ref === "scripted:1").length, 1);
  assert.equal(r.unbooked.length, 0);
});

test("WL-4 SIGTERM during a job lets it complete and no further claim is sent (exit 0); a job aborted by the grace is failed as timeout; a job a claim answers after the stop goes back without a run", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl4a" });
  await w.job(w.OWNER, p, { key: "wl4b" });
  const wk = await w.worker("fake");
  /** @type {any} */
  let loop = null;
  const r = await w.runWorker({
    token: wk.token,
    idle: 10,
    onStart: (x) => {
      loop = x;
    },
    provider: around(async (job, ctx) => {
      loop.stop();
      return scriptedProvider.run(job, ctx);
    }),
  });
  assert.equal(r.code, 0);
  const done = [await w.row("wl4a"), await w.row("wl4b")];
  assert.deepEqual(done.map((x) => x.status).sort(), ["done", "queued"]);
  assert.equal(r.n("claim"), 0, "no claim after the stop");
  assert.equal(r.n("complete"), 1);
  assert.ok(r.events.indexOf("stopping") < r.events.indexOf("completed"));
  // The grace: a job that does not finish within 100 s of the stop is aborted and failed as timeout (retryable).
  const g = await workerWorld(t);
  const gp = await g.project(g.OWNER);
  await g.job(g.OWNER, gp, { key: "wl4g" });
  const gk = await g.worker("fake");
  /** @type {any} */
  let gl = null;
  let stopAt = 0;
  const gr = await g.runWorker({
    token: gk.token,
    idle: 10,
    onStart: (x) => {
      gl = x;
    },
    provider: around(
      (job, { signal }) =>
        new Promise((_, reject) => {
          stopAt = g.clock.now;
          gl.stop();
          signal.addEventListener("abort", () =>
            reject(new WorkerError("E_ABORTED", "aborted")),
          );
        }),
    ),
  });
  assert.equal(gr.code, 0);
  const fails = gr.calls.filter((c) => c.route === "fail");
  assert.equal(fails.length, 1);
  assert.equal(fails[0].sent.category, "timeout");
  assert.equal(fails[0].status, 200);
  assert.ok(g.clock.now - stopAt < 120000, "within the grace of compose");
  const gRow = await g.row("wl4g");
  assert.equal(gRow.status, "queued");
  assert.equal(gRow.error_category, "timeout");
  assert.equal(gRow.attempts, 1);
  // A stop while the loop's claim is under way: the job it answers is handed back at once, no provider run.
  const s = await workerWorld(t);
  const sp = await s.project(s.OWNER);
  const sk = await s.worker("fake");
  let runs = 0;
  const sr = await s.runWorker({
    token: sk.token,
    idle: 10,
    provider: around(async () => {
      runs += 1;
      throw new Error("no run after the stop");
    }),
    onRequest: async (route, x) => {
      if (route === "claim") {
        await s.job(s.OWNER, sp, { key: "wl4s" });
        x.stop();
      }
    },
  });
  assert.equal(sr.code, 0);
  assert.equal(runs, 0);
  const sFail = sr.calls.filter((c) => c.route === "fail");
  assert.equal(sFail.length, 1);
  assert.deepEqual(
    { category: sFail[0].sent.category, spend: sFail[0].sent.spend },
    { category: "timeout", spend: [] },
  );
  const sRow = await s.row("wl4s");
  assert.equal(sRow.status, "queued");
  assert.equal(sRow.attempts, 1);
  assert.equal(sRow.error_category, "timeout");
  assert.deepEqual(await s.ledger("wl4s"), []);
  // The exact order of the events of that run (step 06b, F7).
  assert.deepEqual(sr.events, [
    "start",
    "stopping",
    "claimed",
    "failed:timeout",
    "exit",
  ]);
  assert.equal(sr.unbooked.length, 0);
  // The same stop while the claim is in flight, and the hand-back fail answered 503 by the app (its database down):
  // one fail, not repeated, no unbooked file, exit 0, and the job is still leased (step 06b, F7).
  const d = await workerWorld(t);
  const dp = await d.project(d.OWNER);
  const dk = await d.worker("fake");
  let dRuns = 0;
  let dSent = 0;
  const dr = await d.runWorker({
    token: dk.token,
    idle: 10,
    provider: around(async () => {
      dRuns += 1;
      throw new Error("no run after the stop");
    }),
    onRequest: async (route, x) => {
      if (route === "claim") {
        await d.job(d.OWNER, dp, { key: "wl4d" });
        x.stop();
      }
      // Only the first fail meets the database down: a repeat would be answered and end the run, so a retry
      // after the stop shows as a second fail and never as an endless loop.
      if (route === "fail") d.down.on = (dSent += 1) === 1;
    },
  });
  d.down.on = false;
  assert.equal(dr.code, 0);
  assert.equal(dRuns, 0);
  const dFail = dr.calls.filter((c) => c.route === "fail");
  assert.equal(dFail.length, 1, "the fail is not repeated after the stop");
  assert.equal(dFail[0].status, 503);
  assert.deepEqual(
    { category: dFail[0].sent.category, spend: dFail[0].sent.spend },
    { category: "timeout", spend: [] },
  );
  assert.equal(dr.n("claim"), 1);
  assert.equal(dr.unbooked.length, 0);
  const dRow = await d.row("wl4d");
  assert.equal(dRow.status, "leased");
  assert.equal(dRow.attempts, 1);
});

test("WL-5 never more than one job runs at a time: with two queued jobs the second claim is sent only after the first complete", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl5a" });
  await w.job(w.OWNER, p, { key: "wl5b", questionCount: 1 });
  const wk = await w.worker("fake");
  let running = 0;
  let most = 0;
  const r = await w.runWorker({
    token: wk.token,
    idle: 1,
    provider: around(async (job, ctx) => {
      running += 1;
      most = Math.max(most, running);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        return await scriptedProvider.run(job, ctx);
      } finally {
        running -= 1;
      }
    }),
  });
  assert.equal(r.code, 0);
  assert.equal(most, 1);
  assert.equal((await w.row("wl5a")).status, "done");
  const b = await w.row("wl5b");
  assert.equal(b.status, "done");
  assert.ok(
    b.result.text.includes("Что важнее"),
    "the second question of the script",
  );
  const firstComplete = r.timeline.indexOf("complete");
  const secondJobClaim = r.calls.findIndex(
    (c) => c.route === "claim" && c.status === 200,
  );
  assert.ok(secondJobClaim >= 0);
  assert.ok(r.timeline.indexOf("claim") > firstComplete);
  assert.equal(r.n("complete"), 2);
});

test("WL-6 a fake worker handed a job of a customer organisation (ALLOW_FAKE=1 on the app, none on the worker) fails it mode_forbidden, not retryable, with no result; with ALLOW_FAKE=1 and NODE_ENV=test on both it completes it", async (t) => {
  const w = await workerWorld(t, { allowFake: true });
  const cust = await w.customer(true);
  const p = await w.project(cust);
  await w.job(cust, p, { key: "wl6a" });
  const wk = await w.worker("fake");
  let runs = 0;
  const counting = around(async (job, ctx) => {
    runs += 1;
    return scriptedProvider.run(job, ctx);
  });
  const off = await w.runWorker({
    token: wk.token,
    provider: counting,
    idle: 1,
    allowFake: false,
  });
  assert.equal(off.code, 0);
  assert.equal(runs, 0);
  const a = await w.row("wl6a");
  assert.equal(a.status, "failed");
  assert.equal(a.error_category, "mode_forbidden");
  assert.equal(a.result, null);
  assert.equal(a.attempts, 1, "not retried");
  assert.ok(off.events.includes("failed:mode_forbidden"));
  await w.job(cust, p, { key: "wl6b" });
  const on = await w.runWorker({
    token: wk.token,
    provider: counting,
    idle: 1,
    allowFake: true,
  });
  assert.equal(on.code, 0);
  assert.equal(runs, 1);
  const b = await w.row("wl6b");
  assert.equal(b.status, "done");
  assert.equal(b.demo, true);
  // Without ALLOW_FAKE on the app the claim never hands a fake worker the customer's job at all.
  const strict = await workerWorld(t, { allowFake: false });
  const sc = await strict.customer(true);
  await strict.job(sc, await strict.project(sc), { key: "wl6c" });
  const sk = await strict.worker("fake");
  const none = await strict.runWorker({
    token: sk.token,
    provider: counting,
    idle: 1,
    allowFake: true,
  });
  assert.equal(none.first.status, 204);
  assert.equal((await strict.row("wl6c")).status, "queued");
});

test("WL-7 a spend entry the app refuses (usd 0.01 on a fake job): complete answers 422 invalid_spend, the run ends with 5, one refused line, the unbooked file holds exactly that entry and no field of the result, no second claim, and the job row is as before the refused call", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl7a", idea: "Planted idea WL7" });
  await w.job(w.OWNER, p, { key: "wl7b" });
  const wk = await w.worker("fake");
  /** @type {string | null} */
  let before = null;
  const r = await w.runWorker({
    token: wk.token,
    provider: around(async (job, ctx) => {
      const out = await scriptedProvider.run(job, ctx);
      return {
        ...out,
        result: {
          ...out.result,
          text: `${out.result.text} Planted result WL7`,
        },
        spend: [{ ...out.spend[0], usd: 0.01 }],
      };
    }),
    onRequest: async (route) => {
      if (route === "complete") before = (await w.row("wl7a")).json;
    },
  });
  assert.equal(r.code, 5);
  const complete = r.calls.filter((c) => c.route === "complete");
  assert.equal(complete.length, 1);
  assert.equal(complete[0].status, 422);
  assert.deepEqual(complete[0].body, { error: "invalid_spend" });
  const refusedLines = r.lines.filter((l) => l.event === "refused");
  assert.equal(refusedLines.length, 1);
  assert.equal(refusedLines[0].code, "spend_refused");
  assert.equal(refusedLines[0].status, 422);
  assert.equal(r.unbooked.length, 1);
  const f = r.unbooked[0].json;
  assert.deepEqual(Object.keys(f).sort(), [
    "code",
    "epoch",
    "job_id",
    "reason",
    "route",
    "spend",
    "status",
    "ts",
  ]);
  assert.equal(f.reason, "refused");
  assert.equal(f.route, "complete");
  assert.equal(f.code, "invalid_spend");
  assert.deepEqual(f.spend, [
    {
      ref: "scripted:1",
      mode: "fake",
      model: "scripted",
      usd: 0.01,
      accounted: "reported",
      tokens: {},
    },
  ]);
  assert.ok(!r.unbooked[0].text.includes("Planted"));
  assert.ok(!r.unbooked[0].text.includes("question"));
  assert.equal(r.n("claim"), 0, "no second claim");
  assert.equal((await w.row("wl7b")).status, "queued");
  const after = await w.row("wl7a");
  assert.equal(after.json, before);
  assert.equal(after.status, "leased");
  assert.deepEqual(await w.ledger("wl7a"), []);
});

test("WL-8 the honest crossing of the cap end to end: a job booked at 1.4 of its 1.5 by an earlier attempt is claimed once, its one run spends 0.2, the complete is answered with budget, the job is failed budget with 1.6 in two ledger rows, and the run ends by the idle exit with no unbooked file", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl8" });
  const other = await w.worker("api");
  const claimed = await w.call("/api/worker/claim", other.token, {
    version: "m2.4",
    kinds: ["interview_turn"],
  });
  assert.equal(claimed.status, 200);
  const entry = (/** @type {string} */ ref, /** @type {number} */ usd) => ({
    ref,
    mode: "api",
    model: "claude-sonnet-5-5",
    usd,
    accounted: "reported",
    tokens: { input: 1, output: 1 },
  });
  const failed = await w.call(
    `/api/worker/jobs/${claimed.json.job.id}/fail`,
    other.token,
    {
      lease_token: claimed.json.lease_token,
      epoch: claimed.json.epoch,
      category: "network",
      spend: [entry("msg:a1", 1.4)],
    },
  );
  assert.equal(failed.status, 200);
  assert.equal(failed.json.requeued, true);
  w.clock.now += 3600000;
  const wk = await w.worker("api");
  let runs = 0;
  const r = await w.runWorker({
    token: wk.token,
    mode: "api",
    idle: 1,
    provider: Object.freeze({
      ...scriptedProvider,
      code: "api",
      mode: "api",
      run: async () => {
        runs += 1;
        return {
          ok: true,
          result: { kind: "done" },
          demo: false,
          spend: [entry("msg:a2", 0.2)],
        };
      },
    }),
  });
  assert.equal(r.code, 0);
  assert.equal(r.first.status, 200);
  assert.equal(runs, 1);
  const complete = r.calls.filter((c) => c.route === "complete");
  assert.equal(complete.length, 1);
  assert.deepEqual(complete[0].body, { ok: true, budget: true });
  assert.ok(r.events.includes("failed:budget"));
  assert.ok(!r.events.includes("completed"));
  const row = await w.row("wl8");
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "budget");
  assert.equal(row.result, null);
  const ledger = await w.ledger("wl8");
  assert.deepEqual(
    ledger.map((x) => [x.ref, x.usd, x.epoch]),
    [
      ["msg:a1", "1.400000", 1],
      ["msg:a2", "0.200000", 2],
    ],
  );
  assert.equal(r.unbooked.length, 0);
  assert.ok(r.events.includes("idle_exit"));
  assert.equal(
    r.calls.filter((c) => c.route === "claim" && c.status === 200).length,
    0,
    "the loop's own claims find nothing",
  );
});

/**
 * A provider of the test serving both kinds with the shape of scripted (demo, one zero spend entry), whose result is
 * `answer(job)`.
 * @param {(job: any) => unknown} answer
 */
const resultOf = (answer) =>
  Object.freeze({
    ...scriptedProvider,
    kinds: Object.freeze(["interview_turn", "spec_draft"]),
    async run(/** @type {any} */ job) {
      return {
        ok: true,
        result: answer(job),
        demo: true,
        spend: [
          {
            ref: `scripted:${job.attempt}`,
            mode: "fake",
            model: "scripted",
            usd: 0,
            accounted: "reported",
            tokens: {},
          },
        ],
      };
    },
  });

/** The check of the lines of a run: every key one of LOG_KEYS, and no text of a planted result in any line. */
const linesHold = (
  /** @type {any[]} */ lines,
  /** @type {string} */ planted,
) => {
  for (const l of lines) {
    for (const k of Object.keys(l)) assert.ok(LOG_KEYS.includes(k), k);
    assert.ok(!JSON.stringify(l).includes(planted), JSON.stringify(l));
  }
};

test("WL-9 a result that breaks the interview_turn schema is never completed: each try writes one result_invalid line with the finding's rule (one of FINDING_RULES, no path, no text of the result) and fails the job invalid_output; after three tries the job is failed (REQ-122 criterion 6)", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl9" });
  const wk = await w.worker("fake");
  const planted = "Planted result text 4410";
  const bad = [
    { kind: "question", text: planted, options: ["Да"] },
    { kind: "question", text: planted, options: ["Да", "Нет"], extra: planted },
    { kind: "question", text: `${planted}\u0007`, options: ["Да", "Нет"] },
  ];
  const r = await w.runWorker({
    token: wk.token,
    provider: resultOf((job) => bad[job.attempt - 1]),
    idle: 10,
  });
  assert.equal(r.code, 0);
  assert.equal(r.n("complete"), 0);
  assert.equal(r.n("fail"), 3);
  for (const c of r.calls.filter((x) => x.route === "fail"))
    assert.equal(c.sent.category, "invalid_output");
  const invalid = r.lines.filter((l) => l.event === "result_invalid");
  assert.deepEqual(
    invalid.map((l) => l.rule),
    ["count", "unknown_key", "sign"],
  );
  for (const l of invalid) {
    assert.ok(FINDING_RULES.includes(l.rule), l.rule);
    assert.equal(l.level, "warn");
    assert.equal(l.kind, "interview_turn");
    assert.deepEqual(Object.keys(l), [
      "ts",
      "level",
      "event",
      "job_id",
      "kind",
      "rule",
    ]);
  }
  linesHold(r.lines, planted);
  const row = await w.row("wl9");
  assert.equal(row.status, "failed");
  assert.equal(row.attempts, 3);
  assert.equal(row.error_category, "invalid_output");
  assert.equal(row.result, null);
});

test("WL-10 a ТЗ draft with a feature without a source, or a ref to a turn its payload does not hold, is never completed: the loop writes result_invalid with the rule source or ref and fails the job invalid_output (REQ-123 criterion 4)", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  const payload = {
    language: "ru",
    idea: { version: 1, text: "Planted idea of the loop" },
    quick_facts: { what: "site", whom: "customers", lang: "ru" },
    transcript: [
      {
        turn: 1,
        question: "Кто гости?",
        options: ["Соседи", "Туристы"],
        answer: "Соседи",
      },
    ],
    build_profile: "static-web",
  };
  await w.job(w.OWNER, p, { key: "wl10", kind: "spec_draft", payload });
  const wk = await w.worker("fake");
  const body = () => ({
    title: "Сайт",
    summary: "Кратко",
    language: "ru",
    goals: [{ id: "G1", text: "Цель", source_refs: ["idea:v1"] }],
    users_roles: [
      { id: "R1", name: "Гость", needs: "Меню", source_refs: ["turn:1"] },
    ],
    features: [
      {
        id: "F1",
        title: "Меню",
        description: "Список",
        priority: "must",
        acceptance: [],
        source_refs: ["idea:v1"],
      },
    ],
    screens: [
      {
        id: "S1",
        title: "Главная",
        purpose: "Вход",
        elements: [],
        source_refs: ["idea:v1"],
      },
    ],
    data: [],
    constraints: [],
    out_of_scope: [],
    assumptions: [],
    open_questions: [],
    acceptance_criteria: [],
    build_profile: { kind: "static-web" },
  });
  const r = await w.runWorker({
    token: wk.token,
    provider: resultOf((job) => {
      const b = body();
      if (job.attempt === 1) b.features[0].source_refs = [];
      else if (job.attempt === 2) b.goals[0].source_refs = ["turn:2"];
      else b.screens[0].source_refs = ["idea:v2"];
      return b;
    }),
    idle: 10,
    kinds: ["interview_turn", "spec_draft"],
  });
  assert.equal(r.n("complete"), 0);
  assert.equal(r.n("fail"), 3);
  assert.deepEqual(
    r.lines
      .filter((l) => l.event === "result_invalid")
      .map((l) => [l.kind, l.rule]),
    [
      ["spec_draft", "source"],
      ["spec_draft", "ref"],
      ["spec_draft", "ref"],
    ],
  );
  linesHold(r.lines, "Кратко");
  const row = await w.row("wl10");
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "invalid_output");
  // The same body with its refs in the payload is completed.
  await w.job(w.OWNER, p, { key: "wl10b", kind: "spec_draft", payload });
  const ok = await w.runWorker({
    token: wk.token,
    provider: resultOf(() => body()),
    idle: 1,
    kinds: ["interview_turn", "spec_draft"],
  });
  assert.equal(ok.n("complete"), 1);
  assert.equal((await w.row("wl10b")).status, "done");
});

test("WL-11 a stop before the first turn hands back the job the first claim of the start checks holds: one fail of category timeout with no spend, no provider run, exit 0, and the job is queued again at once (ISS-0155)", async (t) => {
  const w = await workerWorld(t);
  const p = await w.project(w.OWNER);
  await w.job(w.OWNER, p, { key: "wl11" });
  const wk = await w.worker("fake");
  let runs = 0;
  const r = await w.runWorker({
    token: wk.token,
    idle: 10,
    provider: around(async () => {
      runs += 1;
      throw new Error("no run after the stop");
    }),
    onStart: (x) => x.stop(),
  });
  assert.equal(r.code, 0);
  assert.equal(r.first.status, 200);
  assert.equal(runs, 0);
  assert.equal(r.n("claim"), 0, "no claim after the stop");
  const fails = r.calls.filter((c) => c.route === "fail");
  assert.equal(fails.length, 1);
  assert.equal(fails[0].status, 200);
  assert.deepEqual(
    { category: fails[0].sent.category, spend: fails[0].sent.spend },
    { category: "timeout", spend: [] },
  );
  assert.deepEqual(r.events, [
    "stopping",
    "start",
    "claimed",
    "failed:timeout",
    "exit",
  ]);
  assert.equal(r.unbooked.length, 0);
  const row = await w.row("wl11");
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 1);
  assert.equal(row.error_category, "timeout");
  assert.deepEqual(await w.ledger("wl11"), []);
});
