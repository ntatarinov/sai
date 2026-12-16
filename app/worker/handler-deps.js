import { verifyGuardSync } from "./guard/claude-guard.js";
import { HANDLERS } from "./jobs/registry.js";

// The wiring of the job handlers into the loop (REQ-124; the code design M3BUILD, 4.2): what createWorker needs to
// serve them. It is its own file because a test can import it and cannot import main.js, which runs on import. The
// file system is handed in by main.js. Both checks answer at once.

/**
 * The reads of node:fs this wiring uses.
 * @typedef {object} SyncReads
 * @property {(p: string) => import("./guard/claude-guard.js").GuardStat} lstatSync
 * @property {(p: string) => string[]} readdirSync
 * @property {(p: string) => Uint8Array} readFileSync
 */

/**
 * @param {object} o
 * @param {SyncReads} o.fsSync the node:fs of the worker
 * @param {string} o.home the worker's home
 * @param {string} o.guardSha256 the sha256 installGuard answered
 * @param {Record<string, string | undefined>} o.env the environment of the worker, handed on as it is
 */
export function handlerDeps({ fsSync, home, guardSha256, env }) {
  const guardFs = Object.freeze({
    lstat: (/** @type {string} */ p) => fsSync.lstatSync(p),
    readdir: (/** @type {string} */ p) => fsSync.readdirSync(p),
    readFile: (/** @type {string} */ p) => fsSync.readFileSync(p),
  });
  return {
    handlers: HANDLERS,
    syncFs: Object.freeze({
      /** A name that cannot be read counts as present: an unreadable STOP file still stops. */
      exists(/** @type {string} */ p) {
        try {
          fsSync.lstatSync(p);
          return true;
        } catch (err) {
          return /** @type {{ code?: unknown }} */ (err)?.code !== "ENOENT";
        }
      },
    }),
    verifyGuardSync: () => verifyGuardSync(guardFs, home, guardSha256),
    env: /** @type {Record<string, string>} */ (env),
  };
}
