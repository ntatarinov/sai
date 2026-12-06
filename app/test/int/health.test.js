import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { test } from "node:test";
import { createFunctionApp } from "../../server/app.js";
import { readConfig } from "../../server/config.js";
import {
  DbError,
  SELFCHECK_DEADLINE_MS,
  toDbError,
} from "../../server/db/index.js";
import { SELFCHECK_SQL } from "../../server/db/selfcheck.js";
import { blank } from "../fixtures/blank.js";
import { APP, standIn } from "../fixtures/helpers.js";
import { appWith, migratedPglite, migrationList } from "../fixtures/db.js";

// REQ-109 criterion 3 (PGlite after the migration).

const KEYS = ["ok", "db", "role", "migrations_pending", "version", "node"];

/** A local port where nothing listens. */
async function refusedPort() {
  const free = net.createServer();
  await new Promise((r) => free.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {net.AddressInfo} */ (free.address()).port;
  await new Promise((r) => free.close(() => r(null)));
  return port;
}

test("HL-1 a healthy answer", async () => {
  const ad = await migratedPglite();
  const r = await appWith({ adapter: ad }).request(
    "http://127.0.0.1:1/api/health",
  );
  assert.equal(r.status, 200);
  assert.match(String(r.headers.get("content-type")), /^application\/json/);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    ok: true,
    db: "ok",
    role: "ok",
    migrations_pending: 0,
    version: "dev",
    node: process.version,
  });
  await ad.close();
});

test("HL-2 the failure answers: down, unsafe, one pending; nothing else leaks", async (t) => {
  const ad = await migratedPglite();
  const down = {
    query: () =>
      Promise.reject(
        Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5"), {
          code: "ECONNREFUSED",
        }),
      ),
    exec: async () => {},
    close: async () => {},
  };
  const silent = {
    query: () => new Promise(() => {}),
    exec: async () => {},
    close: async () => {},
  };
  const unsafe = {
    query: async () => ({ rows: [{ rolsuper: true, rolbypassrls: false }] }),
    exec: async () => {},
    close: async () => {},
  };
  const cases = [
    [down, { db: "down" }],
    [silent, { db: "down" }],
    [unsafe, { role: "unsafe" }],
    [
      ad,
      { migrations_pending: 1 },
      [...migrationList(), { name: "9999_more.sql", sha256: "0".repeat(64) }],
    ],
  ];
  for (const [adapter, want, migrations] of cases) {
    const started = Date.now();
    const r = await appWith({ adapter, migrations }).request(
      "http://127.0.0.1:1/api/health",
    );
    assert.ok(Date.now() - started < 5000);
    assert.equal(r.status, 503);
    const text = await r.text();
    const body = JSON.parse(text);
    assert.deepEqual(Object.keys(body), KEYS);
    assert.equal(body.ok, false);
    for (const [k, v] of Object.entries(want)) assert.equal(body[k], v);
    assert.doesNotMatch(text, /127\.0\.0\.1|ECONNREFUSED|Error|\n\s+at /);
  }
  await ad.close();
  // The real path: the function app with the pg adapter and a DATABASE_URL that holds a user, a planted
  // password, a host and a port, against a refused port and a stand-in that never answers.
  const mark = ["pw", "MARK", "hl"].join("-");
  for (const port of [await refusedPort(), (await standIn(t)).port]) {
    /** @type {string[]} */
    const lines = [];
    const app = await createFunctionApp(
      readConfig({
        DATABASE_URL: `postgres://owner_x:${mark}@127.0.0.1:${port}/d`,
      }),
      { log: (e) => lines.push(JSON.stringify(e)) },
    );
    const started = Date.now();
    const r = await app.request("http://127.0.0.1:1/api/health");
    assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
    assert.equal(r.status, 503);
    const text = await r.text();
    const body = JSON.parse(text);
    assert.deepEqual(Object.keys(body), KEYS);
    assert.equal(body.ok, false);
    assert.equal(body.db, "down");
    for (const bad of [mark, "owner_x", "127.0.0.1", "postgres://"]) {
      assert.ok(!text.includes(bad), `${bad} in ${text}`);
      assert.ok(!lines.join("\n").includes(bad), `${bad} in the log`);
    }
    assert.ok(!text.includes(String(port)), `the port in ${text}`);
    assert.doesNotMatch(text, /ECONNREFUSED|Error|timeout|\n\s+at /);
  }
});

