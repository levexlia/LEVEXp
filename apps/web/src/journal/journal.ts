/**
 * Journal (scene18): today's records with «Отменить» / «Вернуть», yesterday as it is, and the week
 * journal in Профиль. Pure: it only reads goals the API sent. Days are player days (Asia/Jerusalem).
 * No bars, no percentages, no «из N», no red: a day is its marks or «Без отметок».
 */
import { WORK_TEXT, canUndo, getLifeSphere, isFocusMinutes, playerDay, playerDayOf, shiftDay } from "@levex/domain";
import { SPHERE_IDS_IN_DISPLAY_ORDER, sphereLabel } from "../map/spheres";
import type { Goal } from "../api";
import { missionRow, rowWhere } from "../map/missions";

export interface JournalEntry {
  id: string;
  title: string;
  sphere: string | null;
  /** «Сфера · место» / «Сфера · где угодно». */
  where: string;
  sphereName: string;
  place: string | null;
  /** Today's record: «Отменить» is allowed (R: current player day only). */
  undoable: boolean;
  /** Why «Отменить» is off for a project step. */
  undoHint?: string;
  /** Taken back today: «запись отменена» + «Вернуть». */
  undone: boolean;
}

function projectUndoHint(goal: Goal, goals: readonly Goal[], projects: readonly { id: string; status: string }[]): string | null {
  if (!goal.projectId || goal.status !== "done") return null;
  if (projects.some((project) => project.id === goal.projectId && project.status === "done")) return WORK_TEXT.undo_project_done;
  const siblings = goals.filter((item) => item.projectId === goal.projectId);
  if (siblings.some((item) => item.status === "open")) return "Следующий шаг уже начат. Этот шаг можно отменить, когда на столе снова один шаг.";
  const done = siblings.filter((item) => item.status === "done");
  const last = [...done].sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? "")).at(-1);
  if (last && last.id !== goal.id) return "Отменить можно последний сделанный шаг.";
  return null;
}

function entry(goal: Goal, goals: readonly Goal[], now: Date, projects: readonly { id: string; status: string }[] = []): JournalEntry {
  const row = missionRow(goal, playerDay(now));
  const undoHint = projectUndoHint(goal, goals, projects);
  return {
    id: goal.id,
    title: goal.title,
    sphere: goal.sphere ?? null,
    where: rowWhere(row),
    sphereName: row.sphereName,
    place: row.place,
    undoable: canUndo(goal, now) && undoHint === null,
    undoHint: undoHint ?? undefined,
    undone: goal.status === "open" && playerDayOf(goal.undoneAt) === playerDay(now),
  };
}

/** P6: a done goal's recorded focus minutes (0 for none or a value outside 1–240). */
export function focusOf(goal: Pick<Goal, "status" | "focusMinutes">): number {
  return goal.status === "done" && isFocusMinutes(goal.focusMinutes) ? goal.focusMinutes : 0;
}

/** «Фокус: 25 мин» — the same plain words for a day and for the week. */
export function focusLabel(minutes: number): string {
  return `${minutes} мин`;
}

const byTimeDesc = (key: (goal: Goal) => string | undefined) => (a: Goal, b: Goal) => (key(b) ?? "").localeCompare(key(a) ?? "");

/** «Записи за сегодня»: today's records (newest first), then the ones taken back today. */
export function todayEntries(goals: readonly Goal[], now: Date, projects: readonly { id: string; status: string }[] = []): JournalEntry[] {
  const today = playerDay(now);
  const done = goals.filter((goal) => goal.status === "done" && playerDayOf(goal.completedAt) === today).sort(byTimeDesc((goal) => goal.completedAt));
  const undone = goals.filter((goal) => goal.status === "open" && playerDayOf(goal.undoneAt) === today).sort(byTimeDesc((goal) => goal.undoneAt));
  return [...done, ...undone].map((goal) => entry(goal, goals, now, projects));
}

/** Records of one past day: shown as they are, without a button. */
export function dayEntries(goals: readonly Goal[], day: string, now: Date): JournalEntry[] {
  return goals
    .filter((goal) => goal.status === "done" && playerDayOf(goal.completedAt) === day)
    .sort(byTimeDesc((goal) => goal.completedAt))
    .map((goal) => ({ ...entry(goal, goals, now), undoable: false, undone: false, undoHint: undefined }));
}

