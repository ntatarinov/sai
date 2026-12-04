import crypto from "node:crypto";
import { KINDS } from "../../public/shared/ai/schemas.js";
import { createClient } from "../../worker/client.js";
import { createLog } from "../../worker/log.js";
import { createWorker } from "../../worker/loop.js";
import { scriptedProvider } from "../../worker/providers/scripted.js";
import { authHarness } from "./auth.js";
import { addProject, asOwner } from "./m23.js";

// Shared helpers of the tests of REQ-122 and REQ-123 (the AI interview and the ТЗ versions; the code design M3IV,
// section 7), no test here. A world is the harness of fixtures/auth.js (a migrated PGlite, the app with its real
// route table, an injected clock and pepper, ALLOW_FAKE on the app so a fake worker may take a customer's job) with
// the platform admin, organisation A (ai_allowed) with an org_owner, an org_admin, a member and a viewer, organisation
// B (ai_allowed) with an org_owner and a member, and organisation C (ai_allowed false) with an org_owner, every one
// signed in. Projects and workers are planted by plain SQL, the interview and the ТЗ go through the real routes, a
// worker claims and completes over HTTP with the real scripted provider or a result of the test, and `runLoop` runs
// the real worker loop (app/worker/loop.js) against the app in-process. The oracles are the test's own: the HMAC of a
// worker token computed here, the expected answers literals of the tests, the state read by plain SQL.

/**
 * A valid ТЗ body of a Russian project whose every source is its idea version 1 (the context of a planted project).
 */
