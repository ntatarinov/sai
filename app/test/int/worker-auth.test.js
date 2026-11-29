import assert from "node:assert/strict";
import { test } from "node:test";
import { routeTable } from "../../server/routes/index.js";
import { authHarness } from "../fixtures/auth.js";
import { CLAIM, QUESTION, entry, jobsWorld } from "../fixtures/jobs.js";

// REQ-118 criteria 4 and 10 (TB3 of ARCH §1.2; the code design M2WORK, 4.4.2, C4; 7.1 c4 and c10; the row SECURITY
// F2 of «Changes after the reviews (step 05a)»): the worker routes read only `Authorization: Bearer swk_…` of a
// live worker, a worker token is no session, each worker is limited to 600 requests a minute with its refused
// requests counted, a token of the worker form that names no live worker is limited to 60 a minute per address,
// and no worker body names an organisation. The worker routes are read from the real table at test time.

/** The worker routes of the table and a request of each with a valid body (the test's own map). */
const REQUESTS = Object.freeze({
  "POST /api/worker/claim": () => CLAIM,
  "POST /api/worker/jobs/:id/heartbeat": (/** @type {any} */ l) => l,
  "POST /api/worker/jobs/:id/complete": (/** @type {any} */ l) => ({
    ...l,
    result: QUESTION,
    demo: true,
    spend: [],
  }),
  "POST /api/worker/jobs/:id/fail": (/** @type {any} */ l) => ({
    ...l,
    category: "network",
    spend: [],
  }),
  "POST /api/worker/jobs/:id/spend": (/** @type {any} */ l) => ({
    epoch: l.epoch,
    spend: [entry("msg:1", 0, "fake")],
  }),
});

/**
 * The rows of the real table, read at test time.
 * @param {import("node:test").TestContext} t
 */
async function realRows(t) {
  /** @type {any[]} */
  let table = [];
  await authHarness(t, {
    routeTable: (/** @type {any} */ deps) => (table = [...routeTable(deps)]),
  });
  return table;
}

test("WA-1 every worker route answers one and the same 401 to no Authorization, a malformed bearer, an unknown token, a revoked token and a session cookie without a bearer, and changes no row", async (t) => {
  const rows = (await realRows(t)).filter((r) => r.meta.worker === true);
  t.diagnostic(`worker routes: ${rows.length}`);
  assert.ok(rows.length >= 5, `${rows.length} worker routes`);
  for (const r of rows)
    assert.ok(
      `${r.method} ${r.path}` in REQUESTS,
      `no request of the test for ${r.method} ${r.path}`,
    );
  const w = await jobsWorld(t);
  const live = await w.addWorker("fake");
  const revoked = await w.addWorker("fake", { revoked: true });
  const j = await w.addJob();
  const c = await w.claim(live);
  const session = await w.h.signIn(w.admin);
  const unknown = `swk_${"u".repeat(43)}`;
  /** @type {Array<[string, Record<string, string>, string | null]>} */
  const callers = [
    ["no Authorization", {}, null],
    ["Bearer x", { authorization: "Bearer x" }, null],
    ["a short token", { authorization: "Bearer swk_abc" }, null],
    [
      "a token of 44 signs",
      { authorization: `Bearer swk_${"a".repeat(44)}` },
      null,
    ],
    ["another scheme", { authorization: `Basic ${live.token}` }, null],
    ["a lower-case scheme", { authorization: `bearer ${live.token}` }, null],
    ["two spaces", { authorization: `Bearer  ${live.token}` }, null],
    // The live token with a sign after it (the end anchor of the bearer form). A trailing space or tab is not a
    // form of its own: the Headers of fetch and the HTTP parser of Node strip it before the app reads the header,
    // so the space is sent with a sign after it.
    [
      "the live token and a sign",
      { authorization: `Bearer ${live.token}A` },
      null,
    ],
    [
      "the live token, a space and a sign",
      { authorization: `Bearer ${live.token} A` },
      null,
    ],
    ["an unknown token", { authorization: `Bearer ${unknown}` }, null],
    ["a revoked token", { authorization: `Bearer ${revoked.token}` }, null],
    ["a session cookie only", {}, session.cookie],
  ];
  /** @type {string | null} */
  let first = null;
  for (const r of rows)
    for (const [label, headers, cookie] of callers) {
      const path = r.path.replace(":id", j);
      const before = await w.state();
      const res = await w.h.call(r.method, path, {
        origin: null,
        cookie,
        csrf: cookie ? session.csrf : null,
        headers,
        body: /** @type {any} */ (REQUESTS)[`${r.method} ${r.path}`](c.lease),
        ip: "203.0.113.61",
      });
      assert.equal(res.status, 401, `${r.path} ${label}: ${res.text}`);
      assert.equal(res.text, '{"error":"auth_required"}');
      first ??= res.same;
      assert.equal(res.same, first, `${r.path} ${label}`);
      assert.deepEqual(await w.state(), before, `${r.path} ${label}`);
    }
  // The live token on the same routes is no 401 (the control).
  const ok = await w.wcall("/api/worker/claim", {
    token: live.token,
    body: CLAIM,
  });
  assert.equal(ok.status, 204);
});

