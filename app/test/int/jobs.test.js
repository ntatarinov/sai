import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readConfig } from "../../server/config.js";
import { createDb } from "../../server/db/index.js";
import { withPlatform, withTenant, withWorker } from "../../server/db/tx.js";
import { withBody } from "../../server/http/schema.js";
import { routeTable } from "../../server/routes/index.js";
import { enqueue } from "../../server/services/jobs.js";
import { authHarness } from "../fixtures/auth.js";
import { APP } from "../fixtures/helpers.js";
import {
  CLAIM,
  QUESTION,
  T0,
  TEST_KINDS,
  entry,
  failingDb,
  jobsWorld,
  payload,
} from "../fixtures/jobs.js";

// REQ-118 criteria 2 and 5-11 (the code design M2WORK, 7.1; the rows of the sections «Changes after the reviews
// (step 05a)» and «Changes after the re-checks (step 05b)», which win over the older text): the worker
// transaction, the claim and its filter, leases and fencing, complete, fail, idempotency, the spend rules (a)-(d)
// and the job's total cap, the poll hints, the isolation of the queue (Q8) and the database failure (Q10). In-process
// calls of the real app on a migrated PGlite with an injected clock (fixtures/jobs.js). Every refusal compares the
// row counts and the sha256 of the rows of every table but rate_limits before and after (7 header); the expected
// answers, times and totals are the test's own literals.

const LEASE_MS = 60000;
const ISO = (/** @type {number} */ ms) => new Date(ms).toISOString();
const ms = (/** @type {unknown} */ v) =>
  v === null ? null : new Date(/** @type {any} */ (v)).getTime();
const LOST = '{"error":"lease_lost"}';

/** @param {import("../fixtures/jobs.js").JobsWorld} w @param {string} id @param {{ lease_token: string, epoch: number }} lease @param {{ token: string }} wk */
const complete = (w, id, lease, wk, o = {}) =>
  w.wcall(`/api/worker/jobs/${id}/complete`, {
    token: wk.token,
    body: { ...lease, result: QUESTION, demo: false, spend: [], ...o },
  });
/** @param {import("../fixtures/jobs.js").JobsWorld} w @param {string} id @param {{ lease_token: string, epoch: number }} lease @param {{ token: string }} wk */
const failJob = (w, id, lease, wk, o = {}) =>
  w.wcall(`/api/worker/jobs/${id}/fail`, {
    token: wk.token,
    body: { ...lease, category: "network", spend: [], ...o },
  });
/** @param {import("../fixtures/jobs.js").JobsWorld} w @param {string} id @param {{ lease_token: string, epoch: number }} lease @param {{ token: string }} wk */
const beat = (w, id, lease, wk) =>
  w.wcall(`/api/worker/jobs/${id}/heartbeat`, { token: wk.token, body: lease });
/** @param {import("../fixtures/jobs.js").JobsWorld} w @param {string} id @param {number} epoch @param {unknown[]} spend @param {{ token: string }} wk */
const spend = (w, id, epoch, spend, wk) =>
  w.wcall(`/api/worker/jobs/${id}/spend`, {
    token: wk.token,
    body: { epoch, spend },
  });

