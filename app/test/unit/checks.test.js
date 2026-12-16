import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { validateResult } from "../../public/shared/ai/schemas.js";
import { runChecks } from "../../worker/build/checks.js";
import {
  MODULE_ARGS,
  SCRIPT_ARGS,
  SYNTAX_ARGS,
  checkSyntax,
  defaultRunProcess,
} from "../../worker/build/syntax.js";
import { tempDir } from "../fixtures/helpers.js";

// REQ-124 criteria 7 and 17 (the code design M3BUILD, 4.11 and 7.1.4): the checks of a built tree and the syntax
// check of one built file. The program, the arguments, the options, the codes and the bounds expected here are the
// test's own literals. Every home path and every token is put together at run time: no source line here holds one.

const clock = () => 0;

/**
 * A process function that records its calls and gives the answer of the case.
 * @param {(file: string) => Promise<{ status: number | null, timedOut: boolean }>} answer
 */
function recorder(answer) {
  /** @type {unknown[][]} */
  const calls = [];
  const runProcess = (
    /** @type {string} */ program,
    /** @type {string[]} */ args,
    /** @type {object} */ options,
  ) => {
    calls.push([program, args, options]);
    return answer(args[args.length - 1]);
  };
  return { calls, io: { runProcess, clock } };
}

/** The options of a real call, as checkSyntax gives them. */
const options = () => ({
  env: {},
  shell: /** @type {const} */ (false),
  timeout: 10000,
  windowsHide: /** @type {const} */ (true),
});

test("CK-11 a process killed by the time bound gives timed_out", async (t) => {
  const { io } = recorder(async () => ({ status: null, timedOut: true }));
  assert.deepEqual(await checkSyntax(path.resolve("a.js"), io), {
    ok: false,
    code: "timed_out",
  });
  // The real process function says the same of a child that the bound killed.
  const file = path.join(tempDir(t), "a.js");
  fs.writeFileSync(file, "const x = 1;\n");
  assert.deepEqual(
    await defaultRunProcess(process.execPath, ["--check", file], {
      ...options(),
      timeout: 1,
    }),
    { status: null, timedOut: true },
  );
});

test("CK-17 the real node passes both module forms, names a syntax error and runs nothing of the file", async (t) => {
  const dir = tempDir(t);
  const marker = path.join(dir, "marker");
  const runsAs = `writeFileSync(${JSON.stringify(marker)}, "x");\n`;
  const put = (/** @type {string} */ name, /** @type {string} */ text) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
  const real = (/** @type {string} */ file) =>
    checkSyntax(file, { runProcess: defaultRunProcess, clock });
  const good = [
    put("a.mjs", 'import x from "./none.js";\nexport const y = x;\n'),
    put("b.js", 'const x = require("./none.js");\nmodule.exports = x;\n'),
    put("c.js", "export default 1;\n"),
    // ES modules in .js files, and a classic script that no module may be
    put("i.js", 'import x from "./none.js";\n'),
    put("j.js", "export const y = 1;\n"),
    put("k.js", "with (Math) { var y = max(010, 1); }\n"),
  ];
  for (const file of good)
    assert.deepEqual(await real(file), { ok: true, code: "ok" }, file);
  const bad = [
    put("d.js", "const = ;\n"),
    put("e.mjs", "export const = ;\n"),
    // One line of 1.5 MiB, as a minified file: node prints the whole line, more than the default bound.
    put("f.js", `const a = [${"1,".repeat(768 * 1024)}];const = ;`),
    // broken ES modules in .js files: `node --check` alone exits 0 for each of them
    put("l.js", "export const a = 1;\nconst b = ;\n"),
    put("m.js", 'import { a } from "./none.js";\nconst b = ;\n'),
    put("n.js", "export const = ;\n"),
    put("o.js", 'import { a } from "./x.js";\nimport { a } from "./y.js";\n'),
  ];
  for (const file of bad)
    assert.deepEqual(
      await real(file),
      { ok: false, code: "syntax_error" },
      file,
    );
  const runs = [
    put("g.mjs", `import { writeFileSync } from "node:fs";\n${runsAs}`),
    put("h.js", `const { writeFileSync } = require("node:fs");\n${runsAs}`),
    put("p.js", `import { writeFileSync } from "node:fs";\n${runsAs}`),
  ];
  for (const file of runs) {
    assert.deepEqual(await real(file), { ok: true, code: "ok" }, file);
    assert.ok(!fs.existsSync(marker), `${file} did not run`);
  }
  // The control: run without --check, the same file does make the marker.
  execFileSync(process.execPath, [runs[1]], { env: {} });
  assert.ok(fs.existsSync(marker));
});

