import { createHash } from "node:crypto";
import path from "node:path";
import { WorkerError } from "../errors.js";

// The workspace guard in the container (REQ-119 criterion 7; ARCH §9.4 adapted; the code design M2WORK, 4.10.5 and
// C20). At every start the worker writes the POSIX sh script `$SAI_WORKER_HOME/bin/claude-guard` itself (LF only,
// whatever the checkout: no shell file is stored under app/worker), sets the file and `bin/` to mode 0500 and keeps
// the sha256 of the bytes; before every job verifyGuard reads them again, and checks that `logs/`,
// `logs/guard.log` and `quarantine/` are still no link and still belong to the worker's user (decisions/0142
// Addition 7); a job handler asks the same answer at once from verifyGuardSync, right before a process starts (the
// code design M3BUILD, 4.2). The script refuses a working folder outside `<home>/orgs/` and `<home>/oneshot/`, moves
// the agent settings of the folder and of each parent up to the home into `<home>/quarantine/<UTC stamp>-<pid>/<depth>/`
// (a folder of its own run: made without -p, so an existing one refuses; `mv -n` never overwrites) with one JSON line
// per move in `<home>/logs/guard.log`, then `exec`s the real binary (the pid stays). In M2 the real CLI is not in
// the image (R3.3): the guard is proved with fake binaries only. The install never follows a link and never removes
// anything but its own old file.

/** The path of the real CLI in the image (it enters with R3.3). */
export const CLAUDE_BIN = "/usr/local/bin/claude";

/** The closed list of the reasons of a refused install. */
export const GUARD_REASONS = Object.freeze([
  "bin",
  "bin_entries",
  "file",
  "write",
  "logs",
  "quarantine",
  "guard_log",
]);

/** The names the script moves into the quarantine. */
export const GUARDED_NAMES = Object.freeze([
  ".claude",
  ".mcp.json",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".claude.json",
]);

const GUARD_FILE = "claude-guard";
const SAFE_PATH = /^\/[A-Za-z0-9._/-]{1,200}$/;

/**
 * @typedef {object} GuardStat
 * @property {() => boolean} isDirectory
 * @property {() => boolean} isFile
 * @property {() => boolean} isSymbolicLink
 * @property {number} mode
 * @property {number} uid
 */

/**
 * @typedef {object} GuardFs
 * @property {(p: string) => Promise<GuardStat>} lstat rejects with code ENOENT for a missing name
 * @property {(p: string, mode: number) => Promise<void>} mkdir one folder, not recursive
 * @property {(p: string, mode: number) => Promise<void>} chmod
 * @property {(p: string) => Promise<string[]>} readdir
 * @property {(p: string) => Promise<void>} unlink
 * @property {(p: string, bytes: Uint8Array, mode: number) => Promise<void>} writeNew an exclusive create (`wx`):
 *   it never follows or overwrites an existing name
 * @property {(p: string) => Promise<Uint8Array>} readFile
 */

/**
 * What the check that answers at once reads with: the reads of GuardFs, without a promise.
 * @typedef {object} GuardSyncFs
 * @property {(p: string) => GuardStat} lstat throws with code ENOENT for a missing name
 * @property {(p: string) => string[]} readdir
 * @property {(p: string) => Uint8Array} readFile
 */

/**
 * @param {string} text
 * @param {string} name
 */
function safe(text, name) {
  if (!SAFE_PATH.test(text) || text.split("/").includes(".."))
    throw new TypeError(`${name} is not a safe absolute path`);
  return text;
}

/**
 * The text of the guard script (LF line ends only).
 * @param {{ home: string, realBin: string }} o
 * @returns {string}
 */
