import { readFileSync } from "node:fs";
import { LIMITS, SCAN } from "../../public/shared/ai/build-limits.js";
import { validatePayload } from "../../public/shared/ai/schemas.js";
import { createProjector } from "../../public/shared/office/project-events.js";
import { specSha256 } from "../../public/shared/spec/canonical.js";
import { runChecks } from "../build/checks.js";
import { engineEnv } from "../build/env.js";
import { createRowBuffer } from "../build/events.js";
import { failureOf, waitOutcomeOf } from "../build/reasons.js";
import { READ_FLAGS, scanTree } from "../build/scan.js";
import { createSpendQueue, entryOf } from "../build/spend.js";
import { checkSyntax, defaultRunProcess } from "../build/syntax.js";
import { uploadTree } from "../build/upload.js";
import {
  NODE_FS,
  prepareWorkspace,
  readSpecState,
  sameSpec,
} from "../build/workspace.js";
import { CLAUDE_VERSION } from "../config.js";
import { loadCore as bridgeLoadCore } from "../core-bridge.js";
import { WorkerError } from "../errors.js";

// The handler of the job kind build (REQ-124; the code design M3BUILD, 4.6): a job handler, not a model provider.
// Built so far: the check of the payload and of the sha256 of its body, both before anything is written on the disk;
// the workspace; the team core hosted in this process; while it runs, its office rows and its spend go up, the gate
// asks the loop and the guard before work starts, SPEC.md is looked at after every run and the site after every done
// task; the finish of a done project: the scan, the checks, the upload; every failure of the start and of the run
// by its closed codes, among them a throw in the code the engine calls; a pause by the gate; a wait of the engine
// for the user or for money; the wait for contact before any outcome; the rules of a post or a flush that the app did
// not take; the stop path.
//
// After the loop ends the job the handler sends no request and asks the engine to stop at once. For what it still
// waits on (run(), the checks, a request under way) it has one bound, LIMITS.afterAbortWaitMs from the abort for all
// of them together, so that the loop can hand the job back before the compose service is killed. What it gives up on
// is left to end by itself.
//
// Nothing of the built files leaves the machine unless the final scan passed, and what goes up is what it read.
//
// No job holds its lease for nothing: when the engine asks a question that nobody here answers, or was told no and
// has no run open, it is asked to stop, and a wait for contact ends at the latest with the loop's abort.
//
// A spend entry is a record of money. It leaves the queue only when the post that carried it was confirmed, when the
// app refused it twice (then it is the loop's to post), or once, at the end: at most one batch on the outcome or on the
// abort error, all the others to the loop.
//
// The office rows are for display: what the app does not take waits in a bounded buffer and never stops the build.

/** @typedef {import("./contract.js").JobHandler} JobHandler */
/** @typedef {import("./contract.js").HandlerContext} HandlerContext */
/** @typedef {import("./contract.js").HandlerOutcome} HandlerOutcome */
/** @typedef {import("../build/workspace.js").FsSync} FsSync */
/** @typedef {import("../build/workspace.js").Workspace} Workspace */
/** @typedef {import("../build/syntax.js").ProcessFn} ProcessFn */
/** @typedef {Awaited<ReturnType<typeof runChecks>>} Checks */
/** @typedef {import("../core-bridge.js").Core} Core */
/**
 * How run() of the engine ended: what it threw, or the status it resolved with.
 * @typedef {{ rejected: true, error: unknown } | { rejected: false, status: unknown }} RunEnd
 */

/**
 * What a test puts in place of the real parts; the worker gives none.
 * @typedef {object} BuildOptions
 * @property {() => Promise<Readonly<Core>>} [loadCore]
 * @property {FsSync} [fs]
 * @property {ProcessFn} [runProcess] the process of the syntax check
 * @property {{ scenarioBytes: () => Uint8Array }} [fixtures] the scenario of the scripted executor (mode fake)
 */

