// Result files of a project (design REQ-009, sections 6.6 and 6.7): publishing a
// file in files/ (a temporary .partial-<name> and linkSync, which never replaces an
// existing name) and reading a text file from the work folder of the executor
// without following links. REQ-125 item 5: the site files of the test executor
// under work/site/ (design M3CORE, section 4.5).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isPlainObject } from "./common.js";
import { TeamError, eventError, executorError, fromOsError } from "./errors.js";
import { LIMITS, checkResultName, checkWorkPath } from "./schema.js";

const PARTIAL_PREFIX = ".partial-";
const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
const READ_FLAGS =
  fs.constants.O_RDONLY | NOFOLLOW | (fs.constants.O_NONBLOCK ?? 0);

function fileNameError() {
  return new TeamError("E_FILE_NAME", "Недопустимое имя файла результата");
}

function fileExistsError() {
  return new TeamError("E_FILE_EXISTS", "Файл с таким именем уже есть");
}

function workFileError(reason) {
  return new TeamError(
    "E_WORK_FILE",
    "Файл результата не найден в рабочей папке или недопустим",
    { reason },
  );
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

function unlinkQuietly(file) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch (err) {
    return err.code === "ENOENT";
  }
}

export function checkName(name) {
  if (!checkResultName(name).ok) throw fileNameError();
}

// files/ must be a real folder (not a link) of the project.
function checkFilesDir(filesDir) {
  let st;
  try {
    st = fs.lstatSync(filesDir);
  } catch (err) {
    throw fromOsError(err, "write");
  }
  if (!st.isDirectory() || st.isSymbolicLink()) {
    throw new TeamError("E_DISK", "Папка файлов результата недоступна", {
      os_code: "ENOTDIR",
    });
  }
}

// The bytes and the sha256 of a text, checked against FILE_BYTES_MAX.
export function contentOf(content) {
  if (typeof content !== "string") throw eventError("content");
  const buf = Buffer.from(content, "utf8");
  if (buf.length > LIMITS.FILE_BYTES_MAX) throw eventError("content");
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return { buf, bytes: buf.length, sha256 };
}

// Throws E_FILE_NAME for a bad name and E_FILE_EXISTS when the name is taken.
export function checkFreeName(filesDir, name) {
  checkName(name);
  checkFilesDir(filesDir);
  let st;
  try {
    st = lstatOrNull(path.join(filesDir, name));
  } catch (err) {
    throw fromOsError(err, "read");
  }
  if (st !== null) throw fileExistsError();
}

// Writes files/<name> with the given text, byte for byte, mode 0600, never over
// an existing name. Returns { bytes, sha256 }. On failure nothing is left.
export function publishResultFile(filesDir, name, content) {
  const { buf, bytes, sha256 } = contentOf(content);
  checkFreeName(filesDir, name);
  const partial = path.join(filesDir, `${PARTIAL_PREFIX}${name}`);
  const target = path.join(filesDir, name);
  let created = false;
  try {
    fs.writeFileSync(partial, buf, { flag: "wx", mode: 0o600, flush: true });
    created = true;
    try {
      fs.linkSync(partial, target);
    } catch (err) {
      if (err.code === "EEXIST") throw fileExistsError();
      throw err;
    }
    try {
      fs.unlinkSync(partial);
    } catch (err) {
      unlinkQuietly(target);
      throw err;
    }
    created = false;
  } catch (err) {
    // (ISS-0161) the "wx" open made the name unless it refused an existing one
    // (EEXIST: not ours); a write or flush that failed after the open leaves the
    // name behind, so it is removed as well.
    if (created || err?.code !== "EEXIST") unlinkQuietly(partial);
    if (err instanceof TeamError) throw err;
    throw fromOsError(err, "write");
  }
  return { bytes, sha256 };
}

// Removes a published file again (its event could not be written). true when the
// file is gone.
export function removeResultFile(filesDir, name) {
  return unlinkQuietly(path.join(filesDir, name));
}

// Removes the leftovers .partial-* of a crash.
export function cleanPartials(filesDir) {
  let names;
  try {
    names = fs.readdirSync(filesDir);
  } catch (err) {
    throw fromOsError(err, "read");
  }
  for (const name of names) {
    if (!name.startsWith(PARTIAL_PREFIX)) continue;
    try {
      fs.unlinkSync(path.join(filesDir, name));
    } catch (err) {
      if (err.code !== "ENOENT") throw fromOsError(err, "write");
    }
  }
}

