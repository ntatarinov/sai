import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ConfigError, configWarnings, readConfig } from "../config.js";
import { DbError } from "./index.js";

// The migration runner (ARCH §4 «Migrations»): plain SQL in name order, one transaction each, under a
// session advisory lock, sha256 recorded; a changed applied file stops the run before any statement.
// After the files, the password step sets the password of sai_app_login from APP_DB_PASSWORD on every
// run (decisions/0116 О24, N3): the value is only a bound parameter; the dynamic statement that quotes
// it runs inside a block whose handler replaces any error, so no error carries the statement.
// Between the two, the grants step applies app/db/grants.sql on every run, in its own transaction
// (decisions/0137 O1; the code design M2AUTH, 4.2.4): a restored or moved database gets its grants back, and
// a database built from an older prefix of the migrations gets those of its own tables.

export const NAME = /^\d{4}_[a-z0-9_]+\.sql$/;
export const LOCK_KEY = 7300108;
export const CONNECT_TIMEOUT_MS = 10000;

// The guards of the CLI (ISS-0135, ARCH-APP-01 of AUD-002). The start guard covers only the connection and the
// session lock (E8: one line within 12 s, criterion 15); it is cleared once the lock is held, so it never ends a
// long but healthy migration. From then on every statement (a migration file, the grants, the password step, the
// reads) has its own longer limit; a statement with no answer by then ends the CLI with exit 2 and its line. The
// server notices that the client is gone only when it next writes to it (at the latest when the statement ends):
// until then the running statement goes on and keeps its locks and the session lock; then the server rolls back
// the open transaction and frees them (ISS-0172 R-3). All or nothing still holds: nothing commits without the
// COMMIT of the CLI.
export const START_LIMIT_MS = CONNECT_TIMEOUT_MS + 2000;
export const STATEMENT_LIMIT_MS = 600000;
const NO_ANSWER_LINE = "migrate: refused: no answer from the database";
const TOO_LONG_LINE = `migrate: refused: a statement did not end within ${STATEMENT_LIMIT_MS / 1000} s`;

export class MigrateError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function defaultMigrationsDir() {
  return fileURLToPath(new URL("../../db/migrations/", import.meta.url));
}

/** The grants file, independent of MIGRATIONS_DIR (the rehearsal migrates a previous set with it). */
export function defaultGrantsFile() {
  return fileURLToPath(new URL("../../db/grants.sql", import.meta.url));
}

/**
 * @param {string} dir
 * @returns {Array<{ name: string, text: string, sha256: string }>}
 */
