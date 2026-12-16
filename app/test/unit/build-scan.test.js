import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { SCAN, SCAN_REASONS } from "../../public/shared/ai/build-limits.js";
import { scanTree } from "../../worker/build/scan.js";
import { loadCore } from "../../worker/core-bridge.js";

// REQ-124 criterion 6 (the code design M3BUILD, 4.10 and 7.1.3): the scan of a result tree, on real files of the
// runner and with the real findSecrets of the core. The expected codes, paths and bounds are the test's own
// literals. Every home path and every token is put together at run time: no source line here holds one.

const { findSecrets } = await loadCore();

/** The worker's home of the cases: a folder that none of H1 to H4 reads, so only the pattern W can hit it. */
const HOME = "/var/lib/sai-worker";

const S = "/";
const B = "\\";
const MIB = 1024 * 1024;
const TOKEN = `gh${"p"}_${"a1B2c3D4e5F6".repeat(3)}`;
const HOME_FOLDER = `${S}home${S}alice`;
const INDEX = "<html></html>\n";
/** The bytes of a file outside the tree: they must be in no output. */
const MARKER = "outside-marker-5f1c";

/** The six members of the seam, each a call of node:fs: nothing else exists for the scan. */
const realFs = Object.freeze({
  lstat: (/** @type {string} */ p) => fs.lstatSync(p),
  readdir: (/** @type {string} */ p) => fs.readdirSync(p),
  open: (/** @type {string} */ p, /** @type {number} */ flags) =>
    fs.openSync(p, flags),
  fstat: (/** @type {number} */ fd) => fs.fstatSync(fd),
  read: (
    /** @type {number} */ fd,
    /** @type {Uint8Array} */ buffer,
    /** @type {number} */ offset,
    /** @type {number} */ length,
    /** @type {number} */ position,
  ) => fs.readSync(fd, buffer, offset, length, position),
  close: (/** @type {number} */ fd) => fs.closeSync(fd),
});

/** A seam that throws on a member outside the six (a readFile would skip the checks of the descriptor). */
const sealed = (double) =>
  new Proxy(double, {
    get(target, key) {
      if (!Object.hasOwn(target, key))
        throw new Error(`no member ${String(key)} in ReadFs`);
      return target[key];
    },
  });

/** A temporary folder of the case, removed after it (rmSync follows no link). */
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sai-scan-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * A folder `site` in a temporary folder of its own, filled with the files; `outside` is a folder next to it.
 * @param {import("node:test").TestContext} t
 * @param {Record<string, string | Uint8Array>} [files]
 */
