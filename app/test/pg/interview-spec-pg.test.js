import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { createApp } from "../../server/app.js";
import { createDb } from "../../server/db/index.js";
import { createPgAdapter } from "../../server/db/pg.js";
import { withPlatform, withTenant } from "../../server/db/tx.js";
import { purgeOrgProjects } from "../../server/services/projects.js";
import {
  ORIGIN,
  PREVIEW,
  fastHasher,
  randomToken,
  sha256Hex,
} from "../fixtures/auth.js";
import { migrationList } from "../fixtures/db.js";
import { APP, childEnv } from "../fixtures/helpers.js";
import { PLANT_BODY, ownSpecSha, spendEntry } from "../fixtures/interview.js";
import {
  admin,
  client,
  freshDatabase,
  newPassword,
  url,
} from "../fixtures/pg-env.js";

// REQ-122 criteria 1, 5, 15 and REQ-123 criteria 1, 4, 14 on the real Postgres 17 of the job pg (the code design
// M3IV, 4.2, 4.8, 4.8.1, F17, F25, F27, F31; 7.1 IVP-1, IVP-2, IVP-5 and 7.2 IVP-3, IVP-4, IVP-6): migration 0005
// after `node server/db/migrate.js` on an empty database — the columns of the four tables as literals of the design,
// the keys and checks, the insert-only triggers for the owner and for sai_app, row security, the purge; the lock order
// project → interview → job of the worker's complete, fail and spend post against «Хватит» and of the purge against a
// running complete, with a third connection that holds a row and pg_stat_activity naming each waiter; and eight
// parallel replays of the complete of one done draft. The literals are the design's, not read from the code.

const HASH = `scrypt$17$8$1$${"A".repeat(22)}$${"A".repeat(86)}`;
const hex = (/** @type {string} */ ch) => ch.repeat(64);

/** The SQLSTATE of a statement, or "allowed". @param {Promise<unknown>} p */
const stateOf = (p) =>
  p.then(
    () => "allowed",
    (/** @type {any} */ e) => e.sqlstate ?? e.code ?? String(e),
  );

/**
 * A fresh database migrated by the runner, its superuser client, the app over a pool of 10 connections of
 * sai_app_login (ALLOW_FAKE on the app), and the helpers of an interview world: two customer organisations with an
 * org_owner each (signed in through the routes), a fake worker, projects and idea versions written as the owner.
 * @param {import("node:test").TestContext} t
 */
