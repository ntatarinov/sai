import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ConfigError,
  configWarnings,
  readConfig,
} from "../../server/config.js";

// REQ-108 criterion 8 (decisions/0116 О17, О23). Values are built from parts at run time.

const part = (/** @type {string[]} */ ...xs) => xs.join("");
const OWNER_PW = part("own", "er", "-pw");
const APP_PW = part("Ap", "pPw", "-x@:/?#%y");
const owner = part(
  "postgres://",
  "owner_x",
  ":",
  OWNER_PW,
  "@",
  "db.example.test",
  ":6543",
  "/sai_db",
  "?sslmode=require&application_name=sai",
);

test("DBC-1 the runtime URL uses sai_app_login and APP_DB_PASSWORD with the same host, port, database and query", () => {
  const c = readConfig({ DATABASE_URL: owner, APP_DB_PASSWORD: APP_PW });
  const u = new URL(/** @type {string} */ (c.databaseUrl));
  assert.equal(u.username, "sai_app_login");
  assert.equal(decodeURIComponent(u.password), APP_PW);
  assert.equal(u.host, "db.example.test:6543");
  assert.equal(u.pathname, "/sai_db");
  assert.equal(u.search, "?sslmode=require&application_name=sai");
  assert.equal(c.migrationUrl, owner);
});

test("DBC-2 the migration URL is DATABASE_URL_UNPOOLED when set", () => {
  const unpooled = owner.replace("6543", "5432");
  const c = readConfig({
    DATABASE_URL: owner,
    DATABASE_URL_UNPOOLED: unpooled,
    APP_DB_PASSWORD: APP_PW,
  });
  assert.equal(c.migrationUrl, unpooled);
});

test("DBC-3 without APP_DB_PASSWORD the runtime URL is DATABASE_URL", () => {
  assert.equal(readConfig({ DATABASE_URL: owner }).databaseUrl, owner);
});

test("DBC-4 no error text holds a password", () => {
  const bad = [
    {
      DATABASE_URL: part("mysql://u:", OWNER_PW, "@h/d"),
      APP_DB_PASSWORD: APP_PW,
    },
    { DATABASE_URL: part("not a url ", OWNER_PW), APP_DB_PASSWORD: APP_PW },
    {
      DATABASE_URL: owner,
      DATABASE_URL_UNPOOLED: part("x", OWNER_PW),
      APP_DB_PASSWORD: APP_PW,
    },
    { NODE_ENV: "production", APP_DB_PASSWORD: APP_PW },
  ];
  for (const env of bad) {
    assert.throws(
      () => readConfig(env),
      (err) =>
        err instanceof ConfigError &&
        !err.message.includes(OWNER_PW) &&
        !err.message.includes(APP_PW) &&
        !err.message.includes("own"),
    );
  }
});

test("DBC-5 the defaults; PGLITE_DIR or MIGRATIONS_DIR with NODE_ENV=production is refused", () => {
  const c = readConfig({});
  assert.equal(c.host, "127.0.0.1");
  assert.equal(c.port, 0);
  assert.equal(c.version, "dev");
  assert.equal(c.logLevel, "info");
  assert.equal(c.siteGate, false);
  assert.equal(c.databaseUrl, null);
  for (const name of ["PGLITE_DIR", "MIGRATIONS_DIR"])
    assert.throws(
      () =>
        readConfig({
          NODE_ENV: "production",
          DATABASE_URL: owner,
          [name]: "a-test-folder",
        }),
      (err) =>
        err instanceof ConfigError &&
        err.code === "E_CONFIG_TEST_ONLY" &&
        err.message.includes(name),
      name,
    );
  assert.throws(
    () => readConfig({ NODE_ENV: "production", PGLITE_DIR: "a-test-folder" }),
    (err) => err instanceof ConfigError && err.code === "E_CONFIG_DATABASE_URL",
    "DATABASE_URL is checked first",
  );
  assert.equal(
    readConfig({ PGLITE_DIR: "a-test-folder", MIGRATIONS_DIR: "m" }).pgliteDir,
    "a-test-folder",
  );
});

