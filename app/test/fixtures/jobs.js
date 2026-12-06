import crypto from "node:crypto";
import net from "node:net";
import { createPgAdapter } from "../../server/db/pg.js";
import { KINDS } from "../../public/shared/ai/schemas.js";
import { authHarness } from "./auth.js";
import { pgStandIn } from "./helpers.js";
import { asOwner } from "./m23.js";

// Shared helpers of the server tests of REQ-118 and REQ-119 (task M2.4, the code design M2WORK, section 7), lane
// «server». No test here. A world is the harness of fixtures/auth.js (a migrated PGlite, the app with an injected
// clock and pepper) with the platform admin made by setup, the owner organisation and one customer organisation
// allowed to use AI, a project of each, and the helpers that plant workers and jobs by plain SQL and call the
// worker routes with a bearer token. The oracles are the test's own: the HMAC of a token is computed here with
// node:crypto from the harness pepper (the stored form of keys.js: HMAC-SHA256(pepper, label + "\0" + text), hex),
// the expected answers are literals of the tests, and the state is read by plain SQL.

/** The start of the injected clock of a world. */
export const T0 = Date.UTC(2026, 10, 30, 9, 0, 0);

/** The body of a claim of the kinds of mode fake and api in M2. */
export const CLAIM = Object.freeze({
  version: "m2.4",
  kinds: Object.freeze(["interview_turn"]),
});

/**
 * A payload of interview_turn (the shape of the code design 4.7), with overrides.
 * @param {Record<string, unknown>} [o]
 */
export const payload = (o = {}) => ({
  language: "ru",
  idea: "A delivery service of flowers",
  quick_facts: { what: "site", whom: "customers", lang: "ru" },
  transcript: [],
  question_count: 0,
  ...o,
});

/** A good result of interview_turn: a question with two options. */
export const QUESTION = Object.freeze({
  kind: "question",
  text: "Who orders the flowers?",
  options: Object.freeze(["Shops", "Families"]),
});

/**
 * The registry the tests plant (C2): the real interview_turn and a build kind with a payload and a result shape of
 * its own (build is not a registered kind in M2), a lease of 180 s, one attempt and a cap of 2.
 */
export const TEST_KINDS = Object.freeze({
  ...KINDS,
  build: Object.freeze({
    payload: Object.freeze({
      type: "object",
      keys: Object.freeze({
        spec: Object.freeze({ type: "text", max: 100 }),
      }),
    }),
    result: Object.freeze({
      type: "object",
      keys: Object.freeze({
        built: Object.freeze({ type: "enum", values: Object.freeze(["yes"]) }),
      }),
    }),
    leaseMs: 180000,
    maxAttempts: 1,
    capUsd: 2,
  }),
});

/**
 * One spend entry of a mode, with overrides.
 * @param {string} ref
 * @param {number} usd
 * @param {"api" | "fake"} [mode]
 * @param {Record<string, unknown>} [o]
 */
export const entry = (ref, usd, mode = "api", o = {}) => ({
  ref,
  mode,
  model: mode === "api" ? "claude-sonnet-5-5" : "scripted",
  usd,
  accounted: "reported",
  tokens: { input: 10, output: 5 },
  ...o,
});

/**
 * The tables a refusal of a worker route must leave as they were: every table but rate_limits (7 header); the four
 * of 0005 too (guard row G16 of the code design M3IV).
 */
export const KEPT = Object.freeze([
  "approvals",
  "audit_log",
  "auth_sessions",
  "deletion_requests",
  "idea_versions",
  "interview_turns",
  "interviews",
  "invites",
  "jobs",
  "login_delays",
  "login_failures",
  "org_members",
  "orgs",
  "password_resets",
  "platform_settings",
  "projects",
  "reauth_tokens",
  "schema_migrations",
  "spec_versions",
  "spend_ledger",
  "user_consents",
  "users",
  "workers",
]);

/** A port with nothing listening on it (bound on port 0, then closed). */
async function closedPort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {net.AddressInfo} */ (s.address()).port;
  await new Promise((r) => s.close(() => r(null)));
  return port;
}

/**
 * A switchable failing adapter (JOB-26, Q10): the PGlite adapter while `ok`, the pg adapter of a closed port
 * (`refused`), of a Postgres stand-in that never answers a statement (`silent`), or the PGlite adapter whose every
 * statement answers after 1 s (`slow`: only the request's deadline ends such a request). Pass `wrap` to jobsWorld.
 * @param {import("node:test").TestContext} t
 */
