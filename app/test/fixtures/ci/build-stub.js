// The stub of the build routes of the docker job's fake build (REQ-124 criterion 15; the code design M3BUILD,
// 4.14 and C16). A CI helper, not product code (no test here; CIW-4 of unit/ci-workflow.test.js runs it).
//
//   node build-stub.js --listen 127.0.0.1:<port> --target http://127.0.0.1:<port> --record <file>
//   node build-stub.js --verify <file>
//
// The first form stands between the build worker and the web of the job. It answers the three routes that M4
// adds (events, files, artifact) by itself, keeps the hashes of the files in memory, forwards every other
// request to the target, and writes one JSON line per request to the record. No header, lease token or epoch is
// ever written there or printed. The second form reads a record and applies the rules V1 to V7: exit 1 with one
// line naming the rule when the record breaks one. It listens on and forwards to 127.0.0.1 only and starts no
// process.

import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LIMITS, ROW_KINDS } from "../../../public/shared/ai/build-limits.js";

/** The keys of an office row (the code design M3BUILD, 4.7). */
export const ROW_KEYS = Object.freeze([
  "kind",
  "src",
  "src_seq",
  "ts",
  "role",
  "category",
  "task_no",
  "progress_done",
  "progress_total",
  "passed",
  "activity",
]);

const ROUTE = /^\/api\/worker\/jobs\/[^/]+\/(events|files|artifact)$/;
const METHODS = Object.freeze({
  events: "POST",
  files: "PUT",
  artifact: "POST",
});
const TARGET = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/;
const LISTEN = /^127\.0\.0\.1:([0-9]{1,5})$/;
/** Above the largest request of the worker: a file of 3 MiB in base64. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const FORWARD_TIMEOUT_MS = 30000;

const sha256Of = (/** @type {Buffer} */ data) =>
  createHash("sha256").update(data).digest("hex");

/** @returns {value is Record<string, any>} */
const isObject = (/** @type {unknown} */ value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** @param {http.ServerResponse} res */
function sendJson(
  res,
  /** @type {number} */ status,
  /** @type {object} */ body,
) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

/**
 * The answer of one of the three routes, and what the record keeps of its body.
 * @param {string} route
 * @param {Buffer} raw
 * @param {Map<string, string>} stored the sha256 of the bytes of each file taken, by its path
 * @returns {{ status: number, answer: object, body?: object }}
 */
function answerRoute(route, raw, stored) {
  const bad = { status: 400, answer: { error: "bad_body" } };
  let parsed;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    return bad;
  }
  if (!isObject(parsed)) return bad;
  const body = { ...parsed };
  delete body.lease_token;
  delete body.epoch;
  if (route === "events") {
    if (!Array.isArray(body.events)) return bad;
    let through = 0;
    for (const row of body.events)
      if (Number.isInteger(row?.src_seq) && row.src_seq > through)
        through = row.src_seq;
    return { status: 200, answer: { accepted_through_seq: through }, body };
  }
  if (route === "files") {
    const { path: file, sha256, content_b64: content } = body;
    if (
      typeof file !== "string" ||
      typeof sha256 !== "string" ||
      typeof content !== "string"
    )
      return bad;
    const bytes = Buffer.from(content, "base64");
    const hash = sha256Of(bytes);
    stored.set(file, hash);
    delete body.content_b64;
    body.content_bytes = bytes.length;
    body.sha_ok = hash === sha256;
    return { status: 200, answer: { stored: true }, body };
  }
  const whole =
    Array.isArray(body.manifest) &&
    body.manifest.every(
      (entry) =>
        stored.has(entry?.path) && stored.get(entry.path) === entry.sha256,
    );
  return whole
    ? { status: 200, answer: { status: body.status }, body }
    : { status: 422, answer: { error: "manifest_mismatch" }, body };
}

/**
 * The server of the stub. The record is started empty.
 * @param {{ target: string, record: string }} o
 * @returns {http.Server}
 */
export function createStub({ target, record }) {
  if (!TARGET.test(target))
    throw new Error("the target must be http://127.0.0.1:<port>");
  const to = new URL(target);
  /** @type {Map<string, string>} */
  const stored = new Map();
  let n = 0;
  fs.writeFileSync(record, "");

  /** Writes the line of a request before its answer goes out; false (and a 500) when it cannot. */
  function note(
    /** @type {http.ServerResponse} */ res,
    /** @type {{ route: string, method: string, path: string, bytes: number }} */ seen,
    /** @type {number} */ status,
    /** @type {object | undefined} */ body = undefined,
  ) {
    n += 1;
    const { route, method, path: at, bytes } = seen;
    const entry = { n, route, method, path: at, status, bytes, body };
    try {
      fs.appendFileSync(record, `${JSON.stringify(entry)}\n`);
      return true;
    } catch {
      process.stderr.write("build-stub: the record cannot be written\n");
      sendJson(res, 500, { error: "stub_record" });
      return false;
    }
  }

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   * @param {Buffer} raw
   * @param {{ route: string, method: string, path: string, bytes: number }} seen
   */
  function forward(req, res, raw, seen) {
    const failed = () => {
      if (res.headersSent || res.writableEnded) return;
      if (note(res, seen, 502)) sendJson(res, 502, { error: "stub_target" });
    };
    const out = http.request(
      {
        host: to.hostname,
        port: to.port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: to.host },
        agent: false,
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      },
      (answer) => {
        /** @type {Buffer[]} */
        const chunks = [];
        answer.on("data", (chunk) => chunks.push(chunk));
        answer.on("error", failed);
        answer.on("end", () => {
          const status = answer.statusCode ?? 502;
          if (!note(res, seen, status)) return;
          res.writeHead(status, answer.headers);
          res.end(Buffer.concat(chunks));
        });
      },
    );
    out.on("error", failed);
    out.end(raw);
  }

  return http.createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "";
    /** @type {Buffer[]} */
    const chunks = [];
    let bytes = 0;
    req.on("error", () => res.destroy());
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on("end", () => {
      if (method === "GET" && url === "/stub/health")
        return sendJson(res, 200, { ok: true });
      if (!url.startsWith("/"))
        return sendJson(res, 400, { error: "bad_path" });
      const pathname = url.split("?")[0];
      const named = /** @type {keyof typeof METHODS | undefined} */ (
        ROUTE.exec(pathname)?.[1]
      );
      const route =
        named !== undefined && METHODS[named] === method ? named : "forward";
      const seen = { route, method, path: pathname, bytes };
      if (bytes > MAX_BODY_BYTES) {
        if (note(res, seen, 413))
          sendJson(res, 413, { error: "body_too_large" });
        return;
      }
      const raw = Buffer.concat(chunks);
      if (route === "forward") return forward(req, res, raw, seen);
      const { status, answer, body } = answerRoute(route, raw, stored);
      if (note(res, seen, status, body)) sendJson(res, status, answer);
    });
  });
}

