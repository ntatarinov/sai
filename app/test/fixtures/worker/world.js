import crypto from "node:crypto";
import { KINDS } from "../../../public/shared/ai/schemas.js";
import { createApp } from "../../../server/app.js";
import { createDb, DbError } from "../../../server/db/index.js";
import { withPlatform } from "../../../server/db/tx.js";
import { enqueue } from "../../../server/services/jobs.js";
import { createClient } from "../../../worker/client.js";
import { createLog } from "../../../worker/log.js";
import { createWorker } from "../../../worker/loop.js";
import { fastHasher } from "../auth.js";
import { migrationList, migratedPglite } from "../db.js";

// The app of REQ-118 in-process for the loop tests of REQ-119 (int/worker-loop.test.js; the code design M2WORK,
// 7.2 c2 and c6; no test here): createApp on a migrated PGlite with the worker routes, an owner organisation and
// its project planted by SQL, worker tokens planted as their HMAC, jobs enqueued by the real service. The worker
// loop runs against it through the real client, whose fetch is app.request (no port, no network), with one virtual
// clock shared by the app and the worker: a wait of the worker moves the app's clock too.

const TS = "2026-11-30T08:00:00Z";
const USER = "d1000000-0000-4000-8000-000000000001";
const OWNER = "d2000000-0000-4000-8000-000000000001";
const PASSWORD_HASH = `scrypt$17$8$1$${"A".repeat(22)}$${"A".repeat(86)}`;

/**
 * @param {import("node:test").TestContext} t
 * @param {{ allowFake?: boolean }} [o] ALLOW_FAKE=1 with NODE_ENV=test on the app
 */