// ---- runChecks: C1 to C6 and C8. C7 over the files of a tree has its own cases, below. ----

const S = "/";
/** The worker's home of the cases: a folder that none of H1 to H3 reads, so only its own pattern can hit it. */
const HOME = "/var/lib/sai-worker";
const TOKEN = `gh${"p"}_${"a1B2c3D4e5F6".repeat(3)}`;
const MIB = 1024 * 1024;

const META =
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width">';
/** A page that passes every check, with the given head and body. */
const html = (body = "", head = META) =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>\n`;

/**
 * The files of a tree as the scan gives them; a good start page unless the case brings its own or takes it away.
 * @param {Record<string, string | null>} [given]
 */
function listed(given = {}) {
  return Object.entries({ "index.html": html(), ...given }).flatMap(
    ([name, text]) =>
      text === null
        ? []
        : [{ path: name, bytes: Buffer.byteLength(text), sha256: "", text }],
  );
}

/**
 * Runs the checks of one tree and compares every item: `failing` names the codes of the checks that must fail.
 * @param {string} name of the case
 * @param {Record<string, string | null>} given
 * @param {Record<string, string>} [failing]
 */
async function expect(name, given, failing = {}) {
  const files = listed(given);
  const result = await runChecks(files, {
    checkSyntax: async () => ({ ok: true, code: "ok" }),
    root: path.resolve("site"),
    home: HOME,
    clock,
  });
  const ids = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"];
  assert.deepEqual(
    result.items.map((item) => item.id),
    ids,
    name,
  );
  for (const item of result.items) {
    const code = failing[item.id] ?? "ok";
    assert.deepStrictEqual(
      item,
      { id: item.id, ok: code === "ok", code },
      `${name}: ${item.id}`,
    );
  }
  assert.equal(result.total, 8, name);
  assert.equal(
    result.passed,
    result.items.filter((item) => item.ok).length,
    name,
  );
  assert.equal(result.passed, 8 - Object.keys(failing).length, name);
  assert.equal(
    validateResult("build", {
      outcome: "built",
      checks: result,
      manifest_sha256: "0".repeat(64),
      files: 1,
      bytes: 1,
    }),
    null,
    name,
  );
}

test("CK-1 C1 holds the tree to 300 files, 2 MiB a file, 8 MiB in all and a depth of 8", async () => {
  const many = (/** @type {number} */ n) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}.txt`, "x"]));
  await expect("300 files", many(299));
  await expect("301 files", many(300), { C1: "limits" });
  const big = (/** @type {number} */ bytes) => "-\n".repeat(bytes / 2);
  await expect("a file of 2 MiB", { "a.txt": big(2 * MIB) });
  await expect(
    "a byte over a file",
    { "a.txt": `${big(2 * MIB)}x` },
    {
      C1: "limits",
    },
  );
  // two bytes of UTF-8 each: the bytes count, not the characters
  await expect(
    "bytes, not characters",
    { "a.txt": "é".repeat(MIB + 1) },
    {
      C1: "limits",
    },
  );
  const page = Buffer.byteLength(html());
  const full = {
    "a.txt": big(2 * MIB),
    "b.txt": big(2 * MIB),
    "c.txt": big(2 * MIB),
    "d.txt": "x".repeat(2 * MIB - page),
  };
  await expect("8 MiB in all", full);
  await expect(
    "a byte over the total",
    { ...full, "e.txt": "x" },
    {
      C1: "limits",
    },
  );
  await expect("depth 8", { "a/b/c/d/e/f/g/h.txt": "x" });
  await expect("depth 9", { "a/b/c/d/e/f/g/h/i.txt": "x" }, { C1: "limits" });
});