test("DBC-6 a production database URL that does not require TLS is a start warning naming the variable, never a refusal (ISS-0135, SEC-APP-03); a host of this machine and outside production give none", () => {
  const pepper = Buffer.alloc(32, 7).toString("base64url");
  const remote = part(
    "postgres://",
    "owner_x",
    ":",
    OWNER_PW,
    "@",
    "db.example.test",
    ":5432/sai_db",
  );
  const prod = (/** @type {Record<string, string>} */ env) => ({
    NODE_ENV: "production",
    SECRET_PEPPER: pepper,
    ...env,
  });
  const LINE =
    "DATABASE_URL does not require TLS (sslmode=require); the database password and every statement may cross the network in clear text";
  for (const query of [
    "",
    "?sslmode=disable",
    "?sslmode=prefer",
    "?sslmode=allow",
    "?application_name=sai",
  ]) {
    const env = prod({
      DATABASE_URL: `${remote}${query}`,
      APP_DB_PASSWORD: APP_PW,
    });
    assert.deepEqual(
      configWarnings(env),
      [{ variable: "DATABASE_URL", line: LINE }],
      query,
    );
    // A warning, not a refusal: the configuration is read as before.
    assert.equal(readConfig(env).migrationUrl, `${remote}${query}`, query);
  }
  // The compose service of the local Docker set has no TLS: warned, not refused.
  assert.equal(
    configWarnings(prod({ DATABASE_URL: "postgres://postgres:x@db:5432/sai" }))
      .length,
    1,
  );
  for (const query of [
    "?sslmode=require",
    "?sslmode=verify-ca",
    "?sslmode=verify-full",
    "?application_name=sai&sslmode=require",
  ])
    assert.deepEqual(
      configWarnings(prod({ DATABASE_URL: `${remote}${query}` })),
      [],
      query,
    );
  // ISS-0172 R-2: the values in any case, ssl=true and no-verify are TLS; sslmode wins over ssl, as in the client.
  for (const query of [
    "?sslmode=REQUIRE",
    "?sslmode=Verify-Full",
    "?sslmode=VERIFY-CA",
    "?sslmode=no-verify",
    "?sslmode=NO-VERIFY",
    "?ssl=true",
    "?ssl=TRUE",
    "?ssl=1",
    "?ssl=no-verify",
    "?ssl=true&application_name=sai",
    "?sslmode=disable&sslmode=require",
    "?ssl=0&ssl=true",
  ])
    assert.deepEqual(
      configWarnings(prod({ DATABASE_URL: `${remote}${query}` })),
      [],
      query,
    );
  for (const query of [
    "?ssl=false",
    "?ssl=0",
    "?ssl=",
    "?sslmode=DISABLE",
    "?sslmode=Prefer",
    "?sslmode=disable&ssl=true",
    // R149-2: a repeated name counts by its last value, as in the client.
    "?sslmode=require&sslmode=disable",
    "?ssl=true&ssl=0",
    "?SSLMODE=require",
    "?SSL=true",
  ])
    assert.deepEqual(
      configWarnings(prod({ DATABASE_URL: `${remote}${query}` })).map(
        (w) => w.line,
      ),
      [LINE],
      query,
    );
  for (const host of [
    "127.0.0.1",
    "127.0.0.2",
    "localhost",
    "[::1]",
    "LOCALHOST",
    "LocalHost",
  ])
    assert.deepEqual(
      configWarnings(
        prod({ DATABASE_URL: `postgres://postgres:x@${host}:5432/sai` }),
      ),
      [],
      host,
    );
  // Outside production nothing is warned; a URL that is not one is left to readConfig.
  for (const nodeEnv of [undefined, "test", "development"])
    assert.deepEqual(
      configWarnings({ NODE_ENV: nodeEnv, DATABASE_URL: remote }),
      [],
      String(nodeEnv),
    );
  assert.deepEqual(configWarnings(prod({ DATABASE_URL: "not a url" })), []);
  // The unpooled URL is checked by its own name.
  const both = configWarnings(
    prod({
      DATABASE_URL: `${remote}?sslmode=require`,
      DATABASE_URL_UNPOOLED: remote.replace("5432", "6543"),
    }),
  );
  assert.deepEqual(
    both.map((w) => w.variable),
    ["DATABASE_URL_UNPOOLED"],
  );
  assert.ok(
    both[0].line.startsWith("DATABASE_URL_UNPOOLED does not require TLS"),
  );
  // No line holds a part of a value.
  const all = configWarnings(
    prod({
      DATABASE_URL: remote,
      DATABASE_URL_UNPOOLED: remote,
      APP_DB_PASSWORD: APP_PW,
    }),
  );
  assert.equal(all.length, 2);
  for (const w of all)
    for (const bad of [
      OWNER_PW,
      APP_PW,
      "owner_x",
      "db.example.test",
      "5432",
      "sai_db",
    ])
      assert.ok(!w.line.includes(bad), bad);
});
