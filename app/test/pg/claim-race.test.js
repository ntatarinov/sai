import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../server/app.js";
import { createDb } from "../../server/db/index.js";
import { createPgAdapter } from "../../server/db/pg.js";
import { ORIGIN, PREVIEW, fastHasher } from "../fixtures/auth.js";
import { migrationList } from "../fixtures/db.js";
import { APP, childEnv } from "../fixtures/helpers.js";
import {
  admin,
  client,
  freshDatabase,
  newPassword,
  url,
} from "../fixtures/pg-env.js";

// REQ-118 criterion 6 on the real Postgres of the job pg (the code design M2WORK, S2, S7, S8, C11; 7.1 c6 CR-1…CR-3;
// the claim at the cap of «Changes after the re-checks (step 05b)»): parallel requests of the real app over a pool of
// connections of sai_app_login. PGlite serialises every transaction, so only this job shows that the claim's
// `for update skip locked`, the spend key and the row lock of a job do their work. The clock is fixed; the workers
// and jobs are planted by the superuser; the token's HMAC is computed here from the pepper.

const T = Date.UTC(2026, 10, 30, 9, 0, 0);
const CLAIM = { version: "m2.4", kinds: ["interview_turn"] };
const PAYLOAD = JSON.stringify({
  language: "ru",
  idea: "A race of claims",
  quick_facts: { what: "site", whom: "customers", lang: "ru" },
  transcript: [],
  question_count: 0,
});

/**
 * A migrated database, the app on it over a pool of `max`, a superuser client, and the planting helpers.
 * @param {import("node:test").TestContext} t
 * @param {number} max
 */
