// The canonical form of a ТЗ body and its sha256 (the code design M3IV, 4.5.2): the one function the server, the
// worker and the build handler call. The canonical JSON sorts the keys of every object by their UTF-16 code units,
// at every level, writes no white space, and writes strings and numbers as JSON.stringify does; a value JSON cannot
// write (undefined, a function, a symbol, a number that is not finite, a big integer) throws a TypeError. The sha256
// is that of the UTF-8 text of the canonical JSON, by Web Crypto, as 64 lower-case hex signs. Pure and safe in a
// browser: no node: import, no clock, no random source.

const encoder = new TextEncoder();

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const byCodeUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The canonical JSON text of a value.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === null) return "null";
  if (Array.isArray(value))
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value))
        throw new TypeError("canonical JSON: a number that is not finite");
      return JSON.stringify(value);
    case "object": {
      const record = /** @type {Record<string, unknown>} */ (value);
      const keys = Object.keys(record).sort(byCodeUnits);
      const parts = keys.map(
        (key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`,
      );
      return `{${parts.join(",")}}`;
    }
    default:
      throw new TypeError(`canonical JSON: a value of type ${typeof value}`);
  }
}

/**
 * The length in bytes of the UTF-8 text of the canonical JSON of a value.
 * @param {unknown} value
 * @returns {number}
 */
export function canonicalBytes(value) {
  return encoder.encode(canonicalJson(value)).length;
}

/**
 * The sha256 of the UTF-8 text of the canonical JSON of a value: 64 lower-case hex signs.
 * @param {unknown} value
 * @returns {Promise<string>}
 */
export async function specSha256(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(canonicalJson(value)),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