function tree(t, files = {}) {
  const base = temp(t);
  const root = path.join(base, "site");
  const outside = path.join(base, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  for (const [name, content] of Object.entries(files)) put(root, name, content);
  return { root, outside };
}

function put(root, name, content) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

const scan = (root, options = {}, seam = realFs) =>
  scanTree(sealed(seam), root, {
    final: true,
    home: HOME,
    findSecrets,
    ...options,
  });

const codes = (result) => result.refusals.map((r) => r.code);
const paths = (result) => result.files.map((f) => f.path);

/**
 * One tree, one refusal: exactly the closed code, with no other key, and the refused file is not given.
 * @param {ReturnType<typeof scan>} result
 * @param {string} code
 * @param {string} label
 */
function refusedAs(result, code, label) {
  assert.ok(SCAN_REASONS.includes(code), label);
  assert.deepEqual(result.refusals, [{ code }], label);
}

test("BS-1 one tree per refusal gives its closed code and no path, and the accept side of every bound passes", (t) => {
  assert.ok(findSecrets(TOKEN) !== null, "the real check finds the token");
  assert.equal(findSecrets(INDEX), null);

  /** The answer for a tree of a good index.html and the files of the case. */
  const of = (files) => scan(tree(t, { "index.html": INDEX, ...files }).root);
  const accepted = (files, label) =>
    assert.deepEqual(codes(of(files)), [], label);
  const refused = (files, code, label = code) => {
    const result = of(files);
    refusedAs(result, code, label);
    assert.deepEqual(paths(result), ["index.html"], label);
  };

  // links and special files
  for (const [label, target] of [
    ["a link to a file", "secret.txt"],
    ["a link to a folder", ""],
    ["a link to nothing", "absent"],
  ]) {
    const { root, outside } = tree(t, { "index.html": INDEX });
    put(outside, "secret.txt", MARKER);
    fs.symlinkSync(path.join(outside, target), path.join(root, "l.txt"));
    const result = scan(root);
    refusedAs(result, "symlink", label);
    assert.deepEqual(paths(result), ["index.html"], label);
    assert.ok(!JSON.stringify(result).includes(MARKER), label);
  }
  {
    const { root, outside } = tree(t, { "index.html": INDEX });
    fs.linkSync(put(outside, "o.txt", MARKER), path.join(root, "h.txt"));
    const result = scan(root);
    refusedAs(result, "hardlink", "a hard link");
    assert.ok(!JSON.stringify(result).includes(MARKER));
  }
  {
    const { root } = tree(t, { "index.html": INDEX });
    execFileSync("mkfifo", [path.join(root, "p.txt")]);
    refusedAs(scan(root), "special_file", "a FIFO");
  }

  // depth: 8 segments below the root are accepted, 9 are not
  accepted({ "d/d/d/d/d/d/d/x.txt": "x" }, "depth 8");
  refused({ "d/d/d/d/d/d/d/d/x.txt": "x" }, "too_deep", "depth 9, a file");
  {
    const { root } = tree(t, { "index.html": INDEX });
    fs.mkdirSync(path.join(root, "d/d/d/d/d/d/d/d/d"), { recursive: true });
    refusedAs(scan(root), "too_deep", "depth 9, an empty folder");
  }

  // the segment rule, for files and for folders
  for (const name of [
    ".env",
    ".htaccess",
    ".html",
    "-a.txt",
    "a b.html",
    "my site/x.html",
    ".git/config.txt",
    "dir-é/x.txt",
    "é.txt",
    "a\nb.txt",
    `${"n".repeat(77)}.txt`,
  ])
    refused({ [name]: "x" }, "bad_segment", JSON.stringify(name));
  accepted({ [`${"n".repeat(76)}.txt`]: "x" }, "a segment of 80");
  {
    // a name that is not UTF-8
    const { root } = tree(t, { "index.html": INDEX });
    fs.writeFileSync(
      Buffer.concat([
        Buffer.from(`${root}/x`),
        Buffer.from([0xff]),
        Buffer.from(".txt"),
      ]),
      MARKER,
    );
    refusedAs(scan(root), "bad_segment", "a name that is not UTF-8");
  }

  // the count of files: 300 and 301, index.html among them
  const many = Object.fromEntries(
    Array.from({ length: 299 }, (_, i) => [`f${i}.txt`, "x"]),
  );
  accepted(many, "300 files");
  {
    const result = of({ ...many, "g.txt": "x" });
    refusedAs(result, "too_many_files", "301 files");
    assert.equal(result.files.length, 300);
  }

  // one file: 2 097 152 bytes and one more
  accepted({ "big.txt": Buffer.alloc(2 * MIB, "a") }, "a file of 2 MiB");
  refused({ "big.txt": Buffer.alloc(2 * MIB + 1, "a") }, "file_too_big");

  // the total: 8 388 608 bytes and one more
  const full = Object.fromEntries(
    ["a", "b", "c", "d"].map((n) => [`${n}.txt`, Buffer.alloc(2 * MIB, "a")]),
  );
  {
    const result = scan(tree(t, full).root);
    assert.deepEqual(codes(result), [], "8 MiB in all");
    assert.equal(
      result.files.reduce((sum, f) => sum + f.bytes, 0),
      8 * MIB,
    );
    const over = scan(tree(t, { ...full, "e.txt": "a" }).root);
    refusedAs(over, "tree_too_big", "one byte over 8 MiB");
    assert.equal(over.files.length, 4);
  }

  // the extensions: the list is the test's own, and each member passes in both cases
  const listed = [
    ".html",
    ".htm",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".svg",
    ".txt",
    ".md",
    ".webmanifest",
    ".xml",
  ];
  assert.deepEqual([...SCAN.extensions], listed);
  for (const extension of listed)
    accepted(
      { [`l${extension}`]: "x", [`u${extension.toUpperCase()}`]: "x" },
      extension,
    );
  for (const name of [
    "a.png",
    "a.jpg",
    "a.woff",
    "a.ico",
    "a.exe",
    "a.php",
    "a.HTML5",
    "a.html.png",
    "a.",
    "README",
    "html",
  ])
    refused({ [name]: "x" }, "bad_extension", name);

  // the content, and the order of its rules
  const BOM = "\ufeff";
  accepted(
    { "a.css": `${BOM}p::after { content: "é ы қ" }\n` },
    "a BOM in CSS",
  );
  refused({ "a.txt": Buffer.from([0x61, 0xff, 0x62]) }, "bad_utf8");
  refused({ "a.txt": Buffer.from([0xc3]) }, "bad_utf8", "a cut sequence");
  refused(
    { "a.txt": Buffer.from([0xff, 0x00]) },
    "bad_utf8",
    "UTF-8 before NUL",
  );
  refused({ "a.txt": "a\0b" }, "nul_byte");
  refused({ "a.html": `${BOM}\0` }, "nul_byte", "NUL before the BOM");
  refused({ "a.html": `${BOM}<html></html>` }, "html_bom");
  refused({ "a.HTM": `${BOM}<html></html>` }, "html_bom", "a BOM in .HTM");
  refused(
    { "a.html": `${BOM}${TOKEN}` },
    "html_bom",
    "the BOM before a secret",
  );
  refused({ "a.js": `const k = "${TOKEN}";\n` }, "secret");
  refused(
    { "a.md": `${HOME_FOLDER}\n${TOKEN}\n` },
    "secret",
    "a secret before a home path",
  );
  refused({ "a.txt": `see ${HOME_FOLDER}/x` }, "home_path");
  refused({ "a.txt": `see ${HOME}/orgs` }, "home_path", "the worker home");
});

test("BS-2 a clean tree has no refusal and its files have relative paths, the sizes, the digests and the texts", (t) => {
  const contents = {
    "index.html": INDEX,
    "a-b_c.html": INDEX,
    "a/b.css": "p { color: #123456; }\n",
    "js/deep/app.mjs": "export default 1;\n",
    "notes.md": "Сәлем\n",
  };
  for (const extension of SCAN.extensions) {
    contents[`each/low${extension}`] = "x\n";
    contents[`each/UP${extension.toUpperCase()}`] = "x\n";
  }
  const { root } = tree(t, contents);
  // the order of the walk: code points (B before a), depth first
  contents["B.txt"] = "b\n";
  put(root, "B.txt", contents["B.txt"]);

  const expected = [
    "B.txt",
    "a/b.css",
    "a-b_c.html",
    ...SCAN.extensions.map((e) => `each/UP${e.toUpperCase()}`).sort(),
    ...SCAN.extensions.map((e) => `each/low${e}`).sort(),
    "index.html",
    "js/deep/app.mjs",
    "notes.md",
  ];
  for (const at of [root, `${root}/`]) {
    const result = scan(at);
    assert.deepEqual(codes(result), []);
    assert.deepEqual(paths(result), expected);
    for (const file of result.files) {
      const bytes = Buffer.from(contents[file.path], "utf8");
      assert.deepEqual(file, {
        path: file.path,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        text: contents[file.path],
      });
    }
  }
});

test("BS-3 a name or a folder changed between lstat and the read is refused and nothing behind it is given", (t) => {
  /**
   * The real seam that runs `change` once, right after the first answer of `member` for the path or descriptor
   * that `pick` accepts.
   */
  const after = (member, pick, change) => {
    let done = false;
    return {
      ...realFs,
      [member]: (first, ...rest) => {
        const answer = realFs[member](first, ...rest);
        if (!done && pick(first)) {
          done = true;
          change();
        }
        return answer;
      },
    };
  };
  const setup = () => {
    const made = tree(t, { "sub/a.txt": "inside-1\n" });
    put(made.outside, "a.txt", `${MARKER}\n`);
    return { ...made, file: path.join(made.root, "sub", "a.txt") };
  };
  const check = (result, code, label) => {
    refusedAs(result, code, label);
    assert.deepEqual(result.files, [], label);
    assert.ok(!JSON.stringify(result).includes(MARKER), label);
  };

  {
    // a link put in the place of the file
    const { root, outside, file } = setup();
    const flags = [];
    const seam = after(
      "lstat",
      (p) => p === file,
      () => {
        fs.rmSync(file);
        fs.symlinkSync(path.join(outside, "a.txt"), file);
      },
    );
    const open = seam.open;
    seam.open = (p, f) => {
      flags.push(f);
      return open(p, f);
    };
    check(scan(root, {}, seam), "symlink", "a link for the file");
    assert.equal(flags.length, 1);
    assert.equal(flags[0] & fs.constants.O_NOFOLLOW, fs.constants.O_NOFOLLOW);
  }
  {
    // another regular file of the same size: only the inode tells
    const { root, outside, file } = setup();
    const other = put(outside, "other.txt", "inside-2\n");
    const seam = after(
      "lstat",
      (p) => p === file,
      () => fs.renameSync(other, file),
    );
    check(scan(root, {}, seam), "symlink", "another file");
  }
  {
    // the same inode with another size
    const { root, file } = setup();
    const seam = after(
      "lstat",
      (p) => p === file,
      () => fs.appendFileSync(file, "x"),
    );
    check(scan(root, {}, seam), "symlink", "another size");
  }
  {
    // the same file under a second name
    const { root, outside, file } = setup();
    const seam = after(
      "lstat",
      (p) => p === file,
      () => fs.linkSync(file, path.join(outside, "second.txt")),
    );
    check(scan(root, {}, seam), "hardlink", "a hard link");
  }
  {
    // the file grows after fstat
    const { root, file } = setup();
    const seam = after(
      "fstat",
      () => true,
      () => fs.appendFileSync(file, "x"),
    );
    check(scan(root, {}, seam), "symlink", "grown under the read");
  }
  {
    // the folder swapped just before the file is looked at: lstat and open both pass through the link and agree,
    // only the check of the folders after the read sees it
    const { root, outside, file } = setup();
    let done = false;
    const seam = {
      ...realFs,
      lstat: (p) => {
        if (!done && p === file) {
          done = true;
          fs.renameSync(path.join(root, "sub"), path.join(outside, "moved"));
          fs.symlinkSync(outside, path.join(root, "sub"));
        }
        return realFs.lstat(p);
      },
    };
    check(scan(root, {}, seam), "symlink", "before the lstat of the file");
  }
  // a folder on the way swapped for a link: after its lstat, after its listing, and after the lstat of the file
  for (const [label, member, at] of [
    ["after the lstat of the folder", "lstat", "sub"],
    ["after the listing", "readdir", "sub"],
    ["after the lstat of the file", "lstat", "sub/a.txt"],
  ]) {
    const { root, outside } = setup();
    const target = path.join(root, at);
    const seam = after(
      member,
      (p) => p === target,
      () => {
        fs.renameSync(path.join(root, "sub"), path.join(outside, "moved"));
        fs.symlinkSync(outside, path.join(root, "sub"));
      },
    );
    check(scan(root, {}, seam), "symlink", label);
  }
  // a failure of the disk throws, with no path in the error
  for (const member of ["open", "fstat", "read", "readdir", "lstat"]) {
    const { root } = setup();
    const seam = {
      ...realFs,
      [member]: (first, ...rest) => {
        if (member === "readdir" || member === "lstat") {
          if (!String(first).endsWith("sub"))
            return realFs[member](first, ...rest);
        }
        throw Object.assign(new Error(`EACCES: ${root}`), { code: "EACCES" });
      },
    };
    assert.throws(
      () => scan(root, {}, seam),
      (err) =>
        err.message === "scan: the result tree could not be read" &&
        err.cause === undefined &&
        err.path === undefined,
      member,
    );
  }
});

test("BS-4 an empty tree is refused as empty_tree only by the final scan", (t) => {
  const empty = tree(t).root;
  const folders = tree(t).root;
  fs.mkdirSync(path.join(folders, "a/b"), { recursive: true });
  for (const root of [empty, folders]) {
    refusedAs(scan(root, { final: true }), "empty_tree", "final");
    assert.deepEqual(scan(root, { final: false }), {
      files: [],
      refusals: [],
    });
  }
  // a tree whose only file is refused is not empty: the reason is the refusal
  refusedAs(scan(tree(t, { "a.png": "x" }).root), "bad_extension", "one file");
});

test("BS-5 the case of an extension does not matter, and the home-path patterns hit exactly the home paths", (t) => {
  const one = (content, home = HOME, name = "a.txt") =>
    codes(scan(tree(t, { [name]: content }).root, { home }));

  assert.deepEqual(one("x", HOME, "a.HTML"), []);
  assert.deepEqual(one("x", HOME, "a.Css"), []);
  assert.deepEqual(one("x", HOME, "a.JS"), []);
  assert.deepEqual(one("x", HOME, "README"), ["bad_extension"]);
  assert.deepEqual(one("x", HOME, ".htaccess"), ["bad_segment"]);

  const HOMES = `${S}home`;
  const USERS = `${S}Users`;
  const FILE = `file:${S}${S}`;
  const DRIVE = `C:${B}Users`;
  for (const text of [
    `https:${S}${S}example.test${HOMES}/page`,
    `Clients${USERS}/Partners`,
    `${HOMES}page/x`,
    `${HOMES}/`,
    `a.${HOMES}/x`,
    `${S}users${S}bob/x`,
    `${S}rootless${S}x`,
    `a${S}root${S}x`,
    `${FILE}${S}var/www/x`,
    `${FILE}${HOMES}/`,
    `profile${DRIVE}${B}bob`,
    "/var/lib/sai-workers",
    "/var/lib/sai-workers/orgs",
    "/var/lib/sai-worker.bak",
    "a/var/lib/sai-worker",
  ])
    assert.deepEqual(one(`see ${text} here`), [], text);

  for (const text of [
    `${HOMES}/alice/x`,
    `${USERS}/bob/x`,
    `${S}root${S}x/`,
    `href="${HOMES}/about"`,
    `${DRIVE}${B}alice${B}x`,
    `${DRIVE}${B}${B}alice${B}${B}x`,
    `C:${S}Users${S}alice/x`,
    `c:${B}users${B}bob`,
    `C:${B}USERS${B}bob`,
    `${FILE}${HOMES}/alice/x`,
    `${FILE}${USERS}/bob/x`,
    `${FILE}${S}root${S}x`,
    `${FILE}home/alice`,
    `${FILE}${S}C:${S}Users${S}bob/x`,
    "/var/lib/sai-worker",
    "/var/lib/sai-worker/orgs/1/x",
    'cd "/var/lib/sai-worker"',
  ])
    assert.deepEqual(one(`see ${text} here`), ["home_path"], text);

  // the home is normalised and taken literally, and a home that would match everything is refused
  assert.deepEqual(one("in /var/lib/sai-worker/x", "/var/lib//sai-worker/"), [
    "home_path",
  ]);
  assert.deepEqual(one("/srv/w.x", "/srv/w.x"), ["home_path"]);
  assert.deepEqual(one("/srv/wyx", "/srv/w.x"), []);
  for (const home of ["", "/", "//"])
    assert.throws(() => one("x", home), TypeError, JSON.stringify(home));
  // the answer does not change from one file to the next
  const twice = tree(t, { "a.txt": HOME, "b.txt": HOME }).root;
  assert.deepEqual(codes(scan(twice)), ["home_path", "home_path"]);
});

test("BS-6 the refusals stand in the order of the walk, one rule each, and the walk stops at 50", (t) => {
  const of = (files) => codes(scan(tree(t, files).root));

  // code points: B before a
  assert.deepEqual(of({ "a b.txt": "x", "B.png": "x" }), [
    "bad_extension",
    "bad_segment",
  ]);
  // depth first: the folder a is walked before the file b
  assert.deepEqual(of({ "b b.txt": "x", "a/z.png": "x" }), [
    "bad_extension",
    "bad_segment",
  ]);
  // code points, not code units: U+FF01 stands before U+1F600
  {
    const { root, outside } = tree(t, { "\u{1f600}.txt": "x" });
    fs.symlinkSync(outside, path.join(root, "\uff01"));
    assert.deepEqual(codes(scan(root)), ["symlink", "bad_segment"]);
  }
  // the first rule of an entry that holds
  {
    const { root, outside } = tree(t, {
      "a b.png": Buffer.alloc(2 * MIB + 1, "a"),
      "c.png": Buffer.alloc(2 * MIB + 1, "a"),
      "d.png": TOKEN,
    });
    fs.symlinkSync(outside, path.join(root, ".e"));
    fs.linkSync(put(outside, "o", "x"), path.join(root, "e.png"));
    assert.deepEqual(codes(scan(root)), [
      "symlink",
      "bad_segment",
      "file_too_big",
      "bad_extension",
      "hardlink",
    ]);
  }
  const bad = Object.fromEntries(
    Array.from({ length: 60 }, (_, i) => [`f${i}.png`, "x"]),
  );
  const result = scan(tree(t, { ...bad, "z/ok.txt": "x" }).root);
  assert.equal(result.refusals.length, 50);
  assert.deepEqual([...new Set(codes(result))], ["bad_extension"]);
  assert.deepEqual(result.files, []);
});

test("BS-7 the scan root: a link is not followed, a missing root or a file is no_site, mid-run as at the end", (t) => {
  const recording = () => {
    const calls = [];
    const seam = {};
    for (const [name, call] of Object.entries(realFs))
      seam[name] = (...args) => {
        calls.push([name, args[0]]);
        return call(...args);
      };
    return { calls, seam };
  };
  const files = { "index.html": INDEX, "marker.txt": `${MARKER}\n` };

  for (const final of [true, false]) {
    const { root, outside } = tree(t, files);
    for (const [name, content] of Object.entries(files))
      put(outside, name, content);
    const base = path.dirname(root);
    const link = path.join(base, "link");
    fs.symlinkSync(outside, link);
    const dangling = path.join(base, "dangling");
    fs.symlinkSync(path.join(base, "nothing"), dangling);
    const toFile = path.join(base, "to-file");
    fs.symlinkSync(path.join(outside, "marker.txt"), toFile);
    for (const [at, code] of [
      [link, "symlink"],
      [`${link}/`, "symlink"],
      [dangling, "symlink"],
      [toFile, "symlink"],
      [path.join(base, "absent"), "no_site"],
      [path.join(root, "index.html"), "no_site"],
      [path.join(root, "index.html", "below"), "no_site"],
    ]) {
      const { calls, seam } = recording();
      const result = scan(at, { final }, seam);
      assert.deepEqual(result, { files: [], refusals: [{ code }] }, at);
      // one look at the root itself, and nothing is listed, opened or looked at behind it
      assert.deepEqual(calls, [["lstat", path.resolve(at)]], at);
      const shown = JSON.stringify(result);
      assert.ok(!shown.includes(MARKER) && !shown.includes("marker"), at);
    }
    // another error of the root is the same answer
    for (const member of ["lstat", "readdir"]) {
      const seam = {
        ...realFs,
        [member]: () => {
          throw Object.assign(new Error("EACCES"), { code: "EACCES" });
        },
      };
      refusedAs(scan(root, { final }, seam), "no_site", member);
    }
    // the controls: a real folder with the same files, and a real empty one
    const real = scan(root, { final });
    assert.deepEqual(codes(real), []);
    assert.deepEqual(paths(real), ["index.html", "marker.txt"]);
    assert.deepEqual(
      codes(scan(tree(t).root, { final })),
      final ? ["empty_tree"] : [],
    );
  }
});

test("BS-8 a secret in the path of a file is refused before the file is opened, and a like name passes", (t) => {
  // the two first parts of the token of three parts, put together at run time
  const two = `ey${"J"}hbGciOiJIUzI1NiJ9.ey${"J"}zdWIiOiIxIn0`;
  const jwt = `${two}.c2lnbmF0dXJl`;

  const names = [
    "assets/main.3f9a2b8c4d5e6f708192a3b4c5d6e7f8.js",
    "i18n/sk-SK.json",
    "index.html",
    "js/app.min.js",
  ];
  const clean = scan(
    tree(t, Object.fromEntries(names.map((name) => [name, "x"]))).root,
  );
  assert.deepEqual(codes(clean), []);
  assert.deepEqual(paths(clean), names);

  for (const [label, name, content] of [
    ["a token as the name of a file", `${TOKEN}.txt`, "x"],
    ["a token as the name of a folder", `${TOKEN}/x.txt`, "x"],
    // found only without the extension: with it there are three dots
    ["a token of three parts", `${jwt}.txt`, "x"],
    // found only in the whole path: the extension is the third part
    ["the extension as the third part", `${two}.txt`, "x"],
    [
      "the path before the content",
      `${TOKEN}.txt`,
      Buffer.from([0x61, 0xff, 0x62]),
    ],
  ]) {
    const { root } = tree(t, { "index.html": INDEX, [name]: content });
    const opened = [];
    const seam = {
      ...realFs,
      open: (p, f) => {
        opened.push(path.basename(p));
        return realFs.open(p, f);
      },
    };
    const result = scan(root, {}, seam);
    refusedAs(result, "secret", label);
    assert.deepEqual(paths(result), ["index.html"], label);
    assert.deepEqual(opened, ["index.html"], label);
  }
});

test("BS-10 the token of a worker is a secret in the content of a file and in its path, and a like text is none", (t) => {
  // swk_ and 43 base64url signs, put together at run time
  const signs = "aB3-_x9Z".repeat(6);
  const token = `sw${"k"}_${signs.slice(0, 43)}`;
  assert.equal(
    findSecrets(token),
    null,
    "the check of the core does not know it",
  );

  for (const [label, name, content] of [
    ["alone", "a.txt", token],
    ["in a script", "a.js", `const t = "${token}";\n`],
    ["inside a longer word", "a.txt", `id-${token}-x`],
    ["a file name", `${token}.txt`, "x"],
    ["a part of a file name", `a-${token}.min.js`, "x"],
    ["a folder name", `${token}/x.txt`, "x"],
  ]) {
    const result = scan(tree(t, { "index.html": INDEX, [name]: content }).root);
    refusedAs(result, "secret", label);
    assert.deepEqual(paths(result), ["index.html"], label);
  }

  const short = `sw${"k"}_${signs.slice(0, 42)}`;
  const clean = scan(
    tree(t, { "index.html": INDEX, "a.txt": short, [`${short}.txt`]: "swk_" })
      .root,
  );
  assert.deepEqual(codes(clean), []);
  assert.equal(clean.files.length, 3);
});

test("BS-9 a FIFO put in the place of a file between lstat and open is refused and the scan does not wait", (t) => {
  const { root } = tree(t, { "a.txt": "inside\n" });
  const file = path.join(root, "a.txt");
  const flags = [];
  let done = false;
  const seam = {
    ...realFs,
    lstat: (p) => {
      const answer = realFs.lstat(p);
      if (!done && p === file) {
        done = true;
        fs.rmSync(file);
        execFileSync("mkfifo", [file]);
      }
      return answer;
    },
    open: (p, f) => {
      flags.push(f);
      // checked before the open: without O_NONBLOCK the open of a FIFO with no writer never returns
      assert.equal(
        f,
        fs.constants.O_RDONLY |
          fs.constants.O_NOFOLLOW |
          fs.constants.O_NONBLOCK,
      );
      return realFs.open(p, f);
    },
  };
  const result = scan(root, {}, seam);
  assert.equal(flags.length, 1);
  refusedAs(result, "symlink", "a FIFO");
  assert.deepEqual(result.files, []);
});
