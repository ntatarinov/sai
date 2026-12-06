import assert from "node:assert/strict";
import { test } from "node:test";
import * as body from "../../server/http/body.js";
import {
  ERROR_STATUS,
  errorBody,
  HttpError,
} from "../../server/http/errors.js";
import { parseBody } from "../../server/http/schema.js";

// REQ-108 criterion 10 (body limits).

const req = (
  /** @type {Uint8Array} */ bytes,
  /** @type {boolean} */ declare = true,
) =>
  new Request("http://127.0.0.1/x", {
    method: "POST",
    body: bytes,
    headers: declare ? { "content-length": String(bytes.byteLength) } : {},
  });

const { readBody } = body;

test("BODY-1 65 536 bytes are accepted, 65 537 refused with 413 in the error shape", async () => {
  assert.equal((await readBody(req(new Uint8Array(65536)))).byteLength, 65536);
  for (const declare of [true, false]) {
    await assert.rejects(
      readBody(req(new Uint8Array(65537), declare)),
      (e) =>
        e instanceof HttpError &&
        e.status === 413 &&
        errorBody(e.code) === '{"error":"body_too_large"}',
    );
  }
});

test("BODY-2 bytes that are not UTF-8 are refused with 400 bad_json by parseBody, the one reader of a body as text; readText and the code bad_encoding, which no route answered, are gone (ISS-0136, ARCH-APP-05)", async () => {
  const bytes = await readBody(req(new Uint8Array([0x7b, 0xff, 0x7d])));
  assert.throws(
    () => parseBody(bytes, {}),
    (e) =>
      e instanceof HttpError &&
      e.status === 400 &&
      errorBody(e.code) === '{"error":"bad_json"}',
  );
  assert.deepEqual(
    parseBody(new TextEncoder().encode('{"v":"ok ü"}'), {
      v: { kind: "text", min: 1, max: 9 },
    }),
    { v: "ok ü" },
  );
  assert.deepEqual(Object.keys(body).sort(), ["BODY_LIMIT", "readBody"]);
  assert.ok(!Object.hasOwn(ERROR_STATUS, "bad_encoding"));
});

// REQ-118 (the code design M2WORK, 4.1; guard row G24): the three body kinds of the worker routes check the shape
// only, on a literal table of good and bad values written here; the kinds of M2.2 and M2.3 keep their answers on
// the same table (BODY-W2).

/**
 * The outcome of one field on its own: "ok" with the value kept, or the code of the refusal.
 * @param {import("../../server/http/schema.js").Field} field
 * @param {string} json the raw JSON text of the value
 */
const one = (field, json) => {
  try {
    const out = parseBody(new TextEncoder().encode(`{"v":${json}}`), {
      v: field,
    });
    return { ok: true, value: out.v };
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { ok: false, code: e.code };
  }
};

