import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import {
  backoffMs,
  createClient,
  REQUEST_TIMEOUT_MS,
  retryAfterWaitMs,
} from "../../worker/client.js";
import { JOB_ID, PLANTED } from "../fixtures/worker/kit.js";

// REQ-119 criterion 2 and Q10 (the code design M2WORK, 4.10.1 and 4.10.4): the client of the worker routes in
// app/worker/client.js never throws an answer: a redirect is never followed and reads as status 0 «network», no
// answer within the timeout as status 0 «timeout»; the token goes only into the Authorization header of the worker
// routes; the poll hint and Retry-After are read; an error code outside the app's list reads «other». A local
// server on 127.0.0.1 with a port the system picks stands for the app.

/**
 * A local server for one test; `handle(req, res, body)` answers.
 * @param {import("node:test").TestContext} t
 * @param {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, body: string) => void} handle
 */
async function local(t, handle) {
  /** @type {{ method: string, url: string, headers: import("node:http").IncomingHttpHeaders, body: string }[]} */
  const seen = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      seen.push({
        method: String(req.method),
        url: String(req.url),
        headers: req.headers,
        body,
      });
      handle(req, res, body);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r(undefined));
      }),
  );
  const port = /** @type {import("node:net").AddressInfo} */ (server.address())
    .port;
  return { base: `http://127.0.0.1:${port}`, seen };
}

test("WCL-1 the client sends the token only in the Authorization header of the worker routes and reads every answer into { status, body, code, nextPollMs, retryAfterMs }", async (t) => {
  const app = await local(t, (req, res) => {
    const u = String(req.url);
    if (u === "/api/worker/claim") {
      res.writeHead(204, { "Sai-Next-Poll-Ms": "3000" });
      return res.end();
    }
    if (u.endsWith("/heartbeat")) {
      res.writeHead(429, {
        "content-type": "application/json",
        "retry-after": "7",
      });
      return res.end(JSON.stringify({ error: "rate_limited" }));
    }
    if (u.endsWith("/complete")) {
      res.writeHead(422, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "a planted code" }));
    }
    if (u.endsWith("/fail")) {
      res.writeHead(503, { "content-type": "text/plain" });
      return res.end("not json");
    }
    if (u.endsWith("/spend")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ booked: 1 }));
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  const c = createClient({
    baseUrl: app.base,
    token: PLANTED.token,
    fetch: globalThis.fetch,
  });
  assert.deepEqual(
    await c.claim({ version: "m2.4", kinds: ["interview_turn"] }),
    { status: 204, body: null, nextPollMs: 3000 },
  );
  assert.deepEqual(await c.heartbeat(JOB_ID, { epoch: 1 }), {
    status: 429,
    body: { error: "rate_limited" },
    code: "rate_limited",
    retryAfterMs: 7000,
  });
  assert.deepEqual(await c.complete(JOB_ID, { epoch: 1 }), {
    status: 422,
    body: { error: "a planted code" },
    code: "other",
  });
  assert.deepEqual(await c.fail(JOB_ID, { epoch: 1 }), {
    status: 503,
    body: null,
    code: "other",
  });
  assert.deepEqual(await c.spend(JOB_ID, { epoch: 1, spend: [] }), {
    status: 200,
    body: { booked: 1 },
  });
  assert.deepEqual(await c.health(), { status: 200, body: { ok: true } });
  assert.deepEqual(
    app.seen.map((s) => `${s.method} ${s.url}`),
    [
      "POST /api/worker/claim",
      `POST /api/worker/jobs/${JOB_ID}/heartbeat`,
      `POST /api/worker/jobs/${JOB_ID}/complete`,
      `POST /api/worker/jobs/${JOB_ID}/fail`,
      `POST /api/worker/jobs/${JOB_ID}/spend`,
      "GET /api/health",
    ],
  );
  for (const s of app.seen.slice(0, 5)) {
    assert.equal(s.headers.authorization, `Bearer ${PLANTED.token}`);
    assert.equal(s.headers["content-type"], "application/json");
    assert.ok(
      !s.url.includes(PLANTED.token) && !s.body.includes(PLANTED.token),
    );
  }
  assert.equal(
    app.seen[5].headers.authorization,
    undefined,
    "the health probe carries no token",
  );
  assert.equal(
    app.seen[0].body,
    JSON.stringify({ version: "m2.4", kinds: ["interview_turn"] }),
  );
  assert.throws(
    () => c.complete("../admin", {}),
    TypeError,
    "a job id that is not a uuid builds no address",
  );
  assert.equal(app.seen.length, 6);
  // The waits of the loop: the backoff 2, 4, 8 … s up to 60 s, and Retry-After between 1 s and 60 s.
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 40].map(backoffMs),
    [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000],
  );
  assert.deepEqual(
    [0, 500, 7000, 60000, 3600000, undefined].map((ms) =>
      retryAfterWaitMs({ retryAfterMs: ms }),
    ),
    [1000, 1000, 7000, 60000, 60000, 1000],
  );
  assert.equal(REQUEST_TIMEOUT_MS, 15000);
});

test("WCL-2 a redirect is never followed and reads as status 0 network, a dropped connection as network, and no answer within the timeout as status 0 timeout (Q10)", async (t) => {
  const elsewhere = await local(t, (req, res) => {
    res.writeHead(200);
    res.end("{}");
  });
  const app = await local(t, (req, res) => {
    const u = String(req.url);
    if (u === "/api/worker/claim") {
      res.writeHead(302, { location: `${elsewhere.base}/api/worker/claim` });
      return res.end();
    }
    if (u.endsWith("/heartbeat")) return req.socket.destroy();
    // the complete: no answer at all
  });
  const c = createClient({
    baseUrl: app.base,
    token: PLANTED.token,
    fetch: globalThis.fetch,
    timeoutMs: 200,
  });
  assert.deepEqual(
    await c.claim({ version: "m2.4", kinds: ["interview_turn"] }),
    { status: 0, error: "network" },
  );
  assert.equal(elsewhere.seen.length, 0, "the redirect target got no request");
  assert.deepEqual(await c.heartbeat(JOB_ID, { epoch: 1 }), {
    status: 0,
    error: "network",
  });
  const t0 = Date.now();
  assert.deepEqual(await c.complete(JOB_ID, { epoch: 1 }), {
    status: 0,
    error: "timeout",
  });
  assert.ok(Date.now() - t0 < 5000);
  const refusedFetch = createClient({
    baseUrl: app.base,
    token: PLANTED.token,
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.deepEqual(await refusedFetch.health(), {
    status: 0,
    error: "network",
  });
});
