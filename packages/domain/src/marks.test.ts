import { describe, expect, it } from "vitest";
import { DAILY_AWARD_CAP, DAILY_OWN_AWARD_CAP, ACTIVE_OWN_MISSIONS_MAX } from "./daily.js";
import { MARK_WINDOW_DAYS, dayWord, markWindow, marksLabel } from "./marks.js";

// 12:00Z on 15.11.2026 is 14:00 in Israel (winter, UTC+2). Today is 2026-11-15.
const NOW = new Date("2026-11-15T12:00:00.000Z");
// 01:30 in Israel on 24.11 is 23:30Z on 23.11.
const NIGHT = new Date("2026-11-23T23:30:00.000Z");

/** 10:00 in Israel (UTC+2) on a winter `YYYY-MM-DD`. */
function atIsrael(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date, 8, 0, 0)).toISOString();
}

describe("days with marks in the last 7 (Asia/Jerusalem)", () => {
  it("counts a gap in the middle and does not reset the other days", () => {
    // Window: 9–15 Nov. Marks on 9, 11 and 13. 10 and 12 are empty on purpose.
    const result = markWindow([
      atIsrael("2026-11-09"),
      atIsrael("2026-11-11"),
      atIsrael("2026-11-11"),
      atIsrael("2026-11-13"),
    ], NOW);
    expect(result.days).toEqual([true, false, true, false, true, false, false]);
    expect(result.count).toBe(3);
    expect(marksLabel(result.count)).toBe("3 дня с отметками из 7");
  });

  it("a mark six days ago and a mark today both count; the empty days between them change nothing", () => {
    const result = markWindow([atIsrael("2026-11-09"), atIsrael("2026-11-15")], NOW);
    expect(result.days).toEqual([true, false, false, false, false, false, true]);
    expect(result.count).toBe(2);
  });

  it("a day older than the window is not counted", () => {
    const result = markWindow([atIsrael("2026-11-08"), atIsrael("2026-11-09")], NOW);
    expect(result.days[0]).toBe(true);
    expect(result.count).toBe(1);
  });

  it("zero marks: every square is empty", () => {
    const result = markWindow([undefined, "", "not-a-date"], NOW);
    expect(result.days).toEqual([false, false, false, false, false, false, false]);
    expect(result.count).toBe(0);
    expect(marksLabel(0)).toBe("0 дней с отметками из 7");
  });

  it("all 7 days", () => {
    const days = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"];
    const result = markWindow(days.map(atIsrael), NOW);
    expect(result.days.every(Boolean)).toBe(true);
    expect(result.days).toHaveLength(MARK_WINDOW_DAYS);
    expect(result.count).toBe(7);
    expect(marksLabel(7)).toBe("7 дней с отметками из 7");
  });

  it("the day changes at midnight in Jerusalem, not at midnight UTC", () => {
    // 23.11 22:30Z = 24.11 00:30 in Israel: today, the rightmost square.
    const today = markWindow(["2026-11-23T22:30:00.000Z"], NIGHT);
    expect(today.days).toEqual([false, false, false, false, false, false, true]);
    expect(today.count).toBe(1);
    // 23.11 21:30Z = 23.11 23:30 in Israel: yesterday. Today stays empty and the count is still 1.
    const yesterday = markWindow(["2026-11-23T21:30:00.000Z"], NIGHT);
    expect(yesterday.days).toEqual([false, false, false, false, false, true, false]);
    expect(yesterday.count).toBe(1);
    // Summer, UTC+3: 21:30Z on 1.07 is 00:30 on 2.07.
    const summer = new Date("2026-07-01T21:30:00.000Z");
    expect(markWindow(["2026-07-01T21:30:00.000Z"], summer).days[6]).toBe(true);
    expect(markWindow(["2026-07-01T20:30:00.000Z"], summer).days).toEqual([false, false, false, false, false, true, false]);
  });

  it("uses the Russian plural", () => {
    expect(dayWord(0)).toBe("дней");
    expect(dayWord(1)).toBe("день");
    expect(dayWord(2)).toBe("дня");
    expect(dayWord(3)).toBe("дня");
    expect(dayWord(4)).toBe("дня");
    expect(dayWord(5)).toBe("дней");
    expect(dayWord(11)).toBe("дней");
    expect(dayWord(21)).toBe("день");
    expect(marksLabel(1)).toBe("1 день с отметками из 7");
    expect(marksLabel(2)).toBe("2 дня с отметками из 7");
    expect(marksLabel(5)).toBe("5 дней с отметками из 7");
  });
});

describe("XP award limits stay as they are", () => {
  it("5 awards a day, 3 own missions with XP a day, 20 open own missions", () => {
    expect(DAILY_AWARD_CAP).toBe(5);
    expect(DAILY_OWN_AWARD_CAP).toBe(3);
    expect(ACTIVE_OWN_MISSIONS_MAX).toBe(20);
  });
});
