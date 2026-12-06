import { KINDS } from "../../public/shared/ai/schemas.js";
import { JOB_EFFECTS } from "../services/job-effects.js";
import { adminProjectRoutes } from "./admin-projects.js";
import { adminWorkerRoutes } from "./admin-workers.js";
import { adminRoutes } from "./admin.js";
import { authRoutes } from "./auth.js";
import { demoRoutes } from "./demo.js";
import { healthHandler } from "./health.js";
import { interviewRoutes } from "./interview.js";
import { inviteRoutes } from "./invites.js";
import { projectRoutes } from "./projects.js";
import { specRoutes } from "./specs.js";
import { workerRoutes } from "./worker.js";

// The route table (ARCH §13; REQ-115 criterion 6; the code design M2AUTH, 4.4): method, path and metadata of
// every /api route. The two demo routes of the public landing come first when the app is given the demo (the
// code design of the public landing, 4.7), then the health route, then the auth and admin routes, then the
// invitation, admin project and tenant project routes of the code design M2PROJ (4.3: 29 rows in all), then the
// admin worker routes and the worker routes of the code design M2WORK (4.4.1: 37 rows in all), and after the tenant
// project routes the tenant routes of the AI interview and of the ТЗ versions of the code design M3IV (4.6.1 I1-I5,
// T1-T6: 48 rows in all); without the demo
// their paths answer the uniform 404. The worker routes (`worker` true) take the worker pipeline of
// server/http/worker-mw.js; the other routes whose `session` is true or whose `rateLimit` is not null take the
// request pipeline of server/http/auth-mw.js; the others the path of the app as before.

/**
 * The metadata of a route: exactly these six keys.
 * - tenant: the route reads or writes tenant data of the session's organisation (a signed-in user);
 * - admin: only the platform admin; everyone else gets the uniform 404 before any other check;
 * - reauth: the re-auth purpose the route consumes, or null;
 * - worker: a worker route (lane B): true exactly for the five worker routes of M2.4 (server/routes/worker.js);
 * - session: the route uses the session cookie and falls under the CSRF rule of REQ-114 criterion 4;
 * - rateLimit: the limit of the route (server/http/rate-limit.js); "user" also needs a signed-in user.
 * @typedef {Readonly<{ tenant: boolean, admin: boolean, reauth: string | null, worker: boolean, session: boolean, rateLimit: "setup" | "login" | "reset" | "user" | "invite" | "invite_view" | "worker" | null }>} RouteMeta
 */

/**
 * What a handler of the demo and health routes gets: the query of the address, the bytes of the body and the
 * request headers (the demo result route reads Origin and Content-Type, ISS-0136). The routes of the pipeline
 * get PipelineRequest of server/http/auth-mw.js (the checked body as an object, params, headers, clientIp, now,
 * session, the query `q` of the request transaction, reauthId).
 * @typedef {{ query: URLSearchParams, body: Uint8Array, headers: Headers }} RouteRequest
 */

/**
 * What a handler answers: the status, the body, which the app writes as JSON, and at most the headers
 * Set-Cookie and Retry-After.
 * @typedef {{ status: number, body: unknown, headers?: Array<[string, string]> }} RouteAnswer
 */

/**
 * A row of the route table: exactly the keys method, path, meta and handler. A handler answers a RouteAnswer,
 * or throws an HttpError, which the app answers with its status and its code.
 * @typedef {object} Route
 * @property {string} method
 * @property {string} path
 * @property {RouteMeta} meta
 * @property {(req: any) => RouteAnswer | Promise<RouteAnswer>} handler
 */

/** @type {RouteMeta} */
const PUBLIC_META = Object.freeze({
  tenant: false,
  admin: false,
  reauth: null,
  worker: false,
  session: false,
  rateLimit: null,
});

/**
 * @param {Parameters<typeof healthHandler>[0] & { demo?: Omit<Parameters<typeof demoRoutes>[0], "appOrigin">, auth: import("../http/auth-mw.js").AuthContext, jobs?: import("../services/jobs.js").JobsContext }} deps
 *   `jobs`: the kind registry and the ALLOW_FAKE flag of the worker routes; by default the registry of
 *   public/shared/ai/schemas.js and false; the job effects of services/job-effects.js are added unless given
 * @returns {ReadonlyArray<Route>}
 */
export function routeTable(deps) {
  /** @type {import("../services/jobs.js").JobsContext} */
  const given = deps.jobs ?? { kinds: KINDS, allowFake: false };
  const jobs = { ...given, effects: given.effects ?? JOB_EFFECTS };
  return Object.freeze([
    ...(deps.demo
      ? demoRoutes({ ...deps.demo, appOrigin: deps.auth.appOrigin })
      : []),
    Object.freeze({
      method: "GET",
      path: "/api/health",
      meta: PUBLIC_META,
      handler: healthHandler(deps),
    }),
    ...authRoutes(deps.auth),
    ...adminRoutes(deps.auth),
    ...inviteRoutes(deps.auth),
    ...adminProjectRoutes(deps.auth),
    ...projectRoutes(deps.auth),
    ...interviewRoutes(deps.auth),
    ...specRoutes(deps.auth),
    ...adminWorkerRoutes(deps.auth),
    ...workerRoutes({ ...deps.auth, jobs }),
  ]);
}
