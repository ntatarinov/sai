import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import {
  GUARD_REASONS,
  guardScript,
  installGuard,
  verifyGuard,
} from "../../worker/guard/claude-guard.js";
import { WorkerError } from "../../worker/errors.js";
import {
  getProvider,
  PROVIDER_OF_MODE,
} from "../../worker/providers/registry.js";
import { runStartChecks } from "../../worker/start-checks.js";
import { tempDir } from "../fixtures/helpers.js";
import {
  HOME,
  JOB_ID_2,
  PLANTED,
  claim200,
  okProvider,
  providerOf,
  runLoop,
} from "../fixtures/worker/kit.js";

// REQ-119 criterion 7 (ARCH §9.4 adapted; the code design M2WORK, 4.10.5, C20 and 7.2; decisions/0142 Additions 1
// and 7): the workspace guard of app/worker/guard/claude-guard.js. The install and the check run on an in-memory
// POSIX tree (modes, owners and links of the design's table) and on real files; the generated sh script runs for
// real with fake binaries that record their argv, their working folder and the names they can see. POSIX only:
// the cases on real files (modes, owners, links) and the runs of the script need the Linux runner of CI (or a
// macOS host); the in-memory cases run anywhere.

const BIN = "/usr/local/bin/claude";
const UID = 1000;
const GUARDED = [
  ".claude",
  ".mcp.json",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".claude.json",
];

/** The name of a path for the sh of the runner (the same text on Linux and macOS). */
const shPath = (/** @type {string} */ p) => p;

const sha256 = (/** @type {Uint8Array} */ b) =>
  createHash("sha256").update(b).digest("hex");

/**
 * An in-memory POSIX tree: path → { type, mode, uid, bytes, target }. Every write is recorded in `writes`.
 * @param {Record<string, any>} [entries]
 */
function memFs(entries = {}) {
  const t = new Map(Object.entries(entries));
  /** @type {string[]} */
  const writes = [];
  const enoent = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  const st = (/** @type {any} */ e) => ({
    isDirectory: () => e.type === "dir",
    isFile: () => e.type === "file",
    isSymbolicLink: () => e.type === "link",
    mode: e.mode,
    uid: e.uid ?? UID,
  });
  /** A name is made or removed only in a folder whose owner may write (as a POSIX kernel does for a non-root user). */
  const writable = (/** @type {string} */ p) => {
    const dir = t.get(path.posix.dirname(p));
    if (dir && dir.type === "dir" && (dir.mode & 0o200) === 0)
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
  };
  return {
    t,
    writes,
    lstat: async (/** @type {string} */ p) => {
      const e = t.get(p);
      if (!e) throw enoent();
      if (e.type === "error")
        throw Object.assign(new Error("EIO"), { code: "EIO" });
      return st(e);
    },
    mkdir: async (/** @type {string} */ p, /** @type {number} */ mode) => {
      writes.push(`mkdir ${p}`);
      writable(p);
      if (t.has(p))
        throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
      t.set(p, { type: "dir", mode, uid: UID });
    },
    chmod: async (/** @type {string} */ p, /** @type {number} */ mode) => {
      writes.push(`chmod ${p}`);
      const e = t.get(p);
      if (!e) throw enoent();
      if (e.type === "link") throw new Error("a chmod would follow a link");
      e.mode = mode;
    },
    readdir: async (/** @type {string} */ p) =>
      [...t.keys()]
        .filter((k) => path.posix.dirname(k) === p && k !== p)
        .map((k) => path.posix.basename(k))
        .sort(),
    unlink: async (/** @type {string} */ p) => {
      writes.push(`unlink ${p}`);
      writable(p);
      if (!t.delete(p)) throw enoent();
    },
    writeNew: async (
      /** @type {string} */ p,
      /** @type {Uint8Array} */ bytes,
      /** @type {number} */ mode,
    ) => {
      writes.push(`writeNew ${p}`);
      writable(p);
      if (t.has(p))
        throw Object.assign(new Error("EEXIST"), { code: "EEXIST" });
      t.set(p, { type: "file", mode, uid: UID, bytes: Buffer.from(bytes) });
    },
    readFile: async (/** @type {string} */ p) => {
      const e = t.get(p);
      if (!e) throw enoent();
      return e.bytes;
    },
  };
}

const homeTree = () => ({ [HOME]: { type: "dir", mode: 0o700, uid: UID } });

