/**
 * «Первый верстак» (core-v1, шаг 1). Pure rules. XP is not decided here:
 * a step is an ordinary own mission, and these functions never touch it.
 */
import { playerDayOf, playerDdMm } from "./daily.js";
import type { LifeSphereId } from "./index.js";

export const PROJECT_TITLE_MAX = 60;
export const PROJECT_IDEA_MAX = 200;
export const PROJECT_RESULT_MAX = 140;
export const PROJECT_STEP_TITLE_MAX = 80;
export const PROJECT_STEPS_MAX = 12;
/** Route ids. Shared by the schema and the error mapper. */
export const PROJECT_ID_MAX = 80;
export const PROJECTS_MAX = 100;
export const READY_WHEN_MAX = 3;
/** Places on the first shelf board. A 7th thing opens another board. */
export const SHELF_SLOTS = 6;

export type ProjectStatus = "active" | "parked" | "done";
export type StepStatus = "todo" | "doing" | "done" | "skipped";
export type ProjectStage = 0 | 1 | 2 | 3 | 4;

export interface ProjectStep {
  id: string;
  title: string;
  status: StepStatus;
  goalId?: string;
  doneAt?: string;
}

export interface Project {
  id: string;
  title: string;
  idea?: string;
  sphere: LifeSphereId;
  status: ProjectStatus;
  steps: ProjectStep[];
  /** Watermark. Never decreases (R5). */
  stage: ProjectStage;
  createdAt: string;
  parkedAt?: string;
  finishedAt?: string;
  resultNote?: string;
  frameId?: string;
  readyWhen?: string[];
  /** The player's own check. Stored. Changes nothing else. */
  criteriaMet?: boolean[];
}

/** Calm Russian errors. No blame, no "ты не", no "давно". */
export const PROJECT_ERRORS = {
  title: "Название: от 1 до 60 знаков",
  idea: "Поле «что хочу получить»: не больше 200 знаков",
  result: "Чтобы положить на полку, нужна запись о том, что получилось (от 1 до 140 знаков)",
  resultLong: "Текст результата: не больше 140 знаков",
  steps: "Нужно от 1 до 12 шагов",
  stepTitle: "Название шага: от 1 до 80 знаков",
  noSlot: "Сейчас на верстаке нет свободного места.",
  alreadyDoing: "На столе уже лежит один шаг этого проекта.",
  stepNotTodo: "Изменить можно только шаг, который ещё не начат",
  lastStep: "В проекте остаётся хотя бы один шаг",
  doneFrozen: "У готовой вещи шаги уже не меняются",
  noDoneStep: "Чтобы закончить, нужен хотя бы один отмеченный шаг",
  notFound: "Проект не найден",
  stepNotFound: "Шаг не найден",
  tooMany: "В файле уже 100 вещей — это предел",
  sphere: "Такой сферы нет",
  frame: "Такой рамки нет",
  readyWhen: "Признаков «готово» может быть не больше 3",
} as const;

export const WORK_TEXT = {
  steps_left: "Сначала можно закончить или убрать шаги, которые ещё в плане.",
  need_two_steps: "На полку можно положить вещь, в которой сделаны хотя бы два шага.",
  project_parked: "Вещь отложена. Её можно вернуть на верстак, чтобы продолжить.",
  undo_not_last: "Отменить можно последний сделанный шаг.",
  undo_next_started: "Следующий шаг уже начат. Этот шаг можно отменить, когда на столе снова один шаг.",
  undo_project_done: "Вещь уже на полке. Этот шаг остаётся сделанным.",
  projects_unreadable: "Верстак сейчас не открывается. Остальное на месте.",
} as const;

export type WorkCode = keyof typeof WORK_TEXT;

/** Close only when every remaining step is done, and at least two of them are. Nothing is skipped. */
export function finishBlockCode(steps: readonly Pick<ProjectStep, "status">[]): WorkCode | null {
  if (steps.some((step) => step.status !== "done")) return "steps_left";
  if (steps.filter((step) => step.status === "done").length < 2) return "need_two_steps";
  return null;
}