test("JOB-1 inside withWorker app.role is worker, app.org_id is empty and the user is sai_app; afterwards both settings are gone; a worker route reads the same settings", async (t) => {
  const w = await jobsWorld(t);
  const db = createDb(w.h.raw);
  const read =
    "select current_setting('app.role', true) as role, current_setting('app.org_id', true) as org, current_user as who";
  const inside = await withWorker(
    db,
    async (q) => (await q.query(read)).rows[0],
  );
  assert.deepEqual(inside, { role: "worker", org: "", who: "sai_app" });
  const after = (await w.h.raw.query(read)).rows[0];
  assert.ok(after.role === null || after.role === "", JSON.stringify(after));
  assert.ok(after.org === null || after.org === "", JSON.stringify(after));
  assert.equal(after.who, "sai_app_login");
  // The same read inside a worker route of the real pipeline (a planted row of the worker kind).
  const probe = withBody(
    Object.freeze({
      method: "POST",
      path: "/api/worker/probe",
      meta: Object.freeze({
        tenant: false,
        admin: false,
        reauth: null,
        worker: true,
        session: false,
        rateLimit: "worker",
      }),
      handler: async (/** @type {any} */ req) => ({
        status: 200,
        body: (await req.q.query(read)).rows[0],
      }),
    }),
    {},
  );
  const h2 = await authHarness(t, {
    routeTable: (/** @type {any} */ deps) => [...routeTable(deps), probe],
  });
  const admin = await h2.setup();
  const token = `swk_${"Q".repeat(43)}`;
  await h2.sql(
    "insert into workers (name, mode, isolation, token_hash, created_by, created_at) values ('Probe', 'fake', 'host', $1, $2, $3::timestamptz)",
    [
      crypto
        .createHmac("sha256", h2.pepper)
        .update(`worker\u0000${token}`, "utf8")
        .digest("hex"),
      admin.id,
      ISO(h2.now()),
    ],
  );
  const r = await h2.call("POST", "/api/worker/probe", {
    origin: null,
    headers: { authorization: `Bearer ${token}` },
    body: {},
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { role: "worker", org: "", who: "sai_app" });
});

test("JOB-2 the text withWorker( stands in app/server only in server/db/tx.js and server/services/workers.js", () => {
  /** @param {string} dir @returns {string[]} */
  const walk = (dir) =>
    fs
      .readdirSync(path.join(APP, dir), { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? walk(`${dir}/${d.name}`)
          : d.name.endsWith(".js")
            ? [`${dir}/${d.name}`]
            : [],
      );
  const files = walk("server");
  assert.ok(files.length > 30, `${files.length} files`);
  // The grep of the criterion, `grep -rnE 'withWorker\(' app/server`, run by the test over the files.
  const hits = files.filter((f) =>
    fs
      .readFileSync(path.join(APP, f), "utf8")
      .split("\n")
      .some((l) => /withWorker\(/.test(l)),
  );
  assert.deepEqual(hits.sort(), [
    "server/db/tx.js",
    "server/services/workers.js",
  ]);
});

test("JOB-3 an api worker claims an interview_turn of an organisation with ai_allowed and never one without", async (t) => {
  const w = await jobsWorld(t);
  const closed = await w.addCustomer({ ai: false });
  const api = await w.addWorker("api");
  const refused = await w.addJob({ org: closed, priority: 0 });
  const allowed = await w.addJob({ org: w.customer, priority: 500 });
  const first = await w.claim(api);
  assert.equal(first.r.status, 200, first.r.text);
  assert.equal(first.id, allowed);
  assert.equal(first.r.json.job.org_kind, "customer");
  const second = await w.claim(api);
  assert.equal(second.r.status, 204);
  assert.equal((await w.job(refused)).status, "queued");
  assert.equal((await w.job(refused)).attempts, 0);
});

test("JOB-4 a fake worker claims the owner organisation's job and never a customer's without ALLOW_FAKE, and with it (a test) does", async (t) => {
  // No deps.jobs at all: allowFake must default to false.
  const w = await jobsWorld(t);
  const fake = await w.addWorker("fake");
  const theirs = await w.addJob({ org: w.customer, priority: 0 });
  const ours = await w.addJob({ priority: 500 });
  const first = await w.claim(fake);
  assert.equal(first.id, ours, first.r.text);
  assert.equal(first.r.json.job.org_kind, "owner");
  assert.equal((await w.claim(fake)).r.status, 204);
  assert.equal((await w.job(theirs)).status, "queued");
  // deps.jobs with allowFake false: the same.
  const off = await jobsWorld(t, { jobs: { allowFake: false } });
  const fakeOff = await off.addWorker("fake");
  await off.addJob({ org: off.customer });
  assert.equal((await off.claim(fakeOff)).r.status, 204);
  // allowFake true: the customer's job is claimed.
  const on = await jobsWorld(t, { jobs: { allowFake: true } });
  const fakeOn = await on.addWorker("fake");
  const job = await on.addJob({ org: on.customer });
  const got = await on.claim(fakeOn);
  assert.equal(got.id, job, got.r.text);
  assert.equal(got.r.json.job.org_kind, "customer");
});

test("JOB-5 an organisation with ai_allowed false is served by no mode, with and without ALLOW_FAKE", async (t) => {
  for (const allowFake of [false, true]) {
    const w = await jobsWorld(t, { jobs: { allowFake }, ownerAi: false });
    const closed = await w.addCustomer({ ai: false });
    const jobs = [await w.addJob(), await w.addJob({ org: closed })];
    for (const mode of /** @type {const} */ (["api", "fake"])) {
      const wk = await w.addWorker(mode);
      const r = await w.claim(wk);
      assert.equal(r.r.status, 204, `${mode} allowFake ${allowFake}`);
    }
    for (const j of jobs) assert.equal((await w.job(j)).status, "queued");
  }
});

test("JOB-6 with a registry that holds build: a customer's build is never claimed by a host worker, the owner's build is claimed with a lease of 180 s; enqueue and complete read the injected registry", async (t) => {
  const w = await jobsWorld(t, { jobs: { kinds: TEST_KINDS } });
  const api = await w.addWorker("api");
  const build = { version: "m2.4", kinds: ["build"] };
  const theirs = await w.addJob({
    org: w.customer,
    kind: "build",
    payload: { spec: "A customer build" },
    priority: 0,
  });
  assert.equal((await w.claim(api, build)).r.status, 204);
  assert.equal((await w.job(theirs)).status, "queued");
  // The owner's build, put into the queue by the one enqueue service with the planted registry.
  const db = createDb(w.h.raw);
  const made = await withPlatform(db, (q) =>
    enqueue(
      q,
      {
        orgId: w.owner.orgId,
        projectId: w.owner.projectId,
        kind: "build",
        payload: { spec: "The owner's build" },
        idempotencyKey: "build:1",
        now: w.h.now(),
      },
      TEST_KINDS,
    ),
  );
  assert.equal(made?.created, true);
  const got = await w.claim(api, build);
  assert.equal(got.id, made?.id, got.r.text);
  assert.equal(got.r.json.lease_expires_at, ISO(w.h.now() + 180000));
  assert.equal(
    ms((await w.job(got.id ?? "")).lease_expires_at),
    w.h.now() + 180000,
  );
  // A result the planted shape refuses, then a good one.
  const lease = /** @type {any} */ (got.lease);
  const before = await w.state();
  const bad = await complete(w, got.id ?? "", lease, api, {
    result: { built: "no" },
  });
  assert.equal(bad.status, 422);
  assert.equal(bad.text, '{"error":"invalid_output"}');
  assert.deepEqual(await w.state(), before);
  const good = await complete(w, got.id ?? "", lease, api, {
    result: { built: "yes" },
  });
  assert.equal(good.status, 200, good.text);
  assert.equal((await w.job(got.id ?? "")).status, "done");
  // With the real registry the enqueue of build is a program error and writes no row.
  const jobsBefore = (await w.h.counts()).jobs;
  await assert.rejects(
    withPlatform(db, (q) =>
      enqueue(q, {
        orgId: w.owner.orgId,
        projectId: w.owner.projectId,
        kind: "build",
        payload: { spec: "x" },
        idempotencyKey: "build:2",
        now: w.h.now(),
      }),
    ),
    TypeError,
  );
  assert.equal((await w.h.counts()).jobs, jobsBefore);
});

test("JOB-7 a kind outside the body's kinds and a kind the registry does not hold are never claimed", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const turn = await w.addJob();
  const draft = await w.addJob({ kind: "spec_revise", priority: 0 });
  // The body names only spec_revise, which the real registry does not hold (spec_draft joined it with the code
  // design M3IV, guard row G26): nothing is claimed.
  const none = await w.claim(api, { version: "m2.4", kinds: ["spec_revise"] });
  assert.equal(none.r.status, 204);
  // The body names both: only the registered kind is claimed, never the spec_revise row.
  const both = await w.claim(api, {
    version: "m2.4",
    kinds: ["spec_revise", "interview_turn"],
  });
  assert.equal(both.id, turn, both.r.text);
  assert.equal((await w.claim(api, CLAIM)).r.status, 204);
  assert.equal((await w.job(draft)).status, "queued");
  assert.equal((await w.job(draft)).attempts, 0);
});

test("JOB-8 with the kill switch on, the claim answers 204 with Sai-Next-Poll-Ms and leases nothing; any value but false counts as on", async (t) => {
  for (const value of ["true", '"weird"', "1"]) {
    const w = await jobsWorld(t);
    const api = await w.addWorker("api");
    await w.addJob();
    await w.killSwitch(value);
    const jobsBefore = (await w.state()).digest.jobs;
    const r = await w.claim(api);
    assert.equal(r.r.status, 204, value);
    assert.match(r.r.headers.get("sai-next-poll-ms") ?? "", /^\d+$/);
    assert.equal(r.r.text, "");
    assert.equal((await w.state()).digest.jobs, jobsBefore, value);
  }
  // The switch at false is off: the job is claimed (the positive control).
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const j = await w.addJob();
  await w.killSwitch("false");
  assert.equal((await w.claim(api)).id, j);
});

test("JOB-9 a claim answers 200 with the job, a lease token, the epoch, the expiry now + 60 s and the poll hint; the row has attempts + 1 and epoch + 1", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const j = await w.addJob({ attempts: 1 });
  await w.h.sql("update jobs set lease_epoch = 3 where id = $1", [j]);
  w.h.tick(12345);
  const r = await w.claim(api);
  assert.equal(r.r.status, 200, r.r.text);
  const b = r.r.json;
  assert.deepEqual(Object.keys(b).sort(), [
    "epoch",
    "job",
    "lease_expires_at",
    "lease_token",
    "next_poll_ms",
  ]);
  assert.deepEqual(Object.keys(b.job).sort(), [
    "attempt",
    "id",
    "kind",
    "org_kind",
    "payload",
  ]);
  assert.deepEqual(b.job, {
    id: j,
    kind: "interview_turn",
    org_kind: "owner",
    attempt: 2,
    payload: payload(),
  });
  assert.match(b.lease_token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(b.epoch, 4);
  assert.equal(b.lease_expires_at, ISO(T0 + 12345 + LEASE_MS));
  assert.equal(b.next_poll_ms, 3000);
  const row = await w.job(j);
  assert.equal(row.status, "leased");
  assert.equal(row.attempts, 2);
  assert.equal(row.lease_epoch, 4);
  assert.equal(row.lease_worker_id, api.id);
  // Only the lease token's HMAC is kept.
  assert.equal(row.lease_token_hash, w.mac("lease", b.lease_token));
  assert.ok(!(await w.h.dump()).includes(b.lease_token));
});

test("JOB-10 an expired text lease is queued again with run_after = check time + 30 s × 2^(attempts − 1) at the next claim and at the next heartbeat of another job; at max_attempts it fails with timeout; at its cap it fails with budget", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("api");
  const b = await w.addWorker("api");
  // At the next claim of another worker.
  const j1 = await w.addJob({ attempts: 1, maxAttempts: 5 });
  const c1 = await w.claim(a);
  assert.equal(c1.id, j1);
  w.h.tick(LEASE_MS + 1000);
  const check1 = w.h.now();
  assert.equal((await w.claim(b)).r.status, 204);
  let row = await w.job(j1);
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 2);
  assert.equal(ms(row.run_after), check1 + 30000 * 2 ** (2 - 1));
  assert.equal(row.lease_token_hash, null);
  assert.equal(row.lease_expires_at, null);
  assert.equal(row.lease_worker_id, a.id);
  assert.equal(row.lease_epoch, 1);
  assert.equal(row.error_category, null);
  // At the next heartbeat of another live job.
  w.h.tick(3600 * 1000);
  const c2 = await w.claim(a);
  assert.equal(c2.id, j1);
  w.h.tick(50000);
  const k = await w.addJob();
  const ck = await w.claim(b);
  assert.equal(ck.id, k);
  w.h.tick(15000);
  const check2 = w.h.now();
  const hb = await beat(w, k, /** @type {any} */ (ck.lease), b);
  assert.equal(hb.status, 200, hb.text);
  row = await w.job(j1);
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 3);
  assert.equal(ms(row.run_after), check2 + 30000 * 2 ** (3 - 1));
  // At max_attempts: failed with timeout and finished_at.
  const v = await jobsWorld(t);
  const x = await v.addWorker("api");
  const last = await v.addJob({ maxAttempts: 1 });
  assert.equal((await v.claim(x)).id, last);
  v.h.tick(LEASE_MS + 1);
  assert.equal((await v.claim(x)).r.status, 204);
  row = await v.job(last);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "timeout");
  assert.equal(ms(row.finished_at), v.h.now());
  // At its cap (05b): the booked total at the cap ends it failed with budget; below the cap it is queued, its
  // category unchanged.
  const u = await jobsWorld(t);
  const y = await u.addWorker("api");
  const capped = await u.addJob({ cap: 1.5, priority: 0 });
  const below = await u.addJob({ cap: 1.5, priority: 1 });
  assert.equal((await u.claim(y)).id, capped);
  assert.equal((await u.claim(y)).id, below);
  await u.seedSpend(capped, "msg:earlier", 1.5);
  await u.seedSpend(below, "msg:earlier", 1.0);
  u.h.tick(LEASE_MS + 1);
  assert.equal((await u.claim(y)).r.status, 204);
  row = await u.job(capped);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "budget");
  assert.equal(ms(row.finished_at), u.h.now());
  row = await u.job(below);
  assert.equal(row.status, "queued");
  assert.equal(row.error_category, null);
});