test("WA-2 a valid worker token sent on every user route answers exactly as the anonymous call", async (t) => {
  const rows = (await realRows(t)).filter((r) => r.meta.worker !== true);
  assert.ok(rows.length >= 30, `${rows.length} user routes`);
  const w = await jobsWorld(t);
  const live = await w.addWorker("api");
  for (const r of rows) {
    const path = r.path.replace(":id", w.owner.projectId);
    const body = r.method === "GET" ? undefined : {};
    const origin = r.method === "GET" ? null : undefined;
    const anonymous = await w.h.call(r.method, path, {
      body,
      origin,
      ip: "203.0.113.62",
    });
    const bearer = await w.h.call(r.method, path, {
      body,
      origin,
      ip: "203.0.113.62",
      headers: { authorization: `Bearer ${live.token}` },
    });
    assert.equal(bearer.same, anonymous.same, `${r.method} ${r.path}`);
  }
});

test("WA-3 the 601st request of one worker within a minute answers 429 with Retry-After, the next window is served, another worker is not limited; refused requests are counted one each and change nothing else; an unknown token counts only for its address", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("fake");
  const b = await w.addWorker("fake");
  for (let i = 0; i < 600; i += 1) {
    const r = await w.wcall("/api/worker/claim", {
      token: a.token,
      body: CLAIM,
    });
    assert.equal(r.status, 204, `request ${i + 1}`);
  }
  assert.equal(await w.workerCount(a.id), 600);
  let r = await w.wcall("/api/worker/claim", { token: a.token, body: CLAIM });
  assert.equal(r.status, 429);
  assert.equal(r.text, '{"error":"rate_limited"}');
  assert.equal(r.headers.get("retry-after"), "60");
  assert.equal(await w.workerCount(a.id), 600, "the count stays at the limit");
  // Another worker in the same minute.
  r = await w.wcall("/api/worker/claim", { token: b.token, body: CLAIM });
  assert.equal(r.status, 204);
  // The next window.
  w.h.tick(60000);
  r = await w.wcall("/api/worker/claim", { token: a.token, body: CLAIM });
  assert.equal(r.status, 204);
  // 600 refused requests of one worker in a minute, in a fixed mix: each counted, nothing else changed.
  const v = await jobsWorld(t);
  const x = await v.addWorker("fake");
  const j = await v.addJob();
  // The claim one second before a window starts, so its count stays in the window before and its lease is live
  // for the whole next one.
  v.h.tick(60000 - (v.h.now() % 60000) - 1000);
  const c = await v.claim(x);
  const lease = /** @type {any} */ (c.lease);
  v.h.tick(1000);
  const start = await v.state();
  /** @type {Array<[number, () => Promise<any>]>} */
  const mix = [
    [
      409,
      () =>
        v.wcall(`/api/worker/jobs/${j}/heartbeat`, {
          token: x.token,
          body: { ...lease, epoch: lease.epoch + 1 },
        }),
    ],
    [
      422,
      () =>
        v.wcall(`/api/worker/jobs/${j}/complete`, {
          token: x.token,
          body: { ...lease, result: { kind: "maybe" }, demo: true, spend: [] },
        }),
    ],
    [
      400,
      () =>
        v.wcall("/api/worker/claim", {
          token: x.token,
          body: { ...CLAIM, extra: 1 },
        }),
    ],
  ];
  const jobsDigest = start.digest.jobs;
  for (let i = 0; i < 600; i += 1) {
    const [status, send] = mix[i % 3];
    const res = await send();
    assert.equal(res.status, status, `refused request ${i + 1}`);
    assert.equal(await v.workerCount(x.id), i + 1, `count after ${i + 1}`);
    assert.equal(
      (await v.h.digest(["jobs"])).jobs,
      jobsDigest,
      `the job row after ${i + 1}`,
    );
  }
  assert.deepEqual(await v.state(), start);
  r = await v.wcall("/api/worker/claim", { token: x.token, body: CLAIM });
  assert.equal(r.status, 429, "the 601st request, a valid claim");
  // An unknown token: no worker's count, one count of its address.
  const before = await v.h.sql(
    "select key, count from rate_limits order by key",
  );
  const unknown = await v.wcall("/api/worker/claim", {
    token: `swk_${"z".repeat(43)}`,
    body: CLAIM,
    ip: "203.0.113.63",
  });
  assert.equal(unknown.status, 401);
  const after = await v.h.sql(
    "select key, count from rate_limits order by key",
  );
  const changed = after.filter(
    (row) => !before.some((o) => o.key === row.key && o.count === row.count),
  );
  assert.deepEqual(changed, [
    { key: v.mac("rl", "worker_unknown\u0000203.0.113.63"), count: 1 },
  ]);
  assert.equal(await v.workerCount(x.id), 600);
});