test("CK-2 C2 holds every segment to the pattern and every extension to the list", async () => {
  for (const name of [
    "A.HTM",
    "a.Css",
    "a.txt",
    "a.md",
    "a.svg",
    "a.webmanifest",
    "a.xml",
    `${"a".repeat(76)}.txt`,
    "dir.d/a-b_c.TXT",
  ])
    await expect(name, { [name]: name.endsWith(".HTM") ? html() : "x" });
  for (const [name, text] of [
    ["a.js", ""],
    ["a.MJS", ""],
    ["a.json", "{}"],
  ])
    await expect(name, { [name]: text });
  for (const name of [
    ".env",
    "a b.txt",
    `${"a".repeat(77)}.txt`,
    "a.png",
    "a.HTML5",
    "README",
    "my site/a.txt",
    ".well-known/a.txt",
  ])
    await expect(name, { [name]: "x" }, { C2: "path_rule" });
});

test("CK-3 C3 finds a secret, a home folder and the worker home, and no look-alike", async () => {
  for (const text of [
    `https://example.test${S}home${S}page`,
    `Clients${S}Users${S}Partners`,
    `${S}homepage${S}x`,
    `${S}users${S}bob${S}x`,
    `file:${S}${S}${S}var${S}www${S}x`,
    "/var/lib/sai-workers",
  ])
    await expect(text, { "a.txt": text });
  for (const text of [
    TOKEN,
    `see ${S}home${S}alice${S}x`,
    `${S}Users${S}bob${S}x`,
    `${S}root${S}x`,
    `c:${S}users${S}bob`,
    HOME,
    `${HOME}/orgs/x`,
  ])
    await expect(text, { "a.txt": text }, { C3: "secret" });
});

test("CK-4 C4 wants a start page with a UTF-8 charset and a viewport, in that order", async () => {
  const viewport = '<meta name="viewport" content="width=device-width">';
  const charset = '<meta charset="utf-8">';
  for (const head of [
    META,
    `<META CHARSET='UTF-8'>${viewport}`,
    `<meta charset=utf-8>${viewport}`,
    `<meta charset="utf-8" />${viewport}`,
    `${charset}<META NAME='viewport' content="width=device-width">`,
  ])
    await expect(head, { "index.html": html("", head) });
  for (const [name, head, code] of [
    ["no charset", viewport, "no_charset"],
    ["latin1", `<meta charset="latin1">${viewport}`, "no_charset"],
    [
      "http-equiv only",
      `<meta http-equiv="Content-Type" content="text/html; charset=utf-8">${viewport}`,
      "no_charset",
    ],
    ["in a comment", `<!-- ${charset} -->${viewport}`, "no_charset"],
    ["in a script", `<script>'${charset}'</script>${viewport}`, "no_charset"],
    ["no viewport", charset, "no_viewport"],
    ["neither", "", "no_charset"],
  ])
    await expect(name, { "index.html": html("", head) }, { C4: code });
  for (const name of ["sub/index.html", "Index.html"])
    await expect(
      name,
      { "index.html": null, [name]: html() },
      {
        C4: "no_index",
      },
    );
  await expect(
    "no index and no charset",
    { "index.html": null, "a.html": html("", "") },
    { C4: "no_index" },
  );
});

