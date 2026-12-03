// The interface of an executor of Sai Team (design REQ-010, section 3): the schema
// of the answer and its check, the text of a task, the tools of a role, the
// ceiling of one run and the choice of the executor.
//
//   run(request, io) -> Promise<RunResult>   one attempt, one process, no retries
//
// Everything here is pure except getExecutor, which imports the two executors.
// No executor writes the journal: only the caller does (runner.js, the engine of
// REQ-013), through the writer of the core.
import { has, isPlainObject } from "./common.js";
import { RUN_CAP_SHARE } from "./config.js";
import { TeamError, executorError } from "./errors.js";
import { SOFTWARE_ROLE_INTERNAL, SPEC_DATA_RULE } from "./role-internal.js";
import * as claudeCli from "./executors/claude-cli.js";
import * as scripted from "./executors/scripted.js";

export const ACTIVITY_MAX = 300;

// RunResult.outcome: RUN_FINISHED.outcome of the core without "interrupted".
export const OUTCOMES = Object.freeze([
  "ok",
  "failed",
  "timeout",
  "cancelled",
  "invalid_output",
  "not_found",
  "network",
]);

const PROMPT_MAX = 200_000;
const CUT_MARK = "[обрезано]";
const MONEY_EPSILON = 1e-6;

function deepFreeze(value) {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

// The answer of a work task (section 3.3); also passed to --json-schema.
export const WORK_ANSWER_SCHEMA = deepFreeze({
  type: "object",
  properties: {
    summary: { type: "string", minLength: 1, maxLength: 2000 },
    files: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        properties: {
          path: { type: "string", minLength: 1, maxLength: 255 },
          kind: { type: "string", enum: ["result", "draft"] },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
    memory: {
      type: "array",
      maxItems: 10,
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["fact", "decision", "note"] },
          text: { type: "string", minLength: 1, maxLength: 4000 },
        },
        required: ["kind", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "files"],
  additionalProperties: false,
});

// ---- money (six digits after the point) -------------------------------------------

// The tolerance of toFixed(3) removes the error of x * 1e6 (0.7 * 1e6 is not exact).
function micro(x) {
  return Number((x * 1e6).toFixed(3));
}

export function floor6(x) {
  return Math.floor(micro(x)) / 1e6;
}

export function ceil6(x) {
  return Math.ceil(micro(x)) / 1e6;
}

export function round6(x) {
  return Math.round(micro(x)) / 1e6;
}

// ---- the check of an answer (a subset of JSON Schema) -------------------------------

const KEYWORDS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "enum",
  "minimum",
  "maximum",
]);

function schemaError(keyword) {
  return new TeamError(
    "E_INTERNAL",
    `Внутренняя ошибка ядра Sai Team (schema: ${keyword})`,
  );
}

function typeFits(type, value) {
  switch (type) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "integer":
      return Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    default:
      throw schemaError(`type ${String(type)}`);
  }
}

function codePoints(s) {
  return [...s].length;
}

// Returns the path of the first mismatch, or null.
function mismatch(schema, value, at) {
  if (!isPlainObject(schema)) throw schemaError("schema");
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key)) throw schemaError(key);
  }
  if (
    has(schema, "additionalProperties") &&
    schema.additionalProperties !== false
  ) {
    throw schemaError("additionalProperties");
  }
  if (has(schema, "type") && !typeFits(schema.type, value)) return at;
  if (has(schema, "enum")) {
    if (!Array.isArray(schema.enum)) throw schemaError("enum");
    if (!schema.enum.includes(value)) return at;
  }
  if (typeof value === "string") {
    const n = codePoints(value);
    if (has(schema, "minLength") && n < schema.minLength) return at;
    if (has(schema, "maxLength") && n > schema.maxLength) return at;
  }
  if (typeof value === "number") {
    if (has(schema, "minimum") && value < schema.minimum) return at;
    if (has(schema, "maximum") && value > schema.maximum) return at;
  }
  if (Array.isArray(value)) {
    if (has(schema, "minItems") && value.length < schema.minItems) return at;
    if (has(schema, "maxItems") && value.length > schema.maxItems) return at;
    if (has(schema, "items")) {
      for (let i = 0; i < value.length; i += 1) {
        const bad = mismatch(schema.items, value[i], `${at}[${i}]`);
        if (bad !== null) return bad;
      }
    }
  }
  if (isPlainObject(value)) {
    const props = has(schema, "properties") ? schema.properties : {};
    if (!isPlainObject(props)) throw schemaError("properties");
    const required = has(schema, "required") ? schema.required : [];
    if (!Array.isArray(required)) throw schemaError("required");
    for (const key of required) {
      if (!has(value, key)) return `${at}.${key}`;
    }
    for (const key of Object.keys(value)) {
      if (has(props, key)) {
        const bad = mismatch(props[key], value[key], `${at}.${key}`);
        if (bad !== null) return bad;
      } else if (schema.additionalProperties === false) {
        return `${at}.${key}`;
      }
    }
  }
  return null;
}