test("JOB-11 an expired build lease becomes interrupted and is never claimed again", async (t) => {
  const w = await jobsWorld(t, { jobs: { kinds: TEST_KINDS } });
  const api = await w.addWorker("api");
  const build = { version: "m2.4", kinds: ["build"] };
  const j = await w.addJob({
    kind: "build",
    payload: { spec: "A build" },
    maxAttempts: 3,
  });
  assert.equal((await w.claim(api, build)).id, j);
  w.h.tick(180000 + 1);
  assert.equal((await w.claim(api, build)).r.status, 204);
  const row = await w.job(j);
  assert.equal(row.status, "interrupted");
  assert.equal(row.error_category, "timeout");
  assert.equal(ms(row.finished_at), w.h.now());
  w.h.tick(24 * 3600 * 1000);
  assert.equal((await w.claim(api, build)).r.status, 204);
  assert.equal((await w.job(j)).status, "interrupted");
});

test("JOB-12 a heartbeat renews the lease by its length and answers continue, and halt while the kill switch is on (renewed either way)", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const j = await w.addJob();
  const c = await w.claim(api);
  w.h.tick(30000);
  let r = await beat(w, j, /** @type {any} */ (c.lease), api);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    lease_expires_at: ISO(w.h.now() + LEASE_MS),
    control: "continue",
  });
  assert.equal(ms((await w.job(j)).lease_expires_at), w.h.now() + LEASE_MS);
  await w.killSwitch("true");
  w.h.tick(30000);
  r = await beat(w, j, /** @type {any} */ (c.lease), api);
  assert.deepEqual(r.json, {
    lease_expires_at: ISO(w.h.now() + LEASE_MS),
    control: "halt",
  });
  assert.equal(ms((await w.job(j)).lease_expires_at), w.h.now() + LEASE_MS);
});

test("JOB-13 heartbeat, complete and fail with a stale epoch, another worker's token, an expired lease or a job not leased answer 409 with exactly the lease_lost body and change no row; also at the exact expiry instant and on an expired lease no sweep has seen", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("api");
  const b = await w.addWorker("api");
  const j = await w.addJob();
  const c = await w.claim(a);
  const lease = /** @type {{ lease_token: string, epoch: number }} */ (c.lease);
  const queued = await w.addJob({ runAfter: T0 + 3600 * 1000 });
  /** @type {Array<[string, string, any, { token: string }]>} */
  const cases = [
    ["a stale epoch", j, { ...lease, epoch: lease.epoch + 1 }, a],
    ["another worker's token", j, lease, b],
    ["another lease token", j, { ...lease, lease_token: "A".repeat(43) }, a],
    ["a job not leased", queued, lease, a],
  ];
  const calls = [
    ["heartbeat", beat],
    ["complete", complete],
    ["fail", failJob],
  ];
  for (const [what, id, l, wk] of cases)
    for (const [route, send] of calls) {
      const before = await w.state();
      const r = await /** @type {any} */ (send)(w, id, l, wk);
      assert.equal(r.status, 409, `${route} ${what}: ${r.text}`);
      assert.equal(r.text, LOST, `${route} ${what}`);
      assert.deepEqual(await w.state(), before, `${route} ${what}`);
    }
  // An expired lease: the sweep of the heartbeat's own transaction rolls back with the 409.
  w.h.tick(LEASE_MS + 1);
  for (const [route, send] of calls) {
    const before = await w.state();
    const r = await /** @type {any} */ (send)(w, j, lease, a);
    assert.equal(r.text, LOST, `${route} expired`);
    assert.deepEqual(await w.state(), before, `${route} expired`);
  }
  assert.equal((await w.job(j)).status, "leased");
  // The exact expiry instant: the sweep's `<` keeps the row leased, the fence's `>` refuses it.
  const v = await jobsWorld(t);
  const x = await v.addWorker("api");
  const k = await v.addJob();
  const ck = await v.claim(x);
  v.h.tick(LEASE_MS);
  const before = await v.state();
  const r = await beat(v, k, /** @type {any} */ (ck.lease), x);
  assert.equal(r.text, LOST);
  assert.deepEqual(await v.state(), before);
  // complete and fail on an expired lease that no claim or heartbeat has swept (W3 and W4 run no sweep).
  const u = await jobsWorld(t);
  const y = await u.addWorker("api");
  const m = await u.addJob();
  const cm = await u.claim(y);
  u.h.tick(LEASE_MS + 1);
  for (const [route, send] of calls.slice(1)) {
    const b2 = await u.state();
    const r2 = await /** @type {any} */ (send)(u, m, cm.lease, y);
    assert.equal(r2.text, LOST, `${route} on an unswept expired lease`);
    assert.deepEqual(await u.state(), b2);
  }
  // A job id that is not a uuid, with a live lease of the worker: each write answers the lease_lost body, never a
  // database error, and changes no row; the lease itself is still live afterwards (step 06b, F5).
  const z = await jobsWorld(t);
  const zk = await z.addWorker("api");
  const zj = await z.addJob();
  const cz = await z.claim(zk);
  const zl = /** @type {{ lease_token: string, epoch: number }} */ (cz.lease);
  for (const [route, send] of [
    ...calls,
    [
      "spend",
      (
        /** @type {any} */ x,
        /** @type {string} */ id,
        /** @type {any} */ l,
        /** @type {any} */ wk,
      ) => spend(x, id, l.epoch, [entry("nu:1", 0.1)], wk),
    ],
  ]) {
    const before = await z.state();
    const r3 = await /** @type {any} */ (send)(z, "not-a-uuid", zl, zk);
    assert.equal(r3.status, 409, `${route} not a uuid: ${r3.text}`);
    assert.equal(r3.text, LOST, `${route} not a uuid`);
    assert.deepEqual(await z.state(), before, `${route} not a uuid`);
  }
  assert.equal((await beat(z, zj, zl, zk)).status, 200, "the lease is live");
});

test("JOB-14 complete twice with one lease token stores one result and answers the same 200 body both times", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const j = await w.addJob();
  const c = await w.claim(api);
  const lease = /** @type {any} */ (c.lease);
  const body = { result: QUESTION, spend: [entry("msg:once", 0.2)] };
  const first = await complete(w, j, lease, api, body);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.text, '{"ok":true}');
  const after = await w.state();
  w.h.tick(1000);
  const second = await complete(w, j, lease, api, body);
  assert.equal(second.status, 200);
  assert.equal(second.text, first.text);
  // Nothing is written by the replay but the worker's last_seen_at.
  const now = await w.state();
  assert.deepEqual(
    { ...now.digest, workers: "" },
    { ...after.digest, workers: "" },
  );
  assert.deepEqual(now.counts, after.counts);
  const row = await w.job(j);
  assert.equal(row.status, "done");
  assert.deepEqual(row.result, QUESTION);
  assert.equal((await w.ledger(j)).n, 1);
  // On the done job a complete of the same worker and epoch with another lease token is no replay: 409 with the
  // lease_lost body and no row changed (the token fence of S4 on a done job, step 06b, F2).
  const before = await w.state();
  const other = await complete(
    w,
    j,
    { ...lease, lease_token: "A".repeat(43) },
    api,
    body,
  );
  assert.equal(other.status, 409, other.text);
  assert.equal(other.text, LOST);
  assert.deepEqual(await w.state(), before);
});

test("JOB-15 a result with an unknown key, a missing field, a control or invisible sign, a text over its limit, or 1 or 5 options answers 422 invalid_output and stores nothing; the limits themselves pass", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const ok = ["Shops", "Families"];
  const bad = [
    { ...QUESTION, extra: 1 },
    { kind: "question", text: "Who?" },
    { kind: "question", options: ok },
    { kind: "question", text: "Who\u0007?", options: ok },
    { kind: "question", text: "Who​?", options: ok },
    { kind: "question", text: "Who?", options: ["Shops\u0007", "x"] },
    { kind: "question", text: "я".repeat(301), options: ok },
    { kind: "question", text: "Who?", options: ["я".repeat(81), "x"] },
    { kind: "question", text: "Who?", options: ["Shops"] },
    { kind: "question", text: "Who?", options: ["a", "b", "c", "d", "e"] },
    { kind: "question", text: "Who?", options: ["a", "a"] },
    { kind: "done", text: "x" },
    { kind: "maybe" },
    { kind: "question", text: "   ", options: ok },
    { kind: "question", text: 7, options: ok },
  ];
  const j = await w.addJob();
  const c = await w.claim(api);
  for (const result of bad) {
    const before = await w.state();
    const r = await complete(w, j, /** @type {any} */ (c.lease), api, {
      result,
      spend: [entry("msg:x", 0.1)],
    });
    assert.equal(r.status, 422, JSON.stringify(result));
    assert.equal(r.text, '{"error":"invalid_output"}');
    assert.deepEqual(await w.state(), before, JSON.stringify(result));
  }
  // The limits pass: 300 code points of text, 80 of an option, 2 and 4 options, and done.
  for (const result of [
    { kind: "question", text: "я".repeat(300), options: ["я".repeat(80), "b"] },
    { kind: "question", text: "Who?", options: ["a", "b", "c", "d"] },
    { kind: "done" },
  ]) {
    const id = await w.addJob();
    const cl = await w.claim(api);
    assert.equal(cl.id, id);
    const r = await complete(w, id, /** @type {any} */ (cl.lease), api, {
      result,
    });
    assert.equal(r.status, 200, `${JSON.stringify(result)}: ${r.text}`);
    assert.deepEqual((await w.job(id)).result, result);
  }
});

