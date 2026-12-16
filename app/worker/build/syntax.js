// The one module of the worker that starts a process (REQ-124; the code design M3BUILD, 4.11, C7): the syntax check
// of one built file, `node --check`, which parses the file and runs nothing of it. The child gets no shell, an empty
// environment (nothing of the worker's: no key, no token) and a bounded time. What it prints holds lines of the built
// files, so it is thrown away: it reaches no row, log, result or error.

import { execFile } from "node:child_process";
import { LIMITS, SCAN } from "../../public/shared/ai/build-limits.js";

/** What stands before the one path: nothing else is ever added. */
export const SYNTAX_ARGS = Object.freeze(["--check"]);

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
 * The real process: the exit status, or that the time ran out. It rejects only when the process cannot start, and
 * with an error of its own: the one of node:child_process holds the path and what was printed.
 * @type {ProcessFn}
 */
export function defaultRunProcess(program, args, options) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      program,
      args,
      { ...options, maxBuffer: OUTPUT_MAX_BYTES, encoding: "buffer" },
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
 * The verdict on one `.js` or `.mjs` file. It never rejects: a process that does not start or does not end by itself
 * is no verdict.
 * @param {string} path the absolute path of a file of the scanned folder
 * @param {{ runProcess: ProcessFn, clock: () => number }} io
 * @returns {Promise<{ ok: boolean, code: SyntaxCode }>}
 */
export async function checkSyntax(path, { runProcess }) {
  /** @type {SyntaxCode} */
  let code = "not_run";
  try {
    const { status, timedOut } = await runProcess(
      process.execPath,
      [...SYNTAX_ARGS, path],
      {
        env: {},
        shell: false,
        timeout: LIMITS.syntaxTimeoutMs,
        windowsHide: true,
      },
    );
    if (timedOut) code = "timed_out";
    else if (status === 0) code = "ok";
    else if (status !== null) code = "syntax_error";
  } catch {
    // the process could not start
  }
  return { ok: code === "ok", code };
}
