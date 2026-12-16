import { createHash } from "node:crypto";
import { constants } from "node:fs";
import path from "node:path";
import { HOME_PATTERNS, SCAN } from "../../public/shared/ai/build-limits.js";

// The scan of a result tree (REQ-124; the code design M3BUILD, 4.10): the border that keeps secrets, links and
// paths of the machine from leaving it. The walk looks at every entry with lstat and follows no link; a file is
// read once, through one descriptor that is compared with what lstat saw, and every rule of the content is applied to
// those very bytes; the path, which is sent up too, is looked at before the file is opened. A refusal is a closed
// code: it holds no path, no name and no content, and neither does an error thrown here. The module reads the disk only
// through the six members of the seam handed in, and imports nothing of tools/.

/**
 * @typedef {object} ScanStats
 * @property {() => boolean} isSymbolicLink
 * @property {() => boolean} isDirectory
 * @property {() => boolean} isFile
 * @property {number} nlink
 * @property {number} size
 * @property {number} dev
 * @property {number} ino
 */

/**
 * The calls of node:fs under their names without `Sync`.
 * @typedef {object} ReadFs
 * @property {(p: string) => ScanStats} lstat
 * @property {(p: string) => string[]} readdir
 * @property {(p: string, flags: number) => number} open
 * @property {(fd: number) => ScanStats} fstat
 * @property {(fd: number, buffer: Uint8Array, offset: number, length: number, position: number) => number} read
 * @property {(fd: number) => void} close
 */

/** @typedef {{ path: string, bytes: number, sha256: string, text: string }} ScanFile */
/** @typedef {{ code: string }} Refusal */

/** The walk stops here: a cap against a hostile tree. */
const MAX_REFUSALS = 50;

/**
 * The token of a worker (`swk_` and 43 base64url signs, as the app makes it and the start checks read it). It is no
 * form that findSecrets knows, so the scan looks for it itself, anywhere in a text or a path.
 */
const WORKER_TOKEN = /swk_[A-Za-z0-9_-]{43}/;

/**
 * How a file of a build is opened, by every reader of one. Never through a link (where the platform has no O_NOFOLLOW
 * the comparison of the inode still refuses). Never waiting: the open of a FIFO put in the place of the file would
 * block until somebody writes; with O_NONBLOCK it returns and fstat refuses it, and a regular file reads the same.
 */
export const READ_FLAGS =
  constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/** A failure of the disk is not a verdict about the product; the error of node:fs holds a path and is not passed on. */
const unreadable = () => new Error("scan: the result tree could not be read");

/**
 * H1 to H4 and W, the pattern of the worker's own home.
 * @param {string} home
 */
function homePatterns(home) {
  const own = path.posix.normalize(home).replace(/\/+$/, "");
  if (own.length < 2) throw new TypeError("scan: the worker home is too short");
  const literal = own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [
    ...HOME_PATTERNS.map(({ source, flags }) => new RegExp(source, flags)),
    new RegExp(`(?<![A-Za-z0-9._-])${literal}(?![A-Za-z0-9._-])`),
  ];
}

/**
 * The order of code points (the order of the bytes of UTF-8), not of the code units of a string.
 * @param {string} a
 * @param {string} b
 */
const byCodePoint = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/**
 * Whether `dir` is still the real folder that was looked at, and not a link or another folder put in its place.
 * @param {ReadFs} fs
 * @param {{ dir: string, seen: ScanStats }} folder
 */
function unchanged(fs, { dir, seen }) {
  let now;
  try {
    now = fs.lstat(dir);
  } catch {
    return false;
  }
  return (
    !now.isSymbolicLink() &&
    now.isDirectory() &&
    now.dev === seen.dev &&
    now.ino === seen.ino
  );
}

/**
 * The bytes of the file that lstat saw, from one descriptor; a refusal code when the name holds something else now.
 * @param {ReadFs} fs
 * @param {string} file
 * @param {ScanStats} seen
 * @returns {{ code: string } | { bytes: Buffer }}
 */
function readSame(fs, file, seen) {
  let fd;
  try {
    fd = fs.open(file, READ_FLAGS);
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === "ELOOP")
      return { code: "symlink" };
    throw unreadable();
  }
  try {
    const now = fs.fstat(fd);
    if (
      !now.isFile() ||
      now.dev !== seen.dev ||
      now.ino !== seen.ino ||
      now.size !== seen.size
    )
      return { code: "symlink" };
    if (now.nlink > 1) return { code: "hardlink" };
    // one byte more than expected, so a file that grew under the read is seen
    const buffer = Buffer.alloc(seen.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const got = fs.read(fd, buffer, length, buffer.length - length, length);
      if (got === 0) break;
      length += got;
    }
    if (length !== seen.size) return { code: "symlink" };
    return { bytes: buffer.subarray(0, length) };
  } catch {
    throw unreadable();
  } finally {
    fs.close(fd);
  }
}

/**
 * The rules of the content, in their order.
 * @param {Buffer} bytes
 * @param {string} extension in lower case
 * @param {(text: string) => unknown} findSecrets null when the text holds no secret
 * @param {RegExp[]} homes
 * @returns {{ code: string } | { text: string }}
 */
