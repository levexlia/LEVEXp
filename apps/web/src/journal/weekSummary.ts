/**
 * P8 «Итог недели»: a plain text of one journal week, built here on the device (no AI, nothing is sent).
 * It is the same week as «Журнал недели» (Monday–Sunday, Asia/Jerusalem player days, see journalWeek):
 * days with marks, marks per sphere, focus minutes, completed «Главное» and XP. Notes after missions (feeling and
 * note text) are private: they are added only with `{ notes: true }` — the «Включить заметки» box, off by default.
 * Neutral on purpose: no rating of the week, no comparison with other weeks, nothing about what was not done.
 */
import { REFLECTION_LABEL, playerDayOf } from "@levex/domain";
import type { Goal } from "../api";
import { capitalize, dayShort, focusLabel, journalWeek, weekdayLabel, type JournalWeek } from "./journal";

/** «1 отметка», «2 отметки», «5 отметок», «11 отметок», «21 отметка». */
export function marksWord(count: number): string {
  const tens = count % 100;
  const ones = count % 10;
  if (tens >= 11 && tens <= 14) return `${count} отметок`;
  if (ones === 1) return `${count} отметка`;
  if (ones >= 2 && ones <= 4) return `${count} отметки`;
  return `${count} отметок`;
}

export const WEEK_SUMMARY_TITLE = "Итог недели";
export const WEEK_SUMMARY_EMPTY = "За неделю отметок нет.";
/** The XP line is always followed by this: XP in LEVEX is the player's own marks, nobody checks them. */
export const WEEK_SUMMARY_XP_NOTE = "Это собственные отметки: XP начисляется за самоотчёт, без проверки.";

/** «Пн, 30 нояб.» */
const dayName = (day: string) => `${capitalize(weekdayLabel(day))}, ${dayShort(day)}`;

/** Done goals whose record falls on one of the week's shown days, oldest first. */
function weekRecords(goals: readonly Goal[], week: JournalWeek): Goal[] {
  const days = new Set(week.days.map((day) => day.day));
  return goals
    .filter((goal) => goal.status === "done" && days.has(playerDayOf(goal.completedAt) ?? ""))
    .sort((a, b) => (a.completedAt ?? "").localeCompare(b.completedAt ?? ""));
}

export interface BenchCopy {
  heading: string;
  /** Word before the thing name: «Верстак» / the Hebrew draft. */
  name: string;
  oneThing: string;
}

const RU_BENCH: BenchCopy = { heading: "Верстак", name: "Верстак", oneThing: "одна вещь" };

export interface WeekSummaryOptions {
  /** Add «Заметки после миссий» (feelings and note texts). Default `false`: notes are private. */
  notes?: boolean;
  bench?: BenchCopy;
}

/** The summary of journal week `offset` (0 — this week, −1 — the week before), as plain text lines. */
export function weekSummary(goals: readonly Goal[], offset: number, now: Date, options: WeekSummaryOptions = {}): string {
  const week = journalWeek(goals, offset, now);
  const lines = [`${WEEK_SUMMARY_TITLE}: ${week.label}`, ""];
  const marked = week.days.filter((day) => day.marks.length > 0);
  if (marked.length === 0) {
    lines.push(WEEK_SUMMARY_EMPTY);
    return lines.join("\n");
  }
  lines.push("По дням");
  for (const day of marked) {
    const count = day.marks.reduce((total, mark) => total + mark.count, 0);
    const spheres = day.marks.map((mark) => (mark.count > 1 ? `${mark.name} ×${mark.count}` : mark.name)).join(", ");
    lines.push(`${dayName(day.day)} — ${marksWord(count)}: ${spheres}.${day.focusMinutes > 0 ? ` Фокус: ${focusLabel(day.focusMinutes)}` : ""}`);
  }
  lines.push("", "По сферам");
  for (const item of week.sum) lines.push(`${item.name} — ${item.count}`);
  if (week.focusMinutes > 0) lines.push("", `Фокус за неделю: ${focusLabel(week.focusMinutes)}`);

  const records = weekRecords(goals, week);
  const benchCopy = options.bench ?? RU_BENCH;
  const bench = records.filter((goal) => goal.benchLabel);
  if (bench.length > 0) {
    lines.push("", benchCopy.heading);
    const seen = new Set<string>();
    for (const goal of bench) {
      const key = goal.projectId ?? goal.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const name = goal.sphere === "health"
        ? benchCopy.oneThing
        : (goal.benchLabel ?? "").replace(/^[^:]*:\s*/, "");
      lines.push(`• ${benchCopy.name}: ${name}`);
    }
  }
  const pinned = records.filter((goal) => goal.pinnedWhenDone === true);
  if (pinned.length > 0) {
    lines.push("", "Выполненное «Главное»");
    for (const goal of pinned) lines.push(`• «${goal.title}» — ${dayName(playerDayOf(goal.completedAt)!)}`);
  }
  const notes = options.notes === true ? records.filter((goal) => goal.reflection) : [];
  if (notes.length > 0) {
    lines.push("", "Заметки после миссий");
    for (const goal of notes) {
      const reflection = goal.reflection!;
      const note = reflection.note?.trim();
      lines.push(`• ${dayName(playerDayOf(goal.completedAt)!)}, «${goal.title}»: ${REFLECTION_LABEL[reflection.felt]}${note ? ` — ${note}` : ""}`);
    }
  }
  const xp = records.reduce((total, goal) => total + (goal.xpGranted ?? goal.xpReward), 0);
  lines.push("", `XP за неделю: ${xp}`, WEEK_SUMMARY_XP_NOTE);
  return lines.join("\n");
}