test("BODY-W1 the kinds int, list and json accept and refuse the values of their literal table", () => {
  const int = /** @type {const} */ ({ kind: "int", min: 1, max: 2147483647 });
  const list = /** @type {const} */ ({
    kind: "list",
    values: ["interview_turn", "spec_draft", "spec_revise", "build"],
    min: 1,
    max: 4,
  });
  const array = /** @type {const} */ ({
    kind: "json",
    type: "array",
    maxItems: 20,
  });
  const array1 = /** @type {const} */ ({
    kind: "json",
    type: "array",
    minItems: 1,
    maxItems: 20,
  });
  const object = /** @type {const} */ ({ kind: "json", type: "object" });
  const zeroTo = /** @type {const} */ ({ kind: "int", min: 0, max: 3600 });
  /** @type {Array<[any, string, boolean, unknown?]>} field, JSON, accepted, the value kept */
  const table = [
    [int, "1", true, 1],
    [int, "2147483647", true, 2147483647],
    [int, "0", false],
    [int, "2147483648", false],
    [int, "1.5", false],
    [int, '"1"', false],
    [int, "true", false],
    [int, "null", false],
    [int, "1e400", false],
    [int, "9007199254740993", false],
    [zeroTo, "-0", true, 0],
    [zeroTo, "0", true, 0],
    [zeroTo, "3600", true, 3600],
    [zeroTo, "3601", false],
    [zeroTo, "-1", false],
    [list, '["interview_turn"]', true, ["interview_turn"]],
    [list, '["build","spec_draft","spec_revise","interview_turn"]', true],
    [list, "[]", false],
    [list, '["interview_turn","interview_turn"]', false],
    [list, '["other"]', false],
    [list, '["Interview_turn"]', false],
    [list, '"interview_turn"', false],
    [list, "[1]", false],
    [list, '["interview_turn",null]', false],
    [array, "[]", true, []],
    [array, `[${Array(20).fill("{}").join(",")}]`, true],
    [array, `[${Array(21).fill("{}").join(",")}]`, false],
    [array, "{}", false],
    [array, "null", false],
    [array, '"[]"', false],
    [array1, "[]", false],
    [array1, "[1]", true, [1]],
    [object, "{}", true, {}],
    [object, '{"kind":"done","x":[1]}', true, { kind: "done", x: [1] }],
    [object, "[]", false],
    [object, "null", false],
    [object, "1", false],
    [object, '"x"', false],
  ];
  for (const [field, json, accepted, kept] of table) {
    const got = one(field, json);
    assert.equal(got.ok, accepted, `${field.kind} ${json}`);
    if (!accepted) assert.equal(got.code, "bad_body", `${field.kind} ${json}`);
    if (kept !== undefined)
      assert.deepEqual(got.value, kept, `${field.kind} ${json}`);
  }
  // -0 is kept as +0, never as -0.
  assert.ok(Object.is(one(zeroTo, "-0").value, 0));
  // An optional int may be missing; a present null is refused.
  const optional = { v: { ...zeroTo, optional: true } };
  assert.deepEqual(parseBody(new TextEncoder().encode("{}"), optional), {});
  assert.throws(
    () => parseBody(new TextEncoder().encode('{"v":null}'), optional),
    (e) => e instanceof HttpError && e.code === "bad_body",
  );
});

test("BODY-W2 the kinds text, email, enum, form and bool keep their answers on the same table", () => {
  const text = /** @type {const} */ ({ kind: "text", min: 1, max: 5 });
  const email = /** @type {const} */ ({ kind: "email" });
  const en = /** @type {const} */ ({ kind: "enum", values: ["api", "fake"] });
  const form = /** @type {const} */ ({ kind: "form", re: /^[a-z_]{1,40}$/ });
  const bool = /** @type {const} */ ({ kind: "bool" });
  /** @type {Array<[any, string, boolean]>} */
  const table = [
    [text, '"abc"', true],
    [text, '"ябвгд"', true],
    [text, '"abcdef"', false],
    [text, '"  "', false],
    [text, '""', false],
    [text, '"a\\u0007"', false],
    [text, '"a\\u200b"', false],
    [text, "1", false],
    [text, '["a"]', false],
    [email, '"a@example.test"', true],
    [email, '"a@@example.test"', false],
    [email, '"no-at"', false],
    [email, "1", false],
    [en, '"api"', true],
    [en, '"fake"', true],
    [en, '"owner-local"', false],
    [en, '"API"', false],
    [en, "1", false],
    [form, '"network"', true],
    [form, '"rate_limited"', true],
    [form, '"Network"', false],
    [form, '""', false],
    [form, "1", false],
    [bool, "true", true],
    [bool, "false", true],
    [bool, '"true"', false],
    [bool, "1", false],
    [bool, "null", false],
  ];
  for (const [field, json, accepted] of table) {
    const got = one(field, json);
    assert.equal(got.ok, accepted, `${field.kind} ${json}`);
    if (!accepted) assert.equal(got.code, "bad_body", `${field.kind} ${json}`);
  }
  // Not JSON is bad_json; a body that is not an object, an unknown key and a missing key are bad_body.
  const shape = { v: bool };
  for (const [bytes, code] of /** @type {Array<[string, string]>} */ ([
    ["{", "bad_json"],
    ["[]", "bad_body"],
    ['{"v":true,"w":1}', "bad_body"],
    ["{}", "bad_body"],
  ]))
    assert.throws(
      () => parseBody(new TextEncoder().encode(bytes), shape),
      (e) => e instanceof HttpError && e.code === code,
      bytes,
    );
});