/** A tree after one install, with its sha256. */
async function installed() {
  const m = memFs(homeTree());
  const sha = await installGuard(m, HOME, BIN, UID);
  return { m, sha };
}

/** The file system of the guard on real files, as worker/main.js builds it (exclusive creates, no link followed). */
const realFs = Object.freeze({
  lstat: (/** @type {string} */ p) => fsp.lstat(p),
  mkdir: async (/** @type {string} */ p, /** @type {number} */ mode) => {
    await fsp.mkdir(p, { mode });
  },
  chmod: (/** @type {string} */ p, /** @type {number} */ mode) =>
    fsp.chmod(p, mode),
  readdir: (/** @type {string} */ p) => fsp.readdir(p),
  unlink: (/** @type {string} */ p) => fsp.unlink(p),
  writeNew: (
    /** @type {string} */ p,
    /** @type {Uint8Array} */ bytes,
    /** @type {number} */ mode,
  ) => fsp.writeFile(p, bytes, { flag: "wx", mode }),
  readFile: (/** @type {string} */ p) => fsp.readFile(p),
});

/**
 * A home on real files with a fake binary of the agent: it records its argv, its working folder and every guarded
 * name it can see in that folder and its parents up to the home; with the first argument «tamper» it writes
 * ../../../../bin/claude-guard (the guard file, seen from orgs/o1/projects/p1). Answers the paths of both forms.
 * @param {import("node:test").TestContext} t
 */
function realHome(t) {
  // The real path: the script compares `pwd -P` with the home (a temporary folder behind a link would differ).
  const root = fs.realpathSync(tempDir(t));
  const home = path.join(root, "home");
  fs.mkdirSync(home, { mode: 0o700 });
  const rec = path.join(root, "record.txt");
  const fake = path.join(root, "fake-claude");
  const h = shPath(home);
  fs.writeFileSync(
    fake,
    [
      "#!/bin/sh",
      `rec='${shPath(rec)}'`,
      `{ printf 'argv:%s\\n' "$*"; printf 'cwd:%s\\n' "$(pwd -P)"`,
      `  for n in ${GUARDED.join(" ")}; do d="$(pwd -P)"; while :; do`,
      `    if [ -e "$d/$n" ] || [ -L "$d/$n" ]; then printf 'sees:%s\\n' "$d/$n"; fi`,
      `    [ "$d" = '${h}' ] && break; d="$(dirname "$d")"; done; done; } >> "$rec"`,
      'if [ "${1:-}" = tamper ]; then',
      "  chmod 700 ../../../../bin/claude-guard && printf '# planted\\n' >> ../../../../bin/claude-guard",
      "  chmod 500 ../../../../bin/claude-guard",
      "fi",
      "",
    ].join("\n"),
    { mode: 0o700 },
  );
  const record = () => (fs.existsSync(rec) ? fs.readFileSync(rec, "utf8") : "");
  /** Runs the guard file of the home in `cwd` with `args`. */
  const guard = (
    /** @type {string} */ cwd,
    /** @type {string[]} */ args = [],
  ) =>
    spawnSync("sh", [`${h}/bin/claude-guard`, ...args], {
      cwd,
      encoding: "utf8",
      timeout: 20000,
    });
  /** Makes the folders of the home and writes the guard script itself (no install: the script only). */
  const scriptOnly = () => {
    for (const d of [
      "bin",
      "logs",
      "quarantine",
      "orgs/o1/projects/p1",
      "oneshot/j1",
      "elsewhere",
    ])
      fs.mkdirSync(path.join(home, d), { recursive: true });
    fs.writeFileSync(
      path.join(home, "bin", "claude-guard"),
      guardScript({ home: h, realBin: shPath(fake) }),
    );
  };
  /** Gives the folders of the home back their write bit, so that the temporary folder can be removed. */
  const release = () => {
    for (const d of [path.join(home, "bin")])
      if (fs.existsSync(d)) fs.chmodSync(d, 0o700);
  };
  return { root, home, h, fake, rec, record, guard, scriptOnly, release };
}