async function pgWorld(t) {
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
    connectTimeoutMs: 5000,
    max: 10,
  });
  const db = createDb(adapter);
  t.after(async () => {
    await adapter.close();
    await su.end();
  });
  const hasher = fastHasher();
  const pepper = crypto.randomBytes(32);
  let now = Date.UTC(2026, 11, 4, 9, 0, 0);
  const app = createApp({
    config: { siteGate: false, version: "dev" },
    origins: { app: ORIGIN, preview: PREVIEW },
    db,
    site: null,
    migrations: migrationList(),
    log: () => {},
    jobs: { allowFake: true },
    auth: {
      pepper,
      setupTokenHash: sha256Hex(randomToken()),
      clock: () => now,
      random: () => 1,
      passwords: hasher,
      txDeadlineMs: 8000,
    },
  });
  const mac = (/** @type {string} */ label, /** @type {string} */ text) =>
    crypto
      .createHmac("sha256", pepper)
      .update(`${label}\u0000${text}`, "utf8")
      .digest("hex");
  /**
   * @param {string} method @param {string} path
   * @param {{ as?: any, body?: unknown, worker?: { token: string } }} [c]
   */
  const call = async (method, path, c = {}) => {
    /** @type {Record<string, string>} */
    const headers = {};
    if (!c.worker) headers.Origin = ORIGIN;
    if (c.body !== undefined) headers["Content-Type"] = "application/json";
    if (c.as?.cookie) headers.Cookie = c.as.cookie;
    if (c.as?.csrf) headers["x-sai-csrf"] = c.as.csrf;
    if (c.worker) headers.authorization = `Bearer ${c.worker.token}`;
    const res = await app.request(
      `${ORIGIN}${path}`,
      {
        method,
        headers,
        body: c.body === undefined ? undefined : JSON.stringify(c.body),
      },
      { clientIp: c.worker ? "203.0.113.50" : (c.as?.ip ?? "203.0.113.10") },
    );
    const text = await res.text();
    return {
      status: res.status,
      text,
      json: text.startsWith("{") ? JSON.parse(text) : null,
    };
  };
  const one = async (
    /** @type {string} */ sql,
    /** @type {unknown[]} */ p = [],
  ) => (await su.query(sql, p)).rows[0];
  let users = 0;
  /** A user with a membership, signed in through the login route. @param {string} orgId @param {string} role */
  const user = async (orgId, role) => {
    users += 1;
    const email = `ivp${users}@example.test`;
    const password = "ivp-pass-4Kd9xQ";
    const { id } = await one(
      "insert into users (email, email_norm, display_name, password_hash) values ($1, $1, 'User', $2) returning id",
      [email, await hasher.hash(password)],
    );
    await su.query(
      "insert into org_members (org_id, user_id, role) values ($1, $2, $3)",
      [orgId, id, role],
    );
    const ip = `198.51.100.${users + 20}`;
    const login = await app.request(
      `${ORIGIN}/api/auth/login`,
      {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      },
      { clientIp: ip },
    );
    assert.equal(login.status, 200, await login.text());
    const cookie = login.headers.getSetCookie()[0].split(";")[0];
    const a = { id, orgId, cookie, csrf: null, ip };
    a.csrf = (await call("GET", "/api/auth/me", { as: a })).json.csrf;
    return a;
  };
  const org = async (/** @type {string} */ n) =>
    (
      await one(
        "insert into orgs (name, kind, ai_allowed) values ($1, 'customer', true) returning id",
        [n],
      )
    ).id;
  const A = await org("Org A");
  const B = await org("Org B");
  const ownerA = await user(A, "org_owner");
  const ownerB = await user(B, "org_owner");
  const { id: adminId } = await one(
    "insert into users (email, email_norm, display_name, password_hash) values ('w@example.test', 'w@example.test', 'W', $1) returning id",
    [HASH],
  );
  const token = `swk_${crypto.randomBytes(32).toString("base64url")}`;
  const fake = {
    token,
    id: (
      await one(
        "insert into workers (name, mode, isolation, token_hash, created_by, created_at) values ('IVP', 'fake', 'host', $1, $2, now()) returning id",
        [mac("worker", token), adminId],
      )
    ).id,
  };
  let made = 0;
  /** A project of an organisation at the stage draft with its idea version 1. @param {string} orgId @param {any} by */
  const project = async (orgId, by) => {
    made += 1;
    const { id } = await one(
      "insert into projects (org_id, title, language, stage, created_by, created_at, updated_at) values ($1, $2, 'ru', 'draft', $3, now(), now()) returning id",
      [orgId, `P${made}`, by.id],
    );
    await su.query(
      "insert into idea_versions (org_id, project_id, version, text, quick_facts, reason, created_by, created_at) values ($1, $2, 1, 'Сайт кофейни', $3::jsonb, null, $4, now())",
      [
        orgId,
        id,
        JSON.stringify({ what: "site", whom: "customers", lang: "ru" }),
        by.id,
      ],
    );
    return /** @type {string} */ (id);
  };
  /** @param {string[]} [kinds] */
  const claim = async (kinds = ["interview_turn"]) => {
    const r = await call("POST", "/api/worker/claim", {
      worker: fake,
      body: { version: "ivp", kinds },
    });
    assert.equal(r.status, 200, r.text);
    return {
      id: r.json.job.id,
      payload: r.json.job.payload,
      lease: r.json.lease_token,
      epoch: r.json.epoch,
    };
  };
  return {
    su,
    db,
    app,
    call,
    one,
    A,
    B,
    ownerA,
    ownerB,
    fake,
    project,
    claim,
    name,
    mac,
    tick: (/** @type {number} */ ms) => (now += ms),
  };
}

/**
 * A second session on the database that holds a row lock in an open transaction.
 * @param {string} name @param {string} sql @param {unknown[]} params
 */
async function holder(name, sql, params) {
  const k = new pg.Client({
    connectionString: url("postgres", admin().password, name),
  });
  await k.connect();
  await k.query("begin");
  await k.query(sql, params);
  return k;
}