export const PLANT_BODY = Object.freeze({
  title: "Сайт кофейни",
  summary: "Сайт-визитка для кофейни у дома.",
  language: "ru",
  goals: [{ id: "G1", text: "Гости находят меню", source_refs: ["idea:v1"] }],
  users_roles: [
    { id: "R1", name: "Гость", needs: "Видеть меню", source_refs: ["idea:v1"] },
  ],
  features: [
    {
      id: "F1",
      title: "Меню",
      description: "Список напитков",
      priority: "must",
      acceptance: ["Видны все напитки"],
      source_refs: ["idea:v1"],
    },
  ],
  screens: [
    {
      id: "S1",
      title: "Главная",
      purpose: "Первое, что видит гость",
      elements: ["Меню"],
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

/** The sha256 of the canonical JSON of a value, written here (keys sorted at every level; node:crypto). */
export function ownSpecSha(/** @type {unknown} */ v) {
  /** @param {unknown} x @returns {string} */
  const c = (x) =>
    Array.isArray(x)
      ? `[${x.map(c).join(",")}]`
      : x !== null && typeof x === "object"
        ? `{${Object.keys(x)
            .sort((p, q) => (p < q ? -1 : p > q ? 1 : 0))
            .map((k) => `${JSON.stringify(k)}:${c(/** @type {any} */ (x)[k])}`)
            .join(",")}}`
        : JSON.stringify(x);
  return crypto.createHash("sha256").update(c(v), "utf8").digest("hex");
}

/**
 * Plants by SQL (platform settings) the state of a project of an organisation that a route of the interview or the
 * ТЗ needs to answer 2xx (the guard rows G4, G20, G21 of the code design M3IV): "draft" (nothing; the start),
 * "question" (an active interview with question 1 open: I1, I3, I4), "failed_turn" (an active interview whose job of
 * question 1 failed: I5), "failed_draft" (an ended interview whose draft job failed: T6), "spec" (version 1 of the
 * AI with PLANT_BODY at the stage spec: T1-T5). The organisation must allow AI for the routes that enqueue.
 * @param {(text: string, params?: unknown[]) => Promise<any[]>} sql
 * @param {{ orgId: string, projectId: string, userId: string, at: string, state: "draft" | "question" | "failed_turn" | "failed_draft" | "spec" }} o
 * @returns {Promise<{ interviewId: string | null, body: unknown, sha256: string }>}
 */
export async function plantIvState(sql, o) {
  const sha256 = ownSpecSha(PLANT_BODY);
  if (o.state === "draft")
    return { interviewId: null, body: PLANT_BODY, sha256 };
  const done = o.state === "failed_draft" || o.state === "spec";
  await sql("update projects set stage = $1 where id = $2", [
    o.state === "spec" ? "spec" : "interview",
    o.projectId,
  ]);
  const [iv] = await sql(
    "insert into interviews (org_id, project_id, status, question_count, end_reason, created_by, created_at, finished_at) values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz) returning id",
    [
      o.orgId,
      o.projectId,
      done ? "done" : "active",
      o.state === "question" ? 1 : 0,
      done ? "user" : null,
      o.userId,
      o.at,
      done ? o.at : null,
    ],
  );
  /** @param {string} kind @param {string} status @param {string} key @param {unknown} result */
  const job = async (kind, status, key, result = null) =>
    /** @type {string} */ (
      (
        await sql(
          "insert into jobs (org_id, project_id, kind, payload, status, priority, run_after, attempts, max_attempts, cap_usd, idempotency_key, created_at, finished_at, result, error_category) values ($1, $2, $3, '{}'::jsonb, $4, 100, $5::timestamptz, 1, 3, 1, $6, $5::timestamptz, $5::timestamptz, $7::jsonb, $8) returning id",
          [
            o.orgId,
            o.projectId,
            kind,
            status,
            o.at,
            key,
            result === null ? null : JSON.stringify(result),
            status === "failed" ? "refused" : null,
          ],
        )
      )[0].id
    );
  if (o.state === "question") {
    const j = await job("interview_turn", "done", `turn:${iv.id}:1:1`, {
      kind: "question",
      text: "Кто ваши гости?",
      options: ["Соседи", "Туристы"],
    });
    await sql(
      "insert into interview_turns (org_id, interview_id, seq, kind, body, job_id, demo, created_by, created_at) values ($1, $2, 1, 'question', $3::jsonb, $4, true, null, $5::timestamptz)",
      [
        o.orgId,
        iv.id,
        JSON.stringify({
          text: "Кто ваши гости?",
          options: ["Соседи", "Туристы"],
        }),
        j,
        o.at,
      ],
    );
  } else if (o.state === "failed_turn")
    await job("interview_turn", "failed", `turn:${iv.id}:1:1`);
  else if (o.state === "failed_draft")
    await job("spec_draft", "failed", `draft:${o.projectId}:${iv.id}`);
  else {
    const j = await job(
      "spec_draft",
      "done",
      `draft:${o.projectId}:${iv.id}`,
      PLANT_BODY,
    );
    await sql(
      "insert into spec_versions (org_id, project_id, version, parent_version, author_kind, body, sha256, demo, reason, interview_id, job_id, created_by, created_at) values ($1, $2, 1, null, 'ai', $3::jsonb, $4, true, null, $5, $6, null, $7::timestamptz)",
      [
        o.orgId,
        o.projectId,
        JSON.stringify(PLANT_BODY),
        sha256,
        iv.id,
        j,
        o.at,
      ],
    );
  }
  return { interviewId: iv.id, body: PLANT_BODY, sha256 };
}

/**
 * The route state and the request of each tenant route of M3IV for a write actor: the state plantIvState makes, the
 * path after the project id, and the body that the route takes with 2xx.
 * @type {Readonly<Record<string, { state: "draft" | "question" | "failed_turn" | "failed_draft" | "spec", rest: string, body?: unknown, owner?: boolean }>>}
 */
export const IV_ROUTES = Object.freeze({
  "GET /api/projects/:id/interview": { state: "question", rest: "/interview" },
  "POST /api/projects/:id/interview/start": {
    state: "draft",
    rest: "/interview/start",
    body: {},
  },
  "POST /api/projects/:id/interview/answer": {
    state: "question",
    rest: "/interview/answer",
    body: { question: 1, answer: { kind: "dont_know" } },
  },
  "POST /api/projects/:id/interview/finish": {
    state: "question",
    rest: "/interview/finish",
    body: {},
  },
  "POST /api/projects/:id/interview/retry": {
    state: "failed_turn",
    rest: "/interview/retry",
    body: {},
  },
  "GET /api/projects/:id/specs": { state: "spec", rest: "/specs" },
  "GET /api/projects/:id/specs/:v": { state: "spec", rest: "/specs/1" },
  "GET /api/projects/:id/specs/:v/diff/:from": {
    state: "spec",
    rest: "/specs/1/diff/1",
  },
  "POST /api/projects/:id/specs": {
    state: "spec",
    rest: "/specs",
    body: {
      base_version: 1,
      body: { ...PLANT_BODY, title: "Сайт кофейни у дома" },
      reason: "Уточнили название",
    },
  },
  "POST /api/projects/:id/specs/:v/approve": {
    state: "spec",
    rest: "/specs/1/approve",
    body: { sha256: ownSpecSha(PLANT_BODY) },
    owner: true,
  },
  "POST /api/projects/:id/specs/retry": {
    state: "failed_draft",
    rest: "/specs/retry",
    body: {},
  },
});

/** The start of the injected clock of a world. */
export const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);

/** The tables a refusal must leave as they were: every business table (not the sessions or the rate counts). */
export const IV_TABLES = Object.freeze([
  "approvals",
  "audit_log",
  "idea_versions",
  "interview_turns",
  "interviews",
  "jobs",
  "org_members",
  "orgs",
  "projects",
  "spec_versions",
  "spend_ledger",
  "users",
  "workers",
]);

/** A spend entry of a mode. */
export const spendEntry = (
  /** @type {string} */ ref,
  /** @type {number} */ usd,
  mode = "api",
) => ({
  ref,
  mode,
  model: mode === "api" ? "claude-sonnet-5-5" : "scripted",
  usd,
  accounted: "reported",
  tokens: mode === "api" ? { input: 10, output: 5 } : {},
});

/**
 * @param {import("node:test").TestContext} t
 * @param {{ wrap?: (raw: any) => any, txDeadlineMs?: number }} [o]
 */
export async function ivWorld(t, o = {}) {
  const h = await authHarness(t, {
    clock: T0,
    jobs: { allowFake: true },
    wrap: o.wrap,
    txDeadlineMs: o.txDeadlineMs,
  });
  const admin = await h.signIn(await h.setup());
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
  const mac = (/** @type {string} */ label, /** @type {string} */ text) =>
    crypto
      .createHmac("sha256", h.pepper)
      .update(`${label}\u0000${text}`, "utf8")
      .digest("hex");
  const org = async (/** @type {string} */ name, ai = true) =>
    /** @type {string} */ (
      (
        await h.sql(
          "insert into orgs (name, kind, ai_allowed) values ($1, 'customer', $2) returning id",
          [name, ai],
        )
      )[0].id
    );
  let users = 0;
  const user = async (
    /** @type {string} */ orgId,
    /** @type {string} */ role,
  ) => {
    users += 1;
    return h.signIn(
      await h.addUser({
        role,
        orgId,
        email: `${role.replace("_", "-")}${users}@example.test`,
        name: `${role} ${users}`,
      }),
    );
  };
  const A = await org("Organisation A");
  const B = await org("Organisation B");
  const C = await org("Organisation C", false);
  const a = {
    orgId: A,
    owner: await user(A, "org_owner"),
    admin: await user(A, "org_admin"),
    member: await user(A, "member"),
    viewer: await user(A, "viewer"),
  };
  const b = {
    orgId: B,
    owner: await user(B, "org_owner"),
    member: await user(B, "member"),
  };
  const c = { orgId: C, owner: await user(C, "org_owner") };

  /**
   * A project of an organisation planted by SQL (stage draft, one idea version, its quick facts).
   * @param {{ orgId: string }} of
   * @param {{ id: string }} by
   * @param {{ language?: "ru" | "en", stage?: string, idea?: string, versions?: Array<{ text: string, reason?: string }> }} [p]
   */
  async function project(of, by, p = {}) {
    const language = p.language ?? "ru";
    const { id } = await addProject(h, {
      orgId: of.orgId,
      createdBy: by.id,
      language,
      stage: p.stage ?? "draft",
      versions: p.versions ?? [
        { text: p.idea ?? "Сайт-визитка кофейни у дома с меню и картой." },
      ],
      quickFacts: { what: "site", whom: "customers", lang: language },
    });
    return id;
  }

  let workers = 0;
  /** A worker planted by SQL: its token and id. @param {"api" | "fake"} [mode] */
  async function addWorker(mode = "fake") {
    workers += 1;
    const token = `swk_${crypto.randomBytes(32).toString("base64url")}`;
    const rows = await h.sql(
      "insert into workers (name, mode, isolation, token_hash, created_by, created_at) values ($1, $2, 'host', $3, $4, $5::timestamptz) returning id",
      [`Worker ${workers}`, mode, mac("worker", token), admin.id, iso(h.now())],
    );
    return { id: /** @type {string} */ (rows[0].id), token, mode };
  }

  /** @param {string} path @param {{ token: string }} w @param {unknown} body */
  const wcall = (path, w, body) =>
    h.call("POST", path, {
      origin: null,
      cookie: null,
      csrf: null,
      headers: { authorization: `Bearer ${w.token}` },
      body,
      ip: "203.0.113.50",
    });
  /**
   * A claim of both kinds; null on 204.
   * @param {{ token: string }} w
   * @param {string[]} [kinds]
   */
  async function claim(w, kinds = ["interview_turn", "spec_draft"]) {
    const r = await wcall("/api/worker/claim", w, { version: "m3.0", kinds });
    if (r.status === 204) return null;
    if (r.status !== 200) throw new Error(`claim ${r.status} ${r.text}`);
    return {
      id: /** @type {string} */ (r.json.job.id),
      kind: /** @type {string} */ (r.json.job.kind),
      attempt: /** @type {number} */ (r.json.job.attempt),
      payload: r.json.job.payload,
      lease: /** @type {string} */ (r.json.lease_token),
      epoch: /** @type {number} */ (r.json.epoch),
    };
  }
  /** @param {{ token: string }} w @param {any} cl @param {unknown} result @param {boolean} demo @param {unknown[]} spend */
  const complete = (w, cl, result, demo, spend) =>
    wcall(`/api/worker/jobs/${cl.id}/complete`, w, {
      lease_token: cl.lease,
      epoch: cl.epoch,
      result,
      demo,
      spend,
    });
  /** @param {{ token: string }} w @param {any} cl @param {string} category @param {unknown[]} spend */
  const fail = (w, cl, category, spend = []) =>
    wcall(`/api/worker/jobs/${cl.id}/fail`, w, {
      lease_token: cl.lease,
      epoch: cl.epoch,
      category,
      spend,
    });
  /** @param {{ token: string }} w @param {any} cl @param {unknown[]} spend */
  const spendPost = (w, cl, spend) =>
    wcall(`/api/worker/jobs/${cl.id}/spend`, w, { epoch: cl.epoch, spend });
  /** The real scripted provider on a claimed job. @param {any} cl */
  const scripted = (cl) =>
    scriptedProvider.run(
      { id: cl.id, kind: cl.kind, payload: cl.payload, attempt: cl.attempt },
      { signal: new AbortController().signal, kinds: KINDS },
    );
  /**
   * One job of the queue by a fake worker and the scripted provider.
   * @param {{ token: string }} w
   * @param {string[]} [kinds]
   */
  async function step(w, kinds) {
    const cl = await claim(w, kinds);
    if (cl === null) return null;
    const out = await scripted(cl);
    const r = await complete(w, cl, out.result, out.demo, out.spend);
    return { cl, out, r };
  }

  // The tenant routes.
  /** @param {string} p @param {any} as */
  const read = async (p, as) =>
    (await h.call("GET", `/api/projects/${p}/interview`, { as, origin: null }))
      .json?.interview;
  /** @param {string} p @param {any} as */
  const start = (p, as) =>
    h.call("POST", `/api/projects/${p}/interview/start`, { as, body: {} });
  /** @param {string} p @param {any} as @param {number} question @param {unknown} answer */
  const answer = (p, as, question, answer) =>
    h.call("POST", `/api/projects/${p}/interview/answer`, {
      as,
      body: { question, answer },
    });
  /** @param {string} p @param {any} as */
  const finish = (p, as) =>
    h.call("POST", `/api/projects/${p}/interview/finish`, { as, body: {} });
  /** @param {string} p @param {any} as */
  const retry = (p, as) =>
    h.call("POST", `/api/projects/${p}/interview/retry`, { as, body: {} });
  /** @param {string} p @param {any} as @param {string} [rest] */
  const specs = (p, as, rest = "") =>
    h.call("GET", `/api/projects/${p}/specs${rest}`, { as, origin: null });
  /** @param {string} p @param {any} as @param {unknown} body */
  const edit = (p, as, body) =>
    h.call("POST", `/api/projects/${p}/specs`, { as, body });
  /** @param {string} p @param {any} as @param {number | string} v @param {unknown} body */
  const approve = (p, as, v, body) =>
    h.call("POST", `/api/projects/${p}/specs/${v}/approve`, { as, body });
  /** @param {string} p @param {any} as */
  const draftRetry = (p, as) =>
    h.call("POST", `/api/projects/${p}/specs/retry`, { as, body: {} });

  /** Answers the open question of a project with its first option; throws unless the answer is 200. @param {string} p @param {any} as */
  async function answerOpen(p, as) {
    const iv = await read(p, as);
    if (iv?.open === null || iv?.open === undefined)
      throw new Error(`no open question: ${JSON.stringify(iv)}`);
    const q = iv.questions[iv.open - 1];
    const r = await answer(p, as, iv.open, {
      kind: "option",
      option: q.options[0],
    });
    if (r.status !== 200) throw new Error(`answer ${r.status} ${r.text}`);
    return r;
  }

  /** A count by plain SQL: `select count(*) from <from>`. @param {string} from @param {unknown[]} [params] */
  const count = async (from, params = []) =>
    Number(
      (await h.sql(`select count(*)::int as n from ${from}`, params))[0].n,
    );
  /** The row counts and the sha256 of every business table. */
  const state = async () => {
    const all = await h.counts();
    return {
      counts: Object.fromEntries(IV_TABLES.map((x) => [x, all[x]])),
      digest: await h.digest(IV_TABLES),
    };
  };
  /** @param {string} p */
  const stageOf = async (p) =>
    /** @type {string} */ (
      (await h.sql("select stage from projects where id = $1", [p]))[0].stage
    );
  /** @param {string} p */
  const interviewOf = async (p) =>
    (
      await h.sql(
        "select id, status, end_reason, question_count, finished_at from interviews where project_id = $1",
        [p],
      )
    )[0] ?? null;
  /** @param {string} p @param {string} [kind] */
  const jobsOf = (p, kind) =>
    h.sql(
      "select id, kind, status, attempts, error_category, idempotency_key, payload, created_at, result, demo from jobs where project_id = $1 and ($2::text is null or kind = $2) order by created_at, idempotency_key",
      [p, kind ?? null],
    );
  /** Plants the organisation's ai_allowed (the owner role writes orgs). @param {string} orgId @param {boolean} on */
  const setAi = (orgId, on) =>
    asOwner(
      h,
      `update orgs set ai_allowed = ${on ? "true" : "false"} where id = '${orgId}'`,
    );

  /**
   * The real worker loop against the app in-process (the client's fetch is app.request, no port), one virtual clock
   * shared by the app and the worker; ends when the loop ends (idle exit by default after `idle` minutes).
   * @param {{ token: string, mode?: "api" | "fake", provider: any, idle?: number, kinds?: string[], providerConfig?: any, outbound?: typeof globalThis.fetch }} lo
   */
  async function runLoop(lo) {
    /** @type {any[]} */
    const lines = [];
    /** @type {{ route: string, status: number, sent: any }[]} */
    const calls = [];
    const mode = lo.mode ?? "fake";
    const fetch = /** @type {typeof globalThis.fetch} */ (
      (url, init) =>
        Promise.resolve(
          h.app.request(String(url), init, { clientIp: "203.0.113.9" }),
        )
    );
    const real = createClient({
      baseUrl: "http://127.0.0.1:1",
      token: lo.token,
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
        const x = await /** @type {any} */ (real)[route](...args);
        calls.push({ route, status: x.status, sent: args.at(-1) ?? null });
        return x;
      };
    const first = await client.claim({
      version: "m2.4",
      kinds: lo.kinds ?? ["interview_turn", "spec_draft"],
    });
    calls.length = 0;
    /** @type {Map<string, string>} */
    const files = new Map();
    const w = createWorker({
      config: Object.freeze({
        appUrl: "http://127.0.0.1:1",
        mode,
        home: "/var/lib/sai-worker",
        tokenFile: "/run/secrets/sai/worker_token",
        keyFile: null,
        model: null,
        idleExitMin: lo.idle ?? 10,
        allowFake: true,
        test: true,
      }),
      client,
      provider: lo.provider,
      providerConfig:
        lo.providerConfig ?? Object.freeze({ mode, model: null, apiKey: null }),
      fetch:
        lo.outbound ??
        (async () => {
          throw new Error("no outbound call in a loop test");
        }),
      clock: () => h.now(),
      timers: {
        sleep: async (
          /** @type {number} */ ms,
          /** @type {AbortSignal} */ signal,
        ) => {
          await new Promise((r) => setImmediate(r));
          if (!signal.aborted) h.tick(ms);
        },
      },
      fs: {
        exists: async (/** @type {string} */ p) => files.has(p),
        writeNew: async (
          /** @type {string} */ p,
          /** @type {string} */ text,
        ) => {
          files.set(p, text);
        },
        rename: async (/** @type {string} */ x, /** @type {string} */ y) => {
          files.set(y, /** @type {string} */ (files.get(x)));
          files.delete(x);
        },
      },
      log: createLog(
        (l) => lines.push({ raw: l, json: JSON.parse(l) }),
        () => h.now(),
      ),
      verifyGuard: async () => null,
      firstClaim: first,
    });
    const code = await w.run();
    return {
      code,
      lines,
      calls,
      n: (/** @type {string} */ route) =>
        calls.filter((x) => x.route === route).length,
    };
  }

  /**
   * A provider of the test: `answers(job)` gives the result of each run (by the job's attempt), demo for a fake
   * worker, one zero spend entry.
   * @param {(job: any) => unknown} answers
   * @param {string[]} [kinds]
   */
  const providerOf = (answers, kinds = ["interview_turn", "spec_draft"]) =>
    Object.freeze({
      code: "scripted",
      mode: "fake",
      kinds: Object.freeze(kinds),
      capabilities: Object.freeze({
        structuredOutput: false,
        tools: false,
        build: false,
      }),
      check: () => null,
      /** @type {any[]} */
      runs: [],
      async run(/** @type {any} */ job) {
        /** @type {any} */ (this).runs.push(job);
        return {
          ok: true,
          result: answers(job),
          demo: true,
          spend: [spendEntry(`test:${job.id}:${job.attempt}`, 0, "fake")],
        };
      },
    });

  return {
    h,
    admin,
    a,
    b,
    c,
    iso,
    mac,
    project,
    addWorker,
    wcall,
    claim,
    complete,
    fail,
    spendPost,
    scripted,
    step,
    read,
    start,
    answer,
    finish,
    retry,
    specs,
    edit,
    approve,
    draftRetry,
    answerOpen,
    count,
    state,
    stageOf,
    interviewOf,
    jobsOf,
    setAi,
    runLoop,
    providerOf,
  };
}

/** @typedef {Awaited<ReturnType<typeof ivWorld>>} IvWorld */