export function guardScript({ home, realBin }) {
  const h = safe(path.posix.normalize(home), "home").replace(/\/+$/, "");
  const bin = safe(realBin, "realBin");
  return [
    "#!/bin/sh",
    "# claude-guard: written by the Sai worker at its start; the worker checks its bytes before every job.",
    "set -u",
    `home='${h}'`,
    `real='${bin}'`,
    'cwd="$(pwd -P)" || exit 126',
    'case "$cwd/" in',
    '  "$home/orgs/"?*|"$home/oneshot/"?*) ;;',
    '  *) echo "claude-guard: refused: the working folder is outside orgs/ and oneshot/ of the home" >&2; exit 126 ;;',
    "esac",
    'q="$home/quarantine/$(date -u +%Y%m%dT%H%M%SZ)-$$"',
    "made=0",
    'dir="$cwd"',
    "depth=0",
    "while :; do",
    `  for name in ${GUARDED_NAMES.join(" ")}; do`,
    '    if [ -e "$dir/$name" ] || [ -L "$dir/$name" ]; then',
    '      if [ "$made" = 0 ]; then mkdir "$q" || exit 126; made=1; fi',
    '      [ -d "$q/$depth" ] || mkdir "$q/$depth" || exit 126',
    '      mv -n "$dir/$name" "$q/$depth/$name" || exit 126',
    '      if [ -e "$dir/$name" ] || [ -L "$dir/$name" ]; then exit 126; fi',
    `      printf '{"ts":"%s","event":"guard_moved","name":"%s","depth":%d}\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$name" "$depth" >> "$home/logs/guard.log" || exit 126`,
    "    fi",
    "  done",
    '  if [ "$dir" = "$home" ]; then break; fi',
    '  dir="$(dirname "$dir")"',
    "  depth=$((depth + 1))",
    "done",
    'exec "$real" "$@"',
    "",
  ].join("\n");
}

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * @param {string} reason
 * @returns {never}
 */
const refuse = (reason) => {
  throw new WorkerError("E_START", `the guard install was refused: ${reason}`, {
    reason,
  });
};

/**
 * The stat of a name, or null when it does not exist; any other error refuses with `reason`.
 * @param {GuardFs} fs
 * @param {string} p
 * @param {string} reason
 * @returns {Promise<GuardStat | null>}
 */
async function statOrNull(fs, p, reason) {
  try {
    return await fs.lstat(p);
  } catch (err) {
    if (/** @type {{ code?: unknown }} */ (err)?.code === "ENOENT") return null;
    return refuse(reason);
  }
}

/**
 * Runs `action`; any error of it refuses with `reason` (the error's text is never printed).
 * @param {string} reason
 * @param {() => Promise<void>} action
 */
async function step(reason, action) {
  try {
    await action();
  } catch (err) {
    if (err instanceof WorkerError) throw err;
    refuse(reason);
  }
}

/**
 * An own folder of the home: absent → made 0700; a folder (not a link) of `uid` → set to 0700; else refused.
 * @param {GuardFs} fs
 * @param {string} dir
 * @param {number} uid
 * @param {string} reason
 */
async function ownFolder(fs, dir, uid, reason) {
  const st = await statOrNull(fs, dir, reason);
  if (st === null) await step(reason, () => fs.mkdir(dir, 0o700));
  else if (!st.isSymbolicLink() && st.isDirectory() && st.uid === uid)
    await step(reason, () => fs.chmod(dir, 0o700));
  else refuse(reason);
}

/**
 * Installs the guard at a start (also over a home kept from an earlier start), in the order of the design's
 * table: bin/, its entries, the old file, the new file, logs/ and quarantine/, logs/guard.log. Answers the
 * sha256 of the written bytes; throws E_START with a reason of GUARD_REASONS.
 * @param {GuardFs} fs
 * @param {string} home
 * @param {string} realBin
 * @param {number} uid
 * @returns {Promise<string>}
 */
export async function installGuard(fs, home, realBin, uid) {
  const bytes = new TextEncoder().encode(guardScript({ home, realBin }));
  const bin = path.posix.join(home, "bin");
  const file = path.posix.join(bin, GUARD_FILE);
  await ownFolder(fs, bin, uid, "bin");
  /** @type {string[]} */
  let names = [];
  await step("bin_entries", async () => {
    names = await fs.readdir(bin);
  });
  if (!(names.length === 0 || (names.length === 1 && names[0] === GUARD_FILE)))
    refuse("bin_entries");
  const old = await statOrNull(fs, file, "file");
  if (old !== null) {
    if (old.isSymbolicLink() || !old.isFile() || old.uid !== uid)
      refuse("file");
    await step("file", () => fs.unlink(file));
  }
  await step("write", async () => {
    await fs.writeNew(file, bytes, 0o700);
    await fs.chmod(file, 0o500);
    await fs.chmod(bin, 0o500);
    const back = await fs.readFile(file);
    if (sha256(back) !== sha256(bytes)) throw new Error("bytes differ");
  });
  await ownFolder(fs, path.posix.join(home, "logs"), uid, "logs");
  await ownFolder(fs, path.posix.join(home, "quarantine"), uid, "quarantine");
  const log = await statOrNull(
    fs,
    path.posix.join(home, "logs", "guard.log"),
    "guard_log",
  );
  if (
    log !== null &&
    (log.isSymbolicLink() || !log.isFile() || log.uid !== uid)
  )
    refuse("guard_log");
  return sha256(bytes);
}