/**
 * The bound of the gate: after this long with failing requests no new work starts. It is the CONTACT_PAUSE_MS of the
 * loop, which cannot be imported here: the loop imports this module through the registry of the handlers.
 */
const GATE_CONTACT_MS = 60000;

/** How often an outcome that waits for contact looks again. */
const CONTACT_POLL_MS = 1000;

/** After this many refused flushes of rows in a row no row is sent any more. */
const REFUSED_FLUSHES = 3;

const FIXTURES = Object.freeze({
  scenarioBytes: () =>
    readFileSync(
      new URL("../fixtures/build/scenario-site.json", import.meta.url),
    ),
});

/** What a request given up on counts as: the answer of a job that the loop ended. */
const ENDED_ANSWER = Object.freeze({ kind: /** @type {const} */ ("aborted") });

/** @type {RunEnd} How a run() given up on counts. No outcome comes of it: the signal has aborted. */
const ABANDONED = Object.freeze({ rejected: false, status: undefined });

/**
 * A failed outcome with its closed category and reason, and no spend.
 * @param {string} category
 * @param {string} reason one of BUILD_REASONS
 * @returns {{ ok: false, category: string, reason: string, spend: import("../providers/contract.js").SpendEntry[] }}
 */
const failed = (category, reason) => ({
  ok: false,
  category,
  reason,
  spend: [],
});

/**
 * An outcome that completes the job with this result, with no spend.
 * @param {"api" | "fake"} mode
 * @param {Record<string, unknown>} result
 * @returns {{ ok: true, result: Record<string, unknown>, demo: boolean,
 *   spend: import("../providers/contract.js").SpendEntry[] }}
 */
const completed = (mode, result) => ({
  ok: true,
  result,
  demo: mode === "fake",
  spend: [],
});

/**
 * The outcome of a build that the handler itself ends without a built tree: the job is done, the build failed.
 * @param {"api" | "fake"} mode
 * @param {string} reason one of BUILD_REASONS
 */
const failedBuild = (mode, reason) =>
  completed(mode, { outcome: "failed", reason });

/**
 * A thrown error as a failed outcome: its closed codes, nothing of its text.
 * @param {unknown} err
 */
const failedBy = (err) => {
  const { category, reason } = failureOf(err);
  return failed(category, reason);
};

/**
 * The outcome of a run that no cause of the handler explains and that did not end done.
 * @param {RunEnd} end
 * @param {unknown} failedWith the reason of the PROJECT_FAILED of the run
 */
function endOfRun(end, failedWith) {
  if (end.rejected) return failedBy(end.error);
  if (end.status !== "failed") return failed("refused", "engine_ended");
  return failedWith === "unrecoverable"
    ? failed("invalid_output", "engine_failed")
    : failed("refused", "engine_failed");
}

/**
 * How long the requests to the app have been failing. A state that cannot be read is no reason to wait: the outcome
 * then goes to the loop, whose hand-back has its own rules.
 * @param {HandlerContext} ctx
 */
function failingFor(ctx) {
  try {
    return ctx.view().failingForMs;
  } catch {
    return 0;
  }
}

/**
 * An outcome is answered only while the requests to the app succeed: the loop's hand-back gives up on a result that
 * meets an app that has been failing. The loop's heartbeat brings the contact back, or its contact rule ends the
 * job; then no outcome is answered and the entries the outcome carries go with the abort error.
 * @param {HandlerContext} ctx
 * @param {import("../providers/contract.js").SpendEntry[]} spend the spend of the outcome
 */
async function awaitContact(ctx, spend) {
  while (!ctx.signal.aborted && failingFor(ctx) > 0)
    await ctx.timers.sleep(CONTACT_POLL_MS, ctx.signal);
  if (ctx.signal.aborted)
    throw new WorkerError("E_ABORTED", "the loop ended the build", { spend });
}

/**
 * The bound of the waits after the loop ended the job. `afterAbort` answers what the promise does, or `instead` once
 * LIMITS.afterAbortWaitMs have passed since the abort and the promise has not settled; what it rejects with later is
 * then dropped. `close` ends the timer.
 * @param {HandlerContext} ctx
 */