test("WA-4 every worker route refuses an added org_id or orgId body key with 400 bad_body and changes nothing but the worker's count", async (t) => {
  const rows = (await realRows(t)).filter((r) => r.meta.worker === true);
  const w = await jobsWorld(t);
  const fake = await w.addWorker("fake");
  const j = await w.addJob();
  const c = await w.claim(fake);
  assert.equal(c.id, j);
  for (const r of rows)
    for (const key of ["org_id", "orgId"]) {
      const body = {
        .../** @type {any} */ (REQUESTS)[`${r.method} ${r.path}`](c.lease),
        [key]: w.customer.orgId,
      };
      const before = await w.state();
      const count = await w.workerCount(fake.id);
      const res = await w.wcall(r.path.replace(":id", j), {
        token: fake.token,
        body,
      });
      assert.equal(res.status, 400, `${r.path} ${key}: ${res.text}`);
      assert.equal(res.text, '{"error":"bad_body"}');
      assert.deepEqual(await w.state(), before, `${r.path} ${key}`);
      assert.equal(await w.workerCount(fake.id), count + 1);
    }
  // The same bodies without the key are served (the control): the complete of the job.
  const ok = await w.wcall(`/api/worker/jobs/${j}/complete`, {
    token: fake.token,
    body: REQUESTS["POST /api/worker/jobs/:id/complete"](c.lease),
  });
  assert.equal(ok.status, 200, ok.text);
});

test("WA-5 a token of the worker form that names no live worker is limited to 60 a minute per address: 60 answer the one 401, the 61st and a revoked token 429, another address and a malformed token 401, a live worker of the same address is served, the next window 401", async (t) => {
  const w = await jobsWorld(t);
  const live = await w.addWorker("fake");
  const revoked = await w.addWorker("fake", { revoked: true });
  const ip = "203.0.113.64";
  w.h.tick(60000 - (w.h.now() % 60000));
  /** @type {string | null} */
  let first = null;
  for (let i = 0; i < 60; i += 1) {
    const r = await w.wcall("/api/worker/claim", {
      token: `swk_${String(i).padStart(43, "u")}`,
      body: CLAIM,
      ip,
    });
    assert.equal(r.status, 401, `unknown token ${i + 1}`);
    first ??= r.same;
    assert.equal(r.same, first);
  }
  let r = await w.wcall("/api/worker/claim", {
    token: `swk_${"v".repeat(43)}`,
    body: CLAIM,
    ip,
  });
  assert.equal(r.status, 429);
  assert.equal(r.text, '{"error":"rate_limited"}');
  assert.match(r.headers.get("retry-after") ?? "", /^[1-9]\d*$/);
  r = await w.wcall("/api/worker/claim", {
    token: revoked.token,
    body: CLAIM,
    ip,
  });
  assert.equal(r.status, 429);
  r = await w.wcall("/api/worker/claim", {
    token: `swk_${"v".repeat(43)}`,
    body: CLAIM,
    ip: "203.0.113.65",
  });
  assert.equal(r.status, 401);
  r = await w.wcall("/api/worker/claim", {
    token: "swk_short",
    body: CLAIM,
    ip,
  });
  assert.equal(r.status, 401);
  r = await w.wcall("/api/worker/claim", {
    token: live.token,
    body: CLAIM,
    ip,
  });
  assert.equal(r.status, 204);
  w.h.tick(60000);
  r = await w.wcall("/api/worker/claim", {
    token: `swk_${"v".repeat(43)}`,
    body: CLAIM,
    ip,
  });
  assert.equal(r.status, 401);
});
