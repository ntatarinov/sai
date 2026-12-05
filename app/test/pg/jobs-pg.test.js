import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { createDb } from "../../server/db/index.js";
import { migrate } from "../../server/db/migrate.js";
import { connectPgSession, createPgAdapter } from "../../server/db/pg.js";
import { withPlatform } from "../../server/db/tx.js";
import { purgeOrgProjects } from "../../server/services/projects.js";
import { APP, childEnv, tempDir } from "../fixtures/helpers.js";
import {
  admin,
  client,
  freshDatabase,
  newPassword,
  url,
} from "../fixtures/pg-env.js";

// REQ-118 criterion 1 on the real Postgres 17 of the job pg (the code design M2WORK, 4.2, 7.1 c1 JPG-1…JPG-6):
// migration 0004 after `node server/db/migrate.js` on an empty database — the column lists of the three tables
// as literals of the design, the checks of the closed sets, the keys (a ref once per job whatever its epoch), row
// security forced on the two tenant tables, the four migration rows, the cascade of the purge and no DELETE for
// the app role. The literals are the design's (4.2.1-4.2.3), not read from the code.

const MIGRATIONS = path.join(APP, "db", "migrations");
const HASH = `scrypt$17$8$1$${"A".repeat(22)}$${"A".repeat(86)}`;
const hex = (/** @type {string} */ ch) => ch.repeat(64);

/**
 * A fresh database migrated by the runner with a password for sai_app_login, and a superuser client on it.
 * @param {import("node:test").TestContext} t
 */
async function migrated(t) {
  const db = await freshDatabase(t);
  const pw = newPassword();
  const m = spawnSync(process.execPath, ["server/db/migrate.js"], {
    cwd: APP,
    env: childEnv({
      DATABASE_URL: url("postgres", admin().password, db),
      APP_DB_PASSWORD: pw,
    }),
    encoding: "utf8",
  });
  assert.equal(m.status, 0, m.stderr);
  const su = await client(db);
  t.after(() => su.end());
  return { db, pw, su };
}

/** The SQLSTATE of a rejected statement, or "allowed". @param {Promise<unknown>} p */
const stateOf = (p) =>
  p.then(
    () => "allowed",
    (/** @type {any} */ e) => e.sqlstate ?? e.code ?? String(e),
  );

/**
 * Two customer organisations, each with a user and a project, written as the owner.
 * @param {import("pg").Client} su
 */
async function orgsOf(su) {
  const out = [];
  for (const n of [1, 2]) {
    const [o] = (
      await su.query(
        "insert into orgs (name, kind, ai_allowed) values ($1, 'customer', true) returning id",
        [`Org ${n}`],
      )
    ).rows;
    const [u] = (
      await su.query(
        "insert into users (email, email_norm, display_name, password_hash) values ($1, $1, 'User', $2) returning id",
        [`jpg${n}@example.test`, HASH],
      )
    ).rows;
    await su.query(
      "insert into org_members (org_id, user_id, role) values ($1, $2, 'org_owner')",
      [o.id, u.id],
    );
    const [p] = (
      await su.query(
        "insert into projects (org_id, title, language, stage, created_by, created_at, updated_at) values ($1, 'P', 'ru', 'interview', $2, now(), now()) returning id",
        [o.id, u.id],
      )
    ).rows;
    out.push({ org: o.id, user: u.id, project: p.id });
  }
  return out;
}

/**
 * A job of a project, written as the owner; its id.
 * @param {import("pg").Client} su
 * @param {{ org: string, project: string }} o
 * @param {string} key
 */
const jobOf = async (su, o, key) =>
  (
    await su.query(
      "insert into jobs (org_id, project_id, kind, payload, run_after, max_attempts, cap_usd, idempotency_key, created_at) values ($1, $2, 'interview_turn', '{}'::jsonb, now(), 3, 1.5, $3, now()) returning id",
      [o.org, o.project, key],
    )
  ).rows[0].id;

/** @param {import("pg").Client} su @param {{ org: string, project: string }} o @param {string} job @param {string} ref @param {number} epoch */
const spendRow = (su, o, job, ref, epoch) =>
  su.query(
    "insert into spend_ledger (org_id, project_id, job_id, epoch, ref, mode, model, usd, accounted, tokens, created_at) values ($1, $2, $3, $4, $5, 'fake', 'scripted', 0, 'reported', '{}'::jsonb, now())",
    [o.org, o.project, job, epoch, ref],
  );