test("JOB-16 fail with a retryable category queues the job again with run_after, a final one fails it, an unknown one answers 422 invalid_category; at the job's cap a fail ends it with budget", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  // Retryable with attempts left: queued, run_after = now + 30 s × 2^(attempts − 1), or retry_after_s if longer.
  const j = await w.addJob();
  let c = await w.claim(api);
  let r = await failJob(w, j, /** @type {any} */ (c.lease), api, {
    category: "rate_limited",
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    requeued: true,
    run_after: ISO(w.h.now() + 30000),
  });
  let row = await w.job(j);
  assert.equal(row.status, "queued");
  assert.equal(row.error_category, "rate_limited");
  assert.equal(row.lease_token_hash, null);
  w.h.tick(30000);
  c = await w.claim(api);
  assert.equal(c.id, j);
  r = await failJob(w, j, /** @type {any} */ (c.lease), api, {
    category: "timeout",
    retry_after_s: 100,
  });
  assert.deepEqual(r.json, {
    requeued: true,
    run_after: ISO(w.h.now() + 100000),
  });
  w.h.tick(100000);
  c = await w.claim(api);
  r = await failJob(w, j, /** @type {any} */ (c.lease), api);
  // The third attempt was the last: failed with its category.
  assert.deepEqual(r.json, { requeued: false, run_after: null });
  row = await w.job(j);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "network");
  assert.equal(ms(row.finished_at), w.h.now());
  // A final category on the first attempt: failed.
  const k = await w.addJob();
  c = await w.claim(api);
  r = await failJob(w, k, /** @type {any} */ (c.lease), api, {
    category: "refused",
  });
  assert.deepEqual(r.json, { requeued: false, run_after: null });
  assert.equal((await w.job(k)).status, "failed");
  // An unknown category: 422 and nothing changes.
  const m = await w.addJob();
  c = await w.claim(api);
  for (const category of ["nonsense", "budgets", "ok"]) {
    const before = await w.state();
    r = await failJob(w, m, /** @type {any} */ (c.lease), api, { category });
    assert.equal(r.status, 422, category);
    assert.equal(r.text, '{"error":"invalid_category"}');
    assert.deepEqual(await w.state(), before);
  }
  // The table of a fail at the cap of 1.5 (05b): booked before, the new entry, the category → the outcome.
  /** @type {Array<[string, number, number | null, boolean, string, boolean]>} */
  const table = [
    ["network", 1.0, 0.5, false, "budget", true],
    ["timeout", 1.0, 0, true, "timeout", false],
    ["rate_limited", 1.5, null, false, "budget", true],
    ["refused", 1.0, 0.5, false, "refused", false],
    ["refused", 1.0, 0.6, false, "budget", true],
    ["network", 1.0, 0.6, false, "budget", true],
  ];
  for (const [category, booked, usd, requeued, stored, budget] of table) {
    const id = await w.addJob({ cap: 1.5, priority: 0 });
    const cl = await w.claim(api);
    assert.equal(cl.id, id);
    await w.seedSpend(id, "msg:before", booked, cl.r.json.epoch);
    const res = await failJob(w, id, /** @type {any} */ (cl.lease), api, {
      category,
      spend: usd === null ? [] : [entry("msg:now", usd)],
    });
    const label = `${category} ${booked} + ${usd}`;
    assert.equal(res.status, 200, `${label}: ${res.text}`);
    assert.equal(res.json.requeued, requeued, label);
    assert.equal("budget" in res.json, budget, label);
    if (budget) assert.equal(res.json.budget, true, label);
    const after = await w.job(id);
    assert.equal(after.status, requeued ? "queued" : "failed", label);
    assert.equal(after.error_category, stored, label);
    // A requeued job of this table is set aside so that the next row claims its own job.
    if (requeued)
      await w.h.sql("update jobs set status = 'cancelled' where id = $1", [id]);
  }
});

test("JOB-17 enqueue twice with one key answers the same job and makes one row; an organisation without ai_allowed gets null and no row; the key is per organisation; bad input is a TypeError with no row", async (t) => {
  const w = await jobsWorld(t);
  const db = createDb(w.h.raw);
  const put = (/** @type {Record<string, unknown>} */ o) =>
    withPlatform(db, (q) =>
      enqueue(q, {
        orgId: w.owner.orgId,
        projectId: w.owner.projectId,
        kind: "interview_turn",
        payload: payload(),
        idempotencyKey: "turn:1",
        now: w.h.now(),
        .../** @type {any} */ (o),
      }),
    );
  const first = await put({});
  const second = await put({});
  assert.equal(first?.created, true);
  assert.deepEqual(second, { id: first?.id, created: false });
  assert.equal(
    (await w.h.sql("select count(*)::int as n from jobs")).at(0).n,
    1,
  );
  const row = (
    await w.h.sql(
      "select status, attempts, max_attempts, cap_usd::text as cap, kind from jobs where id = $1",
      [first?.id],
    )
  )[0];
  assert.deepEqual(row, {
    status: "queued",
    attempts: 0,
    max_attempts: 3,
    cap: "1.500000",
    kind: "interview_turn",
  });
  // The same key in another organisation is its own job.
  const other = await put({
    orgId: w.customer.orgId,
    projectId: w.customer.projectId,
  });
  assert.equal(other?.created, true);
  assert.notEqual(other?.id, first?.id);
  // No ai_allowed: null and no row.
  const closed = await w.addCustomer({ ai: false });
  assert.equal(
    await put({ orgId: closed.orgId, projectId: closed.projectId }),
    null,
  );
  assert.equal(
    await put({
      orgId: closed.orgId,
      projectId: closed.projectId,
      idempotencyKey: "turn:2",
    }),
    null,
  );
  // Program errors: no statement, no row.
  const n = (await w.h.counts()).jobs;
  for (const bad of [
    { kind: "spec_revise" },
    { kind: "build" },
    { payload: { ...payload(), idea: "" } },
    { payload: { ...payload(), extra: 1 } },
    { idempotencyKey: "" },
    { idempotencyKey: "k".repeat(201) },
    { orgId: "not-a-uuid" },
  ])
    await assert.rejects(put(bad), TypeError, JSON.stringify(bad));
  assert.equal((await w.h.counts()).jobs, n);
  // The key of 200 characters is accepted.
  assert.equal((await put({ idempotencyKey: "k".repeat(200) }))?.created, true);
});