test("HL-3 after each failure the next request is answered and schema_migrations is unchanged", async () => {
  const ad = await migratedPglite();
  const rows = async () =>
    (await ad.query("select name, sha256 from schema_migrations order by name"))
      .rows;
  const before = await rows();
  assert.equal(before.length, migrationList().length);
  // Every failing adapter stands in front of the real database, so a statement of the app would reach it.
  const through = {
    exec: (/** @type {string} */ q) => ad.exec(q),
    close: async () => {},
  };
  const cases = [
    {
      ...through,
      query: () =>
        Promise.reject(
          Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5"), {
            code: "ECONNREFUSED",
          }),
        ),
    },
    { ...through, query: () => new Promise(() => {}) },
    {
      ...through,
      query: (/** @type {string} */ q, /** @type {any[]} */ p) =>
        q === SELFCHECK_SQL
          ? Promise.resolve({ rows: [{ rolsuper: false, rolbypassrls: true }] })
          : ad.query(q, p),
    },
    {
      ...through,
      query: (/** @type {string} */ q, /** @type {any[]} */ p) =>
        ad.query(q, p),
      migrations: [
        ...migrationList(),
        { name: "9999_more.sql", sha256: "0".repeat(64) },
      ],
    },
  ];
  for (const { migrations, ...adapter } of cases) {
    const app = appWith({ adapter, migrations });
    const first = await app.request("http://127.0.0.1:1/api/health");
    assert.equal(first.status, 503);
    const started = Date.now();
    const next = await app.request("http://127.0.0.1:1/api/health");
    assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`);
    assert.equal(next.status, 503);
    assert.deepEqual(Object.keys(await next.json()), KEYS);
    const page = await app.request("http://127.0.0.1:1/");
    assert.equal(page.status, 200);
  }
  assert.deepEqual(await rows(), before);
  await ad.close();
});

test("HL-4 version is APP_VERSION, and dev when it is unset", async () => {
  for (const [env, want] of /** @type {const} */ ([
    [{ APP_VERSION: "abc" }, "abc"],
    [{}, "dev"],
  ])) {
    const ad = await migratedPglite();
    const app = await createFunctionApp(readConfig(env), {
      adapter: ad,
      log: () => {},
    });
    const r = await app.request("http://127.0.0.1:1/api/health");
    assert.equal(r.status, 200);
    assert.equal((await r.json()).version, want);
    await ad.close();
  }
});

test("HL-5 a Node system code is a lost connection, not a statement error (ARCH-APP-02): toDbError reads EPIPE, EBUSY and ECONNRESET as E_DB_DOWN and only a server's SQLSTATE as E_DB_QUERY (but 57P01, 57P02 and 57P03, a server that shuts down or takes no session yet, as E_DB_DOWN: ISS-0172); a health statement that fails with EPIPE answers db down", async () => {
  /** A socket error of Node as the pg client throws it. @param {string} code */
  const sys = (code) =>
    Object.assign(new Error(`write ${code}`), {
      code,
      errno: -32,
      syscall: "write",
    });
  /** A server error as pg and PGlite throw it. @param {string} code */
  const server = (code) =>
    Object.assign(new Error("a server error"), { code, severity: "ERROR" });
  for (const [err, code, sqlstate] of /** @type {const} */ ([
    [sys("EPIPE"), "E_DB_DOWN", null],
    [sys("EBUSY"), "E_DB_DOWN", null],
    [sys("EPERM"), "E_DB_DOWN", null],
    [sys("ECONNRESET"), "E_DB_DOWN", null],
    [sys("ETIMEDOUT"), "E_DB_DOWN", null],
    [{ code: "EPIPE" }, "E_DB_DOWN", null],
    [server("08006"), "E_DB_DOWN", null],
    [new Error("Connection terminated unexpectedly"), "E_DB_DOWN", null],
    [null, "E_DB_DOWN", null],
    // ISS-0172: the server shuts down or takes no session yet: a lost connection, not a statement error.
    [server("57P01"), "E_DB_DOWN", null],
    [server("57P02"), "E_DB_DOWN", null],
    [server("57P03"), "E_DB_DOWN", null],
    // R149-7: the two timeouts that end the session from the server side.
    [server("57P05"), "E_DB_DOWN", null],
    [server("25P03"), "E_DB_DOWN", null],
    [server("25P02"), "E_DB_QUERY", "25P02"],
    [{ code: "57P01" }, "E_DB_DOWN", null],
    [server("57P04"), "E_DB_QUERY", "57P04"],
    [server("57014"), "E_DB_QUERY", "57014"],
    [server("42P01"), "E_DB_QUERY", "42P01"],
    [server("P0001"), "E_DB_QUERY", "P0001"],
    [{ code: "23505" }, "E_DB_QUERY", "23505"],
    [{ code: "XX000" }, "E_DB_QUERY", "XX000"],
  ])) {
    const out = toDbError(err);
    const label = JSON.stringify(/** @type {any} */ (err)?.code ?? err);
    assert.ok(out instanceof DbError, label);
    assert.equal(out.code, code, label);
    assert.equal(out.sqlstate, sqlstate, label);
    assert.doesNotMatch(out.message, /EPIPE|write|server error/, label);
  }
  // The PGlite adapter's own server error keeps its state.
  const ad = await migratedPglite();
  await assert.rejects(
    ad.query("select * from no_such_table"),
    (/** @type {any} */ e) =>
      e instanceof DbError && e.code === "E_DB_QUERY" && e.sqlstate === "42P01",
  );
  await ad.close();
  // The health route: the selfcheck answers, then the connection breaks (the adapter maps its error as pg.js does).
  const broken = {
    query: async (/** @type {string} */ q) => {
      if (q === SELFCHECK_SQL)
        return { rows: [{ rolsuper: false, rolbypassrls: false }] };
      throw toDbError(sys("EPIPE"));
    },
    exec: async () => {},
    close: async () => {},
  };
  const r = await appWith({ adapter: broken }).request(
    "http://127.0.0.1:1/api/health",
  );
  assert.equal(r.status, 503);
  const body = await r.json();
  assert.deepEqual(Object.keys(body), KEYS);
  assert.equal(body.ok, false);
  assert.equal(body.db, "down");
  assert.equal(body.migrations_pending, null);
});

test("HL-6 the 4000 ms deadline of the health check is one constant, SELFCHECK_DEADLINE_MS of db/index.js (ISS-0136, ARCH-APP-06): health.js, node-main.js and app.js import it, and no other code of server/ or api/ holds the number", () => {
  assert.equal(SELFCHECK_DEADLINE_MS, 4000);
  /** @param {string} rel @returns {string[]} */
  const walk = (rel) =>
    fs
      .readdirSync(path.join(APP, rel), { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? d.name === "vendor"
            ? []
            : walk(`${rel}/${d.name}`)
          : d.name.endsWith(".js")
            ? [`${rel}/${d.name}`]
            : [],
      );
  const read = (/** @type {string} */ rel) =>
    fs.readFileSync(path.join(APP, rel), "utf8");
  const files = [...walk("server"), ...walk("api")];
  assert.ok(
    files.includes("server/node-main.js") && files.includes("api/index.js"),
  );
  /** @type {string[]} */
  const found = [];
  for (const f of files) {
    // Comments and strings are blanked: a comment that names the number is not a second constant.
    const code = blank(read(f));
    for (const m of code.matchAll(/\b4_?000\b/g))
      found.push(`${f}:${code.slice(0, m.index).split("\n").length}`);
  }
  // The two constants of db/index.js: SELFCHECK_DEADLINE_MS and TX_DEADLINE_MS (the request transaction of the
  // code design M2AUTH, 4.5.2, another deadline); nothing else.
  assert.deepEqual(
    found.map((p) => p.split(":")[0]),
    ["server/db/index.js", "server/db/index.js"],
    found.join(", "),
  );
  for (const f of [
    "server/routes/health.js",
    "server/node-main.js",
    "server/app.js",
  ]) {
    const code = blank(read(f), true);
    assert.match(
      code,
      /import\s*\{[^}]*\bSELFCHECK_DEADLINE_MS\b[^}]*\}\s*from\s*"(?:\.\.?\/)+db\/index\.js"/,
      f,
    );
    assert.ok(
      (code.match(/\bSELFCHECK_DEADLINE_MS\b/g) ?? []).length >= 2,
      `${f} uses the constant`,
    );
    assert.doesNotMatch(code, /\bHEALTH_DEADLINE_MS\b/, f);
  }
});

test("HL-7 a server that shuts down or takes no session yet (57P01 admin_shutdown, 57P02 crash_shutdown, 57P03 cannot_connect_now) is a lost connection (ISS-0172): a health statement that fails with one of them answers 503 db down, while a statement error (42P01) still answers db ok", async () => {
  /** A server error as pg throws it. @param {string} code */
  const server = (code) =>
    Object.assign(new Error("a server error"), { code, severity: "FATAL" });
  /** The app over an adapter whose selfcheck answers and whose next statement fails with the state. @param {string} code */
  const failing = (code) => ({
    query: async (/** @type {string} */ q) => {
      if (q === SELFCHECK_SQL)
        return { rows: [{ rolsuper: false, rolbypassrls: false }] };
      throw toDbError(server(code));
    },
    exec: async () => {},
    close: async () => {},
  });
  for (const code of ["57P01", "57P02", "57P03"]) {
    const r = await appWith({ adapter: failing(code) }).request(
      "http://127.0.0.1:1/api/health",
    );
    assert.equal(r.status, 503, code);
    const body = await r.json();
    assert.deepEqual(Object.keys(body), KEYS);
    assert.equal(body.ok, false, code);
    assert.equal(body.db, "down", code);
    assert.equal(body.role, "unknown", code);
    assert.equal(body.migrations_pending, null, code);
  }
  // The contrast: a statement error of a server that answers is db ok.
  const r = await appWith({ adapter: failing("42P01") }).request(
    "http://127.0.0.1:1/api/health",
  );
  assert.equal(r.status, 503);
  const body = await r.json();
  assert.equal(body.ok, false);
  assert.equal(body.db, "ok");
});