export function readMigrations(dir) {
  const names = fs.readdirSync(dir).sort();
  return names.map((name) => {
    if (!NAME.test(name))
      throw new MigrateError(
        "E_MIGRATE_NAME",
        `migrate: refused: ${name} is not a migration file name`,
      );
    const bytes = fs.readFileSync(path.join(dir, name));
    return {
      name,
      text: bytes.toString("utf8"),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
}

export const PASSWORD_BLOCK =
  "do $$ begin execute format('alter role sai_app_login password %L', current_setting('sai.app_db_password')); exception when others then raise exception 'sai: the password step failed' using errcode = 'P0001'; end $$";

/**
 * @param {{ adapter: import("./index.js").Adapter, dir: string, password: string | null, log?: (line: string) => void, grantsFile?: string, onLocked?: () => void }} options
 *   `grantsFile` another grants file, in-process only (tests); `onLocked` is called once the session lock is held
 * @returns {Promise<{ applied: string[] }>}
 */
export async function migrate({
  adapter,
  dir,
  password,
  log = () => {},
  grantsFile = defaultGrantsFile(),
  onLocked = () => {},
}) {
  const files = readMigrations(dir);
  /** @type {string | null} */
  let grants;
  try {
    grants = fs.readFileSync(grantsFile, "utf8");
  } catch {
    grants = null;
  }
  await adapter.query("select pg_advisory_lock($1)", [LOCK_KEY]);
  onLocked();
  try {
    const exists = await adapter.query(
      "select to_regclass('public.schema_migrations') is not null as present",
    );
    /** @type {Map<string, string>} */
    const applied = new Map();
    if (exists.rows[0]?.present) {
      const r = await adapter.query(
        "select name, sha256 from schema_migrations order by name",
      );
      for (const row of r.rows) applied.set(row.name, row.sha256);
    }
    for (const [name, sha] of applied) {
      const file = files.find((f) => f.name === name);
      if (!file)
        throw new MigrateError(
          "E_MIGRATE_MISSING",
          `migrate: refused: ${name} was applied and its file is missing`,
        );
      if (file.sha256 !== sha)
        throw new MigrateError(
          "E_MIGRATE_CHANGED",
          `migrate: refused: ${name} changed after it was applied`,
        );
    }
    const done = [];
    for (const file of files) {
      if (applied.has(file.name)) continue;
      await adapter.exec("begin");
      try {
        await adapter.exec(file.text);
        await adapter.query(
          "insert into schema_migrations (name, sha256) values ($1, $2)",
          [file.name, file.sha256],
        );
        await adapter.exec("commit");
      } catch (err) {
        await adapter.exec("rollback").catch(() => {});
        const state =
          err instanceof DbError && err.sqlstate ? ` (${err.sqlstate})` : "";
        throw new MigrateError(
          "E_MIGRATE_FAILED",
          `migrate: refused: ${file.name} failed${state}`,
        );
      }
      done.push(file.name);
      log(`migrate: applied ${file.name}`);
    }
    await adapter.exec("begin");
    try {
      if (grants === null) throw new Error("the grants file is not readable");
      await adapter.exec(grants);
      await adapter.exec("commit");
    } catch {
      await adapter.exec("rollback").catch(() => {});
      throw new MigrateError(
        "E_MIGRATE_GRANTS",
        "migrate: refused: the grants step failed",
      );
    }
    log("migrate: the grants are set");
    if (password !== null) {
      await adapter.exec("begin");
      try {
        await adapter.query(
          "select set_config('sai.app_db_password', $1, true)",
          [password],
        );
        await adapter.exec("set local log_parameter_max_length_on_error = 0");
        await adapter.exec(PASSWORD_BLOCK);
        await adapter.exec("commit");
      } catch {
        await adapter.exec("rollback").catch(() => {});
        throw new MigrateError(
          "E_MIGRATE_PASSWORD",
          "migrate: refused: the password step of sai_app_login failed",
        );
      }
      log("migrate: the password of sai_app_login is set");
    }
    if (done.length === 0) log("migrate: nothing to apply");
    return { applied: done };
  } finally {
    await adapter
      .query("select pg_advisory_unlock($1)", [LOCK_KEY])
      .catch(() => {});
  }
}

/**
 * The adapter of the CLI: one Postgres session by the migration URL (a session lock needs one session), else PGlite.
 * @param {import("../config.js").Config} config
 * @returns {Promise<import("./index.js").Adapter>}
 */
async function openAdapter(config) {
  if (config.migrationUrl) {
    const { connectPgSession } = await import("./pg.js");
    return connectPgSession(config.migrationUrl, {
      connectTimeoutMs: CONNECT_TIMEOUT_MS,
    });
  }
  const { openPglite } = await import("./pglite.js");
  return openPglite(config.pgliteDir);
}

/**
 * The CLI (the code design REQ-108-109, 4.9) with its two guards (START_LIMIT_MS until the lock is held, then
 * STATEMENT_LIMIT_MS for each statement). Its defaults are the real process; tests give another environment, adapter,
 * clock, exit and output.
 * @param {{ env?: Record<string, string | undefined>, open?: (config: import("../config.js").Config) => Promise<import("./index.js").Adapter>, timers?: { setTimeout: (fn: () => void, ms: number) => any, clearTimeout: (timer: any) => void }, exit?: (code: number) => void, out?: (line: string) => void, err?: (line: string) => void }} [deps]
 * @returns {Promise<number>} the exit code
 */
export async function runCli({
  env = process.env,
  open = openAdapter,
  timers = { setTimeout, clearTimeout },
  exit = (code) => process.exit(code),
  out = (line) => process.stdout.write(`${line}\n`),
  err = (line) => process.stderr.write(`${line}\n`),
} = {}) {
  let config;
  try {
    config = readConfig(env);
  } catch (e) {
    if (e instanceof ConfigError) {
      err(`migrate: ${e.message}`);
      return 2;
    }
    throw e;
  }
  for (const w of configWarnings(env)) err(`migrate: warning: ${w.line}`);
  const dir = config.migrationsDir ?? defaultMigrationsDir();
  /** @type {any} */
  let timer;
  const disarm = () => timers.clearTimeout(timer);
  const arm = (/** @type {number} */ ms, /** @type {string} */ line) => {
    disarm();
    timer = timers.setTimeout(() => {
      err(line);
      exit(2);
    }, ms);
    timer?.unref?.();
  };
  let locked = false;
  /**
   * One statement under the guard: before the lock the start guard keeps running; after it the statement has its
   * own limit.
   * @template T
   * @param {() => Promise<T>} run
   * @returns {Promise<T>}
   */
  const watch = async (run) => {
    if (!locked) return run();
    arm(STATEMENT_LIMIT_MS, TOO_LONG_LINE);
    try {
      return await run();
    } finally {
      disarm();
    }
  };
  arm(START_LIMIT_MS, NO_ANSWER_LINE);
  /** @type {import("./index.js").Adapter | undefined} */
  let adapter;
  try {
    if (!config.migrationUrl && !config.pgliteDir) {
      err(
        "migrate: refused: set DATABASE_URL (or PGLITE_DIR outside production)",
      );
      return 2;
    }
    const raw = await open(config);
    adapter = raw;
    await migrate({
      adapter: {
        query: (text, params) => watch(() => raw.query(text, params)),
        exec: (text) => watch(() => raw.exec(text)),
        close: () => raw.close(),
      },
      dir,
      password: config.appDbPassword,
      log: out,
      onLocked: () => {
        locked = true;
        disarm();
      },
    });
    return 0;
  } catch (e) {
    if (e instanceof MigrateError) {
      err(e.message);
      return 1;
    }
    if (e instanceof DbError) {
      err(`migrate: refused: ${e.message}`);
      return 2;
    }
    err("migrate: refused: an unexpected error");
    return 2;
  } finally {
    disarm();
    await adapter?.close().catch(() => {});
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await runCli();
}
