// The checks C1-C8 of a built tree (REQ-124; the code design M3BUILD, 4.11): facts about the files the scan gave,
// reported in the result of the build. A failed check stops nothing. An item is its id, ok and a closed code: no file
// name, path or text of the tree leaves this module. The files are read as `path` and `text` only; C7 alone hands the
// place of a script on the disk to the syntax check, and nothing of the tree is run. The readers of HTML, CSS and
// JavaScript below find references in text an author writes in good faith; a reference built at run time or written
// to hide is not seen.

import { posix } from "node:path";
import {
  CHECK_IDS,
  HOME_PATTERNS,
  LIMITS,
  SCAN,
} from "../../public/shared/ai/build-limits.js";
import { loadCore } from "../core-bridge.js";

/** @typedef {{ path: string, text: string }} CheckedFile */
/** @typedef {{ name: string, attributes: Map<string, string> }} Tag */
/**
 * A reference of a file: `local` when it has to name a file of the tree (C5), `link` when it is the address of an
 * `<a>`, which alone may lead to WhatsApp (C6).
 * @typedef {{ value: string, local: boolean, link: boolean }} Reference
 */
/** @typedef {{ kind: "word" | "text" | "punct", value: string, whole?: boolean }} Token */
/**
 * What the checks are given besides the files; `home` is the worker's home, `root` the absolute scanned folder.
 * `inTime` says whether the total bound of C7 still lets a process be started.
 * @typedef {{ checkSyntax: (path: string, inTime: () => boolean) => Promise<{ ok: boolean, code: string }>,
 *   root: string, home: string, clock: () => number }} CheckIo
 */

/** @param {string} file */
const extensionOf = (file) => posix.extname(file).toLowerCase();

/** @param {CheckedFile} file */
const isPage = (file) => [".html", ".htm"].includes(extensionOf(file.path));

// ---- HTML (and the markup of SVG) ----

const COMMENT_OR_TAG =
  /<!--[^-]*(?:-(?!->)[^-]*)*(?:-->)?|<[!?/][^>]*>?|<([A-Za-z][^\s/>]*)/g;
const ATTRIBUTE =
  /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;
const TAG_END = /[\s/]*>/y;
/** The elements whose content is no markup. */
const RAW_TEXT = ["script", "style", "textarea", "title"];
const ENTITY =
  /&(?:#(\d{1,7})|#[xX]([0-9A-Fa-f]{1,6})|(amp|lt|gt|quot|apos));/g;
const NAMED = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
});

/** @param {string} value */
const decodeEntities = (value) =>
  value.replace(ENTITY, (whole, decimal, hex, name) => {
    if (name) return NAMED[/** @type {keyof typeof NAMED} */ (name)];
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0x10ffff ? whole : String.fromCodePoint(code);
  });

/**
 * The start tags of a text, and what its `<style>` and `<script>` elements hold. A comment holds no tag.
 * @param {string} text
 */
function readMarkup(text) {
  /** @type {Tag[]} */
  const tags = [];
  /** @type {string[]} */
  const styles = [];
  /** @type {string[]} */
  const scripts = [];
  const next = new RegExp(COMMENT_OR_TAG);
  for (let found = next.exec(text); found; found = next.exec(text)) {
    if (found[1] === undefined) continue;
    const name = found[1].toLowerCase();
    /** @type {Map<string, string>} */
    const attributes = new Map();
    let at = next.lastIndex;
    for (;;) {
      ATTRIBUTE.lastIndex = at;
      const attribute = ATTRIBUTE.exec(text);
      if (!attribute) break;
      const key = attribute[1].toLowerCase();
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
      // the first of two equal names counts, as in a browser
      if (!attributes.has(key)) attributes.set(key, decodeEntities(value));
      at = ATTRIBUTE.lastIndex;
    }
    TAG_END.lastIndex = at;
    const end = TAG_END.exec(text);
    if (end) at = TAG_END.lastIndex;
    tags.push({ name, attributes });
    if (RAW_TEXT.includes(name) && !end?.[0].includes("/")) {
      const close = new RegExp(`</${name}(?![A-Za-z0-9-])`, "gi");
      close.lastIndex = at;
      const stop = close.exec(text)?.index ?? text.length;
      if (name === "style") styles.push(text.slice(at, stop));
      if (name === "script") scripts.push(text.slice(at, stop));
      at = stop;
    }
    next.lastIndex = at;
  }
  return { tags, styles, scripts };
}