function readContent(bytes, extension, findSecrets, homes) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { code: "bad_utf8" };
  }
  if (bytes.includes(0)) return { code: "nul_byte" };
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (bom && (extension === ".html" || extension === ".htm"))
    return { code: "html_bom" };
  if (findSecrets(text) !== null || WORKER_TOKEN.test(text))
    return { code: "secret" };
  if (homes.some((pattern) => pattern.test(text))) return { code: "home_path" };
  return { text };
}

/**
 * Walks the tree under `root` and gives the files that passed every rule and the refusals, in the order of the walk:
 * the first refusal is the reason of the build. With a refusal the files are not the whole tree and must not be sent.
 * Throws when the disk fails.
 * @param {ReadFs} fs
 * @param {string} root
 * @param {{ final: boolean, home: string, findSecrets: (text: string) => unknown }} options `final` refuses a tree
 *   with no file; `home` is the worker's home; `findSecrets` is the core's: null when nothing is found
 * @returns {{ files: ScanFile[], refusals: Refusal[] }}
 */
export function scanTree(fs, root, { final, home, findSecrets }) {
  const homes = homePatterns(home);
  /** @type {ScanFile[]} */
  const files = [];
  /** @type {Refusal[]} */
  const refusals = [];
  let count = 0;
  let total = 0;

  /** @param {string} code */
  const refuse = (code) => {
    refusals.push({ code });
  };

  // no trailing separator: lstat("link/") would follow the link
  const top = path.resolve(root);
  let rootStats;
  try {
    rootStats = fs.lstat(top);
  } catch {
    return { files, refusals: [{ code: "no_site" }] };
  }
  if (rootStats.isSymbolicLink())
    return { files, refusals: [{ code: "symlink" }] };
  if (!rootStats.isDirectory())
    return { files, refusals: [{ code: "no_site" }] };

  /**
   * One file that passed the rules of its name: the bounds, the extension, the path, then the bytes.
   * @param {string} file
   * @param {string[]} segments
   * @param {ScanStats} seen
   * @param {Array<{ dir: string, seen: ScanStats }>} folders from the root to the folder of the file
   */
  const take = (file, segments, seen, folders) => {
    count += 1;
    if (count > SCAN.maxFiles) return refuse("too_many_files");
    if (seen.size > SCAN.maxFileBytes) return refuse("file_too_big");
    total += seen.size;
    if (total > SCAN.maxTotalBytes) return refuse("tree_too_big");
    const name = segments[segments.length - 1];
    const dot = name.lastIndexOf(".");
    const extension = dot < 0 ? "" : name.slice(dot).toLowerCase();
    if (!SCAN.extensions.includes(extension)) return refuse("bad_extension");
    // The path goes into the manifest and the upload. It is also looked at without the last extension: the token of
    // three parts through dots is found by the count of its dots, and ".txt" after it adds one
    const relative = segments.join("/");
    const stem = relative.slice(0, relative.lastIndexOf("."));
    if (
      findSecrets(relative) !== null ||
      findSecrets(stem) !== null ||
      WORKER_TOKEN.test(relative)
    )
      return refuse("secret");
    const read = readSame(fs, file, seen);
    if ("code" in read) return refuse(read.code);
    // O_NOFOLLOW guards the last name only: a folder on the way, swapped for a link, would lead outside
    if (!folders.every((folder) => unchanged(fs, folder)))
      return refuse("symlink");
    const content = readContent(read.bytes, extension, findSecrets, homes);
    if ("code" in content) return refuse(content.code);
    files.push({
      path: relative,
      bytes: read.bytes.length,
      sha256: createHash("sha256").update(read.bytes).digest("hex"),
      text: content.text,
    });
  };

  /**
   * @param {string[]} above the segments of this folder under the root
   * @param {Array<{ dir: string, seen: ScanStats }>} folders from the root to this folder
   */
  const walk = (above, folders) => {
    const folder = folders[folders.length - 1];
    let names;
    try {
      names = fs.readdir(folder.dir);
    } catch {
      if (above.length === 0) return refuse("no_site");
      throw unreadable();
    }
    if (!unchanged(fs, folder)) return refuse("symlink");
    for (const name of [...names].sort(byCodePoint)) {
      if (refusals.length >= MAX_REFUSALS) return;
      const entry = path.join(folder.dir, name);
      const segments = [...above, name];
      let seen;
      try {
        seen = fs.lstat(entry);
      } catch {
        // a name that is not UTF-8 comes back changed and is not found: it is no good segment either
        if (SCAN.segment.test(name)) throw unreadable();
        refuse("bad_segment");
        continue;
      }
      if (seen.isSymbolicLink()) refuse("symlink");
      else if (seen.isFile() && seen.nlink > 1) refuse("hardlink");
      else if (!seen.isDirectory() && !seen.isFile()) refuse("special_file");
      else if (segments.length > SCAN.maxDepth) refuse("too_deep");
      else if (!SCAN.segment.test(name)) refuse("bad_segment");
      else if (seen.isDirectory())
        walk(segments, [...folders, { dir: entry, seen }]);
      else take(entry, segments, seen, folders);
    }
  };

  walk([], [{ dir: top, seen: rootStats }]);
  if (final && files.length === 0 && refusals.length === 0)
    refuse("empty_tree");
  return { files, refusals };
}