test("CK-5 C5 wants every local reference relative and naming a file of the tree", async () => {
  const tree = {
    "a.js": "",
    "m.mjs": "",
    "css/a.css": "",
    "img/a.svg": "<svg></svg>",
    "page.html": html(),
  };
  const good = {
    src: '<script src="a.js"></script>',
    href: '<link href="css/a.css?v=2"><a href="page.html#x">x</a>',
    "a fragment, a query and nothing":
      '<a href="#top">x</a><a href="?q=1">x</a><a href="">x</a>',
    "data:": '<img src="data:image/png;base64,AA">',
    escapes: '<img src="img%2Fa.svg"><img src="./img/../img/a.svg">',
    "in a comment": '<!-- <img src="nope.png"> -->',
    "a style": '<style>b { background: url( "img/a.svg" ) }</style>',
    "a style attribute": "<p style=\"background: url('img/a.svg')\">x</p>",
    "markup inside a script":
      "<script>const s = '<img src=\"nope.png\">';</script>",
  };
  for (const [name, body] of Object.entries(good))
    await expect(name, { ...tree, "index.html": html(body) });
  await expect("from the folder of the file", {
    ...tree,
    "sub/b.html": html('<script src="../a.js"></script>'),
    "css/b.css":
      'b{background:url(../img/a.svg)}i{content:"url(nope.svg)"}/* url(nope.svg) */',
    "sub/c.mjs":
      'import x from "../m.mjs";\nimport("../m.mjs");\nimport "../m.mjs";\nexport * from "../a.js";',
  });
  await expect("what is no import", {
    ...tree,
    "b.js": [
      '// import x from "./nope.mjs"',
      '/* import("./nope.mjs") */',
      "const s = 'import x from \"./nope.mjs\"';",
      'const from = "nope"; export const t = from;',
      'const r = /import("nope")/;',
      'const t2 = `import("./nope.mjs")`;',
      'obj.import("./nope.mjs");',
      "import(name);",
    ].join("\n"),
  });
  const bad = {
    "a leading slash": { "index.html": html('<script src="/a.js"></script>') },
    "out of the tree": { "index.html": html('<a href="../a.js">x</a>') },
    "out and back": { "index.html": html('<a href="../site/a.js">x</a>') },
    "an encoded ..": { "index.html": html('<a href="%2e%2e/a.js">x</a>') },
    "no such file": { "index.html": html('<a href="missing.css">x</a>') },
    "a folder": { "index.html": html('<a href="css/">x</a>') },
    "url with a slash": { "css/b.css": "b{background:url(/img/a.svg)}" },
    "url from the root": { "css/b.css": "b{background:url(img/a.svg)}" },
    "a style of a page": {
      "index.html": html("<style>b{background:url(nope.svg)}</style>"),
    },
    "from /": { "b.mjs": 'import x from "/m.mjs";' },
    "from nowhere": { "b.mjs": 'import x from "./nope.mjs";' },
    "names from nowhere": {
      "b.js": 'import { a as b, "c d" as e } from "./nope.mjs";',
    },
    "a star": { "b.mjs": 'export * as n from "./nope.mjs";' },
    dynamic: { "b.js": 'await import("./nope.mjs");' },
    "a bare import": { "b.js": 'import "./nope.mjs";' },
    "after a regular expression": {
      "b.js": 'const r = /\\/*"/g;\nimport("./nope.mjs");',
    },
    "inside a template": {
      "b.js": 'const s = `a ${ {} && import("./nope.mjs")} b`;',
    },
  };
  for (const [name, given] of Object.entries(bad))
    await expect(name, { ...tree, ...given }, { C5: "broken_ref" });
});

test("CK-6 C6 finds every external address", async () => {
  const pages = [
    '<script src="http://a.test/x.js"></script>',
    '<link href="https://a.test/a.css">',
    '<a href="https://a.test/">x</a>',
    "<a HREF = 'HTTPS://a.test/'>x</a>",
    '<a href="&#104;ttps://a.test/">x</a>',
    '<a href="https://wa.me.evil.test/">x</a>',
    '<a href="https://wa.me@evil.test/">x</a>',
    '<a href="http://wa.me/77010000000">x</a>',
    '<script src="https://wa.me/x.js"></script>',
    '<link href="https://wa.me/">',
    '<img src="https://wa.me/x.png">',
    "<style>@font-face{src:url(https://a.test/f.woff)}</style>",
    "<p style=\"background:url('https://a.test/a.png')\">x</p>",
    '<style>@import "https://a.test/a.css";</style>',
    '<script>fetch("https://a.test/")</script>',
    "<script type=module>import 'https://a.test/m.js'</script>",
    '<svg><image xlink:href="https://a.test/a.png"/></svg>',
  ];
  for (const body of pages)
    await expect(body, { "index.html": html(body) }, { C6: "external_url" });
  for (const [name, text] of [
    ["a.css", "@font-face{src:url(https://a.test/f.woff)}"],
    ["a.css", '@import "https://a.test/a.css";'],
    ["a.svg", '<svg><image href="https://a.test/a.png"/></svg>'],
    ["b.js", 'import "https://a.test/m.js";'],
    ["b.js", 'import x from "https://a.test/m.js";'],
    ["b.js", 'import("https://a.test/m.js");'],
    ["b.js", "import(`https://a.test/${name}.js`);"],
    ["b.js", 'fetch("https://a.test/");'],
    ["b.js", "window.fetch('http://a.test/' + id);"],
    [
      "b.js",
      'const x = new XMLHttpRequest();\nx.open("GET", "https://a.test/");',
    ],
  ])
    await expect(text, { [name]: text }, { C6: "external_url" });
  // a protocol-relative address is no file of the tree either
  for (const [name, given] of Object.entries({
    src: { "index.html": html('<script src="//a.test/x.js"></script>') },
    href: { "index.html": html('<link href="//cdn.test/a.css">') },
    url: { "a.css": "b{background:url(//a.test/a.png)}" },
  }))
    await expect(name, given, { C5: "broken_ref", C6: "external_url" });
  await expect("addresses that are only text", {
    "index.html": html(
      '<p>https://a.test/</p><!-- <a href="https://a.test/">x</a> -->',
    ),
    "a.css": "/* url(https://a.test/) */",
    "a.txt": "https://a.test/",
    "b.js":
      '// fetch("https://a.test/")\nconst u = "https://a.test/"; caches.open("v1"); window.open(u, "_blank");',
  });
});