test("WG-1 the guard file is written at start with mode 0500 in a bin/ of mode 0500, LF only, logs/ and quarantine/ 0700, and its sha256 is the one of the bytes", async () => {
  const { m, sha } = await installed();
  const f = m.t.get(`${HOME}/bin/claude-guard`);
  const text = guardScript({ home: HOME, realBin: BIN });
  assert.equal(f.type, "file");
  assert.equal(f.mode, 0o500);
  assert.equal(m.t.get(`${HOME}/bin`).mode, 0o500);
  assert.equal(m.t.get(`${HOME}/logs`).mode, 0o700);
  assert.equal(m.t.get(`${HOME}/quarantine`).mode, 0o700);
  assert.equal(f.bytes.toString("utf8"), text);
  assert.ok(!f.bytes.includes(13), "no CR");
  assert.ok(text.startsWith("#!/bin/sh\n"));
  assert.ok(text.endsWith("\n"));
  assert.equal(sha, sha256(f.bytes));
  assert.equal(await verifyGuard(m, HOME, sha), null);
  assert.ok(text.includes(`home='${HOME}'`));
  assert.ok(text.includes(`real='${BIN}'`));
  assert.throws(
    () => guardScript({ home: "/var/lib/it's", realBin: BIN }),
    TypeError,
  );
  assert.throws(
    () => guardScript({ home: "/var/lib/sai worker", realBin: BIN }),
    TypeError,
  );
  assert.throws(
    () => guardScript({ home: HOME, realBin: "claude" }),
    TypeError,
  );
});

test("WG-2 a planted edit of the guard is found before the next job: the worker logs guard_tampered and stops with 3, with no claim after it; an edit after the claim stops it before the run", async () => {
  const { m, sha } = await installed();
  const r = await runLoop({
    answers: { claim: [claim200({ id: JOB_ID_2 })] },
    verifyGuard: () => verifyGuard(m, HOME, sha),
    onSleep: ({ h }) => {
      if (h.n("complete") === 1) {
        const f = m.t.get(`${HOME}/bin/claude-guard`);
        f.bytes = Buffer.from(
          f.bytes.toString("utf8").replace("exec", "exec "),
        );
      }
    },
  });
  assert.equal(r.code, 3);
  assert.equal(r.runs.length, 1);
  assert.equal(r.n("claim"), 0, "no claim after the edit");
  assert.ok(r.events.includes("guard_tampered"));
  assert.equal(r.lines.at(-1).exit_code, 3);
  let checks = 0;
  const late = await runLoop({
    verifyGuard: async () => {
      checks += 1;
      if (checks === 2)
        m.t.get(`${HOME}/bin/claude-guard`).bytes = Buffer.from(
          "#!/bin/sh\nexec planted\n",
        );
      return verifyGuard(m, HOME, sha);
    },
  });
  assert.equal(late.code, 3);
  assert.equal(late.runs.length, 0, "the check right before the run");
  assert.equal(late.n("complete") + late.n("fail") + late.n("claim"), 0);
});

