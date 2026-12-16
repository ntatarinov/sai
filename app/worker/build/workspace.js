// The workspace of one build (REQ-124; the code design M3BUILD, 4.5): the folder of the organisation under the home
// of the worker, a project of the team core in it, the approved body as work/SPEC.md, read only, and an empty
// work/site/. And the check that SPEC.md is still the file that was written: the agents can change what they can
// read, so it is looked at again after every run.

import { createHash } from "node:crypto";
import fs, { constants } from "node:fs";
import path from "node:path";
import { renderSpec } from "../../public/shared/spec/render.js";
import { GOAL } from "./goal.js";

/**
 * @typedef {import("./scan.js").ScanStats & { mode: number, uid?: number }} WorkStats
 */

/**
 * The reads of a workspace: the calls of node:fs under their names without `Sync`.
 * @typedef {Omit<import("./scan.js").ReadFs, "lstat" | "fstat"> & {
 *   lstat: (p: string) => WorkStats,
 *   fstat: (fd: number) => WorkStats,
 * }} ReadFs
 */

/**
 * The reads and the two writes. There is no chmod: a mode is given when the name is made.
 * @typedef {ReadFs & {
 *   mkdir: (p: string, options: { mode: number }) => void,
 *   writeFile: (p: string, bytes: Uint8Array, options: { flag: "wx", mode: number }) => void,
 * }} FsSync
 */

/**
 * @typedef {object} SpecState
 * @property {"file" | "link" | "missing" | "other"} kind
 * @property {number} mode the permission bits
 * @property {number} nlink
 * @property {number} size
 * @property {string | null} sha256 of the bytes; null when they were not read
 */

/**
 * @typedef {object} Workspace
 * @property {string} projectId the id the core gave the project
 * @property {string} projectHome the folder of the organisation's projects: the `home` of the core
 * @property {string} projectDir
 * @property {string} specPath
 * @property {string} siteDir
 * @property {SpecState} spec SPEC.md as it was written
 */

/** The default FsSync: a thin wrapper over node:fs. @type {Readonly<FsSync>} */
export const NODE_FS = Object.freeze({
  lstat: (p) => fs.lstatSync(p),
  readdir: (p) => fs.readdirSync(p),
  open: (p, flags) => fs.openSync(p, flags),
  fstat: (fd) => fs.fstatSync(fd),
  read: (fd, buffer, offset, length, position) =>
    fs.readSync(fd, buffer, offset, length, position),
  close: (fd) => fs.closeSync(fd),
  mkdir: (p, options) => {
    fs.mkdirSync(p, options);
  },
  writeFile: (p, bytes, options) => fs.writeFileSync(p, bytes, options),
});

/** Never through a link. */
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW;

/** The form of an organisation id: it becomes a segment of a path. */
const ORG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Makes the folder, or takes the one that is there when it is a real folder of the worker's user.
 * @param {FsSync} io
 * @param {string} dir
 */
function ownFolder(io, dir) {
  try {
    io.mkdir(dir, { mode: 0o700 });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== "EEXIST") throw err;
  }
  const stats = io.lstat(dir);
  // a platform without user ids has nothing to compare
  const uid = process.getuid?.();
  if (
    stats.isSymbolicLink() ||
    !stats.isDirectory() ||
    (uid !== undefined && stats.uid !== uid)
  )
    throw new Error(
      "workspace: an organisation folder is not a folder of the worker",
    );
}

/**
 * The hex sha256 of the open file, read in pieces; null when it does not hold `size` bytes.
 * @param {ReadFs} io
 * @param {number} fd
 * @param {number} size
 */
function hashOf(io, fd, size) {
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(65536);
  let length = 0;
  // one byte more than expected, so a file that grew under the read is seen and the read still ends
  while (length <= size) {
    const want = Math.min(buffer.length, size + 1 - length);
    const got = io.read(fd, buffer, 0, want, length);
    if (got === 0) break;
    hash.update(buffer.subarray(0, got));
    length += got;
  }
  return length === size ? hash.digest("hex") : null;
}