/** «Отменить» only the latest done step of a thing still on the bench. A thing on the shelf stays finished. */
export function projectUndoCode(project: Pick<Project, "status" | "steps">, stepId: string): WorkCode | null {
  if (project.status === "done") return "undo_project_done";
  if (project.steps.some((step) => step.status === "doing")) return "undo_next_started";
  const done = project.steps.filter((step) => step.status === "done");
  if (done.length === 0) return null;
  const last = done.reduce((best, step) => {
    const byTime = (step.doneAt ?? "").localeCompare(best.doneAt ?? "");
    if (byTime !== 0) return byTime > 0 ? step : best;
    const stepAt = project.steps.findIndex((item) => item.id === step.id);
    const bestAt = project.steps.findIndex((item) => item.id === best.id);
    return stepAt > bestAt ? step : best;
  });
  return last.id === stepId ? null : "undo_not_last";
}

export type TextCheck = { ok: true; value: string } | { ok: false; error: string };

function trimmed(value: unknown, min: number, max: number, error: string): TextCheck {
  if (typeof value !== "string") return { ok: false, error };
  const text = value.trim();
  if (text.length < min || text.length > max) return { ok: false, error };
  return { ok: true, value: text };
}

export function checkProjectTitle(value: unknown): TextCheck {
  return trimmed(value, 1, PROJECT_TITLE_MAX, PROJECT_ERRORS.title);
}

export function checkStepTitle(value: unknown): TextCheck {
  return trimmed(value, 1, PROJECT_STEP_TITLE_MAX, PROJECT_ERRORS.stepTitle);
}

/** Empty or missing idea is "no idea". A longer text is an error. */
export function checkIdea(value: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true };
  if (typeof value !== "string") return { ok: false, error: PROJECT_ERRORS.idea };
  const text = value.trim();
  if (text.length === 0) return { ok: true };
  if (text.length > PROJECT_IDEA_MAX) return { ok: false, error: PROJECT_ERRORS.idea };
  return { ok: true, value: text };
}

export function checkResultNote(value: unknown): TextCheck {
  if (typeof value !== "string") return { ok: false, error: PROJECT_ERRORS.result };
  const text = value.trim();
  if (text.length < 1) return { ok: false, error: PROJECT_ERRORS.result };
  if (text.length > PROJECT_RESULT_MAX) return { ok: false, error: PROJECT_ERRORS.resultLong };
  return { ok: true, value: text };
}

export function checkStepsInput(value: unknown): { ok: true; titles: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length < 1 || value.length > PROJECT_STEPS_MAX) {
    return { ok: false, error: PROJECT_ERRORS.steps };
  }
  const titles: string[] = [];
  for (const item of value) {
    const title = item && typeof item === "object" && !Array.isArray(item)
      ? (item as { title?: unknown }).title
      : undefined;
    const checked = checkStepTitle(title);
    if (!checked.ok) return checked;
    titles.push(checked.value);
  }
  return { ok: true, titles };
}

export function checkReadyWhen(value: unknown): { ok: true; value?: string[] } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true };
  if (!Array.isArray(value) || value.length > READY_WHEN_MAX) return { ok: false, error: PROJECT_ERRORS.readyWhen };
  const lines: string[] = [];
  for (const item of value) {
    const checked = checkStepTitle(item);
    if (!checked.ok) return { ok: false, error: PROJECT_ERRORS.readyWhen };
    lines.push(checked.value);
  }
  return { ok: true, value: lines.length > 0 ? lines : undefined };
}

/** Steps that still count toward the stage. Skipped steps are out. */
export function countedSteps(steps: readonly Pick<ProjectStep, "status">[]): number {
  return steps.filter((step) => step.status !== "skipped").length;
}

export function doneStepCount(steps: readonly Pick<ProjectStep, "status">[]): number {
  return steps.filter((step) => step.status === "done").length;
}