function stopBound({ signal, timers }) {
  const closed = new AbortController();
  let expire = () => {};
  /** @type {Promise<void>} */
  const expired = new Promise((resolve) => {
    expire = resolve;
  });
  const start = () => {
    void timers.sleep(LIMITS.afterAbortWaitMs, closed.signal).then(expire);
  };
  if (signal.aborted) start();
  else signal.addEventListener("abort", start, { once: true });
  return {
    /**
     * @template T, U
     * @param {Promise<T>} promise
     * @param {U} instead
     * @returns {Promise<T | U>}
     */
    afterAbort: (promise, instead) =>
      Promise.race([promise, expired.then(() => instead)]),
    close: () => {
      signal.removeEventListener("abort", start);
      closed.abort();
    },
  };
}

/** @typedef {ReturnType<typeof stopBound>["afterAbort"]} AfterAbort */

/**
 * The bytes of a built file for the upload, opened as the scan opens (READ_FLAGS) and read from the one descriptor
 * that is compared with what lstat saw. Throws when the name holds something else; the upload compares the sha256 of
 * what comes back with the scan's and sends no other bytes.
 * @param {FsSync} fs
 * @param {string} file
 */
function readBuilt(fs, file) {
  const seen = fs.lstat(file);
  const fd = fs.open(file, READ_FLAGS);
  try {
    const now = fs.fstat(fd);
    if (
      !now.isFile() ||
      now.dev !== seen.dev ||
      now.ino !== seen.ino ||
      now.size > SCAN.maxFileBytes
    )
      throw new Error("build: a built file is not the one looked at");
    // one byte more than expected, so a file that grew under the read is seen
    const buffer = Buffer.alloc(now.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const got = fs.read(fd, buffer, length, buffer.length - length, length);
      if (got === 0) break;
      length += got;
    }
    return buffer.subarray(0, length);
  } finally {
    fs.close(fd);
  }
}

/**
 * Step 8, the finish of a done project: the final scan, the checks, their office row, SPEC.md once more, the upload.
 * No file is sent before the scan and the checks end, and none when the scan refused. Answers the ending without
 * spend; throws the E_ABORTED of the upload when the loop ended the job, also without spend.
 * @param {object} o
 * @param {Workspace} o.ws
 * @param {FsSync} o.fs
 * @param {ProcessFn} o.runProcess
 * @param {HandlerContext} o.ctx
 * @param {() => ReturnType<typeof scanTree>} o.finalScan
 * @param {(checks: Checks) => Promise<void>} o.report sends the office row of the checks
 * @param {HandlerContext["send"]} o.send the requests, each bounded after an abort
 * @param {AfterAbort} o.afterAbort
 * @returns {Promise<HandlerOutcome>}
 */
async function finishBuild(o) {
  const { ws, fs, runProcess, ctx, finalScan, report, send, afterAbort } = o;
  const { files, refusals } = finalScan();
  if (refusals.length > 0)
    return failedBuild(ctx.config.mode, refusals[0].code);
  const checks = await afterAbort(
    runChecks(files, {
      // after an abort no further process is started, also by a check run that was given up on
      checkSyntax: async (file, inTime) =>
        checkSyntax(file, {
          runProcess,
          clock: ctx.clock,
          mayStart: () => !ctx.signal.aborted && inTime(),
        }),
      root: ws.siteDir,
      home: ctx.config.home,
      clock: ctx.clock,
    }),
    null,
  );
  if (checks === null)
    throw new WorkerError("E_ABORTED", "the loop ended the build");
  await report(checks);
  if (!sameSpec(ws.spec, readSpecState(fs, ws.specPath)))
    return failed("spec_tampered", "spec_changed");
  const { signal, timers } = ctx;
  const upload = { signal, timers, send };
  const sent = await uploadTree(upload, {
    files,
    readBytes: (relative) => readBuilt(fs, `${ws.siteDir}/${relative}`),
    checks,
  });
  if (!sent.ok) return { ...sent, spend: [] };
  const { manifest_sha256, files: count, bytes } = sent;
  return {
    ok: true,
    result: {
      outcome: "built",
      checks,
      manifest_sha256,
      files: count,
      bytes,
    },
    demo: ctx.config.mode === "fake",
    spend: [],
  };
}