// ignoreBOM keeps a byte-order mark in the text, so the stored file has the same
// bytes as the source (the default decoder drops it).
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// The text of work/<relPath> (section 6.7): the path is checked before any access
// to files; every part is walked with lstat (no links); the file is opened without
// following a link and must be the same file; at most FILE_BYTES_MAX bytes; strict
// UTF-8. Every refusal is E_WORK_FILE.
export function readWorkFile(workDir, relPath) {
  if (!checkWorkPath(relPath).ok) throw workFileError("path");
  const parts = relPath.split("/");
  let current = workDir;
  let st;
  try {
    st = fs.lstatSync(current);
    if (!st.isDirectory() || st.isSymbolicLink()) throw workFileError("work");
    for (let i = 0; i < parts.length; i += 1) {
      current = path.join(current, parts[i]);
      st = fs.lstatSync(current);
      if (st.isSymbolicLink()) throw workFileError("link");
      if (st.isFile() && st.nlink !== 1) throw workFileError("link");
      const last = i === parts.length - 1;
      if (last ? !st.isFile() : !st.isDirectory()) throw workFileError("kind");
    }
  } catch (err) {
    if (err instanceof TeamError) throw err;
    throw workFileError(err && err.code === "ENOENT" ? "missing" : "access");
  }
  if (st.size > LIMITS.FILE_BYTES_MAX) throw workFileError("size");
  let fd;
  try {
    fd = fs.openSync(current, READ_FLAGS);
  } catch {
    throw workFileError("open");
  }
  let buf;
  try {
    const fst = fs.fstatSync(fd);
    if (
      !fst.isFile() ||
      fst.nlink !== 1 ||
      fst.dev !== st.dev ||
      fst.ino !== st.ino ||
      fst.size > LIMITS.FILE_BYTES_MAX
    ) {
      throw workFileError("changed");
    }
    buf = Buffer.alloc(fst.size);
    let got = 0;
    while (got < buf.length) {
      const n = fs.readSync(fd, buf, got, buf.length - got, got);
      if (n <= 0) break;
      got += n;
    }
    if (got !== buf.length) throw workFileError("changed");
  } catch (err) {
    if (err instanceof TeamError) throw err;
    throw workFileError("read");
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // Read only; nothing to lose.
    }
  }
  try {
    return decoder.decode(buf);
  } catch {
    throw workFileError("not text");
  }
}

// ---- the site of a build (REQ-125 item 5, design M3CORE, section 4.5) -------------

const SITE_DIR = "site";
const SITE_FILES_MAX = 50;
const SITE_CONTENT_BYTES_MAX = 1024 * 1024;
const SITE_TEMP_PREFIX = ".sai-site-";
const SITE_DIR_MODE = 0o700;
const SITE_FILE_MODE = 0o600;

// A path inside site/: the rules of a path in work/ for "site/<path>" (at most 7
// parts inside site/, each of PATTERNS.name), and no part starts with "-".
export function checkSitePath(sitePath) {
  return (
    typeof sitePath === "string" &&
    checkWorkPath(`${SITE_DIR}/${sitePath}`).ok &&
    sitePath.split("/").every((part) => !part.startsWith("-"))
  );
}

// The one place of the rules of a list of site files: 1-50 entries, each exactly
// { path, content } with a good path and at most 1 MiB of UTF-8; no two paths
// equal, and no path a folder of another, both ignoring letter case.
export function checkSiteList(files) {
  if (!Array.isArray(files)) return false;
  if (files.length < 1 || files.length > SITE_FILES_MAX) return false;
  const lower = [];
  for (const file of files) {
    if (!isPlainObject(file)) return false;
    const keys = Object.keys(file);
    if (keys.length !== 2 || !keys.includes("path")) return false;
    if (!keys.includes("content")) return false;
    if (!checkSitePath(file.path)) return false;
    if (
      typeof file.content !== "string" ||
      Buffer.byteLength(file.content, "utf8") > SITE_CONTENT_BYTES_MAX
    ) {
      return false;
    }
    lower.push(file.path.toLowerCase());
  }
  if (new Set(lower).size !== lower.length) return false;
  for (const a of lower) {
    if (lower.some((b) => b.startsWith(`${a}/`))) return false;
  }
  return true;
}