test("JOB-18 the spend rules (a)-(d): only the holder of the job's last epoch books, any number of entries, also after the lease is lost, done or failed; each row keeps its epoch; a booked ref is a replay at any epoch", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("api");
  const b = await w.addWorker("api");
  /** A refusal that changes no row but rate_limits. */
  const refusedSame = async (
    /** @type {() => Promise<any>} */ send,
    /** @type {number} */ status,
    /** @type {string} */ label,
  ) => {
    const before = await w.state();
    const r = await send();
    assert.equal(r.status, status, `${label}: ${r.text}`);
    assert.deepEqual(await w.state(), before, label);
    return r;
  };
  // The spend of the last epoch after lease_lost is booked once, posted twice.
  const j1 = await w.addJob();
  const c1 = await w.claim(a);
  w.h.tick(LEASE_MS + 1);
  assert.equal(
    (await beat(w, j1, /** @type {any} */ (c1.lease), a)).status,
    409,
  );
  let r = await spend(w, j1, 1, [entry("msg:lost", 0.1)], a);
  assert.equal(r.text, '{"booked":1}');
  r = await spend(w, j1, 1, [entry("msg:lost", 0.1)], a);
  assert.equal(r.text, '{"booked":0}');
  assert.equal((await w.ledger(j1)).n, 1);
  // An older epoch after another worker's claim: 409, nothing booked.
  assert.equal((await w.claim(b)).r.status, 204);
  w.h.tick(3600 * 1000);
  const c2 = await w.claim(b);
  assert.equal(c2.id, j1);
  assert.equal(c2.r.json.epoch, 2);
  await refusedSame(
    () => spend(w, j1, 1, [entry("msg:old", 0.1)], a),
    409,
    "A's older epoch 1",
  );
  // Rule (a): B names the epoch A held, or a job B never held; epoch 0 is a shape error.
  const j2 = await w.addJob({ priority: 0 });
  const c3 = await w.claim(a);
  assert.equal(c3.id, j2);
  await refusedSame(
    () => spend(w, j2, c3.r.json.epoch, [entry("msg:b", 0.1)], b),
    409,
    "B names the epoch A holds",
  );
  const never = await w.addJob({ runAfter: T0 + 999 * 3600 * 1000 });
  await refusedSame(
    () => spend(w, never, 1, [entry("msg:n", 0.1)], b),
    409,
    "a job B never held",
  );
  r = await refusedSame(
    () => spend(w, j2, 0, [entry("msg:z", 0.1)], a),
    400,
    "epoch 0",
  );
  assert.equal(r.text, '{"error":"bad_body"}');
  // The same worker re-claims (epoch 2) and posts the spend of its own epoch 1: 409; of epoch 2: booked.
  const v = await jobsWorld(t);
  const x = await v.addWorker("api");
  const k = await v.addJob();
  assert.equal((await v.claim(x)).id, k);
  v.h.tick(LEASE_MS + 1);
  assert.equal((await v.claim(x)).r.status, 204);
  v.h.tick(3600 * 1000);
  const again = await v.claim(x);
  assert.equal(again.id, k);
  assert.equal(again.r.json.epoch, 2);
  const before = await v.state();
  r = await spend(v, k, 1, [entry("msg:e1", 0.1)], x);
  assert.equal(r.status, 409, r.text);
  assert.deepEqual(await v.state(), before);
  r = await spend(v, k, 2, [entry("msg:e2", 0.1)], x);
  assert.equal(r.text, '{"booked":1}');
  // Rule (b): every booked row keeps the epoch posted, by /spend, by complete and by fail.
  r = await complete(v, k, /** @type {any} */ (again.lease), x, {
    spend: [entry("msg:done", 0.2)],
  });
  assert.equal(r.status, 200, r.text);
  const k2 = await v.addJob();
  assert.equal((await v.claim(x)).id, k2);
  v.h.tick(LEASE_MS + 1);
  assert.equal((await v.claim(x)).r.status, 204);
  v.h.tick(3600 * 1000);
  const f2 = await v.claim(x);
  assert.equal(f2.r.json.epoch, 2);
  r = await failJob(v, k2, /** @type {any} */ (f2.lease), x, {
    category: "refused",
    spend: [entry("msg:fail", 0.3)],
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(
    (await v.ledger(k)).rows.map((x2) => [x2.ref, x2.epoch]),
    [
      ["msg:done", 2],
      ["msg:e2", 2],
    ],
  );
  assert.deepEqual(
    (await v.ledger(k2)).rows.map((x2) => [x2.ref, x2.epoch]),
    [["msg:fail", 2]],
  );
  // Rule (c): a booked ref is a replay, whatever epoch names it, and keeps its first epoch.
  const u = await jobsWorld(t);
  const p = await u.addWorker("api");
  const q = await u.addWorker("api");
  const m = await u.addJob();
  const cm = await u.claim(p);
  r = await spend(u, m, 1, [entry("msg:r1", 0.1)], p);
  assert.equal(r.text, '{"booked":1}');
  r = await spend(u, m, 1, [entry("msg:r1", 0.1)], p);
  assert.equal(r.text, '{"booked":0}');
  void cm;
  u.h.tick(LEASE_MS + 1);
  assert.equal((await u.claim(q)).r.status, 204);
  u.h.tick(3600 * 1000);
  const cq = await u.claim(q);
  assert.equal(cq.r.json.epoch, 2);
  r = await spend(u, m, 2, [entry("msg:r1", 0.1)], q);
  assert.equal(r.text, '{"booked":0}');
  assert.deepEqual(
    (await u.ledger(m)).rows.map((x2) => [x2.ref, x2.epoch]),
    [["msg:r1", 1]],
  );
  r = await spend(u, m, 2, [entry("msg:r1", 0.1), entry("msg:r2", 0.1)], q);
  assert.equal(r.text, '{"booked":1}');
  // A ref repeated in one body is counted once.
  r = await spend(u, m, 2, [entry("msg:r3", 0.1), entry("msg:r3", 0.1)], q);
  assert.equal(r.text, '{"booked":1}');
  assert.equal((await u.ledger(m)).n, 3);
  // Rule (d): the holder of the last epoch books after the sweep's requeue, after done (two new refs) and after
  // failed; an earlier epoch after done of a later one does not.
  const s = await jobsWorld(t);
  const g = await s.addWorker("api");
  const hh = await s.addWorker("api");
  const n1 = await s.addJob();
  assert.equal((await s.claim(g)).id, n1);
  s.h.tick(LEASE_MS + 1);
  assert.equal((await s.claim(hh)).r.status, 204);
  assert.equal((await s.job(n1)).status, "queued");
  r = await spend(s, n1, 1, [entry("msg:swept", 0.1)], g);
  assert.equal(r.text, '{"booked":1}', "after the sweep's requeue");
  const n2 = await s.addJob({ priority: 0 });
  const cd = await s.claim(g);
  assert.equal(cd.id, n2);
  assert.equal(
    (await complete(s, n2, /** @type {any} */ (cd.lease), g)).status,
    200,
  );
  r = await spend(s, n2, 1, [entry("msg:late1", 0.1)], g);
  assert.equal(r.text, '{"booked":1}', "after done");
  r = await spend(s, n2, 1, [entry("msg:late2", 0.1)], g);
  assert.equal(r.text, '{"booked":1}', "a second new ref after done");
  const n3 = await s.addJob({ priority: 0 });
  const cf = await s.claim(g);
  assert.equal(cf.id, n3);
  assert.equal(
    (
      await failJob(s, n3, /** @type {any} */ (cf.lease), g, {
        category: "refused",
      })
    ).status,
    200,
  );
  r = await spend(s, n3, 1, [entry("msg:afterfail", 0.1)], g);
  assert.equal(r.text, '{"booked":1}', "after failed");
  // Worker g's epoch 1 of n1, after hh claims it (epoch 2) and completes it.
  s.h.tick(3600 * 1000);
  const c22 = await s.claim(hh);
  assert.equal(c22.id, n1);
  assert.equal(
    (await complete(s, n1, /** @type {any} */ (c22.lease), hh)).status,
    200,
  );
  const b4 = await s.state();
  r = await spend(s, n1, 1, [entry("msg:stale", 0.1)], g);
  assert.equal(r.status, 409, r.text);
  assert.deepEqual(await s.state(), b4);
});

test("JOB-19 spend entries of a bad form answer 422 invalid_spend and book nothing; the cap is the job's total; the honest spend of the current live lease that crosses the cap is booked and ends the job with budget", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const fake = await w.addWorker("fake");
  const unchanged = async (
    /** @type {() => Promise<any>} */ send,
    /** @type {string} */ label,
  ) => {
    const before = await w.state();
    const r = await send();
    assert.equal(r.status, 422, `${label}: ${r.text}`);
    assert.equal(r.text, '{"error":"invalid_spend"}', label);
    assert.deepEqual(await w.state(), before, label);
  };
  // The form: on a fake job usd above 0; a negative, an infinite (1e400), a mode that is not the worker's, a model
  // outside its list, more than 6 decimals, a key too many, tokens of another key, values the ledger cannot hold.
  const fj = await w.addJob();
  const cf = await w.claim(fake);
  assert.equal(cf.id, fj);
  const fakeLease = /** @type {any} */ (cf.lease);
  for (const [label, bad] of /** @type {Array<[string, any]>} */ ([
    ["usd above 0 on a fake job", entry("s:1", 0.01, "fake")],
    ["a mode not the worker's", entry("s:1", 0, "api", { usd: 0 })],
    [
      "a model outside the list",
      entry("s:1", 0, "fake", { model: "claude-sonnet-5-5" }),
    ],
  ]))
    await unchanged(
      () =>
        complete(w, fj, fakeLease, fake, {
          result: QUESTION,
          demo: true,
          spend: [bad],
        }),
      label,
    );
  const aj = await w.addJob();
  const ca = await w.claim(api);
  assert.equal(ca.id, aj);
  const lease = /** @type {any} */ (ca.lease);
  for (const [label, bad] of /** @type {Array<[string, any]>} */ ([
    ["usd -1", entry("s:1", -1)],
    ["usd with 7 decimals", entry("s:1", 0.0000001)],
    ["usd as a text", entry("s:1", 0.1, "api", { usd: "0.1" })],
    ["a model of mode fake", entry("s:1", 0.1, "api", { model: "scripted" })],
    ["an unknown key", entry("s:1", 0.1, "api", { note: "x" })],
    ["no tokens", { ...entry("s:1", 0.1), tokens: undefined }],
    [
      "a token key outside the four",
      entry("s:1", 0.1, "api", { tokens: { thinking: 1 } }),
    ],
    [
      "a token count of a fraction",
      entry("s:1", 0.1, "api", { tokens: { input: 1.5 } }),
    ],
    ["a ref of another form", entry("s 1", 0.1)],
    ["accounted unknown", entry("s:1", 0.1, "api", { accounted: "guessed" })],
    ["usd 1e21", entry("s:1", 1e21)],
    ["usd 1e300", entry("s:1", 1e300)],
    ["usd 9007199254.740991", entry("s:1", Number("9007199254.740991"))],
    ["usd 1000000", entry("s:1", 1000000)],
    ["usd 999999.9999995", entry("s:1", 999999.9999995)],
  ]))
    for (const route of ["complete", "fail", "spend"])
      await unchanged(
        () =>
          route === "complete"
            ? complete(w, aj, lease, api, { spend: [bad] })
            : route === "fail"
              ? failJob(w, aj, lease, api, { spend: [bad] })
              : spend(w, aj, lease.epoch, [bad], api),
        `${route} ${label}`,
      );
  // 1e400 parses to Infinity: the body is written as text.
  await unchanged(
    () =>
      w.wcall(`/api/worker/jobs/${aj}/spend`, {
        token: api.token,
        body: `{"epoch":${lease.epoch},"spend":[{"ref":"s:1","mode":"api","model":"claude-sonnet-5-5","usd":1e400,"accounted":"reported","tokens":{}}]}`,
      }),
    "usd 1e400",
  );
  // The total cap (decisions/0142 Addition 7): complete with 1.0 on the cap 1.5, then posts after done.
  let r = await complete(w, aj, lease, api, { spend: [entry("c:1", 1.0)] });
  assert.equal(r.text, '{"ok":true}');
  await unchanged(
    () => spend(w, aj, lease.epoch, [entry("d:1", 0.6)], api),
    "0.6 after done",
  );
  await unchanged(
    () =>
      spend(w, aj, lease.epoch, [entry("d:0", 0), entry("d:2", 0.500001)], api),
    "0 and 0.500001 after done",
  );
  assert.equal((await w.ledger(aj)).n, 1, "the 0 entry is not booked either");
  for (let i = 0; i < 30; i += 1)
    await unchanged(
      () => spend(w, aj, lease.epoch, [entry(`big:${i}`, 1.5)], api),
      `1.5 #${i}`,
    );
  await unchanged(
    () =>
      spend(
        w,
        aj,
        lease.epoch,
        Array.from({ length: 20 }, (_, i) => entry(`many:${i}`, 1.5)),
        api,
      ),
    "20 × 1.5 after done",
  );
  r = await spend(w, aj, lease.epoch, [entry("d:3", 0.5)], api);
  assert.equal(r.text, '{"booked":1}', "exactly the cap after done");
  assert.equal((await w.job(aj)).status, "done");
  r = await spend(w, aj, lease.epoch, [entry("d:3", 0.5)], api);
  assert.equal(r.text, '{"booked":0}', "a replay of a booked ref");
  assert.equal((await w.ledger(aj)).total, "1.500000");
  // The honest crossing (05b): complete of 0.8 + 0.8 on the cap 1.5 from the live lease.
  const hj = await w.addJob();
  const ch = await w.claim(api);
  assert.equal(ch.id, hj);
  r = await complete(w, hj, /** @type {any} */ (ch.lease), api, {
    spend: [entry("h:1", 0.8), entry("h:2", 0.8)],
  });
  assert.equal(r.status, 200);
  assert.equal(r.text, '{"ok":true,"budget":true}');
  let row = await w.job(hj);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "budget");
  assert.equal(row.result, null);
  assert.equal(row.lease_token_hash, null);
  assert.equal(row.lease_expires_at, null);
  assert.equal(ms(row.finished_at), w.h.now());
  assert.equal((await w.ledger(hj)).total, "1.600000");
  assert.equal((await w.ledger(hj)).n, 2);
  // Fail of 1.6: 200 with budget, not queued again.
  const fj2 = await w.addJob();
  const c6 = await w.claim(api);
  r = await failJob(w, fj2, /** @type {any} */ (c6.lease), api, {
    spend: [entry("f:1", 1.6)],
  });
  assert.equal(r.text, '{"requeued":false,"run_after":null,"budget":true}');
  assert.equal((await w.job(fj2)).error_category, "budget");
  // /spend of 1.0 + 0.7 on a live lease: booked, the job failed with budget, and the lease is gone.
  const sj = await w.addJob();
  const cs = await w.claim(api);
  r = await spend(
    w,
    sj,
    cs.r.json.epoch,
    [entry("p:1", 1.0), entry("p:2", 0.7)],
    api,
  );
  assert.equal(r.text, '{"booked":2,"budget":true}');
  row = await w.job(sj);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "budget");
  assert.equal(
    (await complete(w, sj, /** @type {any} */ (cs.lease), api)).text,
    LOST,
  );
  assert.equal(
    (await beat(w, sj, /** @type {any} */ (cs.lease), api)).text,
    LOST,
  );
  // The largest storable entry from a live lease: booked as the one crossing post.
  const bj = await w.addJob();
  const cb = await w.claim(api);
  r = await spend(w, bj, cb.r.json.epoch, [entry("max:1", 999999.999999)], api);
  assert.equal(r.text, '{"booked":1,"budget":true}');
  assert.equal((await w.ledger(bj)).total, "999999.999999");
  assert.equal((await w.job(bj)).error_category, "budget");
  // A ref repeated in one body counts once against the cap (step 06b, F3): 1.0 booked of the cap 1.5, then
  // [r 0.3, r 0.3] from the live lease books one row, 1.3 in all, and the job goes on.
  const rj = await w.addJob();
  const cr = await w.claim(api);
  assert.equal(cr.id, rj);
  r = await spend(w, rj, cr.r.json.epoch, [entry("rr:0", 1.0)], api);
  assert.equal(r.text, '{"booked":1}');
  r = await spend(
    w,
    rj,
    cr.r.json.epoch,
    [entry("rr:1", 0.3), entry("rr:1", 0.3)],
    api,
  );
  assert.equal(r.text, '{"booked":1}', "the repeated ref counted once");
  assert.deepEqual(
    { n: (await w.ledger(rj)).n, total: (await w.ledger(rj)).total },
    { n: 2, total: "1.300000" },
  );
  row = await w.job(rj);
  assert.equal(row.status, "leased");
  assert.equal(row.error_category, null);
  // The cap is compared in whole micro-dollars (step 06b, F4): 0.02 + 1.37 + 0.11 is 1.5000000000000002 in
  // floating dollars and exactly 1 500 000 micro-dollars, so on the cap 1.5 the complete ends the job done.
  const mj = await w.addJob();
  const cm = await w.claim(api);
  assert.equal(cm.id, mj);
  r = await complete(w, mj, /** @type {any} */ (cm.lease), api, {
    spend: [entry("mu:1", 0.02), entry("mu:2", 1.37), entry("mu:3", 0.11)],
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.text, '{"ok":true}');
  row = await w.job(mj);
  assert.equal(row.status, "done");
  assert.equal(row.error_category, null);
  assert.deepEqual(
    { n: (await w.ledger(mj)).n, total: (await w.ledger(mj)).total },
    { n: 3, total: "1.500000" },
  );
});