/**
 * Steps 5 to 8: the engine of the core in this process, run to its end, with what it writes sent up on the way, and
 * the finish of a done project.
 * @param {Readonly<Core>} core
 * @param {Workspace} ws
 * @param {{ fs: FsSync, runProcess: ProcessFn }} io
 * @param {{ run_cap_cents: number }} payload
 * @param {HandlerContext} ctx
 * @param {AfterAbort} afterAbort the bound of every wait below that is on something outside the handler
 * @returns {Promise<HandlerOutcome>}
 */
async function hostEngine(core, ws, io, payload, ctx, afterAbort) {
  const { fs, runProcess } = io;
  const { mode } = ctx.config;
  /**
   * The requests of the context, each bounded after an abort. One given up on may still reach the app: the spend it
   * carried stays with the handler and goes to the loop, and the app books a ref of a job once.
   * @type {HandlerContext["send"]}
   */
  const send = Object.freeze({
    events: (/** @type {object} */ body) =>
      afterAbort(ctx.send.events(body), ENDED_ANSWER),
    file: (/** @type {object} */ body) =>
      afterAbort(ctx.send.file(body), ENDED_ANSWER),
    artifact: (/** @type {object} */ body) =>
      afterAbort(ctx.send.artifact(body), ENDED_ANSWER),
  });
  const projector = createProjector();
  const rows = createRowBuffer({ clock: ctx.clock });
  const spend = createSpendQueue();
  /** After a failed post of spend the pump sends none before this time of the clock. */
  let postAt = 0;
  /** How many entries the refused post carried whose one retry is still to come; 0 when there is none. */
  let refused = 0;
  /** The refused flushes of rows in a row. */
  let refusedFlushes = 0;
  /** The app did not take the last flush: the rows wait for the next due one, also a full batch of them. */
  let heldBack = false;
  /**
   * Why the handler ends the build; the first cause stays. `scan` is the code of a refusal of the site, `wait` the
   * reason of a question of the engine.
   */
  let cause =
    /** @type {null | "guard_tampered" | "spec_tampered" | "internal" | { scan: string } | { wait: string }} */ (
      null
    );
  /** The reason of the engine's PROJECT_FAILED. */
  let failedWith = /** @type {unknown} */ (null);
  /** The last event of the journal: the office row of the checks carries its number and time. */
  let last = { seq: 0, ts: "" };
  /** The gate said no: the engine starts nothing more and does not end by itself. With no cause it is a pause. */
  let gateSaidNo = false;
  let stopAsked = false;
  /** @type {any} */
  let engine;

  const stopEngine = () => {
    if (stopAsked) return;
    stopAsked = true;
    engine.requestStop("signal");
  };

  /**
   * One of the two lines of the handler about its rows: a code alone, no number and no text.
   * @param {"events_refused" | "events_dropped"} code
   */
  const warn = (code) =>
    ctx.log.line({ level: "warn", event: "refused", code });

  /** @param {Parameters<typeof rows.push>[0]} list */
  const addRows = (list) => {
    if (rows.push(list)) warn("events_dropped");
  };

  /** A throw in the code the engine calls ends the build as a fault of the handler; the engine never sees it. */
  const fault = () => {
    cause ??= "internal";
    stopEngine();
  };

  /** Asked by the engine before work starts; it answers at once. */
  const isAuthorized = () => {
    try {
      const view = ctx.view();
      let may =
        !ctx.signal.aborted &&
        cause === null &&
        !view.stopFile &&
        !view.stopping &&
        view.failingForMs < GATE_CONTACT_MS;
      if (may && ctx.verifyGuardSync() !== null) {
        cause = "guard_tampered";
        may = false;
      }
      if (!may) gateSaidNo = true;
      return may;
    } catch {
      gateSaidNo = true;
      fault();
      return false;
    }
  };

  /** @param {boolean} final an empty tree is refused only at the end */
  const scanSite = (final) =>
    scanTree(fs, ws.siteDir, {
      final,
      home: ctx.config.home,
      findSecrets: core.findSecrets,
    });

  /**
   * Every event of the journal, once, in its order, called inside its write. A stop asked here is made before the
   * process of the run just started exists.
   * @param {any} event
   */
  const onEvent = (event) => {
    // A throw given to the engine would end its calls of this observer, and the spend of the run it then stops
    // would be lost.
    try {
      last = { seq: event.seq, ts: event.ts };
      if (event.type === "BUDGET_SPENT")
        spend.push(entryOf(event, { mode, model: ctx.providerConfig.model }));
      addRows(projector.push(event));
      if (event.type === "RUN_STARTED") {
        // the last moment before the process of this run starts
        if (ctx.verifyGuardSync() !== null) {
          cause ??= "guard_tampered";
          stopEngine();
        }
      } else if (event.type === "RUN_FINISHED") {
        if (!sameSpec(ws.spec, readSpecState(fs, ws.specPath))) {
          cause ??= "spec_tampered";
          stopEngine();
        }
      } else if (event.type === "TASK_DONE") {
        // what a task left in the site is looked at before the next one starts
        const refusal =
          cause === null ? scanSite(false).refusals[0] : undefined;
        if (refusal !== undefined) {
          cause = { scan: refusal.code };
          stopEngine();
        }
      } else if (
        event.type === "PROJECT_WAITING" ||
        event.type === "TASK_WAITING_USER"
      ) {
        // Nobody answers here, and the engine that asked would wait with the job's lease held. Some questions
        // come as PROJECT_WAITING alone.
        cause ??= { wait: event.data.reason };
        stopEngine();
      } else if (event.type === "PROJECT_FAILED")
        failedWith = event.data.reason;
    } catch {
      fault();
    }
  };

  /**
   * One post of the oldest entries, at most `size` of them. What the app took leaves the queue; the rest stays.
   * @param {number} [size]
   * @returns {Promise<null | { batch: import("../providers/contract.js").SpendEntry[],
   *   answer: import("./contract.js").HandlerAnswer }>} null with nothing to post
   */
  const postSpend = async (size = LIMITS.spendBatch) => {
    const batch = spend.take(size);
    if (batch.length === 0) return null;
    const answer = await afterAbort(ctx.spend(batch), ENDED_ANSWER);
    if (answer.kind === "ok") {
      spend.confirm(batch.length);
      refused = 0;
    }
    return { batch, answer };
  };

  /**
   * The post of one turn of the pump. A failed one is sent again after the wait the answer names. A refused one is
   * sent once more, with the same entries; refused again, they leave the queue for the loop, which posts them by its
   * own rules.
   */
  const pumpSpend = async () => {
    if (ctx.clock() < postAt) return;
    const sent = await postSpend(refused || LIMITS.spendBatch);
    if (sent === null) return;
    const { batch, answer } = sent;
    if (answer.kind === "retry") postAt = ctx.clock() + answer.waitMs;
    else if (answer.kind === "refused") {
      if (refused === 0) refused = batch.length;
      else {
        ctx.keepSpend(batch);
        spend.confirm(batch.length);
        refused = 0;
      }
    }
  };

  /**
   * Sends the full batches of rows, and every row when `all`. A batch the app did not take stays and goes at the next
   * flush of `all`; after REFUSED_FLUSHES refused ones in a row no row is sent any more, and the build goes on.
   * @param {boolean} all
   */
  const flushRows = async (all) => {
    if (all) heldBack = false;
    while (
      !ctx.signal.aborted &&
      !heldBack &&
      refusedFlushes < REFUSED_FLUSHES &&
      (rows.size >= LIMITS.eventsBatch || (all && rows.size > 0))
    ) {
      const batch = rows.take(LIMITS.eventsBatch);
      const answer = await send.events({ events: batch });
      if (answer.kind === "ok") {
        rows.confirm(batch.length);
        refusedFlushes = 0;
        continue;
      }
      heldBack = true;
      if (answer.kind !== "refused") refusedFlushes = 0;
      else if ((refusedFlushes += 1) === REFUSED_FLUSHES)
        warn("events_refused");
    }
  };

  try {
    engine = core.createEngine(ws.projectId, {
      home: ws.projectHome,
      env: engineEnv({
        mode,
        runCapCents: payload.run_cap_cents,
        workerEnv: ctx.env,
        apiKey: ctx.providerConfig.apiKey,
        model: ctx.providerConfig.model,
        home: ctx.config.home,
        claudeVersion: CLAUDE_VERSION,
      }),
      mode: "start",
      parallel: 1,
      isAuthorized,
      onEvent,
    });
  } catch (err) {
    return failedBy(err);
  }
  /** @type {Promise<RunEnd>} */
  const ended = new Promise((resolve) => resolve(engine.run())).then(
    (result) => ({
      rejected: false,
      status: /** @type {any} */ (result)?.status,
    }),
    (error) => ({ rejected: true, error }),
  );
  // At once, not at the pump's next turn, which may stand behind a request.
  const stopAtAbort = () => {
    try {
      stopEngine();
    } catch {
      // a throw out of a listener would end the process; the bound of the waits still holds
      cause ??= "internal";
    }
  };
  if (ctx.signal.aborted) stopAtAbort();
  else ctx.signal.addEventListener("abort", stopAtAbort, { once: true });

  /**
   * How run() ended, once it has.
   * @type {RunEnd | null}
   */
  let end;
  let flushedAt = ctx.clock();
  for (;;) {
    const turn = new AbortController();
    end = await afterAbort(
      Promise.race([
        ended,
        ctx.timers.sleep(LIMITS.pumpMs, turn.signal).then(() => null),
      ]),
      ABANDONED,
    );
    turn.abort();
    // After its first no the engine never asks the gate again, so nothing else looks at the guard: the pump does,
    // once a turn, also at the turn that sees run() ended.
    if (gateSaidNo && cause === null && ctx.verifyGuardSync() !== null)
      cause = "guard_tampered";
    if (end !== null) break;
    // After an abort the handler sends no request: it stops the engine and waits for it.
    if (ctx.signal.aborted) {
      stopEngine();
      continue;
    }
    // A changed guard cuts the run under way. A pause (the gate's no with no cause) lets it end: the engine is
    // stopped once no run is open, or run() would never settle by itself.
    if (
      cause === "guard_tampered" ||
      (gateSaidNo && Object.keys(engine.state()?.runs.open ?? {}).length === 0)
    )
      stopEngine();
    const due = ctx.clock() - flushedAt >= LIMITS.eventsFlushMs;
    if (due) flushedAt = ctx.clock();
    await flushRows(due);
    if (!ctx.signal.aborted) await pumpSpend();
  }
  ctx.signal.removeEventListener("abort", stopAtAbort);

  // The last entries and rows, while the loop has not ended the job.
  let posted = true;
  while (posted && !ctx.signal.aborted)
    posted = (await postSpend())?.answer.kind === "ok";
  await flushRows(true);

  // (8) The finish. Whatever it throws, the spend below still leaves the queue once.
  /** @type {HandlerOutcome | null} */
  let finished = null;
  /** The upload saw that the loop ended the job. */
  let cut = false;
  if (
    !end.rejected &&
    end.status === "done" &&
    cause === null &&
    !gateSaidNo &&
    !ctx.signal.aborted
  ) {
    try {
      finished = await finishBuild({
        ws,
        fs,
        runProcess,
        ctx,
        send,
        afterAbort,
        finalScan: () => scanSite(true),
        report: async ({ passed, total }) => {
          const srcSeq = last.seq;
          addRows([
            projector.checksRow({ passed, total, srcSeq, ts: last.ts }),
          ]);
          await flushRows(true);
        },
      });
    } catch (err) {
      if (err instanceof WorkerError && err.code === "E_ABORTED") cut = true;
      else cause = "internal";
    }
  }

  // Every entry still held leaves the queue here, once: a batch on the outcome or on the error, the rest to the loop.
  const left = spend.rest();
  const carried = left.slice(0, LIMITS.spendBatch);
  if (left.length > carried.length) ctx.keepSpend(left.slice(carried.length));
  // No await from here on: an abort seen now is the loop's end of the job, and no outcome is answered.
  if (cut || ctx.signal.aborted)
    throw new WorkerError("E_ABORTED", "the loop ended the build", {
      spend: carried,
    });
  if (cause === "guard_tampered")
    return { ok: false, guardTampered: true, spend: carried };
  if (cause === "spec_tampered")
    return { ...failed("spec_tampered", "spec_changed"), spend: carried };
  if (cause === "internal")
    return { ...failed("refused", "internal"), spend: carried };
  if (cause !== null) {
    const ending =
      "wait" in cause
        ? completed(mode, waitOutcomeOf(cause.wait))
        : failedBuild(mode, cause.scan);
    return { ...ending, spend: carried };
  }
  // a pause; a run() that threw is a failure, also after a no of the gate
  if (gateSaidNo && !end.rejected)
    return { ...completed(mode, { outcome: "paused" }), spend: carried };
  if (finished !== null) return { ...finished, spend: carried };
  return { ...endOfRun(end, failedWith), spend: carried };
}

