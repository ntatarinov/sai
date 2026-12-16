import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  SYNTAX_ARGS,
  checkSyntax,
  defaultRunProcess,
} from "../../worker/build/syntax.js";
import { tempDir } from "../fixtures/helpers.js";

// REQ-124 criteria 7 and 17 (the code design M3BUILD, 4.11 and 7.1.4): the syntax check of one built file. The
// program, the arguments, the options and the codes expected here are the test's own literals.

const clock = () => 0;

/**
 * A process function that records its calls and gives the answer of the case.
 * @param {() => Promise<{ status: number | null, timedOut: boolean }>} answer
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
    return answer();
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

test("CK-12 the process function is given node, --check, one path and the fixed options, nothing else", async () => {
  assert.deepEqual(SYNTAX_ARGS, ["--check"]);
  assert.ok(Object.isFrozen(SYNTAX_ARGS));
  const { calls, io } = recorder(async () => ({ status: 0, timedOut: false }));
  const files = [path.resolve("site/js/app.js"), path.resolve("site/m.mjs")];
  for (const file of files)
    assert.deepEqual(await checkSyntax(file, io), { ok: true, code: "ok" });
  assert.deepStrictEqual(
    calls,
    files.map((file) => [process.execPath, ["--check", file], options()]),
  );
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
  }
  // The real process function rejects for a program that is not there, with no path in its error.
  const dir = tempDir(t);
  await assert.rejects(
    defaultRunProcess(
      path.join(dir, "absent"),
      ["--check", path.join(dir, "a.js")],
      options(),
    ),
    { message: "syntax check: the process could not start" },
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
  ];
  for (const file of good)
    assert.deepEqual(await real(file), { ok: true, code: "ok" }, file);
  const bad = [
    put("d.js", "const = ;\n"),
    put("e.mjs", "export const = ;\n"),
    // One line of 1.5 MiB, as a minified file: node prints the whole line, more than the default bound.
    put("f.js", `const a = [${"1,".repeat(768 * 1024)}];const = ;`),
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
  ];
  for (const file of runs) {
    assert.deepEqual(await real(file), { ok: true, code: "ok" }, file);
    assert.ok(!fs.existsSync(marker), `${file} did not run`);
  }
  // The control: run without --check, the same file does make the marker.
  execFileSync(process.execPath, [runs[1]], { env: {} });
  assert.ok(fs.existsSync(marker));
});