test("CK-8 C8 wants <html and </html> in every page, in any case of letters", async () => {
  await expect("upper case", {
    "a.html": "<HTML lang=ru></HTML>",
    "b.htm": "<html></html>",
    "a.txt": "no element",
    "a.svg": "<svg></svg>",
  });
  for (const [name, file, text] of [
    ["no end", "a.html", "<html>"],
    ["no start", "a.html", "</html>"],
    ["an htm", "a.HTM", "<p>x</p>"],
  ])
    await expect(name, { [file]: text }, { C8: "no_html_tags" });
});

test("CK-9 C6 lets a link to WhatsApp, mailto and tel through, and nothing else outside", async () => {
  for (const address of [
    "https://wa.me/77010000000",
    "https://wa.me/77010000000?text=a&amp;b=1",
    "mailto:a@b.test",
    "tel:+77010000000",
  ])
    await expect(address, {
      "index.html": html(`<a href="${address}">x</a>`),
    });
  for (const [name, given] of Object.entries({
    script: {
      "index.html": html('<script src="https://a.test/x.js"></script>'),
    },
    url: { "a.css": "b{background:url(https://a.test/a.png)}" },
    fetch: { "b.js": 'fetch("https://a.test/");' },
  }))
    await expect(name, given, { C6: "external_url" });
});

// ---- runChecks: C7. The real checkSyntax, a recorder in the place of the process. ----

/** The answers a process gives: its exit status, the kill by the time bound, a kill from outside. */
const exit =
  (/** @type {number | null} */ status, timedOut = false) =>
  async () => ({ status, timedOut });

/**
 * Runs the checks of one tree with C7 over a recorder. `answer` is told the name of the file in the tree.
 * @param {Record<string, string>} given
 * @param {(name: string) => Promise<{ status: number | null, timedOut: boolean }>} [answer]
 * @param {() => number} [now] the clock
 */
async function syntaxRun(given, answer = exit(0), now = clock) {
  const root = path.resolve("site");
  const name = (/** @type {string} */ file) => file.slice(root.length + 1);
  const { calls, io } = recorder((file) => answer(name(file)));
  const result = await runChecks(listed(given), {
    checkSyntax: (file, inTime) =>
      checkSyntax(file, {
        runProcess: io.runProcess,
        clock: now,
        mayStart: inTime,
      }),
    root,
    home: HOME,
    clock: now,
  });
  const started = calls.map((call) =>
    name(/** @type {string} */ (/** @type {string[]} */ (call[1]).at(-1))),
  );
  return { root, calls, started, result };
}

/**
 * Compares the whole result: C7 has the given code, every other check passes unless `failing` names it.
 * @param {Awaited<ReturnType<typeof runChecks>>} result
 * @param {string} code of C7
 * @param {string} name of the case
 * @param {Record<string, string>} [failing]
 */
function assertChecks(result, code, name, failing = {}) {
  const items = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"].map((id) => {
    const found = id === "C7" ? code : (failing[id] ?? "ok");
    return { id, ok: found === "ok", code: found };
  });
  const passed = items.filter((item) => item.ok).length;
  assert.deepStrictEqual(result, { passed, total: 8, items }, name);
}

