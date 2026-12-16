// The closed lists and limits of the build job (the code design M3BUILD, 4.4): the outcomes and reason codes of a
// build, the checks of its result, the values an office row may carry, and the limits of the scan, the upload and
// the pump. Plain frozen data, safe in a browser: the server and the worker read this one copy. No free text stands
// in any list: the plain sentence a person reads for a code belongs to the page that shows it.

/** The outcomes of a build result. */
export const OUTCOMES = Object.freeze(["built", "paused", "budget", "failed"]);

/** The refusals of the scan of the result tree (the code design M3BUILD, 4.10). */
export const SCAN_REASONS = Object.freeze([
  "symlink",
  "hardlink",
  "special_file",
  "too_deep",
  "bad_segment",
  "too_many_files",
  "file_too_big",
  "tree_too_big",
  "bad_extension",
  "bad_utf8",
  "nul_byte",
  "html_bom",
  "secret",
  "home_path",
  "no_site",
  "empty_tree",
]);

/** The waits of the engine that end a build as failed (a wait for money is the outcome budget). */
export const WAIT_REASONS = Object.freeze([
  "plan_failed",
  "task_failed",
  "review_failed",
  "approval",
  "goal_check_failed",
]);

/** The reason codes of a failed build: the refusals of the scan, the waits and the failures of the handler. */
export const BUILD_REASONS = Object.freeze([
  ...SCAN_REASONS,
  ...WAIT_REASONS,
  "payload",
  "sha_mismatch",
  "org_id",
  "spec_changed",
  "core_unavailable",
  "cli_version",
  "cli_refused",
  "workspace_write",
  "engine_failed",
  "engine_ended",
  "internal",
  "upload_failed",
  "upload_refused",
]);

/** The checks of a built tree, in their order (the code design M3BUILD, 4.11). */
export const CHECK_IDS = Object.freeze([
  "C1",
  "C2",
  "C3",
  "C4",
  "C5",
  "C6",
  "C7",
  "C8",
]);

/** The codes of a check: `ok` for a passed one, else why it did not pass. */
export const CHECK_CODES = Object.freeze([
  "ok",
  "limits",
  "path_rule",
  "secret",
  "no_index",
  "no_charset",
  "no_viewport",
  "broken_ref",
  "external_url",
  "syntax_error",
  "bad_json",
  "timed_out",
  "not_run",
  "no_html_tags",
]);

/** The kinds of an office row (the code design M3BUILD, 4.7). */
export const ROW_KINDS = Object.freeze([
  "project",
  "planning",
  "plan",
  "work_started",
  "activity",
  "run_finished",
  "review_started",
  "review",
  "task_done",
  "task_failed",
  "retry",
  "reassigned",
  "interrupted",
  "goal_check",
  "goal_result",
  "waiting",
  "waiting_cleared",
  "result",
  "checks",
]);

/**
 * The categories of an office row, each once: of a project, of a run's outcome, of a task's failure and of a wait
 * (`failed` and `invalid_output` serve two of these).
 */
export const ROW_CATEGORIES = Object.freeze([
  // project
  "started",
  "paused",
  "resumed",
  "done",
  "failed",
  // the outcome of a run
  "ok",
  "timeout",
  "cancelled",
  "interrupted",
  "invalid_output",
  "not_found",
  "network",
  // the failure of a task
  "retries_exhausted",
  "rejected_by_user",
  "executor_not_found",
  "result_file",
  "dependency_closed",
  // a wait
  "plan_failed",
  "task_failed",
  "review_failed",
  "approval",
  "goal_check_failed",
  "owner_decision",
]);

/** What an agent is doing, without any text of it. */
export const ACTIVITIES = Object.freeze([
  "reading",
  "searching",
  "writing",
  "thinking",
  "other",
]);

/** The public codes of the roles of the team (the same ten as the core's). */
export const ROLE_CODES = Object.freeze([
  "project_manager",
  "business_analyst",
  "researcher",
  "financial_analyst",
  "lawyer",
  "marketer",
  "designer",
  "developer",
  "reviewer",
  "support",
]);

/**
 * The limits of the scan of a result tree (the code design M3BUILD, 4.10): the depth in segments, the count of
 * files, the bytes of one file and of all of them, the form of every segment of a path, and the extensions a file
 * may have (compared in lower case).
 */
export const SCAN = Object.freeze({
  maxDepth: 8,
  maxFiles: 300,
  maxFileBytes: 2097152,
  maxTotalBytes: 8388608,
  segment: new RegExp("^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$"),
  extensions: Object.freeze([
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
  ]),
});

/**
 * The patterns of a home-folder path in a text, H1 to H4 in their order (the code design M3BUILD, 4.10): a POSIX
 * home, the home of root, a Windows profile in any letter case, and a POSIX home written as a file URL. The source
 * of each is a string that the scan compiles with its flags.
 */
export const HOME_PATTERNS = Object.freeze([
  Object.freeze({
    source: String.raw`(?<![A-Za-z0-9._~%:/-])\/(?:home|Users)\/[A-Za-z0-9._-]{1,32}(?![A-Za-z0-9._-])`,
    flags: "",
  }),
  Object.freeze({
    source: String.raw`(?<![A-Za-z0-9._~%:/-])\/root\/`,
    flags: "",
  }),
  Object.freeze({
    source: String.raw`(?<![A-Za-z0-9])[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}[A-Za-z0-9._-]{1,32}`,
    flags: "i",
  }),
  Object.freeze({
    source: String.raw`(?<![A-Za-z0-9])file:\/{2,3}(?:(?:home|Users)\/[A-Za-z0-9._-]{1,32}(?![A-Za-z0-9._-])|root\/)`,
    flags: "",
  }),
]);

/** The batches, waits and bounds of a running build (the code design M3BUILD, 4.4). */
export const LIMITS = Object.freeze({
  eventsBatch: 200,
  spendBatch: 20,
  eventsFlushMs: 2000,
  eventsBufferMax: 2000,
  activityGapMs: 5000,
  fileRawMax: 3145728,
  syntaxTimeoutMs: 10000,
  syntaxTotalMs: 90000,
  uploadAttempts: 3,
  pumpMs: 1000,
  afterAbortWaitMs: 2000,
});
