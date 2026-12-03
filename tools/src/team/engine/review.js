// The check of a result, the check of the goal and the choice of another role in
// the engine of Sai Team (design REQ-013, sections 7.2 and 8; criteria 5 and 8):
// the schemas of the answers and the inputs of these runs.
import { depsOf, defaultContext } from "../runner.js";
import { SOFTWARE_ROLE_CODES } from "../role-internal.js";
import { ROLE_CODES, roleByCode, publicRole } from "../roles.js";
import { TASK_STATUS_TEXT } from "../schema.js";
import { catalogText } from "./plan.js";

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
  return profile === "software" ? SITE_RULE : SAVED_AS_RULE;
}

// The roles a task may be given under the profile (the plan and a reassignment).
export function profileRoles(profile) {
  return profile === "software" ? SOFTWARE_ROLE_CODES : ROLE_CODES;
}

// The run of the reviewer for one task: the files of this task as `deps`, the
// text and the criterion of the task in its section "Задача" (buildPrompt).
export function reviewContext(writer, task, profile = "business") {
  return {
    ...defaultContext(writer, task),
    deps: depsOf(writer, { depends_on: [task.id] }),
    note: `Проверь результат задачи строго по критерию готовности. Ответ: passed — true, если критерий выполнен полностью; notes — замечания по пунктам. ${judgeRule(profile)}`,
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
