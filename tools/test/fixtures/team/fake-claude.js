#!/usr/bin/env node
// A fake executable of Claude Code for the tests of Sai Team (design REQ-010,
// section 15.4). It never calls a model and never goes to the network: it prints a
// recorded sample of `stream-json` from this folder and does what the plan of the
// test says.
//
// The plan is $HOME/fake-claude/plan.json (the process gets only the names of
// CHILD_ENV_ALLOW, so the plan comes through the HOME of the test):
//
//   { "runs": [Step, ...], "default": Step }      run n takes runs[n-1] or default
//   Step = { stream?: "stream-ok.jsonl", set_cost?: number, omit_cost?: true,
//            work_files?: [{ path, content }], answer_files?: [path, ...],
//            spawn_child?: true, hang?: true, exit?: int }
//
// The log is $HOME/fake-claude/log.jsonl: {event:"start", n, pid, ppid, t, argv,
// cwd, env_names}, {event:"child", n, pid}, {event:"end", n, t, code}; the whole
// stdin of run n is $HOME/fake-claude/stdin-<n>.bin.
//
// REQ-125 (design M3CORE, section 4.11), two more keys of the plan:
//   "record_env": [name, ...]  the "start" and "version" entries get env_sha256:
//                              { name: sha256 of its value } for the names that are
//                              set; a value itself is never written (Q7).
//   "version": { stdout?, stdout_hex?, bytes?, stderr?, stderr_bytes?, exit?, hang? }
//                              the answer to a call whose first argument is
//                              --version. Such a call logs {event:"version", pid, t,
//                              argv, cwd, env_names} (never "start": the numbering of
//                              the runs stays), reads no stdin and writes, in this
//                              fixed order: `stdout` as it is on stdout, then the raw
//                              bytes of `stdout_hex` (hex; any byte, also one that is
//                              not UTF-8, ISS-0163 b2), then `bytes` times "x" on
//                              stdout, then `stderr` as it is on stderr, then
//                              `stderr_bytes` times "x" on stderr; then it hangs
//                              (`hang`) or exits with `exit` (0 by default). Without
//                              the key it prints nothing.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_NAME = /^stream-[a-z0-9-]+\.jsonl$/;

function fail(message) {
  process.stderr.write(`fake-claude: ${message}\n`);
  process.exit(90);
}

const home = process.env.HOME;
if (typeof home !== "string" || !path.isAbsolute(home)) fail("no HOME");
const dir = path.join(home, "fake-claude");
const logFile = path.join(dir, "log.jsonl");

function log(entry) {
  fs.appendFileSync(logFile, `${JSON.stringify(entry)}\n`);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

function runNumber() {
  let text = "";
  try {
    text = fs.readFileSync(logFile, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  let n = 1;
  for (const line of text.split("\n")) {
    if (line === "") continue;
    if (JSON.parse(line).event === "start") n += 1;
  }
  return n;
}

// A path inside the working folder: relative, without "..".
function insideCwd(rel) {
  if (typeof rel !== "string" || rel === "" || path.isAbsolute(rel)) {
    fail("work_files: path must be relative");
  }
  if (rel.split(/[\\/]/).includes("..")) fail("work_files: no ..");
  return path.join(process.cwd(), rel);
}

function sampleLines(step) {
  if (step.stream === undefined) return [];
  if (!SAMPLE_NAME.test(step.stream)) fail("stream: bad sample name");
  const text = fs.readFileSync(path.join(HERE, step.stream), "utf8");
  return text.split("\n").filter((line) => line !== "");
}

// Changes only the line of the result (cost, named files); other lines as they are.
function adjust(line, step) {
  let obj;
  try {
    obj = JSON.parse(line);
  } catch {
    return line;
  }
  if (obj === null || typeof obj !== "object" || obj.type !== "result") {
    return line;
  }
  if (step.omit_cost === true) delete obj.total_cost_usd;
  if (typeof step.set_cost === "number") obj.total_cost_usd = step.set_cost;
  if (Array.isArray(step.answer_files)) {
    const files = step.answer_files.map((p) => ({ path: p }));
    if (obj.structured_output && typeof obj.structured_output === "object") {
      obj.structured_output.files = files;
    }
  }
  return JSON.stringify(obj);
}

function readStdin() {
  const chunks = [];
  return new Promise((resolve) => {
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks)));
    process.stdin.on("error", () => resolve(Buffer.concat(chunks)));
  });
}

// The sha256 of the values of the names the plan asks for (record_env), set ones only.
function envHashes(plan) {
  const names = Array.isArray(plan.record_env) ? plan.record_env : [];
  const out = {};
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string") {
      out[name] = crypto.createHash("sha256").update(value).digest("hex");
    }
  }
  return out;
}

// The answer to --version (design M3CORE, section 4.11), in its fixed order.
function answerVersion(plan) {
  log({
    event: "version",
    pid: process.pid,
    t: Date.now(),
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    env_names: Object.keys(process.env).sort(),
    ...(Array.isArray(plan.record_env) ? { env_sha256: envHashes(plan) } : {}),
  });
  const v = plan.version ?? {};
  if (typeof v.stdout === "string") process.stdout.write(v.stdout);
  if (typeof v.stdout_hex === "string") {
    process.stdout.write(Buffer.from(v.stdout_hex, "hex"));
  }
  if (Number.isInteger(v.bytes)) process.stdout.write("x".repeat(v.bytes));
  if (typeof v.stderr === "string") process.stderr.write(v.stderr);
  if (Number.isInteger(v.stderr_bytes)) {
    process.stderr.write("x".repeat(v.stderr_bytes));
  }
  if (v.hang === true) {
    setInterval(() => {}, 1000);
    return;
  }
  process.exitCode = Number.isInteger(v.exit) ? v.exit : 0;
}

async function main() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Read before the log line only for the two keys of REQ-125 (a plan that does
  // not parse gives none of them here); the step of the run is taken from the
  // plan read after stdin, as before.
  let early;
  try {
    early = readJson(path.join(dir, "plan.json"), {}) ?? {};
  } catch {
    early = {};
  }
  if (process.argv[2] === "--version") {
    answerVersion(early);
    return;
  }
  const n = runNumber();
  log({
    event: "start",
    n,
    pid: process.pid,
    ppid: process.ppid,
    t: Date.now(),
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    env_names: Object.keys(process.env).sort(),
    ...(Array.isArray(early.record_env)
      ? { env_sha256: envHashes(early) }
      : {}),
  });
  process.on("exit", (code) => {
    log({ event: "end", n, t: Date.now(), code });
  });
  const stdin = await readStdin();
  fs.writeFileSync(path.join(dir, `stdin-${n}.bin`), stdin);

  const plan = readJson(path.join(dir, "plan.json"), {});
  const runs = Array.isArray(plan.runs) ? plan.runs : [];
  const step = runs[n - 1] ?? plan.default ?? {};

  for (const file of step.work_files ?? []) {
    const target = insideCwd(file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  if (step.spawn_child === true) {
    const child = spawn(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      {
        stdio: "ignore",
      },
    );
    log({ event: "child", n, pid: child.pid });
  }
  for (const line of sampleLines(step)) {
    process.stdout.write(`${adjust(line, step)}\n`);
  }
  if (step.hang === true) {
    setInterval(() => {}, 1000);
    return;
  }
  process.exitCode = Number.isInteger(step.exit) ? step.exit : 0;
}

main().catch((err) => fail(err && err.code ? err.code : "error"));
