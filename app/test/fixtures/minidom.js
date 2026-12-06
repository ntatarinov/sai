import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APP, tempDir } from "./helpers.js";

// A small model of the DOM for the unit tests of the page scripts of the interview and the ТЗ (the code design
// M3IV, 4.10; decisions/0146 Additions 7-9). No test here. It is not a browser: elements, attributes, text, the
// selectors the pages use (tag, .class, #id, [attr], [attr="v"], the descendant combinator, comma groups), events
// by a direct call of the listeners, focus as document.activeElement, and the two value rules of the HTML standard
// that the edit form depends on: an <input> drops CR and LF from a value set to it, and a <textarea> reads CRLF and
// CR as LF. pageWorld copies app/public into a temporary folder, replaces js/api.js there by a stub whose `call`
// answers by the test's own function, sets the globals a page reads (document, window, HTMLElement, a fake clock
// and fake timers when asked) and imports the real page script of the copy; the globals are put back in t.after.
// The stub's frame writes the key itself into a node by default; with a language asked (`lang`, the words round of
// decisions/0146 Addition 10) it says the words of the copy's texts module in that language with their values, as
// the real frame of js/api.js does, and `switchLang` plays the language switch of the real frame: every element with
// data-t gets its text again, every node said with values gets its text with those values, then the page's own
// callback runs.

class Node {
  /** @param {any} doc */
  constructor(doc) {
    /** @type {any} */
    this.ownerDocument = doc;
    /** @type {any} */
    this.parentNode = null;
    /** @type {any[]} */
    this.childNodes = [];
  }
  get parentElement() {
    return this.parentNode instanceof Element ? this.parentNode : null;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get children() {
    return this.childNodes.filter((n) => n instanceof Element);
  }
  /** @param {any} child */
  adopt(child) {
    const node =
      typeof child === "string" ? new Text(this.ownerDocument, child) : child;
    if (node.parentNode !== null) node.remove();
    node.parentNode = this;
    return node;
  }
  /** @param {...any} items */
  append(...items) {
    for (const item of items) this.childNodes.push(this.adopt(item));
  }
  /** @param {any} item */
  appendChild(item) {
    this.append(item);
    return item;
  }
  /** @param {...any} items */
  prepend(...items) {
    this.childNodes.unshift(...items.map((i) => this.adopt(i)));
  }
  /** @param {...any} items */
  replaceChildren(...items) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this.append(...items);
  }
  remove() {
    const p = this.parentNode;
    if (p === null) return;
    p.childNodes = p.childNodes.filter((/** @type {any} */ c) => c !== this);
    this.parentNode = null;
  }
  /** @param {...any} items */
  before(...items) {
    const p = this.parentNode;
    if (p === null) return;
    const nodes = items.map((i) => p.adopt(i));
    p.childNodes.splice(p.childNodes.indexOf(this), 0, ...nodes);
  }
  /** @param {...any} items */
  after(...items) {
    const p = this.parentNode;
    if (p === null) return;
    const nodes = items.map((i) => p.adopt(i));
    p.childNodes.splice(p.childNodes.indexOf(this) + 1, 0, ...nodes);
  }
  /** @param {...any} items */
  replaceWith(...items) {
    this.before(...items);
    this.remove();
  }
  /** @returns {string} */
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this.replaceChildren();
    if (String(v) !== "") this.append(String(v));
  }
  /** @param {any[]} [out] @returns {any[]} */
  descendants(out = []) {
    for (const n of this.childNodes)
      if (n instanceof Element) {
        out.push(n);
        n.descendants(out);
      }
    return out;
  }
  /** @param {string} selector */
  querySelectorAll(selector) {
    const groups = parseSelector(selector);
    return this.descendants().filter((e) => groups.some((g) => g(e)));
  }
  /** @param {string} selector */
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  /** @param {any} node */
  contains(node) {
    for (let n = node; n !== null; n = n.parentNode)
      if (n === this) return true;
    return false;
  }
}

class Text extends Node {
  /** @param {any} doc @param {string} data */
  constructor(doc, data) {
    super(doc);
    this.data = data;
  }
  get textContent() {
    return this.data;
  }
  set textContent(v) {
    this.data = String(v);
  }
}

