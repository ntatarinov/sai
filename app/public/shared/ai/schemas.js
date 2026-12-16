// The registry of the job kinds (the code design M2WORK, 4.7): for each kind the shape of its payload and of
// its result, the length of its lease, the number of attempts and the most one spend entry may book. Plain
// data and pure functions, safe in a browser (no schema library): the server checks every payload it enqueues
// and every result a worker hands back with these shapes, and the worker asks the model for the JSON Schema
// that apiSchema derives from the same shape. A value is checked whole: an unknown key, a missing key, a wrong
// type, a text over its limit or holding a control or invisible sign, a count outside its range is a finding.
// The shapes and their one walker stand in shape.js (the code design M3IV, 4.5.1). Three kinds are registered,
// interview_turn, spec_draft (the code design M3IV, 4.5.7) and build (the code design M3BUILD, 4.1); a kind that
// is not here is never enqueued, claimed or completed. resultFinding adds the check of a ТЗ body against the refs
// its spec_draft payload holds. A build is run by a handler of the worker, never by a model call, so it has no JSON
// Schema for the model.

import { OPTIONS } from "../project/quick-facts.js";
import { draftContext, SPEC_BODY, validateSpec } from "../spec/schema.js";
import { BUILD_REASONS, CHECK_CODES, CHECK_IDS } from "./build-limits.js";
import { TEXT } from "./limits.js";
import { checkShape, jsonSchemaOf } from "./shape.js";

/** @typedef {import("./shape.js").Shape} Shape */
/** @typedef {import("./shape.js").Finding} Finding */

/**
 * @typedef {{ payload: Shape, result: Shape, leaseMs: number, maxAttempts: number, capUsd: number }} Kind
 */

/**
 * @param {number} max
 * @returns {Shape}
 */
const text = (max) => Object.freeze({ type: "text", max });

/** The three quick facts of a project, by the closed sets of the new-project page. */
const QUICK_FACTS = Object.freeze({
  type: "object",
  keys: Object.freeze({
    what: Object.freeze({ type: "enum", values: OPTIONS.what }),
    whom: Object.freeze({ type: "enum", values: OPTIONS.whom }),
    lang: Object.freeze({ type: "enum", values: OPTIONS.lang }),
  }),
});

/** @type {Shape} */
const INTERVIEW_PAYLOAD = Object.freeze({
  type: "object",
  keys: Object.freeze({
    language: Object.freeze({ type: "enum", values: OPTIONS.lang }),
    idea: text(TEXT.idea),
    quick_facts: QUICK_FACTS,
    transcript: Object.freeze({
      type: "array",
      min: 0,
      max: 20,
      items: Object.freeze({
        type: "object",
        keys: Object.freeze({
          question: text(TEXT.question),
          options: Object.freeze({
            type: "array",
            min: 2,
            max: 4,
            items: text(TEXT.option),
          }),
          answer: text(TEXT.answer),
        }),
      }),
    }),
    question_count: Object.freeze({ type: "int", min: 0, max: 20 }),
  }),
});

/** @type {Shape} */
const INTERVIEW_RESULT = Object.freeze({
  type: "variants",
  tag: "kind",
  variants: Object.freeze({
    question: Object.freeze({
      text: text(TEXT.question),
      options: Object.freeze({
        type: "array",
        min: 2,
        max: 4,
        distinct: true,
        items: text(TEXT.option),
      }),
    }),
    done: Object.freeze({}),
  }),
});

/**
 * The payload of a ТЗ draft (the code design M3IV, 4.5.7): the project's language, its newest idea version (number
 * and text), the quick facts, the transcript with the number n of every answered question, and the build profile.
 * @type {Shape}
 */