/** Whether a key named lease_token stands anywhere in the value. */
function holdsLease(/** @type {unknown} */ value) {
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, inner]) => key === "lease_token" || holdsLease(inner),
  );
}

/** @param {unknown} row */
const isRow = (row) =>
  isObject(row) &&
  Object.keys(row).length === ROW_KEYS.length &&
  ROW_KEYS.every((key) => Object.hasOwn(row, key)) &&
  ROW_KINDS.includes(row.kind);

/**
 * The first rule of V1 to V7 that a record breaks, as one line, or null when it keeps them all.
 * @param {string} text the record, one JSON line per request
 * @returns {string | null}
 */
export function verifyRecord(text) {
  /** @type {any[]} */
  const entries = [];
  for (const [i, line] of text.split("\n").entries()) {
    if (line === "") continue;
    const bad = `record: line ${i + 1} is not a JSON object of a request`;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      return bad;
    }
    if (!isObject(entry)) return bad;
    entries.push(entry);
  }
  const of = (/** @type {string} */ route) =>
    entries.filter((entry) => entry.route === route);
  const files = of("files");
  if (files.length === 0 || !files.every((f) => f.body?.sha_ok === true))
    return "V1: at least one files request, every one with sha_ok";
  const artifacts = of("artifact");
  if (artifacts.length !== 1 || artifacts[0].body?.status !== "ready")
    return "V2: exactly one artifact request, with the status ready";
  const [artifact] = artifacts;
  const { manifest, checks } = artifact.body;
  const sorted = (/** @type {any[]} */ list) =>
    JSON.stringify(list.map((item) => item?.path).sort());
  if (
    !Array.isArray(manifest) ||
    manifest.length !== files.length ||
    sorted(manifest) !== sorted(files.map((f) => f.body))
  )
    return "V3: the manifest names as many paths as there were files requests, and the same ones";
  if (checks?.passed !== 8 || checks?.total !== 8)
    return "V4: the checks of the artifact are 8 passed of 8";
  if (entries.indexOf(artifact) < entries.indexOf(files[files.length - 1]))
    return "V5: the artifact request comes after the last files request";
  const events = of("events");
  if (
    events.length === 0 ||
    !events.every((e) => {
      const rows = e.body?.events;
      return (
        Array.isArray(rows) &&
        rows.length <= LIMITS.eventsBatch &&
        rows.every(isRow)
      );
    })
  )
    return "V6: at least one events request, each of at most 200 rows with the keys and a kind of an office row";
  if (entries.some(holdsLease))
    return "V7: no request body holds a lease_token";
  return null;
}

/** @param {string} line */
function fail(line) {
  process.stderr.write(`build-stub: ${line}\n`);
  process.exitCode = 1;
}

/** @param {string[]} argv */
function main(argv) {
  if (argv[0] === "--verify" && argv.length === 2) {
    let text;
    try {
      text = fs.readFileSync(argv[1], "utf8");
    } catch {
      return fail("the record cannot be read");
    }
    const broken = verifyRecord(text);
    if (broken !== null) return fail(broken);
    process.stdout.write("build-stub: the record keeps V1 to V7\n");
    return;
  }
  const given = new Map();
  for (let i = 0; i < argv.length; i += 2) given.set(argv[i], argv[i + 1]);
  const port = LISTEN.exec(given.get("--listen") ?? "")?.[1];
  const target = given.get("--target");
  const record = given.get("--record");
  if (argv.length !== 6 || port === undefined || !target || !record)
    return fail(
      "usage: --listen 127.0.0.1:<port> --target http://127.0.0.1:<port> --record <file>, or --verify <file>",
    );
  let server;
  try {
    server = createStub({ target, record });
    server.on("error", () => fail("the stub cannot listen"));
    server.listen(Number(port), "127.0.0.1", () =>
      process.stdout.write("build-stub: listening\n"),
    );
  } catch {
    fail("the stub cannot start: a loopback target and a writable record");
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main(process.argv.slice(2));