class ClassList {
  /** @param {Element} el */
  constructor(el) {
    this.el = el;
  }
  list() {
    return (this.el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
  }
  /** @param {string} c */
  contains(c) {
    return this.list().includes(c);
  }
  /** @param {...string} cs */
  add(...cs) {
    for (const c of cs)
      if (!this.contains(c))
        this.el.setAttribute("class", [...this.list(), c].join(" "));
  }
  /** @param {...string} cs */
  remove(...cs) {
    this.el.setAttribute(
      "class",
      this.list()
        .filter((x) => !cs.includes(x))
        .join(" "),
    );
  }
  /** @param {string} c @param {boolean} [force] */
  toggle(c, force) {
    const on = force ?? !this.contains(c);
    if (on) this.add(c);
    else this.remove(c);
    return on;
  }
}

export class Element extends Node {
  /** @param {any} doc @param {string} tag */
  constructor(doc, tag) {
    super(doc);
    this.localName = tag.toLowerCase();
    /** @type {Map<string, string>} */
    this.attributes = new Map();
    /** @type {Map<string, Function[]>} */
    this.listeners = new Map();
    this.classList = new ClassList(this);
    this.raw = "";
    this.hidden = false;
    this.disabled = false;
    this.readOnly = false;
    this.checked = false;
    /** @type {Record<string, string>} */
    this.dataset = {};
    /** @type {Record<string, string>} */
    this.style = {};
  }
  get tagName() {
    return this.localName.toUpperCase();
  }
  /** @param {string} n */
  getAttribute(n) {
    return this.attributes.has(n) ? this.attributes.get(n) : null;
  }
  /** @param {string} n @param {unknown} v */
  setAttribute(n, v) {
    this.attributes.set(n, String(v));
  }
  /** @param {string} n */
  removeAttribute(n) {
    this.attributes.delete(n);
  }
  /** @param {string} n */
  hasAttribute(n) {
    return this.attributes.has(n);
  }
  get id() {
    return this.getAttribute("id") ?? "";
  }
  set id(v) {
    this.setAttribute("id", v);
  }
  get className() {
    return this.getAttribute("class") ?? "";
  }
  set className(v) {
    this.setAttribute("class", v);
  }
  get value() {
    return this.localName === "textarea"
      ? this.raw.replace(/\r\n|\r/g, "\n")
      : this.raw;
  }
  set value(v) {
    const s = String(v);
    this.raw = this.localName === "input" ? s.replace(/[\r\n]/g, "") : s;
  }
  /** @param {string} type @param {Function} fn */
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    /** @type {Function[]} */ (this.listeners.get(type)).push(fn);
  }
  /** @param {string} type @param {Record<string, unknown>} [over] */
  async fire(type, over = {}) {
    const event = { type, target: this, preventDefault() {}, ...over };
    for (const fn of this.listeners.get(type) ?? []) await fn(event);
  }
  click() {
    return this.fire("click");
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  blur() {}
  scrollIntoView() {}
  /** @param {string} selector */
  matches(selector) {
    return parseSelector(selector).some((g) => g(this));
  }
  /** @param {string} selector */
  closest(selector) {
    for (
      let n = /** @type {any} */ (this);
      n instanceof Element;
      n = n.parentNode
    )
      if (n.matches(selector)) return n;
    return null;
  }
}

/**
 * A compound selector: tag, .class, #id, [attr], [attr="v"].
 * @param {string} text
 * @returns {(e: any) => boolean}
 */
function compound(text) {
  /** @type {Array<(e: any) => boolean>} */
  const tests = [];
  let rest = text;
  let m = /^[a-z][a-z0-9]*/.exec(rest);
  if (m) {
    const tag = m[0];
    tests.push((e) => e.localName === tag);
    rest = rest.slice(tag.length);
  }
  while (rest.length > 0) {
    if ((m = /^\.([A-Za-z0-9_-]+)/.exec(rest))) {
      const c = m[1];
      tests.push((e) => e.classList.contains(c));
    } else if ((m = /^#([A-Za-z0-9_-]+)/.exec(rest))) {
      const id = m[1];
      tests.push((e) => e.id === id);
    } else if ((m = /^\[([a-z-]+)(?:="([^"]*)")?\]/.exec(rest))) {
      const name = m[1];
      const want = m[2];
      tests.push((e) =>
        want === undefined
          ? e.hasAttribute(name)
          : e.getAttribute(name) === want,
      );
    } else throw new Error(`minidom: unsupported selector ${text}`);
    rest = rest.slice(m[0].length);
  }
  return (e) => tests.every((f) => f(e));
}

/** @param {string} selector */
function parseSelector(selector) {
  return selector.split(",").map((part) => {
    const steps = part.trim().split(/\s+/).map(compound);
    return (/** @type {any} */ e) => {
      if (!steps[steps.length - 1](e)) return false;
      let i = steps.length - 2;
      let up = e.parentElement;
      while (i >= 0 && up !== null) {
        if (steps[i](up)) i -= 1;
        up = up.parentElement;
      }
      return i < 0;
    };
  });
}

export class Document extends Node {
  constructor() {
    super(null);
    this.ownerDocument = this;
    /** @type {any} */
    this.activeElement = null;
    this.hidden = false;
    this.root = new Element(this, "body");
    this.root.parentNode = this;
    this.body = this.root;
    this.documentElement = this.root;
    this.childNodes = [this.root];
    /** @type {Map<string, Function[]>} */
    this.listeners = new Map();
  }
  /** @param {string} tag */
  createElement(tag) {
    return new Element(this, tag);
  }
  /** @param {string} data */
  createTextNode(data) {
    return new Text(this, data);
  }
  /**
   * The element of an id; one the page asks for and the document lacks is made (the page's markup is not loaded).
   * @param {string} id
   */
  getElementById(id) {
    const hit = this.root.descendants().find((e) => e.id === id);
    if (hit) return hit;
    const made = new Element(this, id === "spec-form" ? "form" : "div");
    made.id = id;
    this.root.append(made);
    return made;
  }
  /** @param {string} type @param {Function} fn */
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    /** @type {Function[]} */ (this.listeners.get(type)).push(fn);
  }
  /** @param {string} type */
  async fire(type) {
    for (const fn of this.listeners.get(type) ?? []) await fn({ type });
  }
}

/**
 * The globals a page reads, as the process had them when this module loaded: every world puts these back (or
 * removes them) whatever the order of the after hooks.
 * @type {Record<string, unknown>}
 */
const ORIGINAL = Object.fromEntries(
  ["document", "window", "HTMLElement"]
    .filter((name) => Object.hasOwn(globalThis, name))
    .map((name) => [name, /** @type {any} */ (globalThis)[name]]),
);

/** The clock of the process when this module loaded. */
const REAL_NOW = Date.now;

/**
 * The stub of js/api.js in the copy: `call` answers by globalThis.__miniApi, the session is an org_owner's (or
 * globalThis.__miniRole), or `me` answers by globalThis.__miniMe when a test gives one, `reauthToken` asks POST /api/auth/reauth of
 * globalThis.__miniApi; `signedOut` is the real one
 * (the real module stays in the copy as js/api-real.js). With no language asked (globalThis.__miniLang) the frame is
 * ru and writes the key; with one it says the words of the copy's texts module and globalThis.__miniSwitch switches
 * the language.
 */
const API_STUB = `import { TEXTS } from "../shared/i18n/texts.js";
import { applyTexts, fill, text } from "./dom.js";
export { signedOut } from "./api-real.js";
export const AUTH_CODES = [];
export const errorKey = (code) => "auth_err_" + code;
export const me = () => globalThis.__miniMe ? globalThis.__miniMe() : Promise.resolve({ ok: true, body: { memberships: [{ role: globalThis.__miniRole ?? "org_owner" }] } });
export const call = (method, p, body) => globalThis.__miniApi(method, p, body);
export const reauthToken = async (password, purpose, code) => {
  const r = await globalThis.__miniApi("POST", "/api/auth/reauth", { password, purpose, code });
  return r.ok ? { ok: true, token: String(r.body.token) } : { ok: false, code: r.code };
};
export const mountFrame = (doc, onLang = () => {}) => {
  const words = typeof globalThis.__miniLang === "string";
  let lang = words ? globalThis.__miniLang : "ru";
  const values = new Map();
  globalThis.__miniSwitch = async (next) => {
    lang = next;
    applyTexts(doc, TEXTS, lang);
    for (const [node, vals] of values) {
      const key = node.getAttribute("data-t");
      if (key !== null) node.textContent = fill(text(TEXTS, key, lang), vals);
    }
    await onLang(lang);
  };
  return {
    lang: () => lang,
    say: (node, key, vals = {}) => {
      if (!words) { node.textContent = key; return; }
      node.setAttribute("data-t", key);
      values.set(node, vals);
      node.textContent = fill(text(TEXTS, key, lang), vals);
    },
    clear: (node) => {
      if (words) { node.removeAttribute("data-t"); values.delete(node); }
      node.textContent = "";
    },
  };
};
`;

/**
 * Lets every pending promise and immediate run.
 * @returns {Promise<void>}
 */
export async function settle() {
  for (let i = 0; i < 30; i += 1)
    await new Promise((resolve) => setImmediate(resolve));
}

/**
 * The real page script of a copy of app/public on a fresh Document. `api(method, path, body)` answers every call of
 * the page; `clock` (ms) makes Date.now fake and the page's window timers fake (`timers` lists them, `fire` runs
 * one); `role` is the membership of the session; `me` answers GET /api/auth/me in place of that session; `hidden`
 * names the ids the page's HTML holds with the hidden attribute (made hidden before the script runs); `lang` makes the
 * frame say the words of that language (`switchLang` switches it as the language buttons do).
 * @param {import("node:test").TestContext} t
 * @param {string} script the page script, e.g. "js/pages/spec.js"
 * @param {{ search: string, api: (method: string, p: string, body?: any) => Promise<any>, clock?: number, role?: string, lang?: string, me?: () => Promise<any>, hidden?: string[] }} o
 */
export async function pageWorld(t, script, o) {
  const dir = tempDir(t);
  const pub = path.join(dir, "public");
  for (const part of ["js", "shared", "office"])
    fs.cpSync(path.join(APP, "public", part), path.join(pub, part), {
      recursive: true,
    });
  fs.renameSync(
    path.join(pub, "js", "api.js"),
    path.join(pub, "js", "api-real.js"),
  );
  fs.writeFileSync(path.join(pub, "js", "api.js"), API_STUB);
  const g = /** @type {any} */ (globalThis);
  const doc = new Document();
  for (const id of o.hidden ?? []) {
    const made = doc.getElementById(id);
    made.hidden = true;
  }
  /** @type {Map<number, { fn: Function, ms: number, kind: string }>} */
  const timers = new Map();
  let nextId = 1;
  let clock = o.clock ?? 0;
  const fake = o.clock !== undefined;
  /** @type {any} */
  const win = {
    location: { search: o.search, replace() {}, assign() {}, href: "" },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    addEventListener() {},
  };
  if (fake) {
    Date.now = () => clock;
    win.setTimeout = (/** @type {Function} */ fn, /** @type {number} */ ms) => {
      const id = nextId++;
      timers.set(id, { fn, ms, kind: "timeout" });
      return id;
    };
    win.clearTimeout = (/** @type {number} */ id) => timers.delete(id);
    win.setInterval = (
      /** @type {Function} */ fn,
      /** @type {number} */ ms,
    ) => {
      const id = nextId++;
      timers.set(id, { fn, ms, kind: "interval" });
      return id;
    };
    win.clearInterval = (/** @type {number} */ id) => timers.delete(id);
  } else {
    win.setTimeout = setTimeout;
    win.clearTimeout = clearTimeout;
    win.setInterval = setInterval;
    win.clearInterval = clearInterval;
  }
  g.document = doc;
  g.window = win;
  g.HTMLElement = Element;
  g.__miniApi = o.api;
  g.__miniRole = o.role;
  g.__miniMe = o.me;
  // A world with no language asked writes the keys, even after a world with one in the same test.
  if (o.lang !== undefined) g.__miniLang = o.lang;
  else delete g.__miniLang;
  t.after(() => {
    // A global the page did not find is removed again, not left as undefined (another test may read its presence).
    for (const name of /** @type {const} */ ([
      "document",
      "window",
      "HTMLElement",
    ]))
      if (Object.hasOwn(ORIGINAL, name)) g[name] = ORIGINAL[name];
      else delete g[name];
    Date.now = REAL_NOW;
    delete g.__miniApi;
    delete g.__miniRole;
    delete g.__miniMe;
    delete g.__miniLang;
    delete g.__miniSwitch;
    for (const id of [...timers.keys()]) timers.delete(id);
  });
  await import(pathToFileURL(path.join(pub, script)).href);
  await settle();
  return {
    doc,
    win,
    timers,
    /** @param {number} ms */
    setClock: (ms) => {
      clock = ms;
    },
    /** @param {string} next the language the frame switches to, as its language buttons do */
    async switchLang(next) {
      await g.__miniSwitch(next);
      await settle();
    },
    /** @param {(t: { ms: number, kind: string }) => boolean} pick runs (and removes) the first timer it picks */
    async fire(pick) {
      const hit = [...timers.entries()].find(([, x]) => pick(x));
      if (!hit) return false;
      if (hit[1].kind === "timeout") timers.delete(hit[0]);
      await hit[1].fn();
      await settle();
      return true;
    },
  };
}