test("JPG-1 after the migration of an empty Postgres the three tables have exactly the columns of the design, in order, with their types and nullability", async (t) => {
  const { su } = await migrated(t);
  const cols = async (/** @type {string} */ table) =>
    (
      await su.query(
        "select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
        [table],
      )
    ).rows.map((r) => `${r.column_name} ${r.data_type} ${r.is_nullable}`);
  const T = "timestamp with time zone";
  assert.deepEqual(await cols("workers"), [
    "id uuid NO",
    "name text NO",
    "mode text NO",
    "isolation text NO",
    "token_hash text NO",
    "created_by uuid NO",
    `created_at ${T} NO`,
    `last_seen_at ${T} YES`,
    "version text YES",
    "claude_version text YES",
    `revoked_at ${T} YES`,
  ]);
  assert.deepEqual(await cols("jobs"), [
    "id uuid NO",
    "org_id uuid NO",
    "project_id uuid NO",
    "kind text NO",
    "payload jsonb NO",
    "status text NO",
    "priority integer NO",
    `run_after ${T} NO`,
    "attempts integer NO",
    "max_attempts integer NO",
    "cap_usd numeric NO",
    "lease_worker_id uuid YES",
    "lease_epoch integer NO",
    "lease_token_hash text YES",
    `lease_expires_at ${T} YES`,
    "idempotency_key text NO",
    "result jsonb YES",
    "demo boolean NO",
    "error_category text YES",
    `created_at ${T} NO`,
    `claimed_at ${T} YES`,
    `finished_at ${T} YES`,
  ]);
  assert.deepEqual(await cols("spend_ledger"), [
    "id bigint NO",
    "org_id uuid NO",
    "project_id uuid NO",
    "job_id uuid NO",
    "epoch integer NO",
    "ref text NO",
    "mode text NO",
    "model text NO",
    "usd numeric NO",
    "accounted text NO",
    "tokens jsonb NO",
    `created_at ${T} NO`,
  ]);
  // The two money columns hold 6 decimals of 12 digits; no column of 0004 defaults to now().
  const money = (
    await su.query(
      "select table_name, numeric_precision, numeric_scale from information_schema.columns where table_schema = 'public' and column_name in ('cap_usd', 'usd') order by 1",
    )
  ).rows;
  assert.deepEqual(money, [
    { table_name: "jobs", numeric_precision: 12, numeric_scale: 6 },
    { table_name: "spend_ledger", numeric_precision: 12, numeric_scale: 6 },
  ]);
  const nowDefaults = (
    await su.query(
      "select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ('workers', 'jobs', 'spend_ledger') and column_default ilike '%now()%'",
    )
  ).rows;
  assert.deepEqual(nowDefaults, []);
});

test("JPG-2 the checks of the closed sets: a worker of mode owner-local, subscription or empty, of isolation container, a job status outside the set and a job pointing into another organisation's project are refused", async (t) => {
  const { su } = await migrated(t);
  const [a, b] = await orgsOf(su);
  const worker = (
    /** @type {string} */ mode,
    /** @type {string} */ isolation,
    /** @type {string} */ h,
  ) =>
    su.query(
      "insert into workers (name, mode, isolation, token_hash, created_by, created_at) values ('W', $1, $2, $3, $4, now())",
      [mode, isolation, h, a.user],
    );
  for (const [mode, isolation, h, want] of [
    ["owner-local", "host", hex("1"), "23514"],
    ["subscription", "host", hex("2"), "23514"],
    ["", "host", hex("3"), "23514"],
    ["fake", "container", hex("4"), "23514"],
    ["api", "host", "not-a-hash", "23514"],
    ["api", "host", hex("5"), "allowed"],
    ["fake", "host", hex("6"), "allowed"],
    ["fake", "host", hex("6"), "23505"],
  ])
    assert.equal(
      await stateOf(worker(mode, isolation, h)),
      want,
      `${mode} ${isolation} ${h}`,
    );
  const job = (
    /** @type {string} */ status,
    /** @type {string} */ org,
    /** @type {string} */ project,
    /** @type {string} */ key,
  ) =>
    su.query(
      "insert into jobs (org_id, project_id, kind, payload, status, run_after, max_attempts, cap_usd, idempotency_key, created_at) values ($1, $2, 'interview_turn', '{}'::jsonb, $3, now(), 3, 1.5, $4, now())",
      [org, project, status, key],
    );
  assert.equal(await stateOf(job("paused", a.org, a.project, "k1")), "23514");
  assert.equal(await stateOf(job("queued", a.org, b.project, "k2")), "23503");
  assert.equal(await stateOf(job("queued", a.org, a.project, "k3")), "allowed");
  // The same key in one organisation twice; and in another organisation.
  assert.equal(await stateOf(job("queued", a.org, a.project, "k3")), "23505");
  assert.equal(await stateOf(job("queued", b.org, b.project, "k3")), "allowed");
  // A leased job without its lease columns; a done job without a result.
  assert.equal(await stateOf(job("leased", a.org, a.project, "k4")), "23514");
  assert.equal(await stateOf(job("done", a.org, a.project, "k5")), "23514");
  // A kind outside the four names.
  assert.equal(
    await stateOf(
      su.query(
        "insert into jobs (org_id, project_id, kind, payload, run_after, max_attempts, cap_usd, idempotency_key, created_at) values ($1, $2, 'other', '{}'::jsonb, now(), 3, 1.5, 'k6', now())",
        [a.org, a.project],
      ),
    ),
    "23514",
  );
});