const SPEC_DRAFT_PAYLOAD = Object.freeze({
  type: "object",
  keys: Object.freeze({
    language: Object.freeze({
      type: "enum",
      values: OPTIONS.lang,
    }),
    idea: Object.freeze({
      type: "object",
      keys: Object.freeze({
        version: Object.freeze({ type: "int", min: 1, max: 99999 }),
        text: text(TEXT.idea),
      }),
    }),
    quick_facts: QUICK_FACTS,
    transcript: Object.freeze({
      type: "array",
      min: 0,
      max: 15,
      items: Object.freeze({
        type: "object",
        keys: Object.freeze({
          turn: Object.freeze({ type: "int", min: 1, max: 15 }),
          question: text(TEXT.question),
          options: Object.freeze({
            type: "array",
            min: 2,
            max: 4,
            items: text(TEXT.option),
          }),
          answer: text(TEXT.answer),
        }),
      }),
    }),
    build_profile: Object.freeze({
      type: "enum",
      values: Object.freeze(["static-web"]),
    }),
  }),
});

const SHA256_HEX = Object.freeze({ type: "form", re: /^[0-9a-f]{64}$/ });

/** The session ceiling and the cap of one run of a build, in cents. */
const CENTS = Object.freeze({ type: "int", min: 1, max: 500 });

/** @type {Shape} */
const BUILD_PAYLOAD_KEYS = Object.freeze({
  type: "object",
  keys: Object.freeze({
    org_id: Object.freeze({
      type: "form",
      re: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    }),
    start: Object.freeze({ type: "enum", values: Object.freeze(["start"]) }),
    version: Object.freeze({ type: "int", min: 1, max: 99999 }),
    sha256: SHA256_HEX,
    body: SPEC_BODY,
    ceiling_cents: CENTS,
    run_cap_cents: CENTS,
  }),
});

/**
 * The payload of a build (the code design M3BUILD, 4.1): the organisation, the start mode, the approved ТЗ version
 * with its sha256 and body, and the money limits. The keys first, then the one cross rule: a run's cap is not above
 * the ceiling.
 * @type {Shape}
 */
const BUILD_PAYLOAD = Object.freeze({
  type: "custom",
  check: (/** @type {unknown} */ value, /** @type {string} */ path) => {
    const found = checkShape(value, BUILD_PAYLOAD_KEYS, path);
    if (found !== null) return found;
    const v = /** @type {any} */ (value);
    return v.run_cap_cents > v.ceiling_cents
      ? { path: `${path}.run_cap_cents`, rule: "range" }
      : null;
  },
  schema: BUILD_PAYLOAD_KEYS,
});

/** @type {Shape} */
const CHECKS_KEYS = Object.freeze({
  type: "object",
  keys: Object.freeze({
    passed: Object.freeze({ type: "int", min: 0, max: 8 }),
    total: Object.freeze({ type: "int", min: 8, max: 8 }),
    items: Object.freeze({
      type: "array",
      min: 8,
      max: 8,
      items: Object.freeze({
        type: "object",
        keys: Object.freeze({
          id: Object.freeze({ type: "enum", values: CHECK_IDS }),
          ok: Object.freeze({ type: "bool" }),
          code: Object.freeze({ type: "enum", values: CHECK_CODES }),
        }),
      }),
    }),
  }),
});

/**
 * The checks of a built tree (the code design M3BUILD, 4.1): the eight items in the order of CHECK_IDS, the code ok
 * exactly for a passed one, and passed the number of passed items.
 * @type {Shape}
 */
const CHECKS = Object.freeze({
  type: "custom",
  check: (/** @type {unknown} */ value, /** @type {string} */ path) => {
    const found = checkShape(value, CHECKS_KEYS, path);
    if (found !== null) return found;
    const v = /** @type {any} */ (value);
    for (let i = 0; i < v.items.length; i += 1) {
      const item = v.items[i];
      if (item.id !== CHECK_IDS[i])
        return { path: `${path}.items[${i}].id`, rule: "value" };
      if (item.ok !== (item.code === "ok"))
        return { path: `${path}.items[${i}].code`, rule: "value" };
    }
    const passed = v.items.filter(
      (/** @type {{ ok: boolean }} */ item) => item.ok,
    ).length;
    return v.passed === passed
      ? null
      : { path: `${path}.passed`, rule: "total" };
  },
  schema: CHECKS_KEYS,
});

