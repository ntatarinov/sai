// The one module of the worker that starts a process (REQ-124; the code design M3BUILD, 4.11, C7): the syntax check
// of one built file, `node --check`, which parses the file and runs nothing of it. The child gets no shell, an empty
// environment (nothing of the worker's: no key, no token) and a bounded time. What it prints holds lines of the built
// files, so it is thrown away: it reaches no row, log, result or error.

import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { LIMITS, SCAN } from "../../public/shared/ai/build-limits.js";

// What stands before the one path, by what the file is parsed as: nothing else is ever added. `--check` alone exits 0
// for a `.js` file with `import` or `export` whatever follows, so a `.js` file is parsed by the two other lists.

/** A `.mjs` file. */
export const SYNTAX_ARGS = Object.freeze(["--check"]);
/** A `.js` file as a classic script. */
export const SCRIPT_ARGS = Object.freeze([
  "--no-experimental-detect-module",
  "--check",
]);
/** A `.js` file as a module, asked only when it is no classic script. */
export const MODULE_ARGS = Object.freeze([
  "--experimental-default-type=module",
  "--check",
]);

/**
 * The most the child may print before it is killed. node prints the whole failing line, which in a minified file is the
 * whole file, a byte that is not UTF-8 as three, and a line of marks under it: with a smaller bound (the default is
 * 1 MiB) such a file would end with no verdict instead of a syntax error.
 */
const OUTPUT_MAX_BYTES = 8 * SCAN.maxFileBytes;

/**
 * @typedef {{ env: {}, shell: false, timeout: number, windowsHide: true }} ProcessOptions
 * @typedef {(program: string, args: string[], options: ProcessOptions) =>
 *   Promise<{ status: number | null, timedOut: boolean }>} ProcessFn
 * @typedef {"ok" | "syntax_error" | "timed_out" | "not_run"} SyntaxCode
 */

/**
 * Whether this is the syntax check of one file: this node, one of the three lists of flags and one absolute path.
 * @param {string} program
 * @param {string[]} args
 */
const isCheck = (program, args) =>
  program === process.execPath &&
  [SYNTAX_ARGS, SCRIPT_ARGS, MODULE_ARGS].some(
    (flags) =>
      args.length === flags.length + 1 &&
      flags.every((flag, i) => args[i] === flag),
  ) &&
  isAbsolute(args[args.length - 1]);

/**
 * The real process: the exit status, or that the time ran out. It starts nothing but a syntax check, always with an
 * empty environment and no shell, whatever the caller's options say: of them only the time bound is taken. It rejects
 * only when it starts nothing, and with an error of its own: the one of node:child_process holds the path and what was
 * printed.
 * @type {ProcessFn}
 */
export function defaultRunProcess(program, args, options) {
  if (!isCheck(program, args))
    return Promise.reject(
      new Error("syntax check: not the check of one file, nothing started"),
    );
  return new Promise((resolve, reject) => {
    const child = execFile(
      program,
      args,
      {
        env: {},
        shell: false,
        timeout: options.timeout,
        windowsHide: true,
        maxBuffer: OUTPUT_MAX_BYTES,
        encoding: "buffer",
      },
      (error) => {
        if (error === null) resolve({ status: 0, timedOut: false });
        else if (child.pid === undefined)
          reject(new Error("syntax check: the process could not start"));
        else if (typeof error.code === "number")
          resolve({ status: error.code, timedOut: false });
        else resolve({ status: null, timedOut: error.killed === true });
      },
    );
  });
}

/**
 * The verdict on one `.js` or `.mjs` file. A `.js` file passes as a classic script or as a module: the second parse
 * is made only when the first one ended by itself with a non-zero status. It never rejects: a process that does not
 * start or does not end by itself is no verdict, and so is a parse that may not be started.
 * @param {string} path the absolute path of a file of the scanned folder
 * @param {{ runProcess: ProcessFn, clock: () => number, mayStart?: () => boolean }} io `mayStart` is asked before
 *   every process
 * @returns {Promise<{ ok: boolean, code: SyntaxCode }>}
 */
export async function checkSyntax(path, { runProcess, mayStart = () => true }) {
  const parses = path.toLowerCase().endsWith(".mjs")
    ? [SYNTAX_ARGS]
    : [SCRIPT_ARGS, MODULE_ARGS];
  /** @type {SyntaxCode} */
  let code = "not_run";
  try {
    for (const flags of parses) {
      if (!mayStart()) {
        code = "not_run";
        break;
      }
      const { status, timedOut } = await runProcess(
        process.execPath,
        [...flags, path],
        {
          env: {},
          shell: false,
          timeout: LIMITS.syntaxTimeoutMs,
          windowsHide: true,
        },
      );
      if (timedOut) code = "timed_out";
      else if (status === 0) code = "ok";
      else code = status === null ? "not_run" : "syntax_error";
      if (code !== "syntax_error") break;
    }
  } catch {
    // the process could not start
    code = "not_run";
  }
  return { ok: code === "ok", code };
}