// ---- CSS ----

const CSS_PART =
  /\/\*[^*]*(?:\*(?!\/)[^*]*)*(?:\*\/)?|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'?|(?<![\w-])url\(|@(?:import)(?![\w-])/gi;
const URL_ARGUMENT =
  /\s*(?:"([^"\\\n]*(?:\\[\s\S][^"\\\n]*)*)"|'([^'\\\n]*(?:\\[\s\S][^'\\\n]*)*)'|([^)"'\s]*))/y;
const IMPORT_STRING =
  /\s*(?:"([^"\\\n]*(?:\\[\s\S][^"\\\n]*)*)"|'([^'\\\n]*(?:\\[\s\S][^'\\\n]*)*)')/y;

/**
 * The `url(...)` targets of a style text and the strings of its `@import` rules (the second list).
 * @param {string} text
 */
function readStyle(text) {
  /** @type {string[]} */
  const urls = [];
  /** @type {string[]} */
  const imports = [];
  const next = new RegExp(CSS_PART);
  for (let found = next.exec(text); found; found = next.exec(text)) {
    const part = found[0].toLowerCase();
    const isUrl = part === "url(";
    if (!isUrl && part !== "@import") continue;
    const argument = new RegExp(isUrl ? URL_ARGUMENT : IMPORT_STRING);
    argument.lastIndex = next.lastIndex;
    const value = argument.exec(text);
    if (!value) continue;
    (isUrl ? urls : imports).push(value[1] ?? value[2] ?? value[3]);
    next.lastIndex = argument.lastIndex;
  }
  return { urls, imports };
}

// ---- JavaScript ----

const SPACE_OR_COMMENT =
  /(?:\s+|\/\/[^\n]*|\/\*[^*]*(?:\*(?!\/)[^*]*)*(?:\*\/)?)+/y;
const QUOTED =
  /"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'?/y;
const TEMPLATE_CHUNK = /[^`\\$]*(?:(?:\\[\s\S]|\$(?!\{))[^`\\$]*)*/y;
const WORD = /[A-Za-z0-9_$\u0080-\uffff]+/y;
const REGULAR_EXPRESSION =
  /\/[^/\\[\n]*(?:(?:\\.|\[[^\]\\\n]*(?:\\.[^\]\\\n]*)*\])[^/\\[\n]*)*\/[a-z]*/y;
/** How far a `/` looks ahead on a line where one already found no end. */
const SHORT_REACH = 200;
/** After these words a `/` starts a regular expression, after another word it divides. */
const BEFORE_EXPRESSION = [
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
];

/**
 * The words, strings and signs of a script, without its comments and regular expressions. A template is one string:
 * its head, `whole` when nothing is put into it; what is put into it is read as code.
 * @param {string} text
 */
function tokenize(text) {
  /** @type {Token[]} */
  const tokens = [];
  /** @type {number[]} for every `${` that is open, the braces open inside it */
  const open = [];
  let at = 0;
  let expression = true;
  // up to here the line has had a `/` with no end: each later one would read the whole rest of a long line again
  let shortUntil = 0;

  /** @param {RegExp} pattern */
  const eat = (pattern) => {
    pattern.lastIndex = at;
    const found = pattern.exec(text)?.[0];
    if (found !== undefined) at += found.length;
    return found;
  };
  /** @param {string} raw */
  const unescape = (raw) => raw.replace(/\\([\s\S])/g, "$1");
  /** Steps over the regular expression that starts here; false when none does. */
  const regularExpression = () => {
    const reach = at < shortUntil ? at + SHORT_REACH : text.length;
    REGULAR_EXPRESSION.lastIndex = 0;
    const found = REGULAR_EXPRESSION.exec(text.slice(at, reach))?.[0];
    if (found !== undefined) {
      at += found.length;
      return true;
    }
    if (at >= shortUntil) {
      const newline = text.indexOf("\n", at);
      shortUntil = newline < 0 ? text.length : newline;
    }
    return false;
  };
  /** The text of a template from here to its end or to its next `${`. */
  const template = () => {
    const raw = eat(TEMPLATE_CHUNK) ?? "";
    const whole = !text.startsWith("${", at);
    expression = !whole;
    if (!whole) open.push(0);
    at += whole ? 1 : 2;
    return { value: unescape(raw), whole };
  };

  while (at < text.length) {
    if (eat(SPACE_OR_COMMENT) !== undefined) continue;
    const sign = text[at];
    if (sign === '"' || sign === "'") {
      const raw = eat(QUOTED) ?? sign;
      const closed = raw.length > 1 && raw.endsWith(sign);
      const value = unescape(raw.slice(1, closed ? -1 : undefined));
      tokens.push({ kind: "text", value, whole: true });
      expression = false;
    } else if (sign === "`") {
      at += 1;
      tokens.push({ kind: "text", ...template() });
    } else if (sign === "}" && open.at(-1) === 0) {
      at += 1;
      open.pop();
      template();
    } else {
      const word = eat(WORD);
      if (word !== undefined) {
        tokens.push({ kind: "word", value: word });
        expression = BEFORE_EXPRESSION.includes(word);
      } else if (sign === "/" && expression && regularExpression()) {
        expression = false;
      } else {
        if (open.length > 0 && sign === "{") open[open.length - 1] += 1;
        if (open.length > 0 && sign === "}") open[open.length - 1] -= 1;
        tokens.push({ kind: "punct", value: sign });
        expression = sign !== ")" && sign !== "]";
        at += 1;
      }
    }
  }
  return tokens;
}

/** The two words that name a module; the group holds the first of them. */
const MODULE_KEYWORD = /^(?:(import)|export)$/;

/**
 * The addresses a script names with a literal: the modules of its static and dynamic imports and of its re-exports,
 * and the targets of `fetch("…")` and of `….open("…", "…")`. `module` marks a whole literal that names a module.
 * @param {string} text
 */
function readScript(text) {
  /** @type {Array<{ value: string, module: boolean }>} */
  const found = [];
  const tokens = tokenize(text);
  const none = /** @type {Token} */ ({ kind: "punct", value: "" });
  const get = (/** @type {number} */ i) => tokens[i] ?? none;
  const is = (/** @type {number} */ i, /** @type {string} */ sign) =>
    get(i).kind === "punct" && get(i).value === sign;
  const take = (/** @type {number} */ i, /** @type {boolean} */ module) => {
    if (get(i).kind === "text")
      found.push({ value: get(i).value, module: module && !!get(i).whole });
  };
  // inside the clause of a static import or export, where the string after `from` names a module
  let clause = false;
  tokens.forEach(({ kind, value }, i) => {
    if (kind === "punct") clause &&= "{},*".includes(value);
    if (kind !== "word") return;
    const keyword = MODULE_KEYWORD.exec(value);
    if (keyword && !is(i - 1, ".")) {
      clause = true;
      if (!keyword[1]) return;
      take(i + 1, true);
      if (is(i + 1, "(")) take(i + 2, is(i + 3, ")") || is(i + 3, ","));
    } else if (value === "from" && clause && get(i + 1).kind === "text") {
      take(i + 1, true);
      clause = false;
    } else if (value === "fetch" && is(i + 1, "(")) {
      take(i + 2, false);
    } else if (value === "open" && is(i - 1, ".") && is(i + 1, "(")) {
      if (get(i + 2).kind === "text" && is(i + 3, ",")) take(i + 4, false);
    }
  });
  return found;
}

// ---- the references of a file ----

/**
 * What C5 and C6 read of one file. C5: the `src` and `href` of a page, every `url(...)` of a style and the imports
 * of a `.js` or `.mjs` file. C6 reads these and the rest: the markup of an SVG file, `@import`, and what a script of
 * a page or a file names.
 * @param {CheckedFile} file
 * @returns {Reference[]}
 */
function referencesOf(file) {
  const extension = extensionOf(file.path);
  const page = isPage(file);
  /** @type {Reference[]} */
  const references = [];
  const add = (
    /** @type {string} */ raw,
    /** @type {boolean} */ local,
    link = false,
  ) => {
    // a browser drops these before it reads an address
    const value = raw.replace(/[\t\n\r]/g, "").trim();
    references.push({ value, local, link });
  };
  const style = (/** @type {string} */ text, /** @type {boolean} */ local) => {
    const { urls, imports } = readStyle(text);
    for (const url of urls) add(url, local);
    for (const name of imports) add(name, false);
  };

  if (page || extension === ".svg") {
    const { tags, styles, scripts } = readMarkup(file.text);
    for (const { name, attributes } of tags) {
      for (const key of ["src", "href", "xlink:href"]) {
        const value = attributes.get(key);
        if (value !== undefined)
          add(value, page, name === "a" && key === "href");
      }
      const inline = attributes.get("style");
      if (inline !== undefined) style(inline, page);
    }
    for (const text of styles) style(text, page);
    for (const text of scripts)
      for (const { value } of readScript(text)) add(value, false);
  } else if (extension === ".css") {
    style(file.text, true);
  } else if (extension === ".js" || extension === ".mjs") {
    for (const { value, module } of readScript(file.text)) add(value, module);
  }
  return references;
}

/**
 * Whether a local reference of the file `from` names no file of the tree. An address with a scheme (`https:`,
 * `data:`, `mailto:`) and a fragment or query of the file itself are no local references.
 * @param {string} value
 * @param {string} from
 * @param {Set<string>} tree
 */
function isBroken(value, from, tree) {
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  const target = value.split(/[?#]/)[0].replaceAll("\\", "/");
  if (target === "") return false;
  if (target.startsWith("/")) return true;
  const segments = from.split("/").slice(0, -1);
  for (const raw of target.split("/")) {
    let segment = raw;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      // not an escape: the name as it is written
    }
    if (segment === ".") continue;
    if (segment !== "..") segments.push(segment);
    else if (segments.pop() === undefined) return true;
  }
  return !tree.has(segments.join("/"));
}

/**
 * A longer link is external and is not parsed: the parse of a host of many different non-ASCII letters takes time that
 * grows with its length times their number, and nothing else runs meanwhile.
 */
const LINK_MAX_LENGTH = 2048;

/** @param {Reference} reference */
function isExternal({ value, link }) {
  if (!/^(?:https?:|[\\/]{2})/i.test(value)) return false;
  if (!link || value.length > LINK_MAX_LENGTH) return true;
  // the host is compared whole, as a browser reads it
  try {
    const url = new URL(value);
    return !(url.protocol === "https:" && url.host === "wa.me");
  } catch {
    return true;
  }
}

// ---- the checks ----

/**
 * C1: the bounds of the tree.
 * @param {CheckedFile[]} files
 */
function limits(files) {
  let total = 0;
  for (const file of files) {
    const bytes = Buffer.byteLength(file.text);
    total += bytes;
    if (bytes > SCAN.maxFileBytes) return "limits";
    if (file.path.split("/").length > SCAN.maxDepth) return "limits";
  }
  return files.length > SCAN.maxFiles || total > SCAN.maxTotalBytes
    ? "limits"
    : "ok";
}

/**
 * C2: the form of every path and extension.
 * @param {CheckedFile[]} files
 */
function pathRule(files) {
  return files.every(
    (file) =>
      file.path.split("/").every((segment) => SCAN.segment.test(segment)) &&
      SCAN.extensions.includes(extensionOf(file.path)),
  )
    ? "ok"
    : "path_rule";
}

/**
 * C3: no secret, no home folder (H1 to H3) and not the worker's home (W) in any text.
 * @param {CheckedFile[]} files
 * @param {string} home
 * @param {(text: string) => unknown} findSecrets
 */
function secrets(files, home, findSecrets) {
  const own = posix.normalize(home).replace(/\/+$/, "");
  if (own.length < 2)
    throw new TypeError("checks: the worker home is too short");
  const literal = own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const homes = [
    ...HOME_PATTERNS.slice(0, 3).map(
      ({ source, flags }) => new RegExp(source, flags),
    ),
    new RegExp(`(?<![A-Za-z0-9._-])${literal}(?![A-Za-z0-9._-])`),
  ];
  return files.some(
    ({ text }) =>
      findSecrets(text) !== null || homes.some((pattern) => pattern.test(text)),
  )
    ? "secret"
    : "ok";
}

/**
 * C4: the start page and its two meta elements.
 * @param {CheckedFile[]} files
 */
function index(files) {
  const page = files.find((file) => file.path === "index.html");
  if (!page) return "no_index";
  const metas = readMarkup(page.text).tags.filter((tag) => tag.name === "meta");
  const has = (/** @type {string} */ name, /** @type {string} */ expected) =>
    metas.some(
      ({ attributes }) => attributes.get(name)?.toLowerCase() === expected,
    );
  if (!has("charset", "utf-8")) return "no_charset";
  return has("name", "viewport") ? "ok" : "no_viewport";
}

/** @param {string} text */
function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * C7: the syntax of every script and JSON file, one at a time in the code-point order of the paths; the code is that
 * of the first file that fails. A JSON file is parsed here, with no process. Once `LIMITS.syntaxTotalMs` have passed
 * since the first process was started, no further file is looked at: there is no verdict.
 * @param {CheckedFile[]} files
 * @param {Pick<CheckIo, "checkSyntax" | "root" | "clock">} io
 */
async function syntax(files, { checkSyntax, root, clock }) {
  const checked = files
    .filter((file) => [".js", ".mjs", ".json"].includes(extensionOf(file.path)))
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  /** @type {number | undefined} */
  let startedAt;
  for (const file of checked) {
    if (startedAt !== undefined && clock() - startedAt >= LIMITS.syntaxTotalMs)
      return "not_run";
    if (extensionOf(file.path) === ".json") {
      if (!isJson(file.text)) return "bad_json";
    } else {
      startedAt ??= clock();
      const since = startedAt;
      const { code } = await checkSyntax(
        `${root}/${file.path}`,
        () => clock() - since < LIMITS.syntaxTotalMs,
      );
      if (code !== "ok") return code;
    }
  }
  return "ok";
}

/**
 * C8: every page has its html element, opened and closed.
 * @param {CheckedFile[]} files
 */
function htmlTags(files) {
  return files
    .filter(isPage)
    .every(({ text }) => /<html/i.test(text) && /<\/html>/i.test(text))
    ? "ok"
    : "no_html_tags";
}

/**
 * The checks of a built tree. `root` is the scanned folder, `checkSyntax` (bound to its process and clock) and
 * `clock` serve C7.
 * @param {CheckedFile[]} files the files of the scan, each `path` relative to `root`
 * @param {CheckIo} io
 * @returns {Promise<{ passed: number, total: number,
 *   items: Array<{ id: string, ok: boolean, code: string }> }>}
 */
export async function runChecks(files, { checkSyntax, root, home, clock }) {
  const { findSecrets } = await loadCore();
  const tree = new Set(files.map((file) => file.path));
  let broken = false;
  let external = false;
  for (const file of files) {
    for (const reference of referencesOf(file)) {
      broken ||= reference.local && isBroken(reference.value, file.path, tree);
      external ||= isExternal(reference);
    }
  }
  // in the order of CHECK_IDS
  const codes = [
    limits(files),
    pathRule(files),
    secrets(files, home, findSecrets),
    index(files),
    broken ? "broken_ref" : "ok",
    external ? "external_url" : "ok",
    await syntax(files, { checkSyntax, root, clock }),
    htmlTags(files),
  ];
  const items = codes.map((code, i) => ({
    id: CHECK_IDS[i],
    ok: code === "ok",
    code,
  }));
  return {
    passed: items.filter((item) => item.ok).length,
    total: items.length,
    items,
  };
}
