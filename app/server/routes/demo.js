import fs from "node:fs";
import { SOURCE_LANGS, pickLang } from "../../public/shared/i18n/lang.js";
import { isJsonType, originAllowed } from "../http/csrf.js";
import { HttpError } from "../http/errors.js";
import { computeResult } from "../vendor/picker-engine.js";

// The two demo routes of the public landing (ARCH §13; REQ-111 criteria 7 and 8; the code design of the
// public landing, 4.7): GET /api/demo/questionnaire gives the five questions of Sai's own intake in one
// language, and POST /api/demo/result the result of the byte copy of the picker engine for the answers of
// a page. The intake is read once, when the app is made, and the routes store nothing: no database call,
// no cookie, and no answer in a log line (the one line of a request is written by the app's middleware,
// with the error code only). The language comes from `?lang=` alone, never from a request header. The result
// route takes the same-origin rule of the other POST routes (ISS-0136, SEC-APP-01 of AUD-002): an Origin equal
// to the app origin, else 403 origin_refused (only when the app origin is configured: without APP_ORIGIN the
// function has none, and the public demo must not go down for it), and the media type application/json, else 415
// unsupported_type (always).

/** The intake file, in the literal form that the function's tracer follows (the code design, 4.7). */
export const INTAKE_FILE = new URL(
  "../../content/sai-intake.json",
  import.meta.url,
);

/** @typedef {{ ok: true, tenant: Record<string, any> } | { ok: false }} Intake */

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Reads and parses the intake. Ok only for an object with the schema sai-picker-tenant/2, the id
 * sai-intake, five questions each of the type single with an options array, the arrays solutions and rules
 * and an object result. Never throws: a missing, unreadable or broken file gives { ok: false }.
 * @param {URL | string} [file]
 * @returns {Intake}
 */
export function loadIntake(file = INTAKE_FILE) {
  try {
    const tenant = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      isObject(tenant) &&
      tenant.schema === "sai-picker-tenant/2" &&
      tenant.id === "sai-intake" &&
      Array.isArray(tenant.questions) &&
      tenant.questions.length === 5 &&
      tenant.questions.every(
        (/** @type {unknown} */ q) =>
          isObject(q) && q.type === "single" && Array.isArray(q.options),
      ) &&
      Array.isArray(tenant.solutions) &&
      Array.isArray(tenant.rules) &&
      isObject(tenant.result)
    )
      return { ok: true, tenant };
  } catch {
    return { ok: false };
  }
  return { ok: false };
}

/**
 * A new copy of the value in which every object with exactly the keys ru, kk and en is its value in
 * `lang`; the order of keys and items stays, and numbers and booleans are copied. The keys are SOURCE_LANGS of
 * the language module, the one list of the languages (ISS-0136).
 * @param {unknown} value
 * @param {string} lang
 * @returns {unknown}
 */
