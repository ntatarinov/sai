// The office view of a build: a pure projector of the engine's journal into the rows the office shows. A row
// holds codes, counts and the time of its source event, and nothing else: no text of the journal (a goal, a
// task, a note, a summary, a file name, a cost) is ever copied, a value outside its closed list is null, and so
// is what a run or a task that the projector has not seen would give. It reads no clock and no random source:
// the only time it knows is the `ts` of the events it is given. Safe in a browser.

import {
  ACTIVITIES,
  LIMITS,
  ROLE_CODES,
  ROW_CATEGORIES,
} from "../ai/build-limits.js";

/**
 * @typedef {{ seq: number, ts: string, task: string | null, type: string, data: Record<string, any> }} JournalEvent
 *
 * @typedef {{
 *   kind: string,
 *   src: "engine" | "worker",
 *   src_seq: number,
 *   ts: string,
 *   role: string | null,
 *   category: string | null,
 *   task_no: number | null,
 *   progress_done: number | null,
 *   progress_total: number | null,
 *   passed: boolean | null,
 *   activity: string | null,
 * }} Row
 */

/** The types of the journal that give a row (or, for a run, are remembered). */
export const PROJECTED_TYPES = Object.freeze([
  "PROJECT_STARTED",
  "PROJECT_PAUSED",
  "PROJECT_RESUMED",
  "PROJECT_STOPPED",
  "PROJECT_DONE",
  "PROJECT_FAILED",
  "PLANNING_STARTED",
  "PLAN_RECEIVED",
  "TASK_STARTED",
  "RUN_STARTED",
  "AGENT_ACTIVITY",
  "RUN_FINISHED",
  "TASK_REVIEW",
  "REVIEW_RESULT",
  "TASK_DONE",
  "TASK_FAILED",
  "TASK_RETRY",
  "TASK_REASSIGNED",
  "TASK_INTERRUPTED",
  "GOAL_CHECK_STARTED",
  "GOAL_CHECK_RESULT",
  "TASK_WAITING_USER",
  "PROJECT_WAITING",
  "DECISION_RECEIVED",
  "RESULT_FILE",
]);

/** The types of the journal that give no row: spend, chat, memory and the service events. */
export const DROPPED_TYPES = Object.freeze([
  "BUDGET_SPENT",
  "BUDGET_SET",
  "RUN_REFUSED",
  "CHAT",
  "MEMORY_ADDED",
  "TASK_CREATED",
  "PROJECT_CREATED",
  "PROJECT_RECOVERED",
  "PLAN_REJECTED",
  "PLAN_RETRY",
  "LOCK_STALE_REMOVED",
  "JOURNAL_RECOVERED",
]);

/** The largest count or ordinal of a row; a larger one is null, never cut down to a number that is not true. */
const MAX_COUNT = 99;
const MANAGER = "project_manager";

/**
 * @param {readonly string[]} list
 * @param {unknown} value
 * @returns {string | null} the value when it is a member of the list
 */
const oneOf = (list, value) =>
  typeof value === "string" && list.includes(value) ? value : null;

/** @param {number} n */
const count = (n) => (n <= MAX_COUNT ? n : null);

/** @param {unknown} value */
const bool = (value) => (typeof value === "boolean" ? value : null);

/**
 * The milliseconds since 1970 of a `ts` of the journal (`YYYY-MM-DDTHH:MM:SS.mmmZ`), by the arithmetic of the
 * civil calendar on its digits. The year is counted from March, so the leap day is the last day of a year.
 * @param {string} ts
 * @returns {number}
 */
function msOf(ts) {
  const digits = (/** @type {number} */ from, /** @type {number} */ to) =>
    Number(ts.slice(from, to));
  const month = digits(5, 7);
  const year = digits(0, 4) - (month <= 2 ? 1 : 0);
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const dayOfYear =
    Math.floor((153 * ((month + 9) % 12) + 2) / 5) + digits(8, 10) - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  // 719468 days lie between the first of March of the year 0 and the first of January 1970.
  const days = era * 146097 + dayOfEra - 719468;
  const minutes = (days * 24 + digits(11, 13)) * 60 + digits(14, 16);
  return (minutes * 60 + digits(17, 19)) * 1000 + digits(20, 23);
}

/**
 * A row with all its keys, in their order; `fields` replaces some of them.
 * @param {string} kind
 * @param {number} seq
 * @param {string} ts
 * @param {Partial<Row>} [fields]
 * @returns {Row}
 */
const rowOf = (kind, seq, ts, fields = {}) => ({
  kind,
  src: "engine",
  src_seq: seq,
  ts,
  role: null,
  category: null,
  task_no: null,
  progress_done: null,
  progress_total: null,
  passed: null,
  activity: null,
  ...fields,
});

/**
 * One projector for one journal, fed its events in order. `push` gives the rows of an event (none or one);
 * `checksRow` gives the row of the checks the worker ran over the result.
 */