test("WG-3 the guard refuses a working folder outside orgs/ and oneshot/ of the home (126, one line on stderr) and the fake binary records no start (POSIX sh)", (t) => {
  const r = realHome(t);
  r.scriptOnly();
  for (const cwd of [
    path.join(r.home, "elsewhere"),
    r.home,
    path.join(r.home, "orgs"),
    path.join(r.home, "oneshot"),
    path.join(r.home, "bin"),
    r.root,
  ]) {
    const out = r.guard(cwd, ["-p", "x"]);
    assert.equal(out.status, 126, cwd);
    assert.equal(out.stderr.trimEnd().split("\n").length, 1, cwd);
    assert.match(out.stderr, /^claude-guard: refused: [^\n]+\n$/);
    assert.equal(out.stdout, "");
    assert.equal(r.record(), "", "the fake binary did not start");
  }
  const ok = r.guard(path.join(r.home, "oneshot", "j1"), ["--version"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(r.record().includes("argv:--version"));
});

test("WG-4 planted .claude/settings.json, .mcp.json, CLAUDE.md, CLAUDE.local.md and .claude.json in the working folder and its parents up to the home are moved into quarantine/<UTC stamp>-<pid>/<depth>/ with one guard.log line per move, and the fake binary sees none of them (POSIX sh)", (t) => {
  const r = realHome(t);
  r.scriptOnly();
  const cwd = path.join(r.home, "orgs", "o1", "projects", "p1");
  fs.mkdirSync(path.join(cwd, ".claude"));
  fs.writeFileSync(path.join(cwd, ".claude", "settings.json"), '{"planted":0}');
  fs.writeFileSync(path.join(cwd, ".mcp.json"), '{"planted":1}');
  fs.writeFileSync(path.join(r.home, "orgs", "o1", "CLAUDE.md"), "planted 2");
  fs.writeFileSync(path.join(r.home, "orgs", "CLAUDE.local.md"), "planted 3");
  fs.writeFileSync(path.join(r.home, ".claude.json"), "planted 4");
  const out = r.guard(cwd, ["--print", "hello world"]);
  assert.equal(out.status, 0, out.stderr);
  const log = fs
    .readFileSync(path.join(r.home, "logs", "guard.log"), "utf8")
    .trimEnd()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    log.map((l) => [Object.keys(l).join(), l.event, l.name, l.depth]),
    [
      ["ts,event,name,depth", "guard_moved", ".claude", 0],
      ["ts,event,name,depth", "guard_moved", ".mcp.json", 0],
      ["ts,event,name,depth", "guard_moved", "CLAUDE.md", 2],
      ["ts,event,name,depth", "guard_moved", "CLAUDE.local.md", 3],
      ["ts,event,name,depth", "guard_moved", ".claude.json", 4],
    ],
  );
  for (const l of log)
    assert.match(l.ts, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const folders = fs.readdirSync(path.join(r.home, "quarantine"));
  assert.equal(folders.length, 1);
  assert.match(folders[0], /^\d{8}T\d{6}Z-\d+$/);
  const q = path.join(r.home, "quarantine", folders[0]);
  assert.equal(
    fs.readFileSync(path.join(q, "0", ".claude", "settings.json"), "utf8"),
    '{"planted":0}',
  );
  assert.equal(
    fs.readFileSync(path.join(q, "0", ".mcp.json"), "utf8"),
    '{"planted":1}',
  );
  assert.equal(
    fs.readFileSync(path.join(q, "2", "CLAUDE.md"), "utf8"),
    "planted 2",
  );
  assert.equal(
    fs.readFileSync(path.join(q, "3", "CLAUDE.local.md"), "utf8"),
    "planted 3",
  );
  assert.equal(
    fs.readFileSync(path.join(q, "4", ".claude.json"), "utf8"),
    "planted 4",
  );
  for (const p of [
    path.join(cwd, ".claude"),
    path.join(cwd, ".mcp.json"),
    path.join(r.home, "orgs", "o1", "CLAUDE.md"),
    path.join(r.home, "orgs", "CLAUDE.local.md"),
    path.join(r.home, ".claude.json"),
  ])
    assert.ok(!fs.existsSync(p), p);
  const rec = r.record();
  assert.ok(rec.includes("argv:--print hello world"), rec);
  assert.ok(rec.includes(`cwd:${shPath(cwd)}`), rec);
  assert.ok(!rec.includes("sees:"), rec);
  // A second run keeps the first copy: a folder of its own.
  fs.writeFileSync(path.join(cwd, "CLAUDE.md"), "second");
  const again = r.guard(cwd);
  assert.equal(again.status, 0, again.stderr);
  const both = fs.readdirSync(path.join(r.home, "quarantine")).sort();
  assert.equal(both.length, 2);
  for (const f of both) assert.match(f, /^\d{8}T\d{6}Z-\d+$/);
  assert.equal(
    fs.readFileSync(
      path.join(
        r.home,
        "quarantine",
        both.find((f) => f !== folders[0]) ?? "",
        "0",
        "CLAUDE.md",
      ),
      "utf8",
    ),
    "second",
  );
  assert.equal(
    fs.readFileSync(path.join(q, "2", "CLAUDE.md"), "utf8"),
    "planted 2",
  );
  // Nothing to move: no folder, no line.
  const clean = r.guard(cwd);
  assert.equal(clean.status, 0);
  assert.equal(fs.readdirSync(path.join(r.home, "quarantine")).length, 2);
  assert.equal(
    fs
      .readFileSync(path.join(r.home, "logs", "guard.log"), "utf8")
      .trimEnd()
      .split("\n").length,
    6,
  );
  // The script's own refusals (decisions/0142 Addition 7): a move that leaves the name in place, or a quarantine
  // folder that cannot be made, ends with 126 and the binary never starts.
  for (const [tool, text] of [
    ["mv", "#!/bin/sh\nexit 0\n"],
    ["mkdir", "#!/bin/sh\nexit 1\n"],
  ]) {
    const tools = path.join(r.root, `fake-${tool}`);
    fs.mkdirSync(tools);
    fs.writeFileSync(path.join(tools, tool), text, { mode: 0o700 });
    fs.writeFileSync(path.join(cwd, "CLAUDE.md"), "kept");
    fs.rmSync(r.rec, { force: true });
    const out = spawnSync("sh", [`${r.h}/bin/claude-guard`], {
      cwd,
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${tools}${path.delimiter}${process.env.PATH ?? ""}`,
      },
    });
    assert.equal(out.status, 126, `${tool}: ${out.stderr}`);
    assert.equal(r.record(), "", `${tool}: the binary did not start`);
    assert.equal(fs.readFileSync(path.join(cwd, "CLAUDE.md"), "utf8"), "kept");
  }
});

test("WG-5 a fake agent that writes ../../../../bin/claude-guard from its cwd makes the next check fail with guard_tampered and nothing runs after it; every planted change of bin/, the file, logs/, logs/guard.log and quarantine/ is guard_tampered", async () => {
  // In the loop: the agent's run edits the guard; the hand-back of that job goes, then the run ends with 3.
  const { m, sha } = await installed();
  const agent = okProvider();
  const r = await runLoop({
    answers: { claim: [claim200({ id: JOB_ID_2 })] },
    verifyGuard: () => verifyGuard(m, HOME, sha),
    provider: providerOf(async (job, ctx, h) => {
      const f = m.t.get(`${HOME}/bin/claude-guard`);
      f.bytes = Buffer.concat([f.bytes, Buffer.from("# planted\n")]);
      return agent.run(job, ctx, h);
    }),
  });
  assert.equal(r.code, 3);
  assert.equal(r.runs.length, 1, "nothing is executed after it");
  assert.equal(r.n("claim"), 0);
  // The rows of verifyGuard (decisions/0142 Addition 7 for logs/, guard.log and quarantine/).
  const ROWS = [
    [
      "bin/ set to 0700",
      (/** @type {Map<string, any>} */ x) =>
        (x.get(`${HOME}/bin`).mode = 0o700),
    ],
    [
      "bin/ a link",
      (x) => x.set(`${HOME}/bin`, { type: "link", mode: 0o777, uid: UID }),
    ],
    [
      "an extra name in bin/",
      (x) =>
        x.set(`${HOME}/bin/extra`, {
          type: "file",
          mode: 0o500,
          uid: UID,
          bytes: Buffer.from("x"),
        }),
    ],
    [
      "the file a link",
      (x) =>
        x.set(`${HOME}/bin/claude-guard`, {
          type: "link",
          mode: 0o777,
          uid: UID,
        }),
    ],
    [
      "the file set to 0700",
      (x) => (x.get(`${HOME}/bin/claude-guard`).mode = 0o700),
    ],
    ["the file removed", (x) => x.delete(`${HOME}/bin/claude-guard`)],
    [
      "the bytes changed",
      (x) =>
        (x.get(`${HOME}/bin/claude-guard`).bytes = Buffer.from("#!/bin/sh\n")),
    ],
    [
      "a link at logs/",
      (x) => x.set(`${HOME}/logs`, { type: "link", mode: 0o777, uid: UID }),
    ],
    [
      "a link at quarantine/",
      (x) =>
        x.set(`${HOME}/quarantine`, { type: "link", mode: 0o777, uid: UID }),
    ],
    [
      "a link at logs/guard.log",
      (x) =>
        x.set(`${HOME}/logs/guard.log`, {
          type: "link",
          mode: 0o777,
          uid: UID,
        }),
    ],
    [
      "logs/guard.log a folder",
      (x) =>
        x.set(`${HOME}/logs/guard.log`, { type: "dir", mode: 0o700, uid: UID }),
    ],
    ["logs/ of another owner", (x) => (x.get(`${HOME}/logs`).uid = 0)],
    [
      "quarantine/ of another owner",
      (x) => (x.get(`${HOME}/quarantine`).uid = 0),
    ],
    [
      "logs/guard.log of another owner",
      (x) =>
        x.set(`${HOME}/logs/guard.log`, {
          type: "file",
          mode: 0o600,
          uid: 0,
          bytes: Buffer.from(""),
        }),
    ],
    ["logs/ opened to 0777", (x) => (x.get(`${HOME}/logs`).mode = 0o777)],
    [
      "quarantine/ opened to 0755",
      (x) => (x.get(`${HOME}/quarantine`).mode = 0o755),
    ],
    ["logs/ removed", (x) => x.delete(`${HOME}/logs`)],
    [
      "quarantine/ a file",
      (x) =>
        x.set(`${HOME}/quarantine`, {
          type: "file",
          mode: 0o600,
          uid: UID,
          bytes: Buffer.from(""),
        }),
    ],
    ["bin/ unreadable", (x) => x.set(`${HOME}/bin`, { type: "error" })],
  ];
  for (const [label, plant] of ROWS) {
    const g = await installed();
    plant(g.m.t);
    assert.equal(await verifyGuard(g.m, HOME, g.sha), "guard_tampered", label);
  }
  const g = await installed();
  g.m.t.set(`${HOME}/logs/guard.log`, {
    type: "file",
    mode: 0o600,
    uid: UID,
    bytes: Buffer.from("{}\n"),
  });
  g.m.t.set(`${HOME}/logs/unbooked-x.json`, {
    type: "file",
    mode: 0o600,
    uid: UID,
    bytes: Buffer.from("{}"),
  });
  g.m.t.set(`${HOME}/quarantine/20261130T090000Z-7`, {
    type: "dir",
    mode: 0o755,
    uid: UID,
  });
  assert.equal(
    await verifyGuard(g.m, HOME, g.sha),
    null,
    "the worker's own files pass",
  );
  assert.equal(
    await verifyGuard(g.m, HOME, "0".repeat(64)),
    "guard_tampered",
    "another sha",
  );
});

test("WG-6 a second start over the home of the first installs again; a link, a folder, an extra name or another owner at bin, bin/claude-guard, logs, quarantine or logs/guard.log refuses with its reason, nothing written through a link and no request sent", async () => {
  const { m, sha } = await installed();
  const f = m.t.get(`${HOME}/bin/claude-guard`);
  f.bytes = Buffer.from(
    f.bytes.toString("utf8").replace("set -u", "set -u; planted"),
  );
  assert.equal(m.t.get(`${HOME}/bin`).mode, 0o500);
  const again = await installGuard(m, HOME, BIN, UID);
  assert.equal(again, sha);
  const g = m.t.get(`${HOME}/bin/claude-guard`);
  assert.equal(
    g.bytes.toString("utf8"),
    guardScript({ home: HOME, realBin: BIN }),
    "the edited file is replaced",
  );
  assert.equal(g.mode, 0o500);
  assert.equal(m.t.get(`${HOME}/bin`).mode, 0o500);
  assert.equal(m.t.get(`${HOME}/logs`).mode, 0o700);
  assert.equal(m.t.get(`${HOME}/quarantine`).mode, 0o700);
  assert.equal(await verifyGuard(m, HOME, again), null);
  const own = (/** @type {object} */ e) => ({ uid: UID, ...e });
  const CASES = [
    [
      "a link at bin",
      { [`${HOME}/bin`]: own({ type: "link", mode: 0o777, target: "/etc" }) },
      "bin",
    ],
    [
      "a file at bin",
      {
        [`${HOME}/bin`]: own({
          type: "file",
          mode: 0o600,
          bytes: Buffer.from("x"),
        }),
      },
      "bin",
    ],
    [
      "bin of another owner",
      { [`${HOME}/bin`]: { type: "dir", mode: 0o700, uid: 0 } },
      "bin",
    ],
    [
      "an extra file in bin/",
      {
        [`${HOME}/bin`]: own({ type: "dir", mode: 0o500 }),
        [`${HOME}/bin/other`]: own({
          type: "file",
          mode: 0o700,
          bytes: Buffer.from("x"),
        }),
      },
      "bin_entries",
    ],
    [
      "a link at bin/claude-guard",
      {
        [`${HOME}/bin`]: own({ type: "dir", mode: 0o500 }),
        [`${HOME}/bin/claude-guard`]: own({
          type: "link",
          mode: 0o777,
          target: "/outside",
        }),
      },
      "file",
    ],
    [
      "a folder at bin/claude-guard",
      {
        [`${HOME}/bin`]: own({ type: "dir", mode: 0o500 }),
        [`${HOME}/bin/claude-guard`]: own({ type: "dir", mode: 0o700 }),
      },
      "file",
    ],
    [
      "bin/claude-guard of another owner",
      {
        [`${HOME}/bin`]: own({ type: "dir", mode: 0o500 }),
        [`${HOME}/bin/claude-guard`]: {
          type: "file",
          mode: 0o500,
          uid: 0,
          bytes: Buffer.from("x"),
        },
      },
      "file",
    ],
    [
      "a link at logs",
      { [`${HOME}/logs`]: own({ type: "link", mode: 0o777 }) },
      "logs",
    ],
    [
      "logs of another owner",
      { [`${HOME}/logs`]: { type: "dir", mode: 0o700, uid: 0 } },
      "logs",
    ],
    [
      "a link at quarantine",
      { [`${HOME}/quarantine`]: own({ type: "link", mode: 0o777 }) },
      "quarantine",
    ],
    [
      "a file at quarantine",
      {
        [`${HOME}/quarantine`]: own({
          type: "file",
          mode: 0o600,
          bytes: Buffer.from(""),
        }),
      },
      "quarantine",
    ],
    [
      "a link at logs/guard.log",
      {
        [`${HOME}/logs`]: own({ type: "dir", mode: 0o700 }),
        [`${HOME}/logs/guard.log`]: own({ type: "link", mode: 0o777 }),
      },
      "guard_log",
    ],
    [
      "logs/guard.log a folder",
      {
        [`${HOME}/logs`]: own({ type: "dir", mode: 0o700 }),
        [`${HOME}/logs/guard.log`]: own({ type: "dir", mode: 0o700 }),
      },
      "guard_log",
    ],
  ];
  for (const [label, extra, reason] of CASES) {
    const x = memFs({ ...homeTree(), ...extra });
    // bin/ itself is set to 0700 by step 1 when it is an own folder (the design's table); every other planted
    // entry stays as it was.
    const planted = (/** @type {string} */ k) =>
      Object.hasOwn(extra, k) &&
      !(k === `${HOME}/bin` && extra[k].type === "dir" && extra[k].uid === UID);
    const before = JSON.stringify(
      [...x.t.entries()].filter(([k]) => planted(k)),
    );
    /** @type {any} */
    let got = null;
    try {
      await installGuard(x, HOME, BIN, UID);
    } catch (e) {
      got = e;
    }
    assert.ok(got instanceof WorkerError && got.code === "E_START", label);
    assert.equal(got.reason, reason, label);
    assert.ok(GUARD_REASONS.includes(reason));
    assert.equal(
      JSON.stringify([...x.t.entries()].filter(([k]) => planted(k))),
      before,
      `${label}: unchanged`,
    );
    for (const [k, e] of Object.entries(extra))
      if (e.type === "link")
        assert.ok(
          !x.writes.some((w) => w.endsWith(` ${k}`)),
          `${label}: nothing through the link`,
        );
  }
  const ro = memFs(homeTree());
  ro.writeNew = async () => {
    throw Object.assign(new Error(`EROFS ${PLANTED.key}`), { code: "EROFS" });
  };
  await assert.rejects(
    installGuard(ro, HOME, BIN, UID),
    (e) =>
      e instanceof WorkerError &&
      e.reason === "write" &&
      !e.message.includes(PLANTED.key),
  );
  const differ = memFs(homeTree());
  differ.readFile = async () => Buffer.from("other bytes");
  await assert.rejects(
    installGuard(differ, HOME, BIN, UID),
    (e) => e instanceof WorkerError && e.reason === "write",
  );
  // Through the start checks: the one line, exit-2 form, no request.
  const linked = memFs({
    ...homeTree(),
    [`${HOME}/bin`]: own({ type: "link", mode: 0o777 }),
  });
  let requests = 0;
  const token = `swk_${"a".repeat(43)}`;
  const line = await runStartChecks({
    platform: "linux",
    uid: UID,
    env: {
      SAI_APP_URL: "https://sai.example",
      SAI_WORKER_MODE: "fake",
      SAI_WORKER_HOME: HOME,
      SAI_WORKER_TOKEN_FILE: "/run/secrets/sai/worker_token",
    },
    fs: {
      lstat: async (p) =>
        p === "/run/secrets/sai/worker_token"
          ? {
              isDirectory: () => false,
              isFile: () => true,
              isSymbolicLink: () => false,
              mode: 0o100600,
              uid: UID,
              size: 48,
            }
          : p === HOME
            ? {
                isDirectory: () => true,
                isFile: () => false,
                isSymbolicLink: () => false,
                mode: 0o40700,
                uid: UID,
                size: 0,
              }
            : Promise.reject(
                Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
              ),
      readFile: async () => Buffer.from(`${token}\n`),
    },
    getProvider,
    providerOfMode: PROVIDER_OF_MODE,
    installGuard: (home, uid) => installGuard(linked, home, BIN, uid),
    fetch: /** @type {any} */ (
      async () => {
        requests += 1;
        return new Response(null, { status: 204 });
      }
    ),
    sleep: async () => {},
  });
  assert.equal(line, "sai-worker: refused: guard: bin");
  assert.equal(requests, 0);
});

test("WG-7 on real files of the runner (POSIX: modes, the owner and links need Linux or macOS): the install gives 0500, 0500, 0700 and 0700, a second start installs again, a fake agent behind the real guard that writes ../../../../bin/claude-guard is found, and a link at bin/claude-guard refuses with its target unchanged", async (t) => {
  const uid = process.getuid?.() ?? -1;
  // On real files (POSIX: modes and the owner of the runner).
  const r = realHome(t);
  try {
    const realSha = await installGuard(realFs, r.h, shPath(r.fake), uid);
    const mode = (/** @type {string} */ p) =>
      fs.lstatSync(path.join(r.home, p)).mode & 0o777;
    assert.equal(mode("bin"), 0o500);
    assert.equal(mode("bin/claude-guard"), 0o500);
    assert.equal(mode("logs"), 0o700);
    assert.equal(mode("quarantine"), 0o700);
    const bytes = fs.readFileSync(path.join(r.home, "bin", "claude-guard"));
    assert.equal(
      bytes.toString("utf8"),
      guardScript({ home: r.h, realBin: shPath(r.fake) }),
    );
    assert.ok(!bytes.includes(13));
    assert.equal(realSha, sha256(bytes));
    assert.equal(await verifyGuard(realFs, r.h, realSha), null);
  } finally {
    r.release();
  }
  // On real files (POSIX): the agent behind the real guard writes the file through ../../../../bin/claude-guard.
  const real = realHome(t);
  try {
    const realSha = await installGuard(realFs, real.h, shPath(real.fake), uid);
    const cwd = path.join(real.home, "orgs", "o1", "projects", "p1");
    fs.mkdirSync(cwd, { recursive: true });
    assert.equal(await verifyGuard(realFs, real.h, realSha), null);
    const out = real.guard(cwd, ["tamper"]);
    assert.equal(out.status, 0, out.stderr);
    assert.ok(
      fs
        .readFileSync(path.join(real.home, "bin", "claude-guard"), "utf8")
        .endsWith("# planted\n"),
    );
    assert.equal(
      fs.lstatSync(path.join(real.home, "bin", "claude-guard")).mode & 0o777,
      0o500,
    );
    assert.equal(await verifyGuard(realFs, real.h, realSha), "guard_tampered");
  } finally {
    real.release();
  }
  // On real files (POSIX): a link at bin/claude-guard to a file outside the home; the target stays as it was.
  const linked = realHome(t);
  const target = path.join(linked.root, "outside.txt");
  fs.writeFileSync(target, "outside, unchanged");
  fs.mkdirSync(path.join(linked.home, "bin"), { mode: 0o700 });
  fs.symlinkSync(target, path.join(linked.home, "bin", "claude-guard"));
  await assert.rejects(
    installGuard(realFs, linked.h, shPath(linked.fake), uid),
    (e) => e instanceof WorkerError && e.reason === "file",
  );
  assert.equal(fs.readFileSync(target, "utf8"), "outside, unchanged");
  assert.ok(
    fs
      .lstatSync(path.join(linked.home, "bin", "claude-guard"))
      .isSymbolicLink(),
  );
  assert.ok(
    !fs.existsSync(path.join(linked.home, "logs")),
    "nothing after the refusal",
  );
  // And a real second start over the first.
  const r2 = realHome(t);
  try {
    const first = await installGuard(realFs, r2.h, shPath(r2.fake), uid);
    const second = await installGuard(realFs, r2.h, shPath(r2.fake), uid);
    assert.equal(second, first);
    assert.equal(fs.lstatSync(path.join(r2.home, "bin")).mode & 0o777, 0o500);
    assert.equal(await verifyGuard(realFs, r2.h, second), null);
  } finally {
    r2.release();
  }
});