export async function failingDb(t) {
  const stand = await pgStandIn(t, { plan: () => "stall", answer: () => null });
  const refused = createPgAdapter(
    `postgres://u:p@127.0.0.1:${await closedPort()}/d`,
    { connectTimeoutMs: 4000 },
  );
  const silent = createPgAdapter(`postgres://u:p@127.0.0.1:${stand.port}/d`, {
    connectTimeoutMs: 4000,
  });
  t.after(() => {
    void refused.close().catch(() => {});
    void silent.close().catch(() => {});
  });
  /** @type {"ok" | "refused" | "silent" | "slow"} */
  let mode = "ok";
  return {
    /** @param {any} raw */
    wrap: (raw) => {
      const wait = () => new Promise((r) => setTimeout(r, 1000));
      const slow = {
        query: async (/** @type {string} */ s, /** @type {unknown[]} */ p) => {
          await wait();
          return raw.query(s, p);
        },
        exec: (/** @type {string} */ s) => raw.exec(s),
        close: async () => {},
        transaction: (/** @type {any} */ fn) =>
          raw.transaction((/** @type {any} */ c) =>
            fn({
              query: async (
                /** @type {string} */ s,
                /** @type {unknown[]} */ p,
              ) => {
                await wait();
                return c.query(s, p);
              },
            }),
          ),
      };
      const cur = () =>
        mode === "ok"
          ? raw
          : mode === "refused"
            ? refused
            : mode === "slow"
              ? slow
              : silent;
      return {
        query: (/** @type {string} */ s, /** @type {unknown[]} */ p) =>
          cur().query(s, p),
        exec: (/** @type {string} */ s) => cur().exec(s),
        close: async () => {},
        transaction: (/** @type {any} */ fn) => cur().transaction(fn),
      };
    },
    /** @param {"ok" | "refused" | "silent" | "slow"} m */
    set: (m) => {
      mode = m;
    },
  };
}

/**
 * A world of the worker routes (see the header). Options: `jobs` (deps.jobs: `kinds`, `allowFake`), `wrap` (the
 * adapter around PGlite), `txDeadlineMs`, `ownerAi` (the owner organisation's ai_allowed, default true).
 * @param {import("node:test").TestContext} t
 * @param {{ jobs?: { kinds?: any, allowFake?: boolean }, wrap?: (raw: any) => any, txDeadlineMs?: number, ownerAi?: boolean }} [o]
 */