test("JOB-20 a demo flag that differs from the worker's mode answers 422 invalid_output and changes nothing", async (t) => {
  const w = await jobsWorld(t);
  for (const [mode, demo] of /** @type {const} */ ([
    ["api", true],
    ["fake", false],
  ])) {
    const wk = await w.addWorker(mode);
    const j = await w.addJob();
    const c = await w.claim(wk);
    assert.equal(c.id, j);
    const before = await w.state();
    const r = await complete(w, j, /** @type {any} */ (c.lease), wk, {
      demo,
      spend: [],
    });
    assert.equal(r.status, 422, `${mode} ${demo}`);
    assert.equal(r.text, '{"error":"invalid_output"}');
    assert.deepEqual(await w.state(), before);
    // The flag of the mode passes, and the stored demo is the mode's.
    const ok = await complete(w, j, /** @type {any} */ (c.lease), wk, {
      demo: !demo,
      spend: [],
    });
    assert.equal(ok.status, 200, ok.text);
    assert.equal((await w.job(j)).demo, mode === "fake");
  }
});

test("JOB-21 the poll hint is 3 000 while a job of the worker's filter is queued or leased, 30 000 otherwise, 60 000 after 10 minutes without such a job, in the 200 body and the 204 header; a job at its cap keeps no worker busy", async (t) => {
  const w = await jobsWorld(t);
  const fake = await w.addWorker("fake");
  const hint = (/** @type {any} */ c) =>
    c.r.status === 200
      ? c.r.json.next_poll_ms
      : Number(c.r.headers.get("sai-next-poll-ms"));
  // Nothing queued: 30 000; a customer's job (outside a fake worker's filter) keeps it idle.
  await w.addJob({ org: w.customer });
  let c = await w.claim(fake);
  assert.equal(c.r.status, 204);
  assert.equal(hint(c), 30000);
  // A job of the filter: 3 000 in the 200 body (it is now leased), and in the 204 header while it stays leased.
  const j = await w.addJob();
  c = await w.claim(fake);
  assert.equal(c.id, j);
  assert.equal(hint(c), 3000);
  const lease = /** @type {any} */ (c.lease);
  c = await w.claim(fake);
  assert.equal(c.r.status, 204);
  assert.equal(hint(c), 3000);
  // Done: idle again from its finished_at.
  assert.equal(
    (await complete(w, j, lease, fake, { demo: true, spend: [] })).status,
    200,
  );
  w.h.tick(599999);
  assert.equal(hint(await w.claim(fake)), 30000);
  w.h.tick(1);
  assert.equal(hint(await w.claim(fake)), 60000);
  // Only a job at its cap is queued: it is never claimed, so the hint stays idle.
  const v = await jobsWorld(t);
  const api = await v.addWorker("api");
  const capped = await v.addJob({ cap: 1.5 });
  await v.seedSpend(capped, "msg:x", 1.5);
  c = await v.claim(api);
  assert.equal(c.r.status, 204);
  assert.equal(hint(c), 30000);
  // A worker made 10 minutes ago that has seen no job of its filter: 60 000.
  const old = await v.addWorker("api", { createdAt: v.h.now() - 600000 });
  assert.equal(hint(await v.claim(old)), 60000);
});