export async function workerWorld(t, o = {}) {
  const raw = await migratedPglite();
  t.after(() => raw.close());
  const sql = (
    /** @type {string} */ text,
    /** @type {unknown[]} */ params = [],
  ) =>
    raw.transaction(async (/** @type {any} */ c) => {
      await c.query("set local role sai_app");
      await c.query("select set_config('app.role', 'platform', true)");
      return (await c.query(text, params)).rows;
    });
  const pepper = crypto.randomBytes(32);
  const mac = (/** @type {string} */ label, /** @type {string} */ text) =>
    crypto
      .createHmac("sha256", pepper)
      .update(`${label}\0${text}`, "utf8")
      .digest("hex");
  const clock = { now: Date.UTC(2026, 10, 30, 9, 0, 0) };
  /** While true, the database of the app is down: every call rejects as an adapter does (E_DB_DOWN: 503 db_unavailable). */
  const down = { on: false };
  const refusedDb = () => Promise.reject(new DbError("E_DB_DOWN"));
  const adapter = {
    query: (/** @type {string} */ s, /** @type {unknown[]} */ p) =>
      down.on ? refusedDb() : raw.query(s, p),
    exec: (/** @type {string} */ s) => (down.on ? refusedDb() : raw.exec(s)),
    close: async () => {},
    transaction: (/** @type {any} */ fn) =>
      down.on ? refusedDb() : raw.transaction(fn),
  };
  const db = createDb(/** @type {any} */ (adapter));
  const app = createApp({
    config: { siteGate: false, version: "dev" },
    origins: { app: "http://127.0.0.1:1", preview: "http://localhost:1" },
    db,
    site: null,
    migrations: migrationList(),
    log: () => {},
    jobs: { kinds: KINDS, allowFake: o.allowFake === true },
    auth: {
      pepper,
      setupTokenHash: null,
      clock: () => clock.now,
      random: () => 1,
      passwords: fastHasher(),
    },
  });
  await sql(
    "insert into users (id, email, email_norm, display_name, password_hash, is_platform_admin, is_owner_identity, language, created_at) values ($1, 'owner@example.test', 'owner@example.test', 'Owner', $2, true, true, 'ru', $3)",
    [USER, PASSWORD_HASH, TS],
  );
  await sql(
    "insert into orgs (id, name, kind, ai_allowed, created_by, created_at) values ($1, 'Owner', 'owner', true, $2, $3)",
    [OWNER, USER, TS],
  );
  let n = 0;
  const id = (/** @type {string} */ prefix) => {
    n += 1;
    return `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
  };
  /** An organisation of a customer. */
  const customer = async (aiAllowed = true) => {
    const org = id("d3000000");
    await sql(
      "insert into orgs (id, name, kind, ai_allowed, created_by, created_at) values ($1, 'Customer', 'customer', $2, $3, $4)",
      [org, aiAllowed, USER, TS],
    );
    return org;
  };
  /** A project of an organisation. */
  const project = async (/** @type {string} */ org) => {
    const p = id("d4000000");
    await sql(
      "insert into projects (id, org_id, title, language, stage, created_by, created_at, updated_at) values ($1, $2, 'Project', 'ru', 'interview', $3, $4, $4)",
      [p, org, USER, TS],
    );
    return p;
  };
  /** A worker of a mode: its token, its HMAC in the row. */
  const worker = async (/** @type {"api" | "fake"} */ mode) => {
    const token = `swk_${crypto.randomBytes(32).toString("base64url")}`;
    const wid = id("d5000000");
    await sql(
      "insert into workers (id, name, mode, isolation, token_hash, created_by, created_at) values ($1, $2, $3, 'host', $4, $5, $6)",
      [wid, `Worker ${n}`, mode, mac("worker", token), USER, TS],
    );
    return { id: wid, token };
  };
  /**
   * A queued interview turn enqueued by the service of the app; answers its id.
   * @param {string} org
   * @param {string} proj
   * @param {{ key: string, idea?: string, questionCount?: number, kind?: string, payload?: unknown }} j a ТЗ draft
   *   (the code design M3IV, guard row G29) takes its kind and payload
   */
  const job = async (org, proj, j) => {
    const out = await withPlatform(db, (/** @type {any} */ q) =>
      enqueue(q, {
        orgId: org,
        projectId: proj,
        kind: j.kind ?? "interview_turn",
        payload: j.payload ?? {
          language: "ru",
          idea: j.idea ?? "Planted idea of the loop",
          quick_facts: { what: "site", whom: "customers", lang: "ru" },
          transcript: [],
          question_count: j.questionCount ?? 0,
        },
        idempotencyKey: j.key,
        now: clock.now,
      }),
    );
    return /** @type {any} */ (out).id ?? out;
  };
  const row = async (/** @type {string} */ key) =>
    (
      await sql(
        "select id, status, demo, result, attempts, lease_epoch, error_category, row_to_json(j)::text as json from jobs j where idempotency_key = $1",
        [key],
      )
    )[0];
  const ledger = (/** @type {string} */ key) =>
    sql(
      "select s.ref, s.usd::text as usd, s.epoch, s.mode, s.model from spend_ledger s join jobs j on j.id = s.job_id where j.idempotency_key = $1 order by s.ref",
      [key],
    );
  /** The fetch of the worker: the request goes to the app in-process. */
  const fetch = /** @type {typeof globalThis.fetch} */ (
    (url, init) =>
      Promise.resolve(
        app.request(String(url), init, { clientIp: "203.0.113.9" }),
      )
  );

  /**
   * Runs a worker loop against the app until it ends; the first claim is sent here, as the start checks do.
   * @param {{ token: string, mode?: "api" | "fake", provider: any, allowFake?: boolean, idle?: number, kinds?: string[], onSleep?: (o: { ms: number, w: any }) => void | Promise<void>, onRequest?: (route: string, w: any) => void | Promise<void>, onStart?: (w: any) => void }} o
   */
  const runWorker = async (o) => {
    /** @type {(string | number)[]} the requests (route names) and the waits (ms) in their order */
    const timeline = [];
    /** @type {{ route: string, at: number, status: number, body: any, hint: number | undefined, sent: any }[]} */
    const calls = [];
    /** @type {any[]} */
    const lines = [];
    /** @type {Map<string, string>} */
    const files = new Map();
    /** @type {{ at: number, ms: number }[]} */
    const waits = [];
    const mode = o.mode ?? "fake";
    const real = createClient({
      baseUrl: "http://127.0.0.1:1",
      token: o.token,
      fetch,
    });
    /** @type {any} */
    const client = {};
    for (const route of [
      "claim",
      "heartbeat",
      "complete",
      "fail",
      "spend",
      "health",
    ])
      client[route] = async (/** @type {any[]} */ ...args) => {
        if (w !== null) await o.onRequest?.(route, w);
        timeline.push(route);
        const at = clock.now;
        const a = await /** @type {any} */ (real)[route](...args);
        calls.push({
          route,
          at,
          status: a.status,
          body: a.body,
          hint: a.nextPollMs,
          sent: args.at(-1) ?? null,
        });
        return a;
      };
    /** @type {any} */
    let w = null;
    const first = await client.claim({
      version: "m2.4",
      kinds: o.kinds ?? ["interview_turn"],
    });
    calls.length = 0;
    timeline.length = 0;
    w = createWorker({
      config: Object.freeze({
        appUrl: "http://127.0.0.1:1",
        mode,
        home: "/var/lib/sai-worker",
        tokenFile: "/run/secrets/sai/worker_token",
        keyFile: null,
        model: null,
        idleExitMin: o.idle ?? 1,
        allowFake: o.allowFake === true,
        test: true,
      }),
      client,
      provider: o.provider,
      providerConfig: Object.freeze({ mode, model: null, apiKey: null }),
      fetch: async () => {
        throw new Error("no outbound call in a loop test");
      },
      clock: () => clock.now,
      timers: {
        sleep: async (
          /** @type {number} */ ms,
          /** @type {AbortSignal} */ signal,
        ) => {
          waits.push({ at: clock.now, ms });
          timeline.push(ms);
          if (o.onSleep) await o.onSleep({ ms, w });
          await new Promise((r) => setImmediate(r));
          if (!signal.aborted) clock.now += ms;
          if (waits.length > 20000)
            throw new Error("the loop waited over 20 000 times");
        },
      },
      fs: {
        exists: async (/** @type {string} */ p) => files.has(p),
        writeNew: async (
          /** @type {string} */ p,
          /** @type {string} */ text,
        ) => {
          if (files.has(p))
            throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
          files.set(p, text);
        },
        rename: async (/** @type {string} */ a, /** @type {string} */ b) => {
          files.set(b, /** @type {string} */ (files.get(a)));
          files.delete(a);
        },
      },
      log: createLog(
        (l) => lines.push(JSON.parse(l)),
        () => clock.now,
      ),
      verifyGuard: async () => null,
      firstClaim: first,
    });
    o.onStart?.(w);
    const code = await w.run();
    const unbooked = [...files.entries()]
      .filter(([p]) => /\/logs\/unbooked-[^/]+\.json$/.test(p))
      .map(([, text]) => ({ text, json: JSON.parse(text) }));
    return {
      code,
      first,
      calls,
      timeline,
      lines,
      waits,
      unbooked,
      events: lines.map((l) => l.event + (l.code ? `:${l.code}` : "")),
      n: (/** @type {string} */ route) =>
        calls.filter((c) => c.route === route).length,
    };
  };

  /** A worker request sent straight to the app (another worker of the same queue). */
  const call = async (
    /** @type {string} */ path,
    /** @type {string} */ token,
    /** @type {unknown} */ body,
  ) => {
    const res = await app.request(
      `http://127.0.0.1:1${path}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      },
      { clientIp: "203.0.113.10" },
    );
    const text = await res.text();
    return { status: res.status, json: text === "" ? null : JSON.parse(text) };
  };

  return {
    app,
    sql,
    clock,
    mac,
    OWNER,
    down,
    customer,
    project,
    worker,
    job,
    row,
    ledger,
    runWorker,
    fetch,
    call,
  };
}