export async function jobsWorld(t, o = {}) {
  const h = await authHarness(t, {
    clock: T0,
    jobs: o.jobs,
    wrap: o.wrap,
    txDeadlineMs: o.txDeadlineMs,
  });
  const admin = await h.setup();
  const ownerOrg = /** @type {string} */ (admin.orgId);
  // The owner organisation's ai_allowed, as the owner role (the app role cannot update orgs).
  await asOwner(
    h,
    `update orgs set ai_allowed = ${o.ownerAi === false ? "false" : "true"} where kind = 'owner'`,
  );
  /** HMAC-SHA256(pepper, label + "\0" + text), hex: the stored form of keys.js, computed here. */
  const mac = (/** @type {string} */ label, /** @type {string} */ text) =>
    crypto
      .createHmac("sha256", h.pepper)
      .update(`${label}\u0000${text}`, "utf8")
      .digest("hex");
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();

  /**
   * A project of an organisation, made by a member of it.
   * @param {string} orgId
   * @param {string} userId
   */
  async function addProject(orgId, userId) {
    const at = iso(h.now());
    const rows = await h.sql(
      "insert into projects (org_id, title, language, stage, created_by, created_at, updated_at) values ($1, 'A project', 'ru', 'interview', $2, $3::timestamptz, $3::timestamptz) returning id",
      [orgId, userId, at],
    );
    return /** @type {string} */ (rows[0].id);
  }

  let orgs = 0;
  /**
   * A customer organisation (ai_allowed as given) with one org_owner and one project.
   * @param {{ ai?: boolean, name?: string }} [c]
   */
  async function addCustomer(c = {}) {
    orgs += 1;
    const rows = await h.sql(
      "insert into orgs (name, kind, ai_allowed) values ($1, 'customer', $2) returning id",
      [c.name ?? `Customer ${orgs}`, c.ai !== false],
    );
    const orgId = /** @type {string} */ (rows[0].id);
    const user = await h.addUser({ role: "org_owner", orgId });
    return {
      orgId,
      userId: user.id,
      projectId: await addProject(orgId, user.id),
    };
  }

  const owner = {
    orgId: ownerOrg,
    userId: admin.id,
    projectId: await addProject(ownerOrg, admin.id),
  };
  const customer = await addCustomer();

  let workers = 0;
  /**
   * A worker planted by SQL: its token and id (the token's HMAC stored, as createWorker stores it).
   * @param {"api" | "fake"} [mode]
   * @param {{ revoked?: boolean, createdAt?: number }} [w]
   */
  async function addWorker(mode = "fake", w = {}) {
    workers += 1;
    const token = `swk_${crypto.randomBytes(32).toString("base64url")}`;
    const rows = await h.sql(
      "insert into workers (name, mode, isolation, token_hash, created_by, created_at, revoked_at) values ($1, $2, 'host', $3, $4, $5::timestamptz, $6::timestamptz) returning id",
      [
        `Worker ${workers}`,
        mode,
        mac("worker", token),
        admin.id,
        iso(w.createdAt ?? h.now()),
        w.revoked ? iso(h.now()) : null,
      ],
    );
    return { id: /** @type {string} */ (rows[0].id), token, mode };
  }

  let jobs = 0;
  /**
   * A job planted by SQL, queued and due by default.
   * @param {{ org?: { orgId: string, projectId: string }, kind?: string, payload?: unknown, priority?: number, cap?: number, maxAttempts?: number, attempts?: number, runAfter?: number, key?: string }} [j]
   */
  async function addJob(j = {}) {
    jobs += 1;
    const org = j.org ?? owner;
    const rows = await h.sql(
      "insert into jobs (org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at) values ($1, $2, $3, $4::jsonb, 'queued', $5, $6::timestamptz, $7, $8, $9, $10, $11::timestamptz) returning id",
      [
        org.orgId,
        org.projectId,
        j.kind ?? "interview_turn",
        JSON.stringify(j.payload ?? payload()),
        j.priority ?? 100,
        iso(j.runAfter ?? h.now()),
        j.attempts ?? 0,
        j.maxAttempts ?? 3,
        j.cap ?? 1.5,
        j.key ?? `test:${jobs}`,
        iso(h.now()),
      ],
    );
    return /** @type {string} */ (rows[0].id);
  }

  /**
   * A POST to a worker route with the bearer token of a worker (no Origin, no cookie).
   * @param {string} path
   * @param {{ token?: string | null, body?: unknown, ip?: string, type?: string | null, headers?: Record<string, string> }} [c]
   */
  function wcall(path, c = {}) {
    /** @type {Record<string, string>} */
    const headers = { ...c.headers };
    if (c.token) headers.authorization = `Bearer ${c.token}`;
    return h.call("POST", path, {
      origin: null,
      cookie: null,
      csrf: null,
      headers,
      body: c.body === undefined ? {} : c.body,
      ip: c.ip ?? "203.0.113.50",
      type: c.type,
    });
  }

  /**
   * A claim of a worker; its lease (token and epoch) and job id when it answers 200.
   * @param {{ token: string }} w
   * @param {unknown} [body]
   */
  async function claim(w, body = CLAIM) {
    const r = await wcall("/api/worker/claim", { token: w.token, body });
    return {
      r,
      id: r.status === 200 ? /** @type {string} */ (r.json.job.id) : null,
      lease:
        r.status === 200
          ? { lease_token: r.json.lease_token, epoch: r.json.epoch }
          : null,
    };
  }

  /** @param {string} id */
  const job = async (id) =>
    (
      await h.sql(
        "select status, attempts, lease_epoch, lease_worker_id, lease_token_hash, lease_expires_at, run_after, error_category, result, demo, finished_at from jobs where id = $1",
        [id],
      )
    )[0];
  /** The spend rows of a job: their count, total (6 decimals) and rows. @param {string} id */
  async function ledger(id) {
    const rows = await h.sql(
      "select ref, epoch, mode, model, usd::text as usd from spend_ledger where job_id = $1 order by ref",
      [id],
    );
    const total = await h.sql(
      "select coalesce(sum(usd), 0)::numeric(12, 6)::text as s from spend_ledger where job_id = $1",
      [id],
    );
    return { n: rows.length, total: /** @type {string} */ (total[0].s), rows };
  }
  /** A spend row booked by SQL (an earlier attempt's spend). */
  const seedSpend = (
    /** @type {string} */ jobId,
    /** @type {string} */ ref,
    /** @type {number} */ usd,
    /** @type {number} */ epoch = 1,
    org = owner,
  ) =>
    h.sql(
      "insert into spend_ledger (org_id, project_id, job_id, epoch, ref, mode, model, usd, accounted, tokens, created_at) values ($1, $2, $3, $4, $5, 'api', 'claude-sonnet-5-5', $6, 'reported', '{}'::jsonb, $7::timestamptz)",
      [org.orgId, org.projectId, jobId, epoch, ref, usd, iso(h.now())],
    );
  /** The count of a worker in the current window of 600 a minute (its rate_limits row). @param {string} workerId */
  async function workerCount(workerId) {
    const windowStart = Math.floor(h.now() / 60000) * 60000;
    const rows = await h.sql(
      "select count from rate_limits where key = $1 and window_start = $2::timestamptz",
      [mac("rl", `worker\u0000${workerId}`), iso(windowStart)],
    );
    return rows.length === 0 ? 0 : Number(rows[0].count);
  }
  /** The row counts and the sha256 of the rows of every table but rate_limits. */
  const state = async () => ({
    counts: Object.fromEntries(
      Object.entries(await h.counts()).filter(([k]) => k !== "rate_limits"),
    ),
    digest: await h.digest(KEPT),
  });
  /** Turns the kill switch on (as the owner role: the app role cannot write platform_settings). @param {string} value a JSON text */
  const killSwitch = (value = "true") =>
    asOwner(
      h,
      `insert into platform_settings (key, value) values ('kill_switch', '${value}'::jsonb) on conflict (key) do update set value = excluded.value`,
    );

  return {
    h,
    admin,
    owner,
    customer,
    mac,
    iso,
    addCustomer,
    addWorker,
    addJob,
    wcall,
    claim,
    job,
    ledger,
    seedSpend,
    workerCount,
    state,
    killSwitch,
  };
}

/** @typedef {Awaited<ReturnType<typeof jobsWorld>>} JobsWorld */
