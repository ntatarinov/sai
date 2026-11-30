import assert from "node:assert/strict";
import { test } from "node:test";
import { CLAIM, jobsWorld } from "../fixtures/jobs.js";

// REQ-118 criterion 3 (the code design M2WORK, 4.4.3 rows A1-A3, 4.6.1, C5; 7.1 c3): the worker tokens of the
// admin section. The token is shown once and kept only as its HMAC (computed here from the harness pepper), the
// audit rows carry the mode and the re-auth id and no form of the token, every refusal leaves workers, audit_log
// and the re-auth token as they were, and a revoked token answers 401 on the next claim.

const TOKEN = /^swk_[A-Za-z0-9_-]{43}$/;

/**
 * A world with the platform admin signed in.
 * @param {import("node:test").TestContext} t
 */
async function adminWorld(t) {
  const w = await jobsWorld(t);
  const admin = await w.h.signIn(w.admin);
  /** @param {unknown} body @param {string | null} [reauth] */
  const create = async (body, reauth) =>
    w.h.call("POST", "/api/admin/workers", {
      as: admin,
      body,
      reauth:
        reauth === undefined
          ? await w.h.reauthToken(admin, "worker_token")
          : reauth,
    });
  /** @param {string} id @param {string | null} [reauth] */
  const revoke = async (id, reauth) =>
    w.h.call("DELETE", `/api/admin/workers/${id}`, {
      as: admin,
      body: {},
      reauth:
        reauth === undefined
          ? await w.h.reauthToken(admin, "worker_token")
          : reauth,
    });
  /** The tables a refused admin call must not change, and the re-auth tokens. */
  const kept = async () => ({
    counts: await w.h.counts(),
    digest: await w.h.digest(["workers", "audit_log", "reauth_tokens"]),
  });
  return { w, admin, create, revoke, kept };
}

/** Every form of a token the tests look for: the text, the hex and base64 forms of the text and of its 32 bytes. @param {string} token */
const formsOf = (token) => {
  const bytes = Buffer.from(token.slice(4), "base64url");
  const text = Buffer.from(token, "utf8");
  return [
    token,
    token.slice(4),
    text.toString("hex"),
    text.toString("base64url"),
    text.toString("base64"),
    bytes.toString("hex"),
    bytes.toString("base64"),
  ];
};