/**
 * Whether a folder of the home is still as the install left it: a folder (not a link) of mode 0700 owned by `uid`.
 * @param {GuardStat} st
 * @param {number} uid
 */
const ownFolderNow = (st, uid) =>
  !st.isSymbolicLink() &&
  st.isDirectory() &&
  st.uid === uid &&
  (st.mode & 0o777) === 0o700;

// The rules of the check, each once: verifyGuard and verifyGuardSync differ only in how they read.

/**
 * `bin/` as the install left it: a folder (not a link) of mode 0500.
 * @param {GuardStat} st
 */
const binNow = (st) =>
  !st.isSymbolicLink() && st.isDirectory() && (st.mode & 0o777) === 0o500;

/**
 * `bin/` holds the guard file and no other name.
 * @param {string[]} names
 */
const onlyGuard = (names) => names.length === 1 && names[0] === GUARD_FILE;

/**
 * The guard file as the install left it: a regular file (not a link) of mode 0500.
 * @param {GuardStat} st
 */
const guardFileNow = (st) =>
  !st.isSymbolicLink() && st.isFile() && (st.mode & 0o777) === 0o500;

/**
 * `logs/guard.log`: absent (null), or a regular file (not a link) of `uid`.
 * @param {GuardStat | null} st
 * @param {number} uid
 */
const guardLogNow = (st, uid) =>
  st === null || (!st.isSymbolicLink() && st.isFile() && st.uid === uid);

/**
 * Checks the guard again (before every job): `bin/` a folder of mode 0500 holding only the guard file, the file
 * a regular file of mode 0500 whose bytes have the kept sha256; and the places the script writes to (decisions/0142
 * Addition 7): `logs/` and `quarantine/` folders (not links) of mode 0700, `logs/guard.log` absent or a regular file
 * (not a link), all three owned by the user that owns `bin/` (the worker's user, checked by the install). Any
 * change, or any error, is "guard_tampered".
 * @param {GuardFs} fs
 * @param {string} home
 * @param {string} expected the sha256 installGuard answered
 * @returns {Promise<null | "guard_tampered">}
 */
export async function verifyGuard(fs, home, expected) {
  const bin = path.posix.join(home, "bin");
  const file = path.posix.join(bin, GUARD_FILE);
  try {
    const b = await fs.lstat(bin);
    if (!binNow(b)) return "guard_tampered";
    if (!onlyGuard(await fs.readdir(bin))) return "guard_tampered";
    if (!guardFileNow(await fs.lstat(file))) return "guard_tampered";
    if (sha256(await fs.readFile(file)) !== expected) return "guard_tampered";
    for (const name of ["logs", "quarantine"])
      if (!ownFolderNow(await fs.lstat(path.posix.join(home, name)), b.uid))
        return "guard_tampered";
    const log = await statOrNull(
      fs,
      path.posix.join(home, "logs", "guard.log"),
      "guard_log",
    );
    if (!guardLogNow(log, b.uid)) return "guard_tampered";
    return null;
  } catch {
    return "guard_tampered";
  }
}

/**
 * The check of verifyGuard with the answer at once, for the moment right before a process starts: the same rules in
 * the same order, the same answer. Any error, a missing name included (`logs/guard.log` apart, which may be
 * absent), is "guard_tampered".
 * @param {GuardSyncFs} fs
 * @param {string} home
 * @param {string} expected the sha256 installGuard answered
 * @returns {null | "guard_tampered"}
 */
export function verifyGuardSync(fs, home, expected) {
  const bin = path.posix.join(home, "bin");
  const file = path.posix.join(bin, GUARD_FILE);
  try {
    const b = fs.lstat(bin);
    if (!binNow(b)) return "guard_tampered";
    if (!onlyGuard(fs.readdir(bin))) return "guard_tampered";
    if (!guardFileNow(fs.lstat(file))) return "guard_tampered";
    if (sha256(fs.readFile(file)) !== expected) return "guard_tampered";
    for (const name of ["logs", "quarantine"])
      if (!ownFolderNow(fs.lstat(path.posix.join(home, name)), b.uid))
        return "guard_tampered";
    /** @type {GuardStat | null} */
    let log = null;
    try {
      log = fs.lstat(path.posix.join(home, "logs", "guard.log"));
    } catch (err) {
      if (/** @type {{ code?: unknown }} */ (err)?.code !== "ENOENT")
        return "guard_tampered";
    }
    if (!guardLogNow(log, b.uid)) return "guard_tampered";
    return null;
  } catch {
    return "guard_tampered";
  }
}
