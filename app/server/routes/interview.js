import { HttpError } from "../http/errors.js";
import { withPlan } from "../http/plan.js";
import { withBody } from "../http/schema.js";
import {
  MAX_QUESTIONS,
  planStart,
  readInterview,
  runAnswer,
  runFinish,
  runRetry,
  runStart,
} from "../services/interview.js";

// The tenant routes of the AI interview (REQ-122; the code design M3IV, 4.6.1 rows I1-I5): the read, the start, an
// answer, «Хватит — составьте ТЗ» and the retry of a failed question, all of the session's own organisation (a
// project of another organisation answers the same 404 as a missing one). The start has a plan (http/plan.js): it
// runs on the platform settings of the request transaction and moves the stage (its `project.stage` audit row is
// written by moveStage, so the plan's own audit entry is null); the handlers run under tenant settings. The answer
// body is `{question, answer}`: the answer object is checked by the service with the shared rule of the page (422
// bad_answer), since a body shape error is a 400. The organisation is the session's, never a body key.

/** @typedef {import("../http/auth-mw.js").AuthContext} AuthContext */
/** @typedef {import("../http/auth-mw.js").PipelineRequest} PipelineRequest */
/** @typedef {import("../auth/sessions.js").Session} Session */
/** @typedef {{ status: number, body: unknown, headers?: Array<[string, string]> }} RouteAnswer */

const TENANT_META = Object.freeze({
  tenant: true,
  admin: false,
  reauth: null,
  worker: false,
  session: true,
  rateLimit: /** @type {"user"} */ ("user"),
});

/**
 * @param {AuthContext} ctx
 */
export function interviewRoutes(ctx) {
  /** GET /api/projects/:id/interview (I1). @param {PipelineRequest} req */
  async function read(req) {
    const interview = await readInterview(
      req.q,
      req.params.id ?? "",
      /** @type {string} */ (/** @type {Session} */ (req.session).orgId),
      req.now,
    );
    if (interview === undefined) throw new HttpError("not_found");
    return { status: 200, body: { interview } };
  }

  const row = (
    /** @type {string} */ method,
    /** @type {string} */ path,
    /** @type {(req: PipelineRequest) => Promise<RouteAnswer>} */ handler,
    /** @type {import("../http/schema.js").Shape} */ shape,
  ) =>
    withBody(
      Object.freeze({ method, path, meta: TENANT_META, handler }),
      shape,
    );

  return [
    row("GET", "/api/projects/:id/interview", read, {}),
    withPlan(
      row("POST", "/api/projects/:id/interview/start", runStart, {}),
      (req) => planStart(ctx, req),
    ),
    row(
      "POST",
      "/api/projects/:id/interview/answer",
      (req) => runAnswer(ctx, req),
      {
        question: { kind: "int", min: 1, max: MAX_QUESTIONS },
        answer: { kind: "json", type: "object" },
      },
    ),
    row("POST", "/api/projects/:id/interview/finish", runFinish, {}),
    row("POST", "/api/projects/:id/interview/retry", runRetry, {}),
  ];
}