function clampStage(value: number): ProjectStage {
  if (value <= 0) return 0;
  if (value >= 4) return 4;
  return value as ProjectStage;
}

/** R5 formula, before the watermark: min(4, ceil(4 · done / total)). total excludes skipped. */
export function stageFromCounts(done: number, total: number): ProjectStage {
  if (total <= 0 || done <= 0) return 0;
  return clampStage(Math.ceil((4 * done) / total));
}

/** R5 watermark. Adding steps or undoing a step cannot lower the stored stage. */
export function nextStage(previous: ProjectStage, steps: readonly Pick<ProjectStep, "status">[]): ProjectStage {
  const computed = stageFromCounts(doneStepCount(steps), countedSteps(steps));
  return previous > computed ? previous : computed;
}

/**
 * What the screen draws. Active and parked stay at most at stage 3.
 * The light (stage 4) appears only when the project is done.
 * The stored `stage` is not changed here.
 */
export function displayStage(project: Pick<Project, "status" | "stage">): ProjectStage {
  if (project.status === "done") return 4;
  return project.stage > 3 ? 3 : project.stage;
}

export function doneProjectCount(projects: readonly Pick<Project, "status">[]): number {
  return projects.filter((project) => project.status === "done").length;
}

export function activeProjectCount(projects: readonly Pick<Project, "status">[]): number {
  return projects.filter((project) => project.status === "active").length;
}

/** R1: 1 slot, 2 after the first finished thing, 3 after the third. */
export function slotLimit(doneThings: number): 1 | 2 | 3 {
  if (doneThings >= 3) return 3;
  if (doneThings >= 1) return 2;
  return 1;
}

/** `opened` does not fall when a finished thing is deleted. Omit it to count finished things still in the list. */
export function hasFreeSlot(projects: readonly Pick<Project, "status">[], opened = doneProjectCount(projects)): boolean {
  return activeProjectCount(projects) < slotLimit(opened);
}

/**
 * Frames that the teen build may show. Empty until a reviewed catalog exists.
 * Draft frames live in `projectFrames.draft.ts` and are not imported here,
 * so they do not ship with the app.
 */
export function publishedFrames(): readonly [] {
  return [];
}

/**
 * `criteriaMet` is stored and nothing else reads it for a decision.
 * This helper exists so a test can lock that promise: same inputs, same answers.
 */
export function criteriaAffectNothing(input: {
  closeOk: boolean;
  xp: number;
  slots: number;
  stage: ProjectStage;
}): { closeOk: boolean; xp: number; slots: number; stage: ProjectStage } {
  return { closeOk: input.closeOk, xp: input.xp, slots: input.slots, stage: input.stage };
}

export interface ExportedStep {
  title: string;
  status: StepStatus;
  doneAt?: string;
  minutes?: number;
}

export interface ExportedProject {
  title: string;
  sphere: LifeSphereId;
  status: ProjectStatus;
  createdAt: string;
  parkedAt?: string;
  finishedAt?: string;
  idea?: string;
  resultNote?: string;
  readyWhen?: string[];
  criteriaMet?: boolean[];
  minutes?: number;
  steps: ExportedStep[];
}

/** Device file. No player id, nickname, reflection notes, or assistant chat. `idea` is included when the player wrote one. */
export interface ThingsExport {
  projects: ExportedProject[];
}

/** One file for the device and for `GET /projects/export`. Readable lines, then JSON. */
export const THINGS_FILENAME = "levex-verstak.txt";

export interface ExportLabels {
  heading: string;
  idea: string;
  ready: string;
  created: string;
  steps: string;
  minutes: string;
  result: string;
  signs: string;
}

const RU_EXPORT: ExportLabels = {
  heading: "Вещи с верстака",
  idea: "Что хочу получить",
  ready: "Готово",
  created: "Создано",
  steps: "Шагов",
  minutes: "минут",
  result: "Результат",
  signs: "Признаки",
};

