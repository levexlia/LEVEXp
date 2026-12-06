/**
 * P9 «Шапка без давления»: how many of the last 7 player days have an activity mark.
 * Derived from completion timestamps. Nothing is stored, and a missed day resets nothing.
 */

import { playerDay, shiftDay } from "./daily.js";

/** Last 7 calendar days in Asia/Jerusalem, including today. */
export const MARK_WINDOW_DAYS = 7;

export interface MarkWindow {
  /** Oldest day first, today last. `true` when that day has at least one completion. */
  days: readonly boolean[];
  /** How many of {@link days} are marked. A gap in the middle does not change the others. */
  count: number;
}

/**
 * Days among the last {@link MARK_WINDOW_DAYS} player days (Asia/Jerusalem, including today)
 * that have at least one activity mark. A completion without XP still counts: the timestamp is the mark.
 * Missing timestamps and values that are not dates are ignored. Several marks on one day count once.
 */
export function markWindow(completedAts: readonly (string | undefined)[], now: Date): MarkWindow {
  const marked = new Set<string>();
  for (const value of completedAts) {
    if (!value) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      marked.add(value);
      continue;
    }
    const time = Date.parse(value);
    if (Number.isNaN(time)) continue;
    marked.add(playerDay(new Date(time)));
  }
  const today = playerDay(now);
  const days: boolean[] = [];
  for (let offset = -(MARK_WINDOW_DAYS - 1); offset <= 0; offset += 1) {
    days.push(marked.has(shiftDay(today, offset)));
  }
  return { days, count: days.filter(Boolean).length };
}

/** «1 день», «2 дня», «5 дней». */
export function dayWord(count: number): string {
  const abs = Math.abs(Math.trunc(count)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return "дней";
  if (last === 1) return "день";
  if (last >= 2 && last <= 4) return "дня";
  return "дней";
}

/** Header line: «3 дня с отметками из 7». */
export function marksLabel(count: number): string {
  return `${count} ${dayWord(count)} с отметками из ${MARK_WINDOW_DAYS}`;
}
