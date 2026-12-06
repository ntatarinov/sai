// The check of a result, the check of the goal and the choice of another role in
// the engine of Sai Team (design REQ-013, sections 7.2 and 8; criteria 5 and 8):
// the schemas of the answers and the inputs of these runs.
import { isSoftware } from "../executor.js";
import { depsOf, defaultContext } from "../runner.js";
import { roleByCode, publicRole } from "../roles.js";
import { TASK_STATUS_TEXT } from "../schema.js";
import { catalogText, profileRoles } from "./plan.js";

function deepFreeze(value) {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    passed: { type: "boolean" },
    notes: { type: "string", minLength: 1, maxLength: 4000 },
  },
  required: ["passed", "notes"],
  additionalProperties: false,
};

export const REVIEW_ANSWER_SCHEMA = deepFreeze(structuredClone(VERDICT_SCHEMA));
export const GOAL_ANSWER_SCHEMA = deepFreeze(structuredClone(VERDICT_SCHEMA));
export const REASSIGN_ANSWER_SCHEMA = deepFreeze({
  type: "object",
  properties: {
    role: { type: "string", minLength: 1, maxLength: 40 },
    reason: { type: "string", minLength: 1, maxLength: 500 },
  },
  required: ["role", "reason"],
  additionalProperties: false,
});

function title(code) {
  const role = roleByCode(code);
  return role === null ? "" : publicRole(role).title;
}

// The rule of judging a criterion that names a file ("saved in X"): the core
// removes the source after the accept, so the accepted files of the task text
// are the place to look (ISS-0023, decisions/0035).
export const SAVED_AS_RULE =
  "Если критерий требует файл с некоторым именем («сохранён в X»), он выполнен, когда файл с исходным именем X назван среди принятых файлов раздела «Результаты задач, от которых зависит эта» — в списке соответствия имён или в заголовке «### t-NNNN-N-X» — и его содержимое подходит. То, что в текущей папке такого файла нет, критерием не является. Если среди принятых файлов такого имени нет (или раздела нет совсем — принятых файлов нет), критерий не выполнен: скажи об этом в notes.";

// REQ-125 CORE-4 (design M3CORE, section 4.4.6): under the software profile the
// product is the files of site/, which the reviewer reads itself.
export const SITE_RULE =
  "Файлы сайта лежат в папке site/ текущей папки — открой и проверь их сам; отчёт исполнителя — среди принятых файлов ниже. Критерий выполнен, только если сами файлы в site/ ему отвечают.";

function judgeRule(profile) {
  return isSoftware(profile) ? SITE_RULE : SAVED_AS_RULE;
}

// ISS-0040: the files of the dependencies are the sources of the task under
// review, for reading only; the note names their tasks and says that only the own
// files of the task meet its criterion. Empty when no dependency has a file.
function sourcesRule(task, sources) {
  if (sources.length === 0) return "";
  const ids = [...new Set(sources.map((d) => d.task))].join(", ");
  return ` Файлы задач ${ids} — исходные данные, от которых зависит задача ${task.id}: они даны только для чтения, чтобы было видно, что изменено. Критерий задачи ${task.id} выполняют только её собственные принятые файлы (${task.id}-N-<имя>).`;
}

// The run of the reviewer for one task: the accepted files of this task as
// `deps`, then the accepted files of the tasks it depends on (ISS-0040, design
// REQ-013, section 7.2); the text and the criterion of the task in its section
// "Задача" (buildPrompt). The own files come first, so the limit of the task
// text (PROMPT_MAX of buildPrompt) cuts a source before an own file.
export function reviewContext(writer, task, profile = "business") {
  const context = defaultContext(writer, task);
  return {
    ...context,
    deps: [...depsOf(writer, { depends_on: [task.id] }), ...context.deps],
    note: `Проверь результат задачи строго по критерию готовности. Ответ: passed — true, если критерий выполнен полностью; notes — замечания по пунктам. ${judgeRule(profile)}${sourcesRule(task, context.deps)}`,
  };
}

// The check of the goal: the files of every done task and the list of the tasks
// with their results.
export function goalContext(writer, profile = "business") {
  const state = writer.state;
  const done = state.tasks.filter((t) => t.status === "done");
  const lines = state.tasks.map(
    (t) =>
      `— ${t.id}, ${title(t.role)}: ${t.text} — ${TASK_STATUS_TEXT[t.status]}`,
  );
  return {
    goal: state.goal,
    memory: defaultContext(writer, { depends_on: [] }).memory,
    deps: depsOf(writer, { depends_on: done.map((t) => t.id) }),
    note: [
      `Сверь результаты задач с целью проекта. Ответ: passed — true, если цель достигнута; notes — что не хватает или почему цель достигнута. ${judgeRule(profile)}`,
      `Задачи проекта:\n${lines.join("\n")}`,
    ].join("\n\n"),
  };
}

// The choice of another role: the task, its role, every note of the reviewer in
// this cycle and the catalog of roles.
export function reassignNote(state, task, facts, profile = "business") {
  const notes = facts.reviewNotes[task.id] ?? [];
  return [
    "Результат задачи несколько раз не прошёл проверку. Выбери другую роль из каталога, которая лучше справится. Ответ: role — код роли (не текущая), reason — почему.",
    `Задача ${task.id}: ${task.text}\nКритерий готовности: ${task.done_when}\nТекущая роль: ${title(task.role)} (${task.role})`,
    `Замечания проверяющего:\n${notes.map((n) => `— ${n}`).join("\n") || "нет"}`,
    `Роли каталога:\n${catalogText(profileRoles(profile))}`,
  ].join("\n\n");
}