export function formatThingsFile(projects: readonly Project[], goals: readonly ExportGoal[], labels: ExportLabels = RU_EXPORT): string {
  const data = exportThings(projects, goals);
  const lines = [labels.heading, ""];
  data.projects.forEach((project, index) => {
    lines.push(`${index + 1}. ${project.title}`);
    if (project.idea) lines.push(`${labels.idea}: ${project.idea}`);
    if (project.finishedAt) lines.push(`${labels.ready}: ${playerDdMm(project.finishedAt) ?? ""}`);
    else lines.push(`${labels.created}: ${playerDdMm(project.createdAt) ?? ""}`);
    const minutes = project.minutes ?? 0;
    const done = project.steps.filter((step) => step.status === "done").length;
    lines.push(`${labels.steps} ${done}${minutes > 0 ? `, ${labels.minutes} ${minutes}` : ""}`);
    if (project.resultNote) lines.push(`${labels.result}: ${project.resultNote}`);
    if (project.readyWhen) lines.push(`${labels.signs}: ${project.readyWhen.join("; ")}`);
    lines.push("");
  });
  lines.push("---", JSON.stringify(data, null, 2));
  return lines.join("\n");
}

export interface ExportGoal {
  id: string;
  projectId?: string;
  stepId?: string;
  focusMinutes?: number;
}

/**
 * The export the device writes. Ids, nickname and reflection notes are not copied.
 * Minutes come from the linked missions' `focusMinutes`.
 */
export function exportThings(projects: readonly Project[], goals: readonly ExportGoal[]): ThingsExport {
  const byStep = new Map<string, ExportGoal>();
  for (const goal of goals) {
    if (goal.stepId) byStep.set(goal.stepId, goal);
    if (goal.id) byStep.set(goal.id, goal);
  }
  return {
    projects: projects.map((project) => {
      const steps: ExportedStep[] = project.steps.map((step) => {
        const goal = byStep.get(step.id) ?? (step.goalId ? byStep.get(step.goalId) : undefined);
        const row: ExportedStep = { title: step.title, status: step.status };
        const doneAt = exportDay(step.doneAt);
        if (doneAt) row.doneAt = doneAt;
        if (goal?.focusMinutes) row.minutes = goal.focusMinutes;
        return row;
      });
      const minutes = steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0);
      const row: ExportedProject = {
        title: project.title,
        sphere: project.sphere,
        status: project.status,
        createdAt: exportDay(project.createdAt) ?? project.createdAt.slice(0, 10),
        steps,
      };
      const parkedAt = exportDay(project.parkedAt);
      const finishedAt = exportDay(project.finishedAt);
      if (parkedAt) row.parkedAt = parkedAt;
      if (finishedAt) row.finishedAt = finishedAt;
      if (project.idea) row.idea = project.idea;
      if (project.resultNote) row.resultNote = project.resultNote;
      if (project.readyWhen && project.readyWhen.length > 0) row.readyWhen = [...project.readyWhen];
      if (project.criteriaMet && project.criteriaMet.length > 0) row.criteriaMet = [...project.criteriaMet];
      if (minutes > 0) row.minutes = minutes;
      return row;
    }),
  };
}

function exportDay(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  return playerDayOf(iso) ?? undefined;
}

/** Shelf heading. Only the first board (6 things or fewer) says "N из 6". */
export function shelfHeading(count: number): string | null {
  if (count <= 0 || count > SHELF_SLOTS) return null;
  return `Полка: ${count} из ${SHELF_SLOTS} мест`;
}

/** Split finished things into boards of {@link SHELF_SLOTS}. Nothing is dropped. */
export function shelfBoards<T>(items: readonly T[]): T[][] {
  if (items.length === 0) return [];
  const boards: T[][] = [];
  for (let index = 0; index < items.length; index += SHELF_SLOTS) {
    boards.push(items.slice(index, index + SHELF_SLOTS));
  }
  return boards;
}