/** Waits until at least `n` statements of the database wait on a lock; their texts. @param {any} su @param {string} name @param {number} n */
async function waiting(su, name, n) {
  const t0 = Date.now();
  for (;;) {
    const rows = (
      await su.query(
        "select left(query, 80) as q from pg_stat_activity where datname = $1 and wait_event_type = 'Lock' order by query_start",
        [name],
      )
    ).rows.map((/** @type {any} */ r) => r.q);
    if (rows.length >= n) return rows;
    if (Date.now() - t0 > 8000)
      throw new Error(`waiting ${n}: ${JSON.stringify(rows)}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const QUESTION = Object.freeze({
  kind: "question",
  text: "Тестовый ИИ: вопрос?",
  options: ["Да", "Нет"],
});

/** The columns of a table as `name type nullable`, in their order. @param {any} su @param {string} table */
const columnsOf = async (su, table) =>
  (
    await su.query(
      "select column_name || ' ' || data_type || ' ' || is_nullable as c from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
      [table],
    )
  ).rows.map((/** @type {any} */ r) => r.c);

/** Row security of a table: enabled, forced, and its policies for sai_app. @param {any} su @param {string} table */
const rlsOf = async (su, table) => {
  const r = (
    await su.query(
      "select relrowsecurity as e, relforcerowsecurity as f from pg_class where relname = $1 and relkind = 'r'",
      [table],
    )
  ).rows[0];
  const p = (
    await su.query(
      "select policyname from pg_policies where tablename = $1 and 'sai_app' = any(roles)",
      [table],
    )
  ).rows.length;
  return { enabled: r.e, forced: r.f, policies: p };
};

/**
 * An ended interview of a project with a question and an answer turn, version 1 (ai) and version 2 (user) and the
 * approval of version 2, written as the owner.
 * @param {any} w @param {string} orgId @param {string} p @param {any} by
 */
async function plantAll(w, orgId, p, by) {
  const { id: job } = await w.one(
    "insert into jobs (org_id, project_id, kind, payload, status, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at, finished_at, result) values ($1, $2, 'interview_turn', '{}'::jsonb, 'done', now(), 1, 3, 1.5, $3, now(), now(), '{}'::jsonb) returning id",
    [orgId, p, `ivp:${p}`],
  );
  const { id: iv } = await w.one(
    "insert into interviews (org_id, project_id, status, question_count, end_reason, created_by, created_at, finished_at) values ($1, $2, 'done', 1, 'user', $3, now(), now()) returning id",
    [orgId, p, by.id],
  );
  await w.su.query(
    'insert into interview_turns (org_id, interview_id, seq, kind, body, job_id, demo, created_at) values ($1, $2, 1, \'question\', \'{"text": "q", "options": ["a", "b"]}\'::jsonb, $3, true, now())',
    [orgId, iv, job],
  );
  await w.su.query(
    "insert into interview_turns (org_id, interview_id, seq, kind, body, created_by, created_at) values ($1, $2, 2, 'answer', '{\"kind\": \"dont_know\"}'::jsonb, $3, now())",
    [orgId, iv, by.id],
  );
  await w.su.query(
    "insert into spec_versions (org_id, project_id, version, author_kind, body, sha256, demo, interview_id, job_id, created_at) values ($1, $2, 1, 'ai', '{}'::jsonb, $3, true, $4, $5, now())",
    [orgId, p, hex("1"), iv, job],
  );
  await w.su.query(
    "insert into spec_versions (org_id, project_id, version, parent_version, author_kind, body, sha256, reason, created_by, created_at) values ($1, $2, 2, 1, 'user', '{}'::jsonb, $3, 'why', $4, now())",
    [orgId, p, hex("2"), by.id],
  );
  await w.su.query(
    "insert into approvals (org_id, project_id, spec_version, spec_sha256, blocking_confirmed, approved_by, approved_at) values ($1, $2, 2, $3, false, $4, now())",
    [orgId, p, hex("2"), by.id],
  );
  return { iv, job };
}

/**
 * One statement of the owner in its own transaction (with app.purge_org when given), rolled back; the SQLSTATE.
 * @param {any} su @param {string} text @param {unknown[]} params @param {string | null} purge
 */
async function ownerTry(su, text, params, purge = null) {
  await su.query("begin");
  try {
    if (purge !== null)
      await su.query("select set_config('app.purge_org', $1, true)", [purge]);
    return await stateOf(su.query(text, params));
  } finally {
    await su.query("rollback");
  }
}

test("IVP-1 migration 0005, the interview part: the columns of interviews and interview_turns equal the design; a second active interview of a project, a second turn of one (interview_id, seq) and a turn of the wrong parity are refused; UPDATE and TRUNCATE of turns raise for the owner and sai_app, and so does a DELETE with app.purge_org unset or of another organisation; a done interview and a falling question_count do not change; row security enabled, forced, one policy; 0005 after 0004", async (t) => {
  const w = await pgWorld(t);
  assert.deepEqual(await columnsOf(w.su, "interviews"), [
    "id uuid NO",
    "org_id uuid NO",
    "project_id uuid NO",
    "status text NO",
    "question_count integer NO",
    "end_reason text YES",
    "created_by uuid NO",
    "created_at timestamp with time zone NO",
    "finished_at timestamp with time zone YES",
  ]);
  assert.deepEqual(await columnsOf(w.su, "interview_turns"), [
    "id uuid NO",
    "org_id uuid NO",
    "interview_id uuid NO",
    "seq integer NO",
    "kind text NO",
    "body jsonb NO",
    "job_id uuid YES",
    "demo boolean NO",
    "created_by uuid YES",
    "created_at timestamp with time zone NO",
  ]);
  for (const table of ["interviews", "interview_turns"])
    assert.deepEqual(
      await rlsOf(w.su, table),
      { enabled: true, forced: true, policies: 1 },
      table,
    );
  assert.deepEqual(
    (await w.su.query("select name from schema_migrations order by name")).rows
      .map((/** @type {any} */ r) => r.name)
      .slice(-2),
    ["0004_jobs.sql", "0005_interview_spec.sql"],
  );
  const pA = await w.project(w.A, w.ownerA);
  const pB = await w.project(w.B, w.ownerB);
  const a = await plantAll(w, w.A, pA, w.ownerA);
  await plantAll(w, w.B, pB, w.ownerB);
  const activeOf = (/** @type {string} */ p) =>
    w.su.query(
      "insert into interviews (org_id, project_id, created_by, created_at) values ($1, $2, $3, now()) returning id",
      [w.A, p, w.ownerA.id],
    );
  const p2 = await w.project(w.A, w.ownerA);
  const {
    rows: [act],
  } = await activeOf(p2);
  assert.equal(await stateOf(activeOf(p2)), "23505");
  const turn = (/** @type {number} */ seq, /** @type {string} */ kind) =>
    w.su.query(
      `insert into interview_turns (org_id, interview_id, seq, kind, body, created_by, created_at) values ($1, $2, $3, $4, '{"kind": "dont_know"}'::jsonb, $5, now())`,
      [w.A, act.id, seq, kind, w.ownerA.id],
    );
  assert.equal(await stateOf(turn(2, "answer")), "allowed");
  assert.equal(await stateOf(turn(2, "answer")), "23505");
  assert.equal(await stateOf(turn(4, "question")), "23514");
  assert.equal(await stateOf(turn(3, "answer")), "23514");
  // The insert-only turns: the owner role.
  const upd =
    "update interview_turns set body = '{}'::jsonb where interview_id = $1";
  const del = "delete from interview_turns where interview_id = $1";
  assert.equal(await ownerTry(w.su, upd, [a.iv]), "P0001");
  assert.equal(await ownerTry(w.su, upd, [a.iv], w.A), "P0001");
  assert.equal(
    await ownerTry(w.su, "truncate interview_turns cascade", []),
    "P0001",
  );
  assert.equal(await ownerTry(w.su, del, [a.iv]), "P0001");
  assert.equal(await ownerTry(w.su, del, [a.iv], w.B), "P0001");
  assert.equal(await ownerTry(w.su, del, [a.iv], "x"), "P0001");
  assert.equal(await ownerTry(w.su, del, [a.iv], w.A), "allowed");
  // sai_app.
  assert.equal(
    await stateOf(withPlatform(w.db, (q) => q.query(upd, [a.iv]))),
    "42501",
  );
  assert.equal(
    await stateOf(withPlatform(w.db, (q) => q.query(del, [a.iv]))),
    "P0001",
  );
  assert.equal(
    await stateOf(withTenant(w.db, w.A, (q) => q.query(del, [a.iv]))),
    "P0001",
  );
  // interviews: a done one does not change, a running one never lowers its count, only the purge deletes.
  assert.equal(
    await ownerTry(
      w.su,
      "update interviews set question_count = 2 where id = $1",
      [a.iv],
    ),
    "P0001",
  );
  await w.su.query("update interviews set question_count = 3 where id = $1", [
    act.id,
  ]);
  assert.equal(
    await ownerTry(
      w.su,
      "update interviews set question_count = 2 where id = $1",
      [act.id],
    ),
    "P0001",
  );
  assert.equal(
    await ownerTry(w.su, "update interviews set org_id = $2 where id = $1", [
      act.id,
      w.B,
    ]),
    "P0001",
  );
  assert.equal(
    await ownerTry(w.su, "delete from interviews where id = $1", [act.id]),
    "P0001",
  );
  assert.equal(
    await ownerTry(w.su, "truncate interviews cascade", []),
    "P0001",
  );
  // Another organisation's tenant sees none of A's rows.
  const seen = await withTenant(w.db, w.B, async (q) => ({
    iv: (await q.query("select org_id from interviews")).rows,
    turns: (await q.query("select org_id from interview_turns")).rows,
  }));
  for (const r of [...seen.iv, ...seen.turns]) assert.equal(r.org_id, w.B);
  assert.ok(seen.iv.length === 1 && seen.turns.length === 2);
});

/**
 * The purge case of IVP-2 and IVP-4: A and B each with an ended interview, its turns, versions 1 and 2 and the
 * approval of 2; each of `statements` raises outside the purge (app.purge_org unset or B's) for the owner and fails
 * for sai_app with nothing changed; then purgeOrgProjects of A under platform settings removes every row of A of the
 * five tables and its project, and B keeps its own.
 * @param {import("node:test").TestContext} t
 * @param {(a: { iv: string, p: string }) => Array<[string, unknown[]]>} statements
 */
async function purgeCase(t, statements) {
  const w = await pgWorld(t);
  const pA = await w.project(w.A, w.ownerA);
  const pB = await w.project(w.B, w.ownerB);
  const a = await plantAll(w, w.A, pA, w.ownerA);
  await plantAll(w, w.B, pB, w.ownerB);
  const count = async (/** @type {string} */ org) => {
    /** @type {Record<string, number>} */
    const out = {};
    for (const table of [
      "interviews",
      "interview_turns",
      "spec_versions",
      "approvals",
      "jobs",
      "projects",
    ])
      out[table] = (
        await w.one(
          `select count(*)::int as n from ${table} where org_id = $1`,
          [org],
        )
      ).n;
    return out;
  };
  const before = { a: await count(w.A), b: await count(w.B) };
  assert.deepEqual(before.a, {
    interviews: 1,
    interview_turns: 2,
    spec_versions: 2,
    approvals: 1,
    jobs: 1,
    projects: 1,
  });
  for (const [text, params] of statements({ iv: a.iv, p: pA }))
    for (const purge of [null, w.B]) {
      assert.equal(
        await ownerTry(w.su, text, params, purge),
        "P0001",
        `${text} ${purge}`,
      );
      assert.notEqual(
        await stateOf(withPlatform(w.db, (q) => q.query(text, params))),
        "allowed",
        text,
      );
    }
  assert.deepEqual({ a: await count(w.A), b: await count(w.B) }, before);
  await w.su.query("delete from org_members where org_id = $1", [w.A]);
  const purged = await withPlatform(w.db, (q) => purgeOrgProjects(q, w.A));
  assert.deepEqual(purged, { versions: 1, projects: 1 });
  assert.deepEqual(await count(w.A), {
    interviews: 0,
    interview_turns: 0,
    spec_versions: 0,
    approvals: 0,
    jobs: 0,
    projects: 0,
  });
  assert.deepEqual(await count(w.B), before.b);
}

test("IVP-2 the purge of organisation A (purgeOrgProjects under platform settings) removes its interviews and turns (and its ТЗ rows) and none of B; outside the purge an UPDATE and a DELETE of A's turn raise and change nothing", (t) =>
  purgeCase(t, ({ iv }) => [
    [
      "update interview_turns set body = '{}'::jsonb where interview_id = $1",
      [iv],
    ],
    ["delete from interview_turns where interview_id = $1", [iv]],
    ["delete from interviews where id = $1", [iv]],
  ]));

test("IVP-4 the purge of organisation A removes its approved and proposed versions and its approval (and its interview rows) and none of B; outside the purge a DELETE of the approved version, an UPDATE or DELETE of a proposed one and of the approval raise and change nothing", (t) =>
  purgeCase(t, ({ p }) => [
    ["delete from spec_versions where project_id = $1 and version = 2", [p]],
    [
      "update spec_versions set reason = 'x' where project_id = $1 and version = 1",
      [p],
    ],
    ["delete from spec_versions where project_id = $1 and version = 1", [p]],
    [
      "update approvals set blocking_confirmed = true where project_id = $1",
      [p],
    ],
    ["delete from approvals where project_id = $1", [p]],
  ]));

test("IVP-3 migration 0005, the ТЗ part: the columns of spec_versions and approvals equal the design; a second (project_id, version), a second approval of a project, a body over 65 536 bytes and an approval whose sha256 is not its version's are refused; UPDATE, TRUNCATE and DELETE of proposed and approved versions and of approvals raise for the owner and sai_app; row security enabled, forced, one policy", async (t) => {
  const w = await pgWorld(t);
  assert.deepEqual(await columnsOf(w.su, "spec_versions"), [
    "id uuid NO",
    "org_id uuid NO",
    "project_id uuid NO",
    "version integer NO",
    "parent_version integer YES",
    "author_kind text NO",
    "body jsonb NO",
    "sha256 text NO",
    "demo boolean NO",
    "reason text YES",
    "interview_id uuid YES",
    "job_id uuid YES",
    "created_by uuid YES",
    "created_at timestamp with time zone NO",
  ]);
  assert.deepEqual(await columnsOf(w.su, "approvals"), [
    "id uuid NO",
    "org_id uuid NO",
    "project_id uuid NO",
    "spec_version integer NO",
    "spec_sha256 text NO",
    "blocking_confirmed boolean NO",
    "approved_by uuid NO",
    "approved_at timestamp with time zone NO",
  ]);
  for (const table of ["spec_versions", "approvals"])
    assert.deepEqual(
      await rlsOf(w.su, table),
      { enabled: true, forced: true, policies: 1 },
      table,
    );
  const p = await w.project(w.A, w.ownerA);
  await plantAll(w, w.A, p, w.ownerA);
  const version = (/** @type {number} */ v, /** @type {string} */ body) =>
    w.su.query(
      "insert into spec_versions (org_id, project_id, version, parent_version, author_kind, body, sha256, reason, created_by, created_at) values ($1, $2, $3, $4, 'user', $5::jsonb, $6, 'r', $7, now())",
      [w.A, p, v, v - 1, body, hex("3"), w.ownerA.id],
    );
  assert.equal(await stateOf(version(2, "{}")), "23505");
  assert.equal(
    await stateOf(version(3, JSON.stringify({ t: "a".repeat(65530) }))),
    "23514",
  );
  assert.equal(
    await stateOf(version(3, JSON.stringify({ t: "a".repeat(65000) }))),
    "allowed",
  );
  const approval = (/** @type {number} */ v, /** @type {string} */ sha) =>
    w.su.query(
      "insert into approvals (org_id, project_id, spec_version, spec_sha256, blocking_confirmed, approved_by, approved_at) values ($1, $2, $3, $4, false, $5, now())",
      [w.A, p, v, sha, w.ownerA.id],
    );
  assert.equal(await stateOf(approval(3, hex("3"))), "23505");
  const approvalOf = (/** @type {string} */ proj, /** @type {string} */ sha) =>
    w.su.query(
      "insert into approvals (org_id, project_id, spec_version, spec_sha256, blocking_confirmed, approved_by, approved_at) values ($1, $2, 1, $3, false, $4, now())",
      [w.A, proj, sha, w.ownerA.id],
    );
  const bare = await w.project(w.A, w.ownerA);
  const { id: job } = await w.one(
    "insert into jobs (org_id, project_id, kind, payload, status, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at, finished_at, result) values ($1, $2, 'spec_draft', '{}'::jsonb, 'done', now(), 1, 3, 1, $3, now(), now(), '{}'::jsonb) returning id",
    [w.A, bare, `bare:${bare}`],
  );
  const { id: iv } = await w.one(
    "insert into interviews (org_id, project_id, status, question_count, end_reason, created_by, created_at, finished_at) values ($1, $2, 'done', 0, 'user', $3, now(), now()) returning id",
    [w.A, bare, w.ownerA.id],
  );
  await w.su.query(
    "insert into spec_versions (org_id, project_id, version, author_kind, body, sha256, demo, interview_id, job_id, created_at) values ($1, $2, 1, 'ai', '{}'::jsonb, $3, true, $4, $5, now())",
    [w.A, bare, hex("4"), iv, job],
  );
  assert.equal(await stateOf(approvalOf(bare, hex("5"))), "23503");
  assert.equal(await stateOf(approvalOf(bare, hex("4"))), "allowed");
  // The insert-only versions (proposed and approved) and approvals, for the owner and sai_app.
  for (const [text, params] of /** @type {Array<[string, unknown[]]>} */ ([
    [
      "update spec_versions set reason = 'x' where project_id = $1 and version = 2",
      [p],
    ],
    [
      "update spec_versions set body = '{}'::jsonb where project_id = $1 and version = 1",
      [p],
    ],
    ["delete from spec_versions where project_id = $1 and version = 2", [p]],
    ["delete from spec_versions where project_id = $1 and version = 1", [bare]],
    [
      "update approvals set blocking_confirmed = true where project_id = $1",
      [p],
    ],
    ["delete from approvals where project_id = $1", [p]],
  ])) {
    assert.equal(await ownerTry(w.su, text, params), "P0001", text);
    assert.equal(await ownerTry(w.su, text, params, w.B), "P0001", text);
    const app = await stateOf(withPlatform(w.db, (q) => q.query(text, params)));
    assert.ok(["P0001", "42501"].includes(app), `${text}: ${app}`);
  }
  for (const table of ["spec_versions", "approvals"])
    assert.equal(
      await ownerTry(w.su, `truncate ${table} cascade`, []),
      "P0001",
      table,
    );
  assert.equal(
    await stateOf(
      withPlatform(w.db, (q) =>
        q.query("update spec_versions set reason = 'x' where project_id = $1", [
          p,
        ]),
      ),
    ),
    "42501",
  );
});

test("IVP-5 the lock order project → interview → job on Postgres 17 (the app over a pool of 10): «Хватит» against the worker's complete, fail and spend post with a third connection holding the row each waits on, the purge against a waiting complete, and 20 rounds of complete and «Хватит» started together: never a deadlock or a 500, each case in its honest state", async (t) => {
  const w = await pgWorld(t);
  /** A started interview of a new project of A with its question job claimed. */
  const started = async () => {
    const p = await w.project(w.A, w.ownerA);
    const r = await w.call("POST", `/api/projects/${p}/interview/start`, {
      as: w.ownerA,
      body: {},
    });
    assert.equal(r.status, 201, r.text);
    return { p, iv: r.json.id, c: await w.claim() };
  };
  const entry = (/** @type {number} */ k) =>
    spendEntry(`scripted:${k}`, 0, "fake");
  const complete = (/** @type {any} */ s) =>
    w.call("POST", `/api/worker/jobs/${s.c.id}/complete`, {
      worker: w.fake,
      body: {
        lease_token: s.c.lease,
        epoch: s.c.epoch,
        result: QUESTION,
        demo: true,
        spend: [entry(1)],
      },
    });
  const fail = (/** @type {any} */ s) =>
    w.call("POST", `/api/worker/jobs/${s.c.id}/fail`, {
      worker: w.fake,
      body: {
        lease_token: s.c.lease,
        epoch: s.c.epoch,
        category: "network",
        spend: [entry(1)],
      },
    });
  const spend = (/** @type {any} */ s) =>
    w.call("POST", `/api/worker/jobs/${s.c.id}/spend`, {
      worker: w.fake,
      body: { epoch: s.c.epoch, spend: [entry(1)] },
    });
  const finish = (/** @type {any} */ s) =>
    w.call("POST", `/api/projects/${s.p}/interview/finish`, {
      as: w.ownerA,
      body: {},
    });
  const stateOfRun = async (/** @type {any} */ s) => ({
    job: (await w.one("select status from jobs where id = $1", [s.c.id]))
      .status,
    iv: await w.one("select status, end_reason from interviews where id = $1", [
      s.iv,
    ]),
    turns: (
      await w.one(
        "select count(*)::int as n from interview_turns where interview_id = $1",
        [s.iv],
      )
    ).n,
    drafts: (
      await w.one(
        "select count(*)::int as n from jobs where project_id = $1 and kind = 'spec_draft'",
        [s.p],
      )
    ).n,
    spend: (
      await w.one(
        "select count(*)::int as n from spend_ledger where job_id = $1",
        [s.c.id],
      )
    ).n,
  });
  const hold = (/** @type {string} */ sql, /** @type {unknown[]} */ p) =>
    holder(w.name, sql, p);
  // 0: complete waits at the interview (held), «Хватит» waits at the project behind it; both 200.
  {
    const s = await started();
    const k = await hold("select id from interviews where id = $1 for update", [
      s.iv,
    ]);
    const pc = complete(s);
    await waiting(w.su, w.name, 1);
    const pf = finish(s);
    await waiting(w.su, w.name, 2);
    await k.query("commit");
    await k.end();
    const [c, f] = [await pc, await pf];
    assert.equal(c.status, 200, c.text);
    assert.equal(f.status, 200, f.text);
    assert.deepEqual(await stateOfRun(s), {
      job: "done",
      iv: { status: "done", end_reason: "user" },
      turns: 1,
      drafts: 1,
      spend: 1,
    });
  }
  // (a) «Хватит» first (waits at the job's cancel), then fail (waits at S0): finish 200, fail 409 and nothing booked
  // by it; the spend post of the same entry after the 409 is 200 {booked: 1}.
  {
    const s = await started();
    const k = await hold("select id from jobs where id = $1 for update", [
      s.c.id,
    ]);
    const pf = finish(s);
    await waiting(w.su, w.name, 1);
    const pl = fail(s);
    await waiting(w.su, w.name, 2);
    await k.query("commit");
    await k.end();
    const [f, l] = [await pf, await pl];
    assert.equal(f.status, 200, f.text);
    assert.equal(l.status, 409, l.text);
    assert.equal(l.text, '{"error":"lease_lost"}');
    assert.equal((await stateOfRun(s)).spend, 0);
    const sp = await spend(s);
    assert.equal(sp.status, 200, sp.text);
    assert.equal(sp.text, '{"booked":1}');
    assert.deepEqual(await stateOfRun(s), {
      job: "cancelled",
      iv: { status: "done", end_reason: "user" },
      turns: 0,
      drafts: 1,
      spend: 1,
    });
  }
  // (a') «Хватит» first, then the spend post: 200 {booked: 1} on the cancelled job.
  {
    const s = await started();
    const k = await hold("select id from jobs where id = $1 for update", [
      s.c.id,
    ]);
    const pf = finish(s);
    await waiting(w.su, w.name, 1);
    const ps = spend(s);
    await waiting(w.su, w.name, 2);
    await k.query("commit");
    await k.end();
    const [f, sp] = [await pf, await ps];
    assert.equal(f.status, 200, f.text);
    assert.equal(sp.status, 200, sp.text);
    assert.equal(sp.text, '{"booked":1}');
    assert.deepEqual(await stateOfRun(s), {
      job: "cancelled",
      iv: { status: "done", end_reason: "user" },
      turns: 0,
      drafts: 1,
      spend: 1,
    });
  }
  // (b) fail first (waits at the job after S0), then «Хватит» (waits at the project): fail 200 requeued, finish 200.
  {
    const s = await started();
    const k = await hold("select id from jobs where id = $1 for update", [
      s.c.id,
    ]);
    const pl = fail(s);
    await waiting(w.su, w.name, 1);
    const pf = finish(s);
    await waiting(w.su, w.name, 2);
    await k.query("commit");
    await k.end();
    const [l, f] = [await pl, await pf];
    assert.equal(l.status, 200, l.text);
    assert.equal(l.json.requeued, true);
    assert.equal(l.json.budget, undefined);
    assert.equal(f.status, 200, f.text);
    assert.deepEqual(await stateOfRun(s), {
      job: "cancelled",
      iv: { status: "done", end_reason: "user" },
      turns: 0,
      drafts: 1,
      spend: 1,
    });
  }
  // (b') the spend post first, then «Хватит».
  {
    const s = await started();
    const k = await hold("select id from jobs where id = $1 for update", [
      s.c.id,
    ]);
    const ps = spend(s);
    await waiting(w.su, w.name, 1);
    const pf = finish(s);
    await waiting(w.su, w.name, 2);
    await k.query("commit");
    await k.end();
    const [sp, f] = [await ps, await pf];
    assert.equal(sp.status, 200, sp.text);
    assert.equal(sp.text, '{"booked":1}');
    assert.equal(f.status, 200, f.text);
    assert.deepEqual(await stateOfRun(s), {
      job: "cancelled",
      iv: { status: "done", end_reason: "user" },
      turns: 0,
      drafts: 1,
      spend: 1,
    });
  }
  // The purge of B against a waiting complete of B's job: both succeed and no row of B is left.
  {
    const pB = await w.project(w.B, w.ownerB);
    const r = await w.call("POST", `/api/projects/${pB}/interview/start`, {
      as: w.ownerB,
      body: {},
    });
    assert.equal(r.status, 201, r.text);
    const s = { p: pB, iv: r.json.id, c: await w.claim() };
    const k = await hold("select id from interviews where id = $1 for update", [
      s.iv,
    ]);
    const pc = complete(s);
    await waiting(w.su, w.name, 1);
    await w.su.query("delete from org_members where org_id = $1", [w.B]);
    const pp = stateOf(withPlatform(w.db, (q) => purgeOrgProjects(q, w.B)));
    await waiting(w.su, w.name, 2);
    await k.query("commit");
    await k.end();
    const [c, purge] = [await pc, await pp];
    assert.equal(c.status, 200, c.text);
    assert.equal(purge, "allowed");
    for (const table of [
      "projects",
      "interviews",
      "interview_turns",
      "jobs",
      "spend_ledger",
      "idea_versions",
    ])
      assert.equal(
        (
          await w.one(
            `select count(*)::int as n from ${table} where org_id = $1`,
            [w.B],
          )
        ).n,
        0,
        table,
      );
  }
  // 20 rounds of complete and «Хватит» started together.
  /** @type {Record<string, number>} */
  const tally = {};
  for (let i = 0; i < 20; i += 1) {
    const s = await started();
    const lag = i % 6;
    const later = (/** @type {() => Promise<any>} */ f) =>
      new Promise((r) => setTimeout(r, lag)).then(f);
    const [c, f] =
      i % 2 === 0
        ? await Promise.all([complete(s), later(() => finish(s))])
        : await Promise.all([later(() => complete(s)), finish(s)]);
    const st = await stateOfRun(s);
    const stored =
      c.status === 200 &&
      f.status === 200 &&
      st.turns === 1 &&
      st.job === "done";
    const cancelled =
      c.status === 409 &&
      c.text === '{"error":"lease_lost"}' &&
      f.status === 200 &&
      st.turns === 0 &&
      st.job === "cancelled";
    assert.ok(
      (stored || cancelled) && st.iv.status === "done" && st.drafts === 1,
      JSON.stringify({ i, c: c.text, f: f.status, st }),
    );
    tally[`${c.status}/${f.status}`] =
      (tally[`${c.status}/${f.status}`] ?? 0) + 1;
  }
  t.diagnostic(`IVP-5 rounds: ${JSON.stringify(tally)}`);
  assert.equal(
    Number(
      (
        await w.one(
          "select deadlocks from pg_stat_database where datname = $1",
          [w.name],
        )
      ).deadlocks,
    ),
    0,
  );
});

test("IVP-6 eight replays of the complete of one done draft at once over the pool store version 1 once, with one spec.version row and one project.stage row of the move to spec", async (t) => {
  const w = await pgWorld(t);
  const p = await w.project(w.A, w.ownerA);
  const r = await w.call("POST", `/api/projects/${p}/interview/start`, {
    as: w.ownerA,
    body: {},
  });
  assert.equal(r.status, 201, r.text);
  assert.equal(
    (
      await w.call("POST", `/api/projects/${p}/interview/finish`, {
        as: w.ownerA,
        body: {},
      })
    ).status,
    200,
  );
  const c = await w.claim(["spec_draft"]);
  const body = {
    lease_token: c.lease,
    epoch: c.epoch,
    result: PLANT_BODY,
    demo: true,
    spend: [spendEntry("scripted:1", 0, "fake")],
  };
  // T3 of the first complete is held at the project, so all eight complete requests meet the done job at once.
  const k = await holder(
    w.name,
    "select id from projects where id = $1 for update",
    [p],
  );
  const all = Array.from({ length: 8 }, () =>
    w.call("POST", `/api/worker/jobs/${c.id}/complete`, {
      worker: w.fake,
      body,
    }),
  );
  await waiting(w.su, w.name, 1);
  await k.query("commit");
  await k.end();
  const answers = await Promise.all(all);
  assert.deepEqual(
    answers.map((x) => x.status),
    Array(8).fill(200),
  );
  const versions = (
    await w.su.query(
      "select version, sha256 from spec_versions where project_id = $1",
      [p],
    )
  ).rows;
  assert.deepEqual(versions, [{ version: 1, sha256: ownSpecSha(PLANT_BODY) }]);
  assert.equal(
    (
      await w.one(
        "select count(*)::int as n from audit_log where action = 'spec.version' and target_id = $1",
        [p],
      )
    ).n,
    1,
  );
  assert.equal(
    (
      await w.one(
        "select count(*)::int as n from audit_log where action = 'project.stage' and target_id = $1 and details->>'stage' = 'spec'",
        [p],
      )
    ).n,
    1,
  );
  assert.equal(
    (await w.one("select stage from projects where id = $1", [p])).stage,
    "spec",
  );
});