test("JPG-3 a second spend row of one job and ref is refused also with another epoch, and an epoch of 0 is refused", async (t) => {
  const { su } = await migrated(t);
  const [a] = await orgsOf(su);
  const j = await jobOf(su, a, "s1");
  assert.equal(await stateOf(spendRow(su, a, j, "msg:1", 1)), "allowed");
  assert.equal(await stateOf(spendRow(su, a, j, "msg:1", 1)), "23505");
  assert.equal(await stateOf(spendRow(su, a, j, "msg:1", 2)), "23505");
  assert.equal(await stateOf(spendRow(su, a, j, "msg:2", 0)), "23514");
  assert.equal(await stateOf(spendRow(su, a, j, "msg:2", 2)), "allowed");
  // The same ref on another job is its own row.
  const k = await jobOf(su, a, "s2");
  assert.equal(await stateOf(spendRow(su, a, k, "msg:1", 1)), "allowed");
  assert.equal(
    (await su.query("select count(*)::int as n from spend_ledger")).rows[0].n,
    3,
  );
});

test("JPG-4 jobs and spend_ledger have row security enabled and forced with a policy for sai_app; a database of the migrations before 0004 has neither table", async (t) => {
  const { su } = await migrated(t);
  const rows = (
    await su.query(
      "select c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as forced, (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and 'sai_app' = any (p.roles)) as policies from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('jobs', 'spend_ledger', 'workers') order by 1",
    )
  ).rows;
  assert.deepEqual(rows, [
    { t: "jobs", rls: true, forced: true, policies: 1 },
    { t: "spend_ledger", rls: true, forced: true, policies: 1 },
    { t: "workers", rls: false, forced: false, policies: 0 },
  ]);
  // The migrations before 0004, applied in-process to a fresh database: neither table exists.
  const prefix = tempDir(t);
  for (const f of fs.readdirSync(MIGRATIONS))
    if (f.endsWith(".sql") && f < "0004")
      fs.copyFileSync(path.join(MIGRATIONS, f), path.join(prefix, f));
  assert.deepEqual(fs.readdirSync(prefix).sort(), [
    "0001_init.sql",
    "0002_identity.sql",
    "0003_projects.sql",
  ]);
  const before = await freshDatabase(t);
  const s = await connectPgSession(url("postgres", admin().password, before), {
    connectTimeoutMs: 5000,
  });
  try {
    await migrate({ adapter: s, dir: prefix, password: null });
    const reg = (
      await s.query(
        "select to_regclass('public.jobs') is null as no_jobs, to_regclass('public.spend_ledger') is null as no_spend, to_regclass('public.workers') is null as no_workers, to_regclass('public.projects') is not null as projects",
      )
    ).rows[0];
    assert.deepEqual(reg, {
      no_jobs: true,
      no_spend: true,
      no_workers: true,
      projects: true,
    });
  } finally {
    await s.close();
  }
});

test("JPG-5 schema_migrations names the five migrations in order (0005 of the code design M3IV, guard row G13)", async (t) => {
  const { su } = await migrated(t);
  assert.deepEqual(
    (
      await su.query("select name from schema_migrations order by name")
    ).rows.map((r) => r.name),
    [
      "0001_init.sql",
      "0002_identity.sql",
      "0003_projects.sql",
      "0004_jobs.sql",
      "0005_interview_spec.sql",
    ],
  );
});

test("JPG-6 the purge of a customer organisation's projects removes its jobs and spend rows by cascade and leaves the other organisation's; sai_app cannot delete a job or a spend row", async (t) => {
  const { db, pw, su } = await migrated(t);
  const [a, b] = await orgsOf(su);
  for (const o of [a, b]) {
    const j = await jobOf(su, o, "p1");
    await spendRow(su, o, j, "msg:1", 1);
  }
  const app = createDb(
    createPgAdapter(url("sai_app_login", pw, db), {
      connectTimeoutMs: 5000,
      max: 2,
    }),
  );
  t.after(() => app.close());
  // The app role has no DELETE on jobs or spend_ledger (cascade only).
  for (const table of ["jobs", "spend_ledger"]) {
    const state = await stateOf(
      withPlatform(app, (q) =>
        q.query(`delete from ${table} where org_id = $1`, [a.org]),
      ),
    );
    assert.match(String(state), /42501/, table);
  }
  const purged = await withPlatform(app, (q) => purgeOrgProjects(q, a.org));
  assert.equal(purged.projects, 1);
  const left = async (/** @type {string} */ table) =>
    (
      await su.query(`select org_id::text as o from ${table} order by 1`)
    ).rows.map((r) => r.o);
  assert.deepEqual(await left("jobs"), [b.org]);
  assert.deepEqual(await left("spend_ledger"), [b.org]);
  assert.deepEqual(await left("projects"), [b.org]);
});