test("JOB-22 a worker that holds a lease on a job of organisation A gets 409 with no job field for every write on a job of organisation B", async (t) => {
  const w = await jobsWorld(t);
  const ours = await w.addWorker("api");
  const theirs = await w.addWorker("api");
  const a = await w.addJob({ priority: 0 });
  const ca = await w.claim(ours);
  assert.equal(ca.id, a);
  const b = await w.addJob({ org: w.customer });
  const cb = await w.claim(theirs);
  assert.equal(cb.id, b);
  const lease = /** @type {any} */ (ca.lease);
  for (const [
    route,
    send,
  ] of /** @type {Array<[string, () => Promise<any>]>} */ ([
    ["heartbeat", () => beat(w, b, lease, ours)],
    ["complete", () => complete(w, b, lease, ours)],
    ["fail", () => failJob(w, b, lease, ours)],
    ["spend", () => spend(w, b, lease.epoch, [entry("x:1", 0.1)], ours)],
    [
      "spend of B's epoch",
      () => spend(w, b, cb.r.json.epoch, [entry("x:2", 0.1)], ours),
    ],
  ])) {
    const before = await w.state();
    const r = await send();
    assert.equal(r.status, 409, route);
    assert.equal(r.text, LOST, route);
    assert.ok(!r.text.includes(b), route);
    assert.deepEqual(await w.state(), before, route);
  }
});

test("JOB-23 the claim answer of a job of A holds A's payload only, and no name of an organisation", async (t) => {
  const w = await jobsWorld(t);
  const named = await w.addCustomer({ name: "Planted Org Name 7Q" });
  const api = await w.addWorker("api");
  const theirs = payload({ idea: "Planted idea of B 3Zk" });
  await w.addJob({ org: w.customer, payload: theirs, priority: 500 });
  const ours = payload({ idea: "The idea of A" });
  const j = await w.addJob({ org: named, payload: ours, priority: 0 });
  const c = await w.claim(api);
  assert.equal(c.id, j);
  assert.deepEqual(c.r.json.job.payload, ours);
  assert.ok(!c.r.text.includes("Planted idea of B 3Zk"));
  assert.ok(!c.r.text.includes("Planted Org Name 7Q"));
  assert.ok(!c.r.text.includes(named.orgId));
});

test("JOB-24 under the tenant settings of A a select of jobs and spend_ledger returns no row of B", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const a = await w.addJob({ org: w.customer, priority: 0 });
  const other = await w.addCustomer();
  const b = await w.addJob({ org: other, priority: 1 });
  for (const id of [a, b]) {
    const c = await w.claim(api);
    assert.equal(c.id, id);
    await spend(w, id, 1, [entry(`own:${id.slice(0, 4)}`, 0.1)], api);
  }
  const db = createDb(w.h.raw);
  const seen = await withTenant(db, w.customer.orgId, async (q) => ({
    jobs: (await q.query("select org_id from jobs")).rows,
    spend: (await q.query("select org_id from spend_ledger")).rows,
  }));
  assert.ok(seen.jobs.length >= 1 && seen.spend.length >= 1);
  for (const r of [...seen.jobs, ...seen.spend])
    assert.equal(r.org_id, w.customer.orgId);
  // The platform path of the test sees both (the control).
  const all = await w.h.sql("select distinct org_id from spend_ledger");
  assert.equal(all.length, 2);
});

test("JOB-25 every user route of the table, called as every actor, answers no text of a job's payload", async (t) => {
  const w = await jobsWorld(t);
  const h = w.h;
  const admin = await h.signIn(w.admin);
  /** @type {Array<import("../fixtures/auth.js").Actor | null>} */
  const actors = [null, admin];
  for (const role of ["viewer", "member", "org_admin", "org_owner"])
    actors.push(
      await h.signIn(
        await h.addUser({
          role,
          orgId: w.customer.orgId,
          email: `${role.replace("_", "-")}@example.test`,
        }),
      ),
    );
  const planted = "Planted payload text 9Wq";
  await w.addJob({ org: w.customer, payload: payload({ idea: planted }) });
  await w.addJob({ payload: payload({ idea: planted }) });
  /** @type {any[]} */
  let table = [];
  await authHarness(t, {
    routeTable: (/** @type {any} */ deps) => (table = [...routeTable(deps)]),
  });
  // Every route but the five worker routes; logout last, so that the actors stay signed in for the others.
  const users = table
    .filter((r) => r.meta.worker !== true)
    .sort(
      (x, y) =>
        Number(x.path === "/api/auth/logout") -
        Number(y.path === "/api/auth/logout"),
    );
  assert.ok(users.length >= 30, `${users.length} user routes`);
  let calls = 0;
  for (const r of users)
    for (const ids of [w.customer.projectId, w.owner.projectId])
      for (const actor of actors) {
        const p = r.path.replace(/:id\b/g, ids);
        const res = await h.call(r.method, p, {
          as: actor,
          origin: r.method === "GET" ? null : undefined,
          body: r.method === "GET" ? undefined : {},
        });
        calls += 1;
        assert.ok(
          !res.text.includes(planted),
          `${r.method} ${p} as ${actor?.role ?? "anonymous"}`,
        );
      }
  assert.ok(calls >= users.length * 12, `${calls} calls`);
});

test("JOB-26 with the database refusing, silent or too slow, claim and complete answer 503 db_unavailable within 5 s; after the recovery the job is as it was and a repeated complete succeeds once", async (t) => {
  const f = await failingDb(t);
  const w = await jobsWorld(t, { wrap: f.wrap });
  const api = await w.addWorker("api");
  const j = await w.addJob();
  const c = await w.claim(api);
  assert.equal(c.id, j);
  const before = await w.job(j);
  for (const mode of /** @type {const} */ (["refused", "silent", "slow"])) {
    f.set(mode);
    for (const send of [
      () => w.claim(api).then((x) => x.r),
      () => complete(w, j, /** @type {any} */ (c.lease), api),
    ]) {
      const started = performance.now();
      const r = await send();
      const took = performance.now() - started;
      assert.equal(r.status, 503, `${mode}: ${r.text}`);
      assert.equal(r.text, '{"error":"db_unavailable"}');
      assert.ok(took < 5000, `${mode}: ${Math.round(took)} ms`);
    }
    f.set("ok");
  }
  const after = await w.job(j);
  for (const k of [
    "status",
    "lease_epoch",
    "attempts",
    "result",
    "lease_token_hash",
  ])
    assert.deepEqual(after[k], before[k], k);
  const first = await complete(w, j, /** @type {any} */ (c.lease), api);
  assert.equal(first.text, '{"ok":true}');
  const second = await complete(w, j, /** @type {any} */ (c.lease), api);
  assert.equal(second.text, '{"ok":true}');
  assert.deepEqual((await w.job(j)).result, QUESTION);
  assert.equal(
    (
      await w.h.sql(
        "select count(*)::int as n from jobs where result is not null",
      )
    ).at(0).n,
    1,
  );
});

test("JOB-27 readConfig refuses ALLOW_FAKE with NODE_ENV=production, sets allowFake only for ALLOW_FAKE=1 with NODE_ENV=test", () => {
  const db = {
    DATABASE_URL: "postgres://u:p@db.example.test:5432/sai",
    SECRET_PEPPER: "A".repeat(43),
  };
  for (const v of ["1", "0", "true"])
    assert.throws(
      () => readConfig({ ...db, NODE_ENV: "production", ALLOW_FAKE: v }),
      (/** @type {any} */ e) =>
        e.code === "E_CONFIG_TEST_ONLY" && /ALLOW_FAKE/.test(e.message),
    );
  assert.equal(readConfig({ ...db, NODE_ENV: "production" }).allowFake, false);
  assert.equal(
    readConfig({ NODE_ENV: "test", ALLOW_FAKE: "1" }).allowFake,
    true,
  );
  for (const env of [
    { ALLOW_FAKE: "1" },
    { NODE_ENV: "test" },
    { NODE_ENV: "test", ALLOW_FAKE: "true" },
    { NODE_ENV: "development", ALLOW_FAKE: "1" },
    {},
  ])
    assert.equal(readConfig(env).allowFake, false, JSON.stringify(env));
});