async function raceWorld(t, max) {
  const name = await freshDatabase(t);
  const pw = newPassword();
  const m = spawnSync(process.execPath, ["server/db/migrate.js"], {
    cwd: APP,
    env: childEnv({
      DATABASE_URL: url("postgres", admin().password, name),
      APP_DB_PASSWORD: pw,
    }),
    encoding: "utf8",
  });
  assert.equal(m.status, 0, m.stderr);
  const su = await client(name);
  const adapter = createPgAdapter(url("sai_app_login", pw, name), {
    connectTimeoutMs: 4000,
    max,
  });
  t.after(async () => {
    await adapter.close();
    await su.end();
  });
  const pepper = crypto.randomBytes(32);
  let now = T;
  const app = createApp({
    config: { siteGate: false, version: "dev" },
    origins: { app: ORIGIN, preview: PREVIEW },
    db: createDb(adapter),
    site: null,
    migrations: migrationList(),
    log: () => {},
    auth: {
      pepper,
      setupTokenHash: null,
      clock: () => now,
      random: () => 1,
      passwords: fastHasher(),
    },
  });
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
  const [u] = (
    await su.query(
      "insert into users (email, email_norm, display_name, password_hash, is_owner_identity) values ('race@example.test', 'race@example.test', 'Race', $1, true) returning id",
      [`scrypt$17$8$1$${"A".repeat(22)}$${"A".repeat(86)}`],
    )
  ).rows;
  const [o] = (
    await su.query(
      "insert into orgs (name, kind, ai_allowed, created_by) values ('Race owner', 'owner', true, $1) returning id",
      [u.id],
    )
  ).rows;
  await su.query(
    "insert into org_members (org_id, user_id, role) values ($1, $2, 'org_owner')",
    [o.id, u.id],
  );
  const [p] = (
    await su.query(
      "insert into projects (org_id, title, language, stage, created_by, created_at, updated_at) values ($1, 'Race', 'ru', 'interview', $2, $3::timestamptz, $3::timestamptz) returning id",
      [o.id, u.id, iso(T)],
    )
  ).rows;
  let workers = 0;
  const addWorker = async () => {
    workers += 1;
    const token = `swk_${crypto.randomBytes(32).toString("base64url")}`;
    const [w] = (
      await su.query(
        "insert into workers (name, mode, isolation, token_hash, created_by, created_at) values ($1, 'api', 'host', $2, $3, $4::timestamptz) returning id",
        [
          `Racer ${workers}`,
          crypto
            .createHmac("sha256", pepper)
            .update(`worker\u0000${token}`, "utf8")
            .digest("hex"),
          u.id,
          iso(T),
        ],
      )
    ).rows;
    return { id: /** @type {string} */ (w.id), token };
  };
  let jobs = 0;
  const addJob = async (cap = 1.5) => {
    jobs += 1;
    const [j] = (
      await su.query(
        "insert into jobs (org_id, project_id, kind, payload, run_after, max_attempts, cap_usd, idempotency_key, created_at) values ($1, $2, 'interview_turn', $3::jsonb, $4::timestamptz, 3, $5, $6, $4::timestamptz) returning id",
        [o.id, p.id, PAYLOAD, iso(T), cap, `race:${jobs}`],
      )
    ).rows;
    return /** @type {string} */ (j.id);
  };
  /** @param {string} path @param {string} token @param {unknown} body */
  const call = async (path, token, body) => {
    const res = await app.request(
      `${ORIGIN}${path}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      { clientIp: "203.0.113.90" },
    );
    const text = await res.text();
    return { status: res.status, text, json: text ? JSON.parse(text) : null };
  };
  const spendEntry = (
    /** @type {string} */ ref,
    /** @type {number} */ usd,
  ) => ({
    ref,
    mode: "api",
    model: "claude-sonnet-5-5",
    usd,
    accounted: "reported",
    tokens: { input: 1, output: 1 },
  });
  const ledger = async (/** @type {string} */ id) =>
    (
      await su.query(
        "select count(*)::int as n, coalesce(sum(usd), 0)::numeric(12, 6)::text as total from spend_ledger where job_id = $1",
        [id],
      )
    ).rows[0];
  const job = async (/** @type {string} */ id) =>
    (
      await su.query(
        "select status, error_category, lease_epoch, lease_worker_id, attempts from jobs where id = $1",
        [id],
      )
    ).rows[0];
  return {
    su,
    org: o.id,
    project: p.id,
    addWorker,
    addJob,
    call,
    spendEntry,
    ledger,
    job,
    tick: (/** @type {number} */ ms) => {
      now += ms;
    },
  };
}

test("CR-1 20 parallel claimers over a pool of 4 on 20 queued jobs take 20 distinct jobs, each leased once with epoch 1", async (t) => {
  const w = await raceWorld(t, 4);
  const jobs = [];
  for (let i = 0; i < 20; i += 1) jobs.push(await w.addJob());
  const racers = [];
  for (let i = 0; i < 20; i += 1) racers.push(await w.addWorker());
  const answers = await Promise.all(
    racers.map((r) => w.call("/api/worker/claim", r.token, CLAIM)),
  );
  for (const a of answers) assert.equal(a.status, 200, a.text);
  const got = answers.map((a) => a.json.job.id);
  assert.equal(new Set(got).size, 20, "20 distinct jobs");
  assert.deepEqual([...got].sort(), [...jobs].sort());
  const rows = (
    await w.su.query(
      "select status, lease_epoch, attempts, lease_worker_id from jobs order by id",
    )
  ).rows;
  for (const r of rows) {
    assert.equal(r.status, "leased");
    assert.equal(r.lease_epoch, 1);
    assert.equal(r.attempts, 1);
  }
  assert.equal(new Set(rows.map((r) => r.lease_worker_id)).size, 20);
});

test("CR-2 two claimers on one queued job: exactly one 200 and one 204, the job leased once", async (t) => {
  const w = await raceWorld(t, 4);
  for (let round = 0; round < 5; round += 1) {
    const id = await w.addJob();
    const a = await w.addWorker();
    const b = await w.addWorker();
    const answers = await Promise.all(
      [a, b].map((r) => w.call("/api/worker/claim", r.token, CLAIM)),
    );
    assert.deepEqual(
      answers.map((x) => x.status).sort(),
      [200, 204],
      `round ${round}`,
    );
    const row = await w.job(id);
    assert.equal(row.status, "leased");
    assert.equal(row.lease_epoch, 1);
    assert.equal(row.attempts, 1);
  }
});

test("CR-3 20 parallel spend posts of one job and ref book one row", async (t) => {
  const w = await raceWorld(t, 10);
  const id = await w.addJob();
  const r = await w.addWorker();
  const c = await w.call("/api/worker/claim", r.token, CLAIM);
  assert.equal(c.status, 200, c.text);
  const answers = await Promise.all(
    Array.from({ length: 20 }, () =>
      w.call(`/api/worker/jobs/${id}/spend`, r.token, {
        epoch: c.json.epoch,
        spend: [w.spendEntry("msg:same", 0.1)],
      }),
    ),
  );
  for (const a of answers) assert.equal(a.status, 200, a.text);
  assert.equal(
    answers.filter((a) => a.json.booked === 1).length,
    1,
    JSON.stringify(answers.map((a) => a.json)),
  );
  assert.deepEqual(await w.ledger(id), { n: 1, total: "0.100000" });
});

test("CR-4 three concurrent posts of 1.0 on the cap of 1.5 of one live lease: the total is 1.0 with the job done or 2.0 with it failed by budget, never more, with at most one budget answer", async (t) => {
  const w = await raceWorld(t, 10);
  for (let round = 0; round < 5; round += 1) {
    const id = await w.addJob(1.5);
    const r = await w.addWorker();
    const c = await w.call("/api/worker/claim", r.token, CLAIM);
    assert.equal(c.status, 200, c.text);
    const lease = { lease_token: c.json.lease_token, epoch: c.json.epoch };
    const answers = await Promise.all([
      w.call(`/api/worker/jobs/${id}/spend`, r.token, {
        epoch: lease.epoch,
        spend: [w.spendEntry("par:s1", 1.0)],
      }),
      w.call(`/api/worker/jobs/${id}/spend`, r.token, {
        epoch: lease.epoch,
        spend: [w.spendEntry("par:s2", 1.0)],
      }),
      w.call(`/api/worker/jobs/${id}/complete`, r.token, {
        ...lease,
        result: { kind: "done" },
        demo: false,
        spend: [w.spendEntry("par:c", 1.0)],
      }),
    ]);
    const lg = await w.ledger(id);
    const row = await w.job(id);
    const budget = answers.filter((a) => a.json?.budget === true).length;
    const label = `round ${round}: ${answers.map((a) => `${a.status} ${a.text}`).join(" | ")} → ${lg.total} ${row.status}/${row.error_category}`;
    for (const a of answers)
      assert.ok([200, 409, 422].includes(a.status), label);
    if (lg.total === "1.000000") {
      assert.equal(row.status, "done", label);
      assert.equal(budget, 0, label);
    } else {
      assert.equal(lg.total, "2.000000", label);
      assert.equal(row.status, "failed", label);
      assert.equal(row.error_category, "budget", label);
      assert.equal(budget, 1, label);
    }
  }
});

test("CR-5 two claimers and a spend post of the last epoch on one requeued job at 1.0 of its cap 1.5: either the post books 0.5 and no claim takes the job, or one claim takes it and the post is refused with nothing booked", async (t) => {
  const w = await raceWorld(t, 10);
  for (let round = 0; round < 5; round += 1) {
    const id = await w.addJob(1.5);
    const holder = await w.addWorker();
    const c = await w.call("/api/worker/claim", holder.token, CLAIM);
    assert.equal(c.status, 200, c.text);
    const booked = await w.call(`/api/worker/jobs/${id}/spend`, holder.token, {
      epoch: c.json.epoch,
      spend: [w.spendEntry(`first:${round}`, 1.0)],
    });
    assert.equal(booked.status, 200, booked.text);
    // The lease expires and a claim of another worker sweeps it: queued again, due after its backoff.
    w.tick(61000);
    const sweeper = await w.addWorker();
    assert.equal(
      (await w.call("/api/worker/claim", sweeper.token, CLAIM)).status,
      204,
    );
    assert.equal((await w.job(id)).status, "queued");
    w.tick(3600 * 1000);
    const a = await w.addWorker();
    const b = await w.addWorker();
    const answers = await Promise.all([
      w.call("/api/worker/claim", a.token, CLAIM),
      w.call("/api/worker/claim", b.token, CLAIM),
      w.call(`/api/worker/jobs/${id}/spend`, holder.token, {
        epoch: c.json.epoch,
        spend: [w.spendEntry(`last:${round}`, 0.5)],
      }),
    ]);
    const [ca, cb, post] = answers;
    const claimed = [ca, cb].filter((x) => x.status === 200);
    const lg = await w.ledger(id);
    const row = await w.job(id);
    const label = `round ${round}: ${answers.map((x) => `${x.status} ${x.text.slice(0, 40)}`).join(" | ")} → ${lg.total} ${row.status} e${row.lease_epoch}`;
    assert.ok(claimed.length <= 1, label);
    if (post.status === 200) {
      assert.equal(post.text, '{"booked":1}', label);
      assert.equal(lg.total, "1.500000", label);
      assert.equal(claimed.length, 0, label);
      assert.equal(row.status, "queued", label);
      assert.equal(row.lease_epoch, 1, label);
    } else {
      assert.equal(post.status, 409, label);
      assert.equal(lg.total, "1.000000", label);
      assert.equal(claimed.length, 1, label);
      assert.equal(row.status, "leased", label);
      assert.equal(row.lease_epoch, 2, label);
    }
    // Set the job aside so that the next round's claims see only their own.
    await w.su.query(
      "update jobs set status = 'cancelled', lease_token_hash = null, lease_expires_at = null where id = $1",
      [id],
    );
  }
});