export function checkAnswer(schema, value) {
  const bad = mismatch(schema, value, "$");
  return bad === null ? { ok: true } : { ok: false, path: bad };
}

// ---- the text of a task (stdin of the process) -------------------------------------

const HEADERS = Object.freeze({
  role: "## Роль",
  goal: "## Цель проекта",
  task: "## Задача",
  doneWhen: "## Критерий готовности",
  memory: "## Память проекта",
  deps: "## Результаты задач, от которых зависит эта",
  note: "## Замечания",
  rules: "## Правила",
});

const RULES = [
  "- Работай только с файлами текущей папки.",
  "- Результат — файлы в текущей папке.",
  "- Ничего не отправляй и не публикуй вовне.",
  "- Ответ — по заданной схеме: summary (краткий итог), files (пути файлов результата относительно текущей папки), memory (что стоит запомнить проекту).",
].join("\n");

// REQ-125 CORE-4 (design M3CORE, section 4.4.3): the rules of a task text under
// SAI_TEAM_ROLE_PROFILE=software. The line of the report only for the work on a
// task (purpose "work"; its id is a pattern-checked id of the core), never for a
// review or a reassignment (decisions/0144 Addition 5, finding 2).
function softwareRules(purpose, task) {
  const lines = [
    "- Работай только с файлами текущей папки.",
    "- Файлы сайта пиши только в папку site/ текущей папки; ничего не запускай.",
  ];
  if (purpose === "work" && task !== null && task !== undefined) {
    lines.push(
      `- Результат задачи — отчёт REPORT-${task.id}.md в текущей папке; в ответе files называй только его.`,
    );
  }
  lines.push(
    `- ${SPEC_DATA_RULE}`,
    "- Ничего не отправляй и не публикуй вовне.",
    "- Ответ — по заданной схеме.",
  );
  return lines.join("\n");
}

// The one test of the role profile (REQ-125 CORE-4): profile is the value of
// config.roleProfile ("business" or "software"; absent means "business").
export function isSoftware(profile) {
  return profile === "software";
}

// The first `max` UTF-16 units of s without splitting a surrogate pair.
function cut(s, max) {
  if (s.length <= max) return s;
  let end = Math.max(0, max);
  const last = s.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return s.slice(0, end);
}

export const ACCEPTED_LINES_MAX = 50;

export const ACCEPTED_FILES_INTRO =
  "Ниже — файлы, которые ядро уже приняло. Принятый файл хранится под именем t-NNNN-N-<имя>: t-NNNN — задача, N — номер попытки, <имя> — имя, под которым исполнитель сохранил файл (без папок). Исходный файл после приёма удалён, поэтому в текущей папке этих файлов нет, и это не недостаток.";

// "t-0001-1-memo.md" of task "t-0001" -> { original: "memo.md", attempt: "1" };
// null when the name does not follow the pattern of the core.
export function parseAccepted(dep) {
  if (dep === null || typeof dep !== "object") return null;
  const { task, name } = dep;
  if (typeof task !== "string" || typeof name !== "string") return null;
  const prefix = `${task}-`;
  if (!name.startsWith(prefix)) return null;
  const m = /^([0-9]+)-(.+)$/.exec(name.slice(prefix.length));
  return m === null ? null : { original: m[2], attempt: m[1] };
}

// The explanation and the line-by-line map "original name -> accepted name" put
// before the accepted files in the task text. Pure, never throws; the names are
// made by the core (PATTERNS.name), so no text of a user gets into the lines.
export function acceptedFilesText(deps) {
  if (!Array.isArray(deps) || deps.length === 0) return "";
  const lines = [];
  for (const dep of deps) {
    const parsed = parseAccepted(dep);
    if (parsed === null) continue;
    lines.push(
      `— ${parsed.original} → ${dep.name} (задача ${dep.task}, попытка ${parsed.attempt})`,
    );
  }
  if (lines.length === 0) return ACCEPTED_FILES_INTRO;
  const shown = lines.slice(0, ACCEPTED_LINES_MAX);
  if (lines.length > ACCEPTED_LINES_MAX) {
    shown.push(
      `— и ещё ${lines.length - ACCEPTED_LINES_MAX} файлов (их имена — в заголовках ниже)`,
    );
  }
  return `${ACCEPTED_FILES_INTRO}\n\nСоответствие имён:\n${shown.join("\n")}`;
}

