// REQ-125 criterion 9 (CORE-5; design M3CORE, section 4.7, tests LI-1 ... LI-3): a
// lock body carries the instance of the process that took it and the host. A lock
// of this pid with another instance (a container restarted with the same pid) is
// stale; the owner of a lock is its pid AND its instance when the writer appends,
// when it gives the lock back and when it takes a stale lock over.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { TeamError } from "../src/team/errors.js";
import { lockHolder } from "../src/team/lock.js";
import { openWriter, readProject } from "../src/team/store.js";
import {
  assertRefusal,
  deadPid,
  holdWriter,
  journalOf,
  lockOf,
  makeClock,
  makeHome,
  newProject,
  sha256,
} from "./team-helpers.js";

// The oracle of the instance: 32 lowercase hexadecimal characters (design 4.7).
const INSTANCE = /^[0-9a-f]{32}$/u;
const SINCE = "2026-10-06T08:00:00.000Z";
// An instance of 32 hex digits in upper case: letters by construction, so it is
// never a 32-lowercase-hex instance (never this process's own), with no seed.
const UPPER_INSTANCE = "AB0123456789ABCDEF0123456789ABCD";

function project(t) {
  const home = makeHome(t);
  const clock = makeClock();
  const { id } = newProject(home, clock);
  const dir = path.join(home, id);
  return {
    home,
    clock,
    id,
    dir,
    lock: path.join(dir, "writer.lock"),
    events: path.join(dir, "events.jsonl"),
  };
}

// The instance of this process, read from a lock this process took (not from the
// module under test).
function ownInstance(t) {
  const p = project(t);
  const w = openWriter(p.id, { home: p.home, now: p.clock });
  try {
    return lockOf(p.dir).instance;
  } finally {
    w.close();
  }
}

// A 32-hex instance that is not `own`.
function otherInstance(own) {
  for (;;) {
    const x = crypto.randomBytes(16).toString("hex");
    if (x !== own) return x;
  }
}

function plant(p, body) {
  fs.writeFileSync(p.lock, `${JSON.stringify(body)}\n`, { mode: 0o600 });
}

const sha = (file) => sha256(fs.readFileSync(file));

test("LI-1 a lock taken by this process has the keys pid, since, instance and host (and holder for the engine); one instance in every lock of this process, another one in a child's lock; host is os.hostname()", async (t) => {
  const a = project(t);
  const engine = openWriter(a.id, {
    home: a.home,
    now: a.clock,
    holder: "engine",
  });
  let first;
  try {
    first = lockOf(a.dir);
  } finally {
    engine.close();
  }
  assert.deepStrictEqual(Object.keys(first), [
    "pid",
    "since",
    "holder",
    "instance",
    "host",
  ]);
  assert.equal(first.pid, process.pid);
  assert.equal(first.holder, "engine");
  assert.match(first.instance, INSTANCE);
  assert.equal(first.host, os.hostname());
  // a plain writer of another project: no holder, the same instance and host
  const b = project(t);
  const plain = openWriter(b.id, { home: b.home, now: b.clock });
  let second;
  try {
    second = lockOf(b.dir);
  } finally {
    plain.close();
  }
  assert.deepStrictEqual(Object.keys(second), [
    "pid",
    "since",
    "instance",
    "host",
  ]);
  assert.equal(second.instance, first.instance);
  assert.equal(second.host, os.hostname());
  // a lock taken by a child process carries the child's own instance
  const c = project(t);
  const child = await holdWriter(t, c.home, c.id);
  const theirs = lockOf(c.dir);
  await child.kill();
  assert.equal(theirs.pid, child.pid);
  assert.match(theirs.instance, INSTANCE);
  assert.notEqual(theirs.instance, first.instance);
  assert.equal(theirs.host, os.hostname());
});

test("LI-2 a planted lock of this pid with another instance is stale: the next writer takes it and the journal gets exactly one LOCK_STALE_REMOVED with this pid", (t) => {
  const own = ownInstance(t);
  const p = project(t);
  const other = otherInstance(own);
  plant(p, { pid: process.pid, since: SINCE, instance: other, host: "x" });
  assert.deepStrictEqual(lockHolder(p.dir), {
    pid: process.pid,
    alive: false,
    holder: null,
  });
  const before = journalOf(p.events).length;
  const w = openWriter(p.id, { home: p.home, now: p.clock });
  try {
    const added = journalOf(p.events).slice(before);
    assert.deepStrictEqual(
      added.map((e) => [e.type, e.data]),
      [["LOCK_STALE_REMOVED", { pid: process.pid }]],
    );
    assert.equal(lockOf(p.dir).instance, own);
    assert.equal(w.say("Вымышленная проверка замка").type, "CHAT");
  } finally {
    w.close();
  }
  assert.equal(fs.existsSync(p.lock), false);
});