function pick(value, lang) {
  if (Array.isArray(value)) return value.map((item) => pick(item, lang));
  if (value === null || typeof value !== "object") return value;
  const source = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(source);
  if (
    keys.length === SOURCE_LANGS.length &&
    SOURCE_LANGS.every((l) => keys.includes(l))
  )
    return source[lang];
  const copy = Object.create(Object.getPrototypeOf(source));
  // A key is defined, not assigned: an own key `__proto__` of a parsed file stays an own key of the copy.
  for (const key of keys)
    Object.defineProperty(copy, key, {
      value: pick(source[key], lang),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  return copy;
}

/**
 * The tenant in one language: a new copy in which every object with exactly the keys ru, kk and en is
 * its value in `lang` (a language outside them gives ru); the input is not changed. It is the rule of
 * tenantInLanguage of tools/src/picker/view.js, written again here because the server imports nothing of
 * tools/.
 * @param {unknown} tenant
 * @param {string} lang
 * @returns {any}
 */
export function inLanguage(tenant, lang) {
  return pick(tenant, SOURCE_LANGS.includes(lang) ? lang : "ru");
}

/**
 * The code of a refusal of the engine: its own code for the three that a page can cause, else
 * bad_answers (no other can come from five single questions with required false).
 * @param {string} reason
 * @returns {import("../http/errors.js").ErrorCode}
 */
function refusalCode(reason) {
  if (
    reason === "unknown_question" ||
    reason === "unknown_option" ||
    reason === "wrong_kind"
  )
    return reason;
  return "bad_answers";
}

/**
 * A text of the answer: after the language is picked it is one string; an object that is not exactly
 * {ru, kk, en} (an extra key, a missing language) or any other value would reach the answer whole, so it
 * is the refusal demo_unavailable, as every other intake that the routes cannot read. So every field of an
 * answer body is a string, a boolean or null, and the body can always be written to text.
 * @param {unknown} value
 * @returns {string}
 */
function text(value) {
  if (typeof value !== "string") throw new HttpError("demo_unavailable");
  return value;
}

/**
 * An id of the answer (a question, an option, a solution): a string, as a text is. An object or an array
 * would reach the answer whole, and a text of another language inside it would pass the language of the
 * route (the function answers ru and en only), so it is the refusal demo_unavailable too.
 * @param {unknown} value
 * @returns {string}
 */
function id(value) {
  return text(value);
}

/**
 * A list of texts of the answer (includes, not_suitable_when).
 * @param {unknown} value
 * @returns {string[]}
 */
function texts(value) {
  if (!Array.isArray(value)) throw new HttpError("demo_unavailable");
  return value.map(text);
}

/**
 * The two rows of the route table. `langs` is the frozen list of the languages the app answers in: the
 * local set on the local server and in Docker, the public languages in the function. `appOrigin` is the
 * origin of the app (APP_ORIGIN, or the local host of the Node server), the one Origin the result route takes.
 * @param {{ intake: Intake, langs: readonly string[], appOrigin: string }} demo
 * @returns {ReadonlyArray<import("./index.js").Route>}
 */
export function demoRoutes({ intake, langs, appOrigin }) {
  /**
   * The questionnaire, built field by field: no help text, rule, point, condition or solution text, and
   * no field that a file adds. An intake that loadIntake accepted but that this projection cannot read
   * (an option that is not an object, an id that is not a string, a value nested too deep to copy) answers
   * demo_unavailable, as the result route answers for the same intake.
   * @param {import("./index.js").RouteRequest} req
   * @returns {import("./index.js").RouteAnswer}
   */
  const questionnaire = ({ query }) => {
    if (!intake.ok) throw new HttpError("demo_unavailable");
    const lang = pickLang(query.get("lang"), null, langs);
    /** @type {Array<{ id: string, title: string, options: Array<{ id: string, label: string }> }>} */
    let questions;
    try {
      const view = inLanguage(intake.tenant, lang);
      questions = view.questions.map((/** @type {any} */ q) => ({
        id: id(q.id),
        title: text(q.title),
        options: q.options.map((/** @type {any} */ o) => ({
          id: id(o.id),
          label: text(o.label),
        })),
      }));
    } catch {
      throw new HttpError("demo_unavailable");
    }
    return { status: 200, body: { lang, questions } };
  };

  /**
   * The result of the engine for `{"answers": {…}}`, built field by field: never the ranking, a score,
   * the rules, a price, a term, what is needed, the next steps or the hypotheses. The Origin and the media
   * type are checked first, as the request pipeline checks them (server/http/auth-mw.js, steps 3 and 4).
   * @param {import("./index.js").RouteRequest} req
   * @returns {import("./index.js").RouteAnswer}
   */
  const result = ({ query, body, headers }) => {
    // The Origin is checked only when the app origin is configured: the route stores nothing and sets no cookie,
    // so the check is defence in depth and must not take the public demo down when APP_ORIGIN is missing (the
    // function then has the app origin ""). The media type is always checked.
    if (appOrigin !== "" && !originAllowed(headers, appOrigin))
      throw new HttpError("origin_refused");
    if (!isJsonType(headers)) throw new HttpError("unsupported_type");
    if (!intake.ok) throw new HttpError("demo_unavailable");
    const lang = pickLang(query.get("lang"), null, langs);
    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(body),
      );
    } catch {
      throw new HttpError("bad_json");
    }
    if (!isObject(parsed)) throw new HttpError("bad_body");
    const keys = Object.keys(parsed);
    if (keys.length !== 1 || keys[0] !== "answers")
      throw new HttpError("bad_body");
    const answers = parsed.answers;
    if (!isObject(answers)) throw new HttpError("bad_answers");
    let out;
    try {
      out = computeResult(inLanguage(intake.tenant, lang), answers);
    } catch {
      throw new HttpError("demo_unavailable");
    }
    if (!out.ok) throw new HttpError(refusalCode(out.error.reason));
    const found = out.result;
    try {
      return {
        status: 200,
        body: {
          lang,
          clear_leader: found.clear_leader,
          recommended: found.recommended.map((/** @type {any} */ s) => ({
            id: id(s.id),
            name: text(s.name),
            summary: text(s.summary),
            includes: texts(s.includes),
            not_suitable_when: texts(s.not_suitable_when),
          })),
          no_match_text:
            found.no_match_text === null ? null : text(found.no_match_text),
        },
      };
    } catch (err) {
      // A refusal of the mapping stays as it is; a value that the projection cannot read is demo_unavailable.
      if (err instanceof HttpError) throw err;
      throw new HttpError("demo_unavailable");
    }
  };

  return Object.freeze([
    Object.freeze({
      method: "GET",
      path: "/api/demo/questionnaire",
      meta: Object.freeze({
        tenant: false,
        admin: false,
        reauth: null,
        worker: false,
        session: false,
        rateLimit: null,
      }),
      handler: questionnaire,
    }),
    Object.freeze({
      method: "POST",
      path: "/api/demo/result",
      meta: Object.freeze({
        tenant: false,
        admin: false,
        reauth: null,
        worker: false,
        session: false,
        rateLimit: null,
      }),
      handler: result,
    }),
  ]);
}