// config: the profile of the run (REQ-125); without it, or under "business",
// the text is today's byte for byte.
export function buildPrompt(request, config = null) {
  const { role, task, context, purpose } = request;
  const head = [];
  head.push(`${HEADERS.role}\n${role.name}\n${role.description}`);
  head.push(`${HEADERS.goal}\n${context.goal}`);
  if (task !== null && task !== undefined) {
    head.push(`${HEADERS.task}\n${task.text}`);
    head.push(`${HEADERS.doneWhen}\n${task.done_when}`);
  }
  const memory = Array.isArray(context.memory) ? context.memory : [];
  head.push(
    `${HEADERS.memory}\n${
      memory.length === 0
        ? "нет"
        : memory.map((m) => `— ${m.kind}: ${m.text}`).join("\n")
    }`,
  );
  const tail = [];
  if (context.note !== null && context.note !== undefined) {
    tail.push(`${HEADERS.note}\n${context.note}`);
  }
  const rules = isSoftware(config?.roleProfile)
    ? softwareRules(purpose, task)
    : RULES;
  tail.push(`${HEADERS.rules}\n${rules}`);

  const deps = Array.isArray(context.deps) ? context.deps : [];
  const fixed = [...head, ...tail].join("\n\n").length;
  let room = PROMPT_MAX - fixed - HEADERS.deps.length - 4;
  let depsText = null;
  if (deps.length > 0) {
    const accepted = acceptedFilesText(deps);
    room -= accepted.length + 2;
    const parts = [];
    for (const dep of deps) {
      const title = `### ${dep.name}\n`;
      room -= title.length + 2;
      const content = String(dep.content);
      if (content.length <= room) {
        parts.push(`${title}${content}`);
        room -= content.length;
      } else {
        const kept = cut(content, room - CUT_MARK.length - 1);
        parts.push(`${title}${kept}\n${CUT_MARK}`);
        room = Math.max(0, room - kept.length - CUT_MARK.length - 1);
      }
    }
    depsText = `${HEADERS.deps}\n${accepted}\n\n${parts.join("\n\n")}`;
  }
  const sections = [...head];
  if (depsText !== null) sections.push(depsText);
  sections.push(...tail);
  return sections.join("\n\n");
}

// ---- tools, ceiling, budget --------------------------------------------------------

const WEB_TOOLS = Object.freeze(["WebSearch", "WebFetch"]);

// The internal entry { prompt, tools } of a role for the profile of the run
// (REQ-125 CORE-4): under "software" the entry of the four roles of the profile
// (null for the six others, a refusal of claude-cli); otherwise role.internal.
export function internalFor(role, config) {
  if (isSoftware(config?.roleProfile)) {
    const code = role?.code;
    return typeof code === "string" &&
      Object.hasOwn(SOFTWARE_ROLE_INTERNAL, code)
      ? SOFTWARE_ROLE_INTERNAL[code]
      : null;
  }
  return role?.internal ?? null;
}

// ISS-0119: a role that reads text from the web must not be able to send data
// out in the address of a request. WebSearch only asks the search service;
// WebFetch opens any address the model writes, so it is given only together
// with an allow list of sites (config.webDomains) and is absent without one.
export function toolsForRole(role, config) {
  const internal = internalFor(role, config);
  const tools = Array.isArray(internal?.tools) ? internal.tools : [];
  if (config.web === false) return tools.filter((t) => !WEB_TOOLS.includes(t));
  if (webDomainsOf(config).length === 0) {
    return tools.filter((t) => t !== "WebFetch");
  }
  return [...tools];
}

export function webDomainsOf(config) {
  return Array.isArray(config?.webDomains) ? config.webDomains : [];
}

// The value of --allowedTools: WebFetch is allowed only for the sites of the
// allow list, one rule per site; a bare WebFetch is never allowed.
export function allowedToolsForRole(role, config) {
  return toolsForRole(role, config).flatMap((t) =>
    t === "WebFetch"
      ? webDomainsOf(config).map((d) => `WebFetch(domain:${d})`)
      : [t],
  );
}

// The ceiling of one run (section 8.4); null when the project has no ceiling.
export function runCapFor(project, config) {
  if (!(project.budget_usd > 0)) return null;
  if (config.runCapUsd !== null && config.runCapUsd !== undefined) {
    return config.runCapUsd;
  }
  return floor6(project.budget_usd * RUN_CAP_SHARE);
}

function isMoney(x) {
  return typeof x === "number" && Number.isFinite(x);
}

// The condition of the rest (section 3.2): throws E_BUDGET_EXHAUSTED. The ceiling
// and the spent sum must be finite numbers: NaN or a string would make every
// comparison false and let the run through.
export function checkBudget(request) {
  const { budget_usd: budget, spent_usd: spent } = request.project;
  const max = request.limits.max_budget_usd;
  if (!isMoney(budget) || !isMoney(spent)) {
    throw executorError("E_BUDGET_EXHAUSTED");
  }
  if (budget > 0) {
    if (
      typeof max !== "number" ||
      !Number.isFinite(max) ||
      !(max > MONEY_EPSILON) ||
      max > budget - spent + MONEY_EPSILON
    ) {
      throw executorError("E_BUDGET_EXHAUSTED");
    }
    return;
  }
  if (max !== null) throw executorError("E_BUDGET_EXHAUSTED");
}

// ---- the choice of the executor ----------------------------------------------------

// Only the two codes; there is no default and no fallback (section 3.5).
export function getExecutor(code) {
  if (code === claudeCli.code) return claudeCli;
  if (code === scripted.code) return scripted;
  throw executorError("E_EXECUTOR");
}