test("CK-7 C7 takes the code of the first failing file in the code-point order of the paths", async () => {
  const answers = {
    exit1: exit(1),
    timeout: exit(null, true),
    ok: exit(0),
  };
  /** @type {Array<[string, Record<string, keyof typeof answers | "{" | "{}">, string]>} */
  const cases = [
    ["no script", {}, "ok"],
    ["one that fails", { "a.js": "exit1" }, "syntax_error"],
    [
      "not the order of the list",
      { "sub/c.js": "exit1", "b.js": "timeout", "a.mjs": "ok" },
      "timed_out",
    ],
    [
      "upper case first",
      { "a.js": "timeout", "B.js": "exit1" },
      "syntax_error",
    ],
    ["JSON before a script", { "b.js": "exit1", "a.json": "{" }, "bad_json"],
    [
      "a script before JSON",
      { "b.json": "{", "a.js": "exit1" },
      "syntax_error",
    ],
    ["extensions in upper case", { "A.MJS": "exit1" }, "syntax_error"],
    ["JSON in upper case", { "A.JSON": "{" }, "bad_json"],
    ["neither script nor JSON", { "a.txt": "{", "a.webmanifest": "{" }, "ok"],
  ];
  for (const [name, tree, code] of cases) {
    // a script's value names the answer of its process, any other value is the text of the file
    const given = Object.fromEntries(
      Object.entries(tree).map(([file, value]) => [
        file,
        /\.m?js$/i.test(file) ? "const a = 1;\n" : value,
      ]),
    );
    const { result } = await syntaxRun(given, (file) =>
      answers[/** @type {keyof typeof answers} */ (tree[file])](),
    );
    assertChecks(result, code, name);
  }
});

test("CK-10 C7 fails on a non-zero status and on bad JSON and leaves the other checks as they are", async () => {
  const failed = await syntaxRun({ "a.js": "const = ;" }, exit(1));
  assertChecks(failed.result, "syntax_error", "a non-zero status");
  // as a classic script, then as a module
  assert.deepEqual(failed.started, ["a.js", "a.js"]);
  const json = await syntaxRun({ "a.js": "", "z.json": "{" });
  assertChecks(json.result, "bad_json", "bad JSON");
  assert.deepEqual(json.started, ["a.js"]);
  const good = await syntaxRun({
    "a.js": "",
    "m.mjs": "",
    "d/data.json": "[1]",
  });
  assertChecks(good.result, "ok", "a tree of good files");
  assert.deepEqual(good.started, ["a.js", "m.mjs"]);
});

test("CK-12 the process function is given node, the flags of a check, one path and the fixed options, nothing else", async () => {
  const script = ["--no-experimental-detect-module", "--check"];
  const module = ["--experimental-default-type=module", "--check"];
  for (const [given, expected] of [
    [SYNTAX_ARGS, ["--check"]],
    [SCRIPT_ARGS, script],
    [MODULE_ARGS, module],
  ]) {
    assert.deepEqual(given, expected);
    assert.ok(Object.isFrozen(given));
  }
  const { calls, io } = recorder(async () => ({ status: 0, timedOut: false }));
  const js = path.resolve("site/js/app.js");
  const mjs = path.resolve("site/m.mjs");
  for (const file of [js, mjs])
    assert.deepEqual(await checkSyntax(file, io), { ok: true, code: "ok" });
  assert.deepStrictEqual(calls, [
    [process.execPath, [...script, js], options()],
    [process.execPath, ["--check", mjs], options()],
  ]);
  // Through runChecks: the absolute path of each script of the tree, and no process for a JSON file.
  const run = await syntaxRun({
    "m.mjs": "",
    "js/app.js": "",
    "i18n/sk-SK.json": "{}",
  });
  assert.ok(path.isAbsolute(run.root));
  assert.deepStrictEqual(run.calls, [
    [process.execPath, [...script, `${run.root}/js/app.js`], options()],
    [process.execPath, ["--check", `${run.root}/m.mjs`], options()],
  ]);
});

test("CK-13 a process that cannot start gives not_run and no throw", async (t) => {
  for (const answer of [
    () => Promise.reject(new Error("EAGAIN")),
    () => {
      throw new Error("refused");
    },
  ]) {
    const { io } = recorder(answer);
    assert.deepEqual(await checkSyntax(path.resolve("a.js"), io), {
      ok: false,
      code: "not_run",
    });
    // Through runChecks: the run ends and the other checks are reported.
    const { result } = await syntaxRun(
      { "a.js": "", "a.html": "<p>x</p>" },
      answer,
    );
    assertChecks(result, "not_run", "cannot start", { C8: "no_html_tags" });
  }
  // The real process function rejects for a program that is not there, with no path in its error. It starts only
  // this node, so the name of this node is what is made to point at nothing.
  const dir = tempDir(t);
  const node = process.execPath;
  process.execPath = path.join(dir, "absent");
  try {
    await assert.rejects(
      defaultRunProcess(
        process.execPath,
        ["--check", path.join(dir, "a.js")],
        options(),
      ),
      { message: "syntax check: the process could not start" },
    );
  } finally {
    process.execPath = node;
  }
});

