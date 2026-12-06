import { parseOrigin } from "./http/origin.js";
import { gateClosed } from "./http/site-gate.js";

// The configuration of the app, read once from the environment (ARCH §19.3). Errors name the variable,
// never its value.

export const LOGIN_ROLE = "sai_app_login";

export class ConfigError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * @typedef {object} Config
 * @property {boolean} production
 * @property {number} port
 * @property {string} host
 * @property {string | null} databaseUrl the runtime URL (sai_app_login when APP_DB_PASSWORD is set)
 * @property {string | null} migrationUrl DATABASE_URL_UNPOOLED, else DATABASE_URL
 * @property {string | null} appDbPassword
 * @property {string | null} appOrigin
 * @property {string | null} previewOrigin
 * @property {string} version
 * @property {boolean} siteGate
 * @property {"info" | "debug"} logLevel
 * @property {string | null} pgliteDir
 * @property {string | null} migrationsDir
 * @property {Buffer | null} secretPepper SECRET_PEPPER decoded (at least 32 bytes), the key of every HMAC
 * @property {string | null} setupTokenHash SETUP_TOKEN_HASH as given (the setup route checks its form)
 * @property {boolean} allowFake ALLOW_FAKE=1 with NODE_ENV=test: a fake worker may take a job of an organisation
 *   that is not the owner's (the code design M2WORK, 4.8); refused with NODE_ENV=production
 */

/**
 * @param {string} text
 * @param {string} name
 * @returns {URL}
 */
function postgresUrl(text, name) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new ConfigError(
      "E_CONFIG_URL",
      `${name} is not a postgres:// address`,
    );
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    throw new ConfigError(
      "E_CONFIG_URL",
      `${name} is not a postgres:// address`,
    );
  return url;
}

/**
 * The runtime URL: the host, port, database and query of DATABASE_URL with the login role and its
 * password (decisions/0116 О17). The password is encoded by encodeURIComponent: the URL setter alone
 * leaves `%` as it is, and the database client then reads another password (measured 2026-11-17).
 * @param {string} databaseUrl
 * @param {string} password
 * @returns {string}
 */
export function runtimeUrl(databaseUrl, password) {
  const url = postgresUrl(databaseUrl, "DATABASE_URL");
  url.username = LOGIN_ROLE;
  url.password = encodeURIComponent(password);
  return url.href;
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Config}
 */
export function readConfig(env) {
  const production = env.NODE_ENV === "production";
  const raw = (/** @type {string} */ name) => {
    const v = env[name];
    return typeof v === "string" && v !== "" ? v : null;
  };
  const portText = raw("PORT") ?? "0";
  if (!/^\d{1,5}$/.test(portText) || Number(portText) > 65535)
    throw new ConfigError("E_CONFIG_PORT", "PORT is not a port number");
  const databaseUrl = raw("DATABASE_URL");
  const unpooled = raw("DATABASE_URL_UNPOOLED");
  const password = raw("APP_DB_PASSWORD");
  const pgliteDir = raw("PGLITE_DIR");
  const migrationsDir = raw("MIGRATIONS_DIR");
  if (production && !databaseUrl)
    throw new ConfigError(
      "E_CONFIG_DATABASE_URL",
      "DATABASE_URL is required when NODE_ENV=production",
    );
  if (production && (pgliteDir || migrationsDir))
    throw new ConfigError(
      "E_CONFIG_TEST_ONLY",
      "PGLITE_DIR and MIGRATIONS_DIR are refused when NODE_ENV=production",
    );
  // The demo rule of the worker routes (REQ-118): production never lets a fake worker take a customer's job.
  const allowFakeText = raw("ALLOW_FAKE");
  if (production && allowFakeText !== null)
    throw new ConfigError(
      "E_CONFIG_TEST_ONLY",
      "ALLOW_FAKE is refused when NODE_ENV=production",
    );
  if (databaseUrl) postgresUrl(databaseUrl, "DATABASE_URL");
  if (unpooled) postgresUrl(unpooled, "DATABASE_URL_UNPOOLED");
  const appOrigin = raw("APP_ORIGIN");
  const previewOrigin = raw("PREVIEW_ORIGIN");
  if (appOrigin && !parseOrigin(appOrigin))
    throw new ConfigError("E_CONFIG_ORIGIN", "APP_ORIGIN is not an origin");
  if (previewOrigin && !parseOrigin(previewOrigin))
    throw new ConfigError("E_CONFIG_ORIGIN", "PREVIEW_ORIGIN is not an origin");
  const logLevel = raw("LOG_LEVEL") ?? "info";
  if (logLevel !== "info" && logLevel !== "debug")
    throw new ConfigError("E_CONFIG_LOG", "LOG_LEVEL is not info or debug");
  // The pepper after every earlier check (the code design M2AUTH, 4.15): base64url of at least 32 bytes,
  // required in production. A malformed SETUP_TOKEN_HASH is no start refusal: setup then answers 404.
  const pepperText = raw("SECRET_PEPPER");
  /** @type {Buffer | null} */
  let secretPepper = null;
  if (pepperText !== null) {
    secretPepper = /^[A-Za-z0-9_-]+$/.test(pepperText)
      ? Buffer.from(pepperText, "base64url")
      : null;
    if (!secretPepper || secretPepper.length < 32)
      throw new ConfigError(
        "E_CONFIG_PEPPER",
        "SECRET_PEPPER is not base64url of at least 32 bytes",
      );
  } else if (production)
    throw new ConfigError(
      "E_CONFIG_PEPPER",
      "SECRET_PEPPER is required when NODE_ENV=production",
    );
  return {
    production,
    port: Number(portText),
    host: raw("HOST") ?? "127.0.0.1",
    databaseUrl:
      databaseUrl && password ? runtimeUrl(databaseUrl, password) : databaseUrl,
    migrationUrl: unpooled ?? databaseUrl,
    appDbPassword: password,
    appOrigin: appOrigin ? parseOrigin(appOrigin) : null,
    previewOrigin: previewOrigin ? parseOrigin(previewOrigin) : null,
    version: raw("APP_VERSION") ?? "dev",
    siteGate: gateClosed(env.SITE_GATE),
    logLevel,
    pgliteDir,
    migrationsDir,
    secretPepper,
    setupTokenHash: raw("SETUP_TOKEN_HASH"),
    allowFake: allowFakeText === "1" && env.NODE_ENV === "test",
  };
}