// scene19: no caps here (caps only for labels of up to 2 words): «вт 1», «30 нояб.», «30 ноября — 6 декабря».
const WEEKDAY = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"] as const;
const MONTH_SHORT = ["янв.", "февр.", "марта", "апр.", "мая", "июня", "июля", "авг.", "сент.", "окт.", "нояб.", "дек."] as const;
const MONTH_LONG = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"] as const;

/** «пн» → «Пн» (day name at the start of a line). */
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** 0 = Sunday … 6 = Saturday, for a `YYYY-MM-DD` player day. */
export function weekdayOf(day: string): number {
  return new Date(`${day}T12:00:00.000Z`).getUTCDay();
}

/** Monday of the week of `day`. */
export function weekStart(day: string): string {
  return shiftDay(day, -((weekdayOf(day) + 6) % 7));
}

export const weekdayLabel = (day: string) => WEEKDAY[weekdayOf(day)]!;
export const dayShort = (day: string) => `${Number(day.slice(8, 10))} ${MONTH_SHORT[Number(day.slice(5, 7)) - 1]}`;

/** «16 — 22 ноября», or «30 ноября — 6 декабря» across a month. */
export function weekLabel(start: string): string {
  const end = shiftDay(start, 6);
  const d = (day: string) => Number(day.slice(8, 10));
  const m = (day: string) => MONTH_LONG[Number(day.slice(5, 7)) - 1]!;
  return start.slice(5, 7) === end.slice(5, 7) ? `${d(start)} — ${d(end)} ${m(end)}` : `${d(start)} ${m(start)} — ${d(end)} ${m(end)}`;
}

export interface JournalDay {
  day: string;
  weekday: string;
  short: string;
  today: boolean;
  /** Spheres of the day's records in the order they first appeared, with how many records each. */
  marks: Array<{ sphere: string; name: string; count: number }>;
  /** P6: focus minutes recorded with the day's completions (0 when none; then nothing is shown). */
  focusMinutes: number;
}

export interface JournalWeek {
  start: string;
  label: string;
  /** Monday … Sunday; the current week stops at today (no future days). */
  days: JournalDay[];
  /** Records per sphere this week, only spheres that have some (a plain count, no «из N»). */
  sum: Array<{ sphere: string; name: string; count: number }>;
  /** P6: focus minutes of the week's days shown (0 when none). A plain total: no goal, no comparison. */
  focusMinutes: number;
  canPrev: boolean;
  canNext: boolean;
}

/**
 * Week journal. `offset` 0 is this week, −1 the week before. Every recorded completion counts as a mark
 * (also one recorded without XP); a record taken back with «Отменить» is not a mark.
 */
export function journalWeek(goals: readonly Goal[], offset: number, now: Date): JournalWeek {
  const today = playerDay(now);
  const current = weekStart(today);
  const start = shiftDay(current, 7 * Math.min(0, offset));
  const byDay = new Map<string, Goal[]>();
  let first = today;
  for (const goal of goals) {
    if (goal.status !== "done") continue;
    const day = playerDayOf(goal.completedAt);
    if (!day) continue;
    if (day < first) first = day;
    byDay.set(day, [...(byDay.get(day) ?? []), goal]);
  }
  const days: JournalDay[] = [];
  const totals = new Map<string, number>();
  for (let i = 0; i < 7; i += 1) {
    const day = shiftDay(start, i);
    if (day > today) break;
    const marks: JournalDay["marks"] = [];
    let focusMinutes = 0;
    const records = [...(byDay.get(day) ?? [])].sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? ""));
    for (const goal of records) {
      focusMinutes += focusOf(goal);
      const sphere = goal.sphere ?? "";
      if (!getLifeSphere(sphere)) continue;
      const mark = marks.find((item) => item.sphere === sphere);
      if (mark) mark.count += 1;
      else marks.push({ sphere, name: sphereLabel(sphere), count: 1 });
      totals.set(sphere, (totals.get(sphere) ?? 0) + 1);
    }
    days.push({ day, weekday: weekdayLabel(day), short: dayShort(day), today: day === today, marks, focusMinutes });
  }
  const sum = SPHERE_IDS_IN_DISPLAY_ORDER.filter((sphere) => (totals.get(sphere) ?? 0) > 0).map((sphere) => ({
    sphere,
    name: sphereLabel(sphere),
    count: totals.get(sphere)!,
  }));
  const focusMinutes = days.reduce((total, day) => total + day.focusMinutes, 0);
  return { start, label: weekLabel(start), days, sum, focusMinutes, canPrev: start > weekStart(first), canNext: start < current };
}