test("JOB-28 the claim filter at the cap: a queued job whose booked total is exactly its cap or over it is never claimed, one 0.000001 below its cap is, whatever their priority; a cap of 0 with nothing booked is claimed", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const at = await w.addJob({ cap: 1.5, priority: 0 });
  const over = await w.addJob({ cap: 1.5, priority: 1 });
  const below = await w.addJob({ cap: 1.5, priority: 900 });
  await w.seedSpend(at, "msg:a", 1.5);
  await w.seedSpend(over, "msg:a", 1.0);
  await w.seedSpend(over, "msg:b", 0.6);
  await w.seedSpend(below, "msg:a", 1.499999);
  const c = await w.claim(api);
  assert.equal(c.id, below, c.r.text);
  assert.equal((await w.claim(api)).r.status, 204);
  for (const id of [at, over]) {
    const row = await w.job(id);
    assert.equal(row.status, "queued");
    assert.equal(row.attempts, 0);
  }
  const zero = await w.addJob({ cap: 0 });
  assert.equal((await w.claim(api)).id, zero);
});

test("JOB-29 the honest crossing of a second attempt: attempt 1 fails with 1.4 and is queued, attempt 2 completes with 0.2 and ends with budget; the job is never claimed again; replays and zero entries book nothing new, more spend is refused", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("api");
  const b = await w.addWorker("api");
  const j = await w.addJob({ cap: 1.5 });
  const c1 = await w.claim(a);
  let r = await failJob(w, j, /** @type {any} */ (c1.lease), a, {
    category: "network",
    spend: [entry("msg:a1", 1.4)],
  });
  assert.deepEqual(r.json, {
    requeued: true,
    run_after: ISO(w.h.now() + 30000),
  });
  w.h.tick(3600 * 1000);
  const c2 = await w.claim(b);
  assert.equal(c2.id, j);
  const lease = /** @type {any} */ (c2.lease);
  r = await complete(w, j, lease, b, { spend: [entry("msg:a2", 0.2)] });
  assert.equal(r.text, '{"ok":true,"budget":true}');
  const row = await w.job(j);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "budget");
  assert.deepEqual(await w.ledger(j), {
    n: 2,
    total: "1.600000",
    rows: [
      {
        ref: "msg:a1",
        epoch: 1,
        mode: "api",
        model: "claude-sonnet-5-5",
        usd: "1.400000",
      },
      {
        ref: "msg:a2",
        epoch: 2,
        mode: "api",
        model: "claude-sonnet-5-5",
        usd: "0.200000",
      },
    ],
  });
  w.h.tick(3600 * 1000);
  assert.equal((await w.claim(a)).r.status, 204);
  assert.equal(
    (await complete(w, j, lease, b, { spend: [entry("msg:a2", 0.2)] })).text,
    LOST,
  );
  r = await spend(w, j, 2, [entry("msg:a2", 0.2)], b);
  assert.equal(r.text, '{"booked":0}');
  r = await spend(w, j, 2, [entry("msg:z0", 0)], b);
  assert.equal(r.text, '{"booked":1}');
  assert.equal((await w.ledger(j)).total, "1.600000");
  const before = await w.state();
  r = await spend(w, j, 2, [entry("msg:z1", 0.01)], b);
  assert.equal(r.text, '{"error":"invalid_spend"}');
  assert.deepEqual(await w.state(), before);
});

test("JOB-30 a crossing post that is not from the current live lease is refused whole: an expired unswept lease and the last epoch after the sweep's requeue answer 422, an older epoch and another worker 409; nothing is booked", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("api");
  const b = await w.addWorker("api");
  const same = async (
    /** @type {() => Promise<any>} */ send,
    /** @type {string} */ want,
    /** @type {string} */ label,
  ) => {
    const before = await w.state();
    const r = await send();
    assert.equal(r.text, want, label);
    assert.deepEqual(await w.state(), before, label);
  };
  const SPEND = '{"error":"invalid_spend"}';
  // An expired lease that no claim or heartbeat has swept.
  const j = await w.addJob({ cap: 1.5 });
  const c = await w.claim(a);
  w.h.tick(LEASE_MS + 1);
  await same(
    () => spend(w, j, c.r.json.epoch, [entry("x:1", 1.6)], a),
    SPEND,
    "expired, unswept",
  );
  // The last epoch after the sweep's requeue.
  assert.equal((await w.claim(b)).r.status, 204);
  assert.equal((await w.job(j)).status, "queued");
  await same(
    () => spend(w, j, c.r.json.epoch, [entry("x:2", 1.6)], a),
    SPEND,
    "after the requeue",
  );
  // Below the cap the same post is booked (the control).
  assert.equal(
    (await spend(w, j, c.r.json.epoch, [entry("x:3", 0.1)], a)).text,
    '{"booked":1}',
  );
  // An older epoch after a re-claim, and another worker naming the live epoch: 409.
  w.h.tick(3600 * 1000);
  const c2 = await w.claim(b);
  assert.equal(c2.id, j);
  await same(
    () => spend(w, j, c.r.json.epoch, [entry("x:4", 1.6)], a),
    LOST,
    "an older epoch",
  );
  await same(
    () => spend(w, j, c2.r.json.epoch, [entry("x:5", 1.6)], a),
    LOST,
    "another worker",
  );
  assert.equal((await w.ledger(j)).n, 1);
});

test("JOB-31 a late spend post of the last epoch that takes a requeued job exactly to its cap ends it failed with budget in the same request; below the cap it stays queued; the ledger keeps each booking once and the next claim answers 204 (ISS-0154)", async (t) => {
  const w = await jobsWorld(t);
  const a = await w.addWorker("api");
  const b = await w.addWorker("api");
  const j = await w.addJob({ cap: 1.5 });
  await w.seedSpend(j, "msg:earlier", 1.0);
  const c = await w.claim(a);
  assert.equal(c.id, j);
  const epoch = c.r.json.epoch;
  w.h.tick(LEASE_MS + 1);
  assert.equal((await w.claim(b)).r.status, 204);
  assert.equal((await w.job(j)).status, "queued");
  // Below the cap (1.4 of 1.5) the job stays queued, its category unchanged.
  let r = await spend(w, j, epoch, [entry("msg:late1", 0.4)], a);
  assert.equal(r.text, '{"booked":1}');
  let row = await w.job(j);
  assert.equal(row.status, "queued");
  assert.equal(row.error_category, null);
  assert.equal(row.finished_at, null);
  // Exactly at the cap: booked, and the job ends failed with budget; the answer keeps its form.
  w.h.tick(1000);
  r = await spend(w, j, epoch, [entry("msg:late2", 0.1)], a);
  assert.equal(r.text, '{"booked":1}');
  row = await w.job(j);
  assert.equal(row.status, "failed");
  assert.equal(row.error_category, "budget");
  assert.equal(ms(row.finished_at), w.h.now());
  assert.equal(row.attempts, 1);
  const led = await w.ledger(j);
  assert.equal(led.n, 3);
  assert.equal(led.total, "1.500000");
  assert.deepEqual(
    led.rows.map((x) => [x.ref, x.epoch, x.usd]),
    [
      ["msg:earlier", 1, "1.000000"],
      ["msg:late1", 1, "0.400000"],
      ["msg:late2", 1, "0.100000"],
    ],
  );
  // A replay of the last entry books nothing new and leaves the job as it is; no claim takes the job again.
  r = await spend(w, j, epoch, [entry("msg:late2", 0.1)], a);
  assert.equal(r.text, '{"booked":0}');
  assert.deepEqual(await w.job(j), row);
  assert.deepEqual(await w.ledger(j), led);
  w.h.tick(3600 * 1000);
  assert.equal((await w.claim(b)).r.status, 204);
  assert.equal((await w.job(j)).status, "failed");
});

// REQ-124 criterion 1 (the code design M3BUILD, 4.1 and 7, row 1): the registry's own kind build, no planted one.
test("JOB-32 with the real registry an api worker on a host claims the owner organisation's build row with a lease of 180 s and never a customer organisation's", async (t) => {
  const w = await jobsWorld(t);
  const api = await w.addWorker("api");
  const build = { version: "m2.4", kinds: ["build"] };
  const theirs = await w.addJob({
    org: w.customer,
    kind: "build",
    priority: 0,
    maxAttempts: 1,
    cap: 5,
  });
  assert.equal((await w.claim(api, build)).r.status, 204);
  const ours = await w.addJob({
    kind: "build",
    priority: 500,
    maxAttempts: 1,
    cap: 5,
  });
  const got = await w.claim(api, build);
  assert.equal(got.id, ours, got.r.text);
  assert.equal(got.r.json.job.kind, "build");
  assert.equal(got.r.json.job.org_kind, "owner");
  assert.equal(got.r.json.lease_expires_at, ISO(w.h.now() + 180000));
  assert.equal(ms((await w.job(ours)).lease_expires_at), w.h.now() + 180000);
  assert.equal((await w.claim(api, build)).r.status, 204);
  assert.equal((await w.job(theirs)).status, "queued");
  assert.equal((await w.job(theirs)).attempts, 0);
});