export function createProjector() {
  /** @type {Map<string | null, { no: number, role: string | null }>} the tasks of the plan, by id */
  const tasks = new Map();
  /** @type {Set<string | null>} the tasks of the plan that are done */
  const done = new Set();
  /** @type {Map<string, string | null>} the role of each run */
  const runs = new Map();
  /** @type {Map<string | null, string>} the kind of the last row of each task */
  const lastKind = new Map();
  /** @type {Map<string | null, number>} the time of the last activity row of each role */
  const lastActivity = new Map();
  let files = 0;

  /**
   * @param {JournalEvent} event
   * @param {string} kind
   * @param {Partial<Row>} [fields]
   */
  const row = (event, kind, fields) => [
    rowOf(kind, event.seq, event.ts, fields),
  ];

  /**
   * A row of the task of the event: it carries the ordinal of the task and becomes its last row.
   * @param {JournalEvent} event
   * @param {string} kind
   * @param {Partial<Row>} [fields]
   */
  const taskRow = (event, kind, fields) => {
    lastKind.set(event.task, kind);
    const task = tasks.get(event.task);
    return row(event, kind, {
      task_no: task ? count(task.no) : null,
      ...fields,
    });
  };

  /**
   * The start of the work or of the review of a task. The engine writes it twice (the task and its run), so a
   * second one right after the first gives no row.
   * @param {JournalEvent} event
   * @param {string} kind
   * @param {string | null} role
   */
  const startRow = (event, kind, role) =>
    lastKind.get(event.task) === kind ? [] : taskRow(event, kind, { role });

  /** @param {string} category */
  const projectRow = (/** @type {JournalEvent} */ event, category) =>
    row(event, "project", { category });

  return {
    /**
     * @param {JournalEvent} event
     * @returns {Row[]}
     */
    push(event) {
      const data = event.data;
      switch (event.type) {
        case "PROJECT_STARTED":
          return projectRow(event, "started");
        case "PROJECT_PAUSED":
          return projectRow(event, "paused");
        case "PROJECT_RESUMED":
          return projectRow(event, "resumed");
        case "PROJECT_DONE":
          return projectRow(event, "done");
        case "PROJECT_STOPPED":
        case "PROJECT_FAILED":
          return projectRow(event, "failed");
        case "PLANNING_STARTED":
          return row(event, "planning", { role: MANAGER });
        case "PLAN_RECEIVED":
          // A later plan adds its new tasks only, so a known task keeps its ordinal.
          for (const task of data.tasks)
            if (!tasks.has(task.id))
              tasks.set(task.id, {
                no: tasks.size + 1,
                role: oneOf(ROLE_CODES, task.role),
              });
          return row(event, "plan", {
            role: MANAGER,
            progress_total: count(tasks.size),
          });
        case "TASK_STARTED":
          return taskRow(event, "work_started", {
            role: tasks.get(event.task)?.role ?? null,
          });
        case "RUN_STARTED": {
          const role = oneOf(ROLE_CODES, data.role);
          runs.set(data.run_id, role);
          if (data.purpose === "work")
            return startRow(event, "work_started", role);
          if (data.purpose === "review")
            return startRow(event, "review_started", role);
          return [];
        }
        case "AGENT_ACTIVITY": {
          const role = runs.get(data.run_id) ?? null;
          const at = msOf(event.ts);
          const last = lastActivity.get(role);
          if (last !== undefined && at - last < LIMITS.activityGapMs) return [];
          lastActivity.set(role, at);
          return row(event, "activity", {
            role,
            activity: oneOf(ACTIVITIES, data.activity),
          });
        }
        case "RUN_FINISHED":
          return row(event, "run_finished", {
            role: runs.get(data.run_id) ?? null,
            category: oneOf(ROW_CATEGORIES, data.outcome),
          });
        case "TASK_REVIEW":
          return startRow(event, "review_started", "reviewer");
        case "REVIEW_RESULT":
          return taskRow(event, "review", {
            role: runs.get(data.run_id) ?? null,
            passed: bool(data.passed),
          });
        case "TASK_DONE":
          if (tasks.has(event.task)) done.add(event.task);
          return taskRow(event, "task_done", {
            progress_done: count(done.size),
            progress_total: count(tasks.size),
          });
        case "TASK_FAILED":
          return taskRow(event, "task_failed", {
            category: oneOf(ROW_CATEGORIES, data.reason),
          });
        case "TASK_RETRY":
          return taskRow(event, "retry");
        case "TASK_REASSIGNED":
          return taskRow(event, "reassigned", {
            role: oneOf(ROLE_CODES, data.to_role),
          });
        case "TASK_INTERRUPTED":
          return taskRow(event, "interrupted");
        case "GOAL_CHECK_STARTED":
          return row(event, "goal_check", { role: MANAGER });
        case "GOAL_CHECK_RESULT":
          return row(event, "goal_result", {
            role: MANAGER,
            passed: bool(data.passed),
          });
        case "TASK_WAITING_USER":
          return taskRow(event, "waiting", {
            category: oneOf(ROW_CATEGORIES, data.reason),
          });
        case "PROJECT_WAITING":
          // The ceiling of the spend is a wait for the owner's decision.
          return row(event, "waiting", {
            category:
              data.reason === "budget"
                ? "owner_decision"
                : oneOf(ROW_CATEGORIES, data.reason),
          });
        case "DECISION_RECEIVED":
          return taskRow(event, "waiting_cleared");
        case "RESULT_FILE":
          files += 1;
          return row(event, "result", { progress_done: count(files) });
        default:
          // The dropped types, and a type this list does not know: no row, never a guess.
          return [];
      }
    },

    /**
     * The row of the checks: its source is the worker, `srcSeq` the seq of the last event of the journal.
     * @param {{ passed: number, total: number, srcSeq: number, ts: string }} checks
     * @returns {Row}
     */
    checksRow({ passed, total, srcSeq, ts }) {
      return rowOf("checks", srcSeq, ts, {
        src: "worker",
        progress_total: count(total),
        passed: passed === total,
      });
    },
  };
}