/** @type {Shape} */
const BUILD_RESULT = Object.freeze({
  type: "variants",
  tag: "outcome",
  variants: Object.freeze({
    built: Object.freeze({
      checks: CHECKS,
      manifest_sha256: SHA256_HEX,
      files: Object.freeze({ type: "int", min: 1, max: 300 }),
      bytes: Object.freeze({ type: "int", min: 1, max: 8388608 }),
    }),
    paused: Object.freeze({}),
    budget: Object.freeze({}),
    failed: Object.freeze({
      reason: Object.freeze({ type: "enum", values: BUILD_REASONS }),
    }),
  }),
});

/** The kinds that are never a model call: apiSchema refuses them, as a schema would invite one. */
const NO_API_SCHEMA = Object.freeze(["build"]);

/** The registered kinds. */
export const KINDS = Object.freeze({
  interview_turn: Object.freeze({
    payload: INTERVIEW_PAYLOAD,
    result: INTERVIEW_RESULT,
    leaseMs: 60000,
    maxAttempts: 3,
    capUsd: 1.5,
  }),
  spec_draft: Object.freeze({
    payload: SPEC_DRAFT_PAYLOAD,
    result: SPEC_BODY,
    leaseMs: 60000,
    maxAttempts: 3,
    capUsd: 1,
  }),
  build: Object.freeze({
    payload: BUILD_PAYLOAD,
    result: BUILD_RESULT,
    leaseMs: 180000,
    maxAttempts: 1,
    capUsd: 5,
  }),
});

/**
 * A registry of kinds: the frozen KINDS above by default; the server and the worker may pass their own (the code
 * design M2WORK, C2: the tests plant one that also holds build).
 * @typedef {Readonly<Record<string, Kind>>} KindRegistry
 */

/**
 * Whether `name` is a kind of the registry.
 * @param {unknown} name
 * @param {KindRegistry} [kinds]
 * @returns {boolean}
 */
export function isKind(name, kinds = KINDS) {
  return typeof name === "string" && Object.hasOwn(kinds, name);
}

/**
 * The first finding of a payload of a kind of the registry, or null when the payload is good.
 * @param {string} kind
 * @param {unknown} value
 * @param {KindRegistry} [kinds]
 * @returns {Finding | null}
 */
export function validatePayload(kind, value, kinds = KINDS) {
  if (!isKind(kind, kinds)) return { path: "$", rule: "kind" };
  return checkShape(value, kinds[kind].payload, "$");
}

/**
 * The first finding of a result of a kind of the registry, or null when the result is good.
 * @param {string} kind
 * @param {unknown} value
 * @param {KindRegistry} [kinds]
 * @returns {Finding | null}
 */
export function validateResult(kind, value, kinds = KINDS) {
  if (!isKind(kind, kinds)) return { path: "$", rule: "kind" };
  return checkShape(value, kinds[kind].result, "$");
}

/**
 * The first finding of a result of a kind of the registry, read with its payload, or null: validateResult, then for
 * spec_draft the ТЗ body against the refs its payload holds (draftContext), so a body the worker accepts the server
 * accepts too. A spec_draft payload the registry refuses gives its own finding (the refs cannot be read from it).
 * @param {string} kind
 * @param {unknown} result
 * @param {unknown} payload
 * @param {KindRegistry} [kinds]
 * @returns {Finding | null}
 */
export function resultFinding(kind, result, payload, kinds = KINDS) {
  const found = validateResult(kind, result, kinds);
  if (found !== null || kind !== "spec_draft") return found;
  const bad = validatePayload(kind, payload, kinds);
  if (bad !== null) return bad;
  return validateSpec(result, draftContext(payload));
}

/**
 * The JSON Schema of the result of a kind of the registry, for the structured answer of the model. A name that
 * is not a kind of the registry, or a kind of NO_API_SCHEMA, throws a RangeError.
 * @param {string} kind
 * @param {KindRegistry} [kinds]
 * @returns {Record<string, unknown>}
 */
export function apiSchema(kind, kinds = KINDS) {
  if (!isKind(kind, kinds))
    throw new RangeError(`not a registered kind: ${kind}`);
  if (NO_API_SCHEMA.includes(kind))
    throw new RangeError("no API schema for this kind");
  return jsonSchemaOf(kinds[kind].result);
}