/**
 * @param {BuildOptions} [options]
 * @returns {JobHandler}
 */
export function createBuildHandler(options = {}) {
  const load = options.loadCore ?? bridgeLoadCore;
  const fs = options.fs ?? NODE_FS;
  const runProcess = options.runProcess ?? defaultRunProcess;
  const fixtures = options.fixtures ?? FIXTURES;
  /**
   * Steps 1 to 8: the outcome of one job.
   * @param {import("./contract.js").Job} job
   * @param {HandlerContext} ctx
   * @returns {Promise<HandlerOutcome>}
   */
  async function outcomeOf(job, ctx) {
    // (1) the payload.
    const finding = validatePayload("build", job.payload);
    if (finding !== null)
      return failed(
        "invalid_input",
        finding.path === "$.org_id" ? "org_id" : "payload",
      );
    const payload =
      /** @type {{ org_id: string, body: unknown, sha256: string, ceiling_cents: number, run_cap_cents: number }} */ (
        job.payload
      );
    // (2) the sha256 of the body, before any write.
    if ((await specSha256(payload.body)) !== payload.sha256)
      return failed("spec_tampered", "sha_mismatch");
    // (3) the core.
    let core;
    try {
      core = await load();
    } catch {
      return failed("refused", "core_unavailable");
    }
    // (4) the workspace.
    const { mode } = ctx.config;
    let ws;
    try {
      ws = prepareWorkspace(
        {
          fs,
          core,
          mode,
          scenarioBytes: mode === "api" ? undefined : fixtures.scenarioBytes(),
        },
        {
          home: ctx.config.home,
          orgId: payload.org_id,
          body: payload.body,
          ceilingCents: payload.ceiling_cents,
        },
      );
    } catch {
      return failed("refused", "workspace_write");
    }
    const bound = stopBound(ctx);
    try {
      const io = { fs, runProcess };
      return await hostEngine(core, ws, io, payload, ctx, bound.afterAbort);
    } finally {
      bound.close();
    }
  }

  return Object.freeze({
    kind: "build",
    async run(
      /** @type {import("./contract.js").Job} */ job,
      /** @type {HandlerContext} */ ctx,
    ) {
      const outcome = await outcomeOf(job, ctx);
      await awaitContact(ctx, outcome.spend);
      return outcome;
    },
  });
}