/**
 * @param {SpecState["kind"]} kind
 * @param {WorkStats | null} stats
 * @param {string | null} [sha256]
 * @returns {SpecState}
 */
const specState = (kind, stats, sha256 = null) => ({
  kind,
  mode: stats === null ? 0 : stats.mode & 0o7777,
  nlink: stats === null ? 0 : stats.nlink,
  size: stats === null ? 0 : stats.size,
  sha256,
});

/**
 * What stands at the path of SPEC.md now. It answers at once and does not throw: what cannot be read is `other`. The
 * bytes of a regular file are read and hashed every time.
 * @param {ReadFs} io
 * @param {string} specPath
 * @returns {SpecState}
 */
export function readSpecState(io, specPath) {
  let seen;
  try {
    seen = io.lstat(specPath);
  } catch (err) {
    const code = /** @type {NodeJS.ErrnoException} */ (err).code;
    return specState(code === "ENOENT" ? "missing" : "other", null);
  }
  if (seen.isSymbolicLink()) return specState("link", seen);
  if (!seen.isFile()) return specState("other", seen);
  try {
    const fd = io.open(specPath, OPEN_FLAGS);
    try {
      const now = io.fstat(fd);
      if (!now.isFile() || now.dev !== seen.dev || now.ino !== seen.ino)
        return specState("other", now);
      const sha256 = hashOf(io, fd, now.size);
      return specState(sha256 === null ? "other" : "file", now, sha256);
    } finally {
      io.close(fd);
    }
  } catch {
    return specState("other", seen);
  }
}

/**
 * Whether SPEC.md is still what was written: a regular file, read only, with one name, of the same size and bytes.
 * @param {SpecState} recorded
 * @param {SpecState} now
 */
export function sameSpec(recorded, now) {
  return (
    now.kind === "file" &&
    now.mode === 0o444 &&
    now.nlink === 1 &&
    now.size === recorded.size &&
    now.sha256 === recorded.sha256
  );
}

/**
 * Makes the workspace of one build, step by step; a step that fails throws and leaves what was made before it (a
 * project of the core is never deleted). Nothing is made for an organisation id that is not of its form.
 * @param {object} io
 * @param {FsSync} io.fs
 * @param {Pick<import("../core-bridge.js").Core, "createProject">} io.core
 * @param {"api" | "fake"} io.mode every other value than api gets the scripted executor
 * @param {Uint8Array} [io.scenarioBytes] the scenario of the scripted executor
 * @param {object} o
 * @param {string} o.home the home of the worker
 * @param {string} o.orgId
 * @param {unknown} o.body the approved body, its sha256 already checked
 * @param {number} o.ceilingCents the ceiling of the build: the budget of the project
 * @returns {Workspace}
 */
export function prepareWorkspace(io, { home, orgId, body, ceilingCents }) {
  if (typeof orgId !== "string" || !ORG_ID.test(orgId))
    throw new Error("workspace: the organisation id is not of its form");
  const orgs = path.join(home, "orgs");
  ownFolder(io.fs, orgs);
  const projectHome = path.join(orgs, orgId);
  ownFolder(io.fs, projectHome);

  const executor =
    io.mode === "api"
      ? { executor: "claude-cli" }
      : {
          executor: "scripted",
          // the core takes a Buffer only
          scenario_bytes: Buffer.from(
            /** @type {Uint8Array} */ (io.scenarioBytes),
          ),
        };
  const created = io.core.createProject(
    { goal: GOAL, budget_usd: ceilingCents / 100, ...executor },
    { home: projectHome },
  );
  const projectId = /** @type {string} */ (created.id);
  const projectDir = path.join(projectHome, projectId);
  const specPath = path.join(projectDir, "work", "SPEC.md");
  io.fs.writeFile(specPath, Buffer.from(renderSpec(body), "utf8"), {
    flag: "wx",
    mode: 0o444,
  });
  const spec = readSpecState(io.fs, specPath);
  const siteDir = path.join(projectDir, "work", "site");
  io.fs.mkdir(siteDir, { mode: 0o700 });
  return { projectId, projectHome, projectDir, specPath, siteDir, spec };
}