test("CK-14 C7 starts no process once 90 seconds have passed since the first one", async () => {
  // every process takes its time on the clock of the case, which does not start at zero
  const run = async (
    /** @type {Record<string, string>} */ given,
    /** @type {Record<string, number>} */ takes,
    /** @type {number} */ status = 0,
  ) => {
    let now = 5000000;
    return syntaxRun(
      given,
      (file) => {
        now += takes[file];
        return exit(status)();
      },
      () => now,
    );
  };
  const four = { "a.js": "", "b.js": "", "c.js": "", "d.js": "" };
  const late = await run(four, {
    "a.js": 30000,
    "b.js": 30000,
    "c.js": 30000,
    "d.js": 30000,
  });
  assertChecks(late.result, "not_run", "the fourth is at the bound");
  assert.deepEqual(late.started, ["a.js", "b.js", "c.js"]);
  const three = { "a.js": "", "b.js": "", "c.js": "" };
  const before = await run(three, { "a.js": 45000, "b.js": 44999, "c.js": 1 });
  assertChecks(before.result, "ok", "a millisecond before the bound");
  assert.deepEqual(before.started, ["a.js", "b.js", "c.js"]);
  const at = await run(three, { "a.js": 45000, "b.js": 45000, "c.js": 1 });
  assertChecks(at.result, "not_run", "at the bound");
  assert.deepEqual(at.started, ["a.js", "b.js"]);
  // a later file is not looked at, a JSON file neither
  const json = await run({ "a.js": "", "b.json": "{" }, { "a.js": 90000 });
  assertChecks(json.result, "not_run", "JSON after the bound");
  // the verdict of a file that was parsed in time stands: two parses of 45 s end at the bound
  const failed = await run(
    { "a.js": "", "b.js": "" },
    { "a.js": 45000, "b.js": 1 },
    1,
  );
  assertChecks(failed.result, "syntax_error", "failed before the bound");
  assert.deepEqual(failed.started, ["a.js", "a.js"]);
  // the second parse of a .js file is a process too: at the bound it is not started, and there is no verdict
  const half = await run({ "a.js": "" }, { "a.js": 90000 }, 1);
  assertChecks(half.result, "not_run", "no second parse after the bound");
  assert.deepEqual(half.started, ["a.js"]);
});

test("CK-15 C7 reads a non-zero status as syntax_error, a kill from outside as not_run", async () => {
  for (const status of [1, 9, 134]) {
    const { result } = await syntaxRun({ "a.js": "" }, exit(status));
    assertChecks(result, "syntax_error", `status ${status}`);
  }
  const killed = await syntaxRun({ "a.js": "" }, exit(null));
  assertChecks(killed.result, "not_run", "status null");
  const tree = { "b.js": "", "a.js": "" };
  for (const [first, second, code] of [
    [null, 1, "not_run"],
    [1, null, "syntax_error"],
  ]) {
    const { result } = await syntaxRun(tree, (file) =>
      exit(/** @type {number | null} */ (file === "a.js" ? first : second))(),
    );
    assertChecks(result, /** @type {string} */ (code), `a.js first: ${first}`);
  }
});