test("LI-2 with this pid and this process's own instance, with no instance or an instance of another shape, and with another live pid whatever its instance: busy, the lock and the journal unchanged", async (t) => {
  const own = ownInstance(t);
  const other = otherInstance(own);
  const holder = project(t);
  const child = await holdWriter(t, holder.home, holder.id);
  const cases = [
    ["own instance", { pid: process.pid, since: SINCE, instance: own }],
    ["no instance (today's rule)", { pid: process.pid, since: SINCE }],
    ["31 hex", { pid: process.pid, since: SINCE, instance: other.slice(1) }],
    [
      "upper case",
      { pid: process.pid, since: SINCE, instance: UPPER_INSTANCE },
    ],
    ["33 hex", { pid: process.pid, since: SINCE, instance: `${other}a` }],
    ["a number", { pid: process.pid, since: SINCE, instance: 123456 }],
    ["another live pid", { pid: child.pid, since: SINCE, instance: other }],
    ["another live pid, own", { pid: child.pid, since: SINCE, instance: own }],
  ];
  // the fixed upper-case instance: 32 hex digits with letters, not the pattern
  assert.match(UPPER_INSTANCE, /^[0-9A-F]{32}$/u);
  assert.match(UPPER_INSTANCE, /[A-F]/u);
  assert.doesNotMatch(UPPER_INSTANCE, INSTANCE);
  for (const [label, body] of cases) {
    const p = project(t);
    plant(p, body);
    const lock = fs.readFileSync(p.lock);
    const err = assertRefusal(
      p.dir,
      () => openWriter(p.id, { home: p.home, now: p.clock }),
      "E_PROJECT_BUSY",
    );
    assert.equal(err.details.pid, body.pid, label);
    assert.deepStrictEqual(fs.readFileSync(p.lock), lock, label);
    // lockHolder answers exactly these three keys, alive for a live owner
    const seen = lockHolder(p.dir);
    assert.deepStrictEqual(Object.keys(seen), ["pid", "alive", "holder"]);
    assert.deepStrictEqual(seen, { pid: body.pid, alive: true, holder: null });
  }
  await child.kill();
});

test("LI-2 a planted lock of a dead pid with any instance is stale (today's rule): taken with one LOCK_STALE_REMOVED of that pid", (t) => {
  const own = ownInstance(t);
  const dead = deadPid();
  for (const instance of [own, otherInstance(own), undefined]) {
    const p = project(t);
    plant(p, { pid: dead, since: SINCE, instance });
    const before = journalOf(p.events).length;
    const w = openWriter(p.id, { home: p.home, now: p.clock });
    w.close();
    assert.deepStrictEqual(
      journalOf(p.events)
        .slice(before)
        .map((e) => [e.type, e.data]),
      [["LOCK_STALE_REMOVED", { pid: dead }]],
    );
  }
});

test("LI-3 the lock of a healthy writer rewritten with this pid and another instance: the next say is E_LOCK_LOST, the writer stays broken, the journal is byte for byte the same and close() leaves that lock as it is", (t) => {
  const own = ownInstance(t);
  const p = project(t);
  const w = openWriter(p.id, { home: p.home, now: p.clock });
  w.say("Вымышленная запись до подмены");
  const journal = sha(p.events);
  const theirs = {
    pid: process.pid,
    since: SINCE,
    instance: otherInstance(own),
    host: os.hostname(),
  };
  plant(p, theirs);
  const lock = fs.readFileSync(p.lock);
  for (let i = 0; i < 2; i += 1) {
    let caught = null;
    try {
      w.say(`Вымышленная запись после подмены ${i}`);
    } catch (err) {
      caught = err;
    }
    assert.ok(caught instanceof TeamError, String(caught));
    if (i === 0) assert.equal(caught.code, "E_LOCK_LOST");
  }
  assert.equal(sha(p.events), journal);
  w.close();
  assert.deepStrictEqual(fs.readFileSync(p.lock), lock);
  assert.equal(readProject(p.id, { home: p.home }).state.last_seq, 2);
});

test("LI-3 close() of a healthy writer whose lock became this pid with another instance leaves that lock byte for byte; its own lock is written and removed on close", (t) => {
  const own = ownInstance(t);
  const p = project(t);
  const w = openWriter(p.id, { home: p.home, now: p.clock });
  plant(p, { pid: process.pid, since: SINCE, instance: otherInstance(own) });
  const lock = fs.readFileSync(p.lock);
  w.close();
  assert.deepStrictEqual(fs.readFileSync(p.lock), lock);
  // the own lock
  const q = project(t);
  const mine = openWriter(q.id, { home: q.home, now: q.clock });
  const said = mine.say("Вымышленная своя запись");
  assert.equal(said.type, "CHAT");
  assert.equal(lockOf(q.dir).instance, own);
  mine.close();
  assert.equal(fs.existsSync(q.lock), false);
  assert.equal(journalOf(q.events).at(-1).seq, said.seq);
});

test("LI-3 a stale lock of this pid with instance A swapped for this pid with instance B inside renameSync: E_PROJECT_BUSY, the lock is B's, the journal is the same and no .stale-* is left", (t) => {
  const own = ownInstance(t);
  const p = project(t);
  const a = otherInstance(own);
  let b = otherInstance(own);
  while (b === a) b = otherInstance(own);
  plant(p, { pid: process.pid, since: SINCE, instance: a });
  const journal = sha(p.events);
  const realRename = fs.renameSync;
  let renames = 0;
  t.mock.method(fs, "renameSync", function (from, to) {
    if (from !== p.lock) return realRename.call(fs, from, to);
    renames += 1;
    // between the read and the rename another process of the same pid took it
    fs.writeFileSync(
      p.lock,
      `${JSON.stringify({ pid: process.pid, since: "2026-10-06T08:00:01.000Z", instance: b })}\n`,
      { mode: 0o600 },
    );
    return realRename.call(fs, from, to);
  });
  let caught = null;
  try {
    openWriter(p.id, { home: p.home, now: p.clock });
  } catch (err) {
    caught = err;
  }
  assert.equal(renames, 1);
  assert.ok(caught instanceof TeamError, String(caught));
  assert.equal(caught.code, "E_PROJECT_BUSY");
  assert.equal(caught.details.pid, process.pid);
  assert.equal(lockOf(p.dir).instance, b);
  assert.deepStrictEqual(fs.readdirSync(p.dir).sort(), [
    "events.jsonl",
    "files",
    "work",
    "writer.lock",
  ]);
  assert.equal(sha(p.events), journal);
});