// The sslmode values with which the database client always speaks TLS; no-verify is TLS without the check of the
// certificate. A value is read in any case (ISS-0172 R-2).
const TLS_MODES = Object.freeze([
  "require",
  "verify-ca",
  "verify-full",
  "no-verify",
]);
// The ssl values that turn TLS on when the query has no sslmode (the client reads true, 1 and no-verify), in any
// case.
const TLS_ON = Object.freeze(["true", "1", "no-verify"]);
// A host of this machine: its traffic never crosses a network. The host is compared in lower case: the URL parser
// keeps the case of a postgres:// host, so LOCALHOST stays as it is written.
const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

/**
 * Whether the query of a database URL makes the client speak TLS: an sslmode of TLS_MODES, or with no sslmode an
 * ssl of TLS_ON; the values in any case, the names as the client reads them (lower case). sslmode wins over ssl, as
 * in the client: sslmode=disable&ssl=true is no TLS. A repeated name counts by its last value, as the client copies
 * the query entries in order (R149-2): sslmode=require&sslmode=disable is no TLS. prefer and allow stay warned (they
 * may fall back to clear text by their meaning in libpq).
 * @param {URLSearchParams} query
 * @returns {boolean}
 */
function requiresTls(query) {
  const last = (/** @type {string} */ name) =>
    query.getAll(name).at(-1) ?? null;
  const mode = last("sslmode");
  if (mode !== null && mode !== "")
    return TLS_MODES.includes(mode.toLowerCase());
  return TLS_ON.includes((last("ssl") ?? "").toLowerCase());
}

/**
 * The configuration warnings of the start (ISS-0135, SEC-APP-03 of AUD-002): with NODE_ENV=production, each of
 * DATABASE_URL and DATABASE_URL_UNPOOLED whose host is not this machine and whose query does not require TLS
 * (sslmode require, verify-ca, verify-full or no-verify, or ssl=true without an sslmode; ISS-0172 R-2) gives one
 * line that names the variable, never its value. A warning, not a refusal: the database of the local Docker set
 * (compose service db) has no TLS. A URL that is not one is left to readConfig, which refuses it.
 * @param {Record<string, string | undefined>} env
 * @returns {Array<{ variable: string, line: string }>}
 */
export function configWarnings(env) {
  if (env.NODE_ENV !== "production") return [];
  /** @type {Array<{ variable: string, line: string }>} */
  const out = [];
  for (const variable of ["DATABASE_URL", "DATABASE_URL_UNPOOLED"]) {
    const text = env[variable];
    if (typeof text !== "string" || text === "") continue;
    let url;
    try {
      url = new URL(text);
    } catch {
      continue;
    }
    if (LOOPBACK.test(url.hostname.toLowerCase())) continue;
    if (!requiresTls(url.searchParams))
      out.push({
        variable,
        line: `${variable} does not require TLS (sslmode=require); the database password and every statement may cross the network in clear text`,
      });
  }
  return out;
}

export const NODE_FLOOR = "22.23.4";

/**
 * The Node floor of the entry points (ARCH §3): null when the version is accepted, else one plain line.
 * Called only by server/node-main.js with NODE_ENV=production.
 * @param {string} version a process.version text such as v22.23.4
 * @returns {string | null}
 */
export function nodeFloorRefusal(version) {
  const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(version);
  const refuse = `sai: refused: Node ${version} is below the floor ${NODE_FLOOR} (Node 22.x, at least ${NODE_FLOOR})`;
  if (!m) return refuse;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a !== 22) return refuse;
  if (b > 23 || (b === 23 && c >= 4)) return null;
  return refuse;
}