test("CK-18 a .js file passes as a classic script or as a module; a second parse that does not end by itself is no verdict", async () => {
  const file = path.resolve("a.js");
  const script = ["--no-experimental-detect-module", "--check", file];
  const module = ["--experimental-default-type=module", "--check", file];
  const ended = (/** @type {number | null} */ status, timedOut = false) => ({
    status,
    timedOut,
  });
  for (const [name, first, second, code] of [
    ["a module", ended(1), () => ended(0), "ok"],
    ["neither", ended(1), () => ended(1), "syntax_error"],
    ["timed out", ended(1), () => ended(null, true), "timed_out"],
    ["killed", ended(1), () => ended(null), "not_run"],
    [
      "cannot start",
      ended(1),
      () => {
        throw new Error("refused");
      },
      "not_run",
    ],
  ]) {
    let parses = 0;
    const { calls, io } = recorder(async () =>
      (parses += 1) === 1
        ? /** @type {ReturnType<typeof ended>} */ (first)
        : /** @type {() => ReturnType<typeof ended>} */ (second)(),
    );
    assert.deepEqual(
      await checkSyntax(file, io),
      { ok: code === "ok", code },
      String(name),
    );
    assert.deepEqual(
      calls.map((call) => call[1]),
      [script, module],
      String(name),
    );
  }
  // no process when none may be started
  const { calls, io } = recorder(async () => ended(0));
  assert.deepEqual(await checkSyntax(file, { ...io, mayStart: () => false }), {
    ok: false,
    code: "not_run",
  });
  assert.deepEqual(calls, []);
});

test("CK-19 the real process function starts only this node with the flags of a check and one absolute path, with no shell and no environment of the caller", async (t) => {
  const dir = tempDir(t);
  // a space in the name: a shell would cut it in two
  const file = path.join(dir, "a b.js");
  fs.writeFileSync(file, "const x = 1;\n");
  const refused = {
    message: "syntax check: not the check of one file, nothing started",
  };
  for (const [program, args] of [
    [path.join(dir, "other"), ["--check", file]],
    [process.execPath, [file]],
    [process.execPath, ["-e", "1"]],
    [process.execPath, ["--check", "a.js"]],
    [process.execPath, ["--check", file, file]],
    [process.execPath, ["--require", file, "--check", file]],
    [process.execPath, ["--no-experimental-detect-module", file]],
  ])
    await assert.rejects(
      defaultRunProcess(
        /** @type {string} */ (program),
        /** @type {string[]} */ (args),
        options(),
      ),
      refused,
      JSON.stringify(args),
    );
  // the caller asks for a shell and leaves the environment to be inherited: neither is done, or node would not end 0
  const before = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `--require=${path.join(dir, "absent.cjs")}`;
  try {
    assert.deepEqual(
      await defaultRunProcess(
        process.execPath,
        ["--check", file],
        /** @type {any} */ ({ shell: true, timeout: 10000 }),
      ),
      { status: 0, timedOut: false },
    );
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = before;
  }
});

test("CK-20 C6 takes a link of more than 2 048 signs as external without reading its host", async () => {
  const base = "https://wa.me/77010000000?text=";
  const link = (/** @type {number} */ length) => ({
    "index.html": html(
      `<a href="${base}${"a".repeat(length - base.length)}">x</a>`,
    ),
  });
  await expect("a link of 2 048 signs", link(2048));
  await expect("a sign more", link(2049), { C6: "external_url" });
  // a host of many different letters: parsed, it would hold the process for tens of seconds
  const host = Array.from({ length: 100000 }, (_, i) =>
    String.fromCodePoint(0x4e00 + (i % 20000)),
  ).join("");
  await expect(
    "a long host",
    { "index.html": html(`<a href="https://${host}">x</a>`) },
    { C6: "external_url" },
  );
});

test("CK-21 a script of one long line of slashes with no end is read in a time that does not hold up the job", async () => {
  // Read from every "/" to the end of the line, this one line would hold the process for tens of seconds: the
  // checks run in the worker's process, whose heartbeats keep the lease.
  const line = "/[".repeat(128 * 1024);
  const started = Date.now();
  await expect("a line of /[", { "a.js": line, "b.mjs": line.slice(0, 2) });
  const ms = Date.now() - started;
  assert.ok(ms < 10000, `${ms} ms`);
});

test("CK-16 C7 parses a JSON file itself: bad_json, and no process", async () => {
  for (const text of ["{", "", "{'a':1}", "[1,]", "// x\n{}"]) {
    const { result, calls } = await syntaxRun({ "a.json": text });
    assertChecks(result, "bad_json", JSON.stringify(text));
    assert.deepEqual(calls, []);
  }
  for (const text of ["{}", "[]\n", "1", '"x"', "null"]) {
    const { result, calls } = await syntaxRun({ "a.json": text });
    assertChecks(result, "ok", JSON.stringify(text));
    assert.deepEqual(calls, []);
  }
});