function siteDirError() {
  return executorError("E_WORK_DIR");
}

// The entry at p: null when missing; a link or an unreadable entry is refused.
function siteEntry(p) {
  try {
    const st = lstatOrNull(p);
    if (st !== null && st.isSymbolicLink()) throw siteDirError();
    return st;
  } catch (err) {
    if (err instanceof TeamError) throw err;
    throw siteDirError();
  }
}

function keepMode(p, st, mode) {
  if ((st.mode & 0o777) !== mode) fs.chmodSync(p, mode);
}

// The list copied once into a fresh array of fresh { path, content } values, read
// from the own data properties of each entry (length and every index read once);
// null for a list that is not an array of plain objects with exactly these two
// keys, or with an accessor (decisions/0144 Addition 6, Low 1).
function copySiteList(files) {
  if (!Array.isArray(files)) return null;
  const length = files.length;
  if (!Number.isSafeInteger(length) || length > SITE_FILES_MAX) return null;
  const copy = [];
  for (let i = 0; i < length; i += 1) {
    const file = files[i];
    if (!isPlainObject(file)) return null;
    const keys = Object.keys(file);
    if (keys.length !== 2) return null;
    const [p, c] = ["path", "content"].map((key) =>
      keys.includes(key)
        ? Object.getOwnPropertyDescriptor(file, key)
        : undefined,
    );
    if (p === undefined || c === undefined) return null;
    if (!Object.hasOwn(p, "value") || !Object.hasOwn(c, "value")) return null;
    copy.push({ path: p.value, content: c.value });
  }
  return copy;
}

// Writes the site files of a run into work/site/ (0700 folders, 0600 files). It
// relies on no check of its caller: 0. the list itself, copied once and checked,
// before any access; only the copy is used after; 1. every link or entry of a
// wrong kind on the way is refused before the first write (E_WORK_DIR); 2. each
// file through a new temporary name in its folder ("wx" refuses an existing name
// or link) and a rename, which replaces the name itself. Each file is all or
// nothing: a failure after the open removes the temporary name; the set is not
// (a failure fails the run).
export function writeSiteFiles(workDir, list) {
  const files = copySiteList(list);
  if (files === null || !checkSiteList(files)) throw workFileError("site");
  const work = siteEntry(workDir);
  if (work === null || !work.isDirectory()) throw siteDirError();
  const siteDir = path.join(workDir, SITE_DIR);
  for (const file of files) {
    const parts = file.path.split("/");
    let current = siteDir;
    for (let i = -1; i < parts.length; i += 1) {
      if (i >= 0) current = path.join(current, parts[i]);
      const st = siteEntry(current);
      if (st === null) break;
      const last = i === parts.length - 1;
      if (last ? !st.isFile() : !st.isDirectory()) throw siteDirError();
    }
  }
  for (const file of files) {
    const parts = file.path.split("/");
    let folder = siteDir;
    for (let i = -1; i < parts.length - 1; i += 1) {
      if (i >= 0) folder = path.join(folder, parts[i]);
      const st = siteEntry(folder);
      if (st !== null && !st.isDirectory()) throw siteDirError();
      if (st !== null) continue;
      try {
        fs.mkdirSync(folder, { mode: SITE_DIR_MODE });
        keepMode(folder, fs.lstatSync(folder), SITE_DIR_MODE);
      } catch (err) {
        throw fromOsError(err, "write");
      }
    }
    const temp = path.join(
      folder,
      `${SITE_TEMP_PREFIX}${crypto.randomBytes(8).toString("hex")}`,
    );
    let created = false;
    try {
      fs.writeFileSync(temp, Buffer.from(file.content, "utf8"), {
        flag: "wx",
        mode: SITE_FILE_MODE,
        flush: true,
      });
      created = true;
      keepMode(temp, fs.lstatSync(temp), SITE_FILE_MODE);
      fs.renameSync(temp, path.join(folder, parts[parts.length - 1]));
      created = false;
    } catch (err) {
      // The "wx" open made the name unless it refused an existing one (EEXIST:
      // not ours); a write or flush that failed after the open leaves the name
      // behind, so it is removed as well.
      if (created || err?.code !== "EEXIST") unlinkQuietly(temp);
      throw fromOsError(err, "write");
    }
  }
}