test("WK-1 create with a worker_token re-auth token answers 201 with the token of the form swk_ and 43 signs, Cache-Control no-store, isolation host, in mode api and fake", async (t) => {
  const { create } = await adminWorld(t);
  for (const mode of ["api", "fake"]) {
    const r = await create({ name: `The ${mode} worker`, mode });
    assert.equal(r.status, 201, r.text);
    assert.deepEqual(Object.keys(r.json).sort(), [
      "id",
      "isolation",
      "mode",
      "token",
    ]);
    assert.match(r.json.token, TOKEN);
    assert.match(r.json.id, /^[0-9a-f-]{36}$/);
    assert.equal(r.json.mode, mode);
    assert.equal(r.json.isolation, "host");
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  // The isolation may be named, and only as host.
  const named = await create({
    name: "Named",
    mode: "fake",
    isolation: "host",
  });
  assert.equal(named.status, 201, named.text);
});

test("WK-2 no table, audit row or log line holds the token in any form; the workers row holds its HMAC; one audit row worker.create with exactly the mode and the re-auth id", async (t) => {
  const { w, create } = await adminWorld(t);
  const r = await create({ name: "Secret keeper", mode: "api" });
  assert.equal(r.status, 201, r.text);
  const token = r.json.token;
  // Every text, character, json and bytea column of every table, read from information_schema at test time.
  const columns = await w.h.sql(
    "select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb', 'json', 'bytea') order by table_name, column_name",
  );
  assert.ok(columns.length > 40, `${columns.length} columns`);
  let read = 0;
  for (const c of columns) {
    const expr =
      c.data_type === "bytea"
        ? `encode(x."${c.column_name}", 'hex')`
        : `x."${c.column_name}"::text`;
    const rows = await w.h.sql(
      `select ${expr} as v from "${c.table_name}" x where x."${c.column_name}" is not null`,
    );
    for (const row of rows) {
      read += 1;
      const v = String(row.v);
      for (const f of formsOf(token))
        assert.ok(
          !v.toLowerCase().includes(f.toLowerCase()),
          `${c.table_name}.${c.column_name}`,
        );
    }
  }
  assert.ok(read > 20, `${read} values read`);
  const stored = await w.h.sql(
    "select token_hash, mode, isolation, created_by from workers where id = $1",
    [r.json.id],
  );
  assert.deepEqual(stored, [
    {
      token_hash: w.mac("worker", token),
      mode: "api",
      isolation: "host",
      created_by: w.admin.id,
    },
  ]);
  const audit = await w.h.sql(
    "select actor_kind, actor_id, action, target_kind, target_id, details from audit_log where action like 'worker.%'",
  );
  assert.equal(audit.length, 1);
  const reauth = await w.h.sql(
    "select id from reauth_tokens where purpose = 'worker_token' and used_at is not null",
  );
  assert.equal(reauth.length, 1);
  assert.deepEqual(audit[0], {
    actor_kind: "admin",
    actor_id: w.admin.id,
    action: "worker.create",
    target_kind: "worker",
    target_id: r.json.id,
    details: { mode: "api", reauth_id: reauth[0].id },
  });
  const logs = JSON.stringify(w.h.logs);
  assert.ok(w.h.logs.length > 0);
  for (const f of formsOf(token)) assert.ok(!logs.includes(f));
  // The token works once made: a claim with it is not a 401.
  const claim = await w.wcall("/api/worker/claim", { token, body: CLAIM });
  assert.equal(claim.status, 204);
});

test("WK-3 a refused create changes no workers or audit row and leaves the re-auth token unspent: a mode or isolation outside the closed sets, a bad name, an unknown key, no or a used re-auth token, a user who is not the admin, no session", async (t) => {
  const { w, admin, create, kept } = await adminWorld(t);
  for (const body of [
    { name: "x", mode: "owner-local" },
    { name: "x", mode: "subscription" },
    { name: "x", mode: "" },
    { name: "x", mode: "API" },
    { name: "x", mode: "fake", isolation: "container" },
    { name: "x", mode: "fake", isolation: "" },
    { name: "", mode: "fake" },
    { name: "я".repeat(61), mode: "fake" },
    { name: 7, mode: "fake" },
    { mode: "fake" },
    { name: "x", mode: "fake", org_id: w.customer.orgId },
    { name: "x", mode: "fake", token_hash: "a".repeat(64) },
  ]) {
    const reauth = await w.h.reauthToken(admin, "worker_token");
    const before = await kept();
    const r = await create(body, reauth);
    assert.equal(r.status, 400, `${JSON.stringify(body)}: ${r.text}`);
    assert.equal(r.text, '{"error":"bad_body"}');
    assert.deepEqual(await kept(), before, JSON.stringify(body));
    // The token was not spent: it still makes a worker.
    const ok = await create({ name: "After", mode: "fake" }, reauth);
    assert.equal(ok.status, 201, `${JSON.stringify(body)} spent the token`);
  }
  // The longest name passes.
  assert.equal(
    (await create({ name: "я".repeat(60), mode: "fake" })).status,
    201,
  );
  // No re-auth token, a token of another purpose, a used one.
  let before = await kept();
  let r = await create({ name: "x", mode: "fake" }, null);
  assert.equal(r.status, 403);
  assert.equal(r.text, '{"error":"reauth_required"}');
  assert.deepEqual(await kept(), before);
  const other = await w.h.reauthToken(admin, "reset_link");
  before = await kept();
  r = await create({ name: "x", mode: "fake" }, other);
  assert.equal(r.status, 403);
  assert.deepEqual(await kept(), before);
  const once = await w.h.reauthToken(admin, "worker_token");
  assert.equal(
    (await create({ name: "First", mode: "fake" }, once)).status,
    201,
  );
  before = await kept();
  r = await create({ name: "Second", mode: "fake" }, once);
  assert.equal(r.status, 403);
  assert.deepEqual(await kept(), before);
  // A signed-in user who is not the admin, and no session: the uniform 404 of an unknown /api address.
  const unknown = await w.h.call("POST", "/api/nothing/here", { body: {} });
  const member = await w.h.signIn(
    await w.h.addUser({ role: "org_owner", orgId: w.customer.orgId }),
  );
  for (const as of [member, null]) {
    before = await kept();
    const res = await w.h.call("POST", "/api/admin/workers", {
      as,
      body: { name: "x", mode: "fake" },
    });
    assert.equal(res.status, 404);
    assert.equal(res.same, unknown.same, as ? "a member" : "no session");
    assert.deepEqual(await kept(), before);
    const list = await w.h.call("GET", "/api/admin/workers", {
      as,
      origin: null,
    });
    assert.equal(list.status, 404);
  }
});

test("WK-4 revoke with a re-auth token answers 200 with revoked_at, writes one audit row worker.revoke, and the next claim with that token answers 401; a second revoke, an unknown id and a text that is no id answer 404 with no row", async (t) => {
  const { w, admin, create, revoke, kept } = await adminWorld(t);
  const made = await create({ name: "Short-lived", mode: "fake" });
  const token = made.json.token;
  assert.equal(
    (await w.wcall("/api/worker/claim", { token, body: CLAIM })).status,
    204,
  );
  w.h.tick(5000);
  const r = await revoke(made.json.id);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    ok: true,
    revoked_at: new Date(w.h.now()).toISOString(),
  });
  const row = await w.h.sql("select revoked_at from workers where id = $1", [
    made.json.id,
  ]);
  assert.equal(new Date(row[0].revoked_at).getTime(), w.h.now());
  const audit = await w.h.sql(
    "select action, target_id, details from audit_log where action = 'worker.revoke'",
  );
  assert.equal(audit.length, 1);
  assert.equal(audit[0].target_id, made.json.id);
  assert.deepEqual(Object.keys(audit[0].details), ["reauth_id"]);
  const claim = await w.wcall("/api/worker/claim", { token, body: CLAIM });
  assert.equal(claim.status, 401);
  assert.equal(claim.text, '{"error":"auth_required"}');
  for (const id of [
    made.json.id,
    "00000000-0000-4000-8000-000000000000",
    "not-an-id",
  ]) {
    const reauth = await w.h.reauthToken(admin, "worker_token");
    const before = await kept();
    const again = await revoke(id, reauth);
    assert.equal(again.status, 404, id);
    assert.equal(again.text, '{"error":"not_found"}');
    assert.deepEqual(await kept(), before, id);
    assert.equal(
      (
        await w.h.sql(
          "select count(*)::int as n from audit_log where action = 'worker.revoke'",
        )
      )[0].n,
      1,
    );
  }
});

test("WK-5 the list names the fields of row A1, newest first, and never the token hash", async (t) => {
  const { w, admin, create } = await adminWorld(t);
  const ids = [];
  for (const name of ["First", "Second", "Third"]) {
    ids.push((await create({ name, mode: "fake" })).json.id);
    w.h.tick(1000);
  }
  const r = await w.h.call("GET", "/api/admin/workers", {
    as: admin,
    origin: null,
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(r.json), ["workers"]);
  assert.deepEqual(
    r.json.workers.map((/** @type {any} */ x) => x.id),
    [...ids].reverse(),
  );
  for (const x of r.json.workers)
    assert.deepEqual(Object.keys(x).sort(), [
      "claude_version",
      "created_at",
      "id",
      "isolation",
      "last_seen_at",
      "mode",
      "name",
      "revoked_at",
      "version",
    ]);
  assert.equal(r.json.workers[0].name, "Third");
  assert.equal(r.json.workers[0].last_seen_at, null);
  assert.ok(!/token|hash/.test(r.text));
});
