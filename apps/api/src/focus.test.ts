// P6 «Фокус-сессии»: optional focusMinutes on POST /goals/:id/complete — bounds, storage, undo, old files, and no XP effect.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FOCUS_MINUTES_MAX, FOCUS_MINUTES_MIN, focusMinutesFromSeconds, isFocusMinutes } from "@levex/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { listGoals, openStore, resetStore, setClockForTests } from "./store.js";

let now = new Date("2026-11-24T08:00:00.000Z"); // 10:00 in Israel
const app = () => buildApp({ logger: false });
type Res = Awaited<ReturnType<ReturnType<typeof buildApp>["inject"]>>;
const post = (url: string, payload?: unknown): Promise<Res> =>
  app().inject({ method: "POST", url, ...(payload === undefined ? {} : { payload: payload as object }) });
const make = async (payload: object): Promise<string> => (await post("/goals", payload)).json().id;
const complete = (id: string, body?: unknown) => post(`/goals/${id}/complete`, body);
const player = async () => (await app().inject({ method: "GET", url: "/player" })).json();
const goal = (id: string) => listGoals().find((item) => item.id === id)!;

const temps: string[] = [];
beforeEach(() => {
  now = new Date("2026-11-24T08:00:00.000Z");
  setClockForTests(() => now);
  openStore(null);
  resetStore(false);
});
afterEach(() => {
  setClockForTests(null);
  openStore(null);
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("domain helpers", () => {
  it("1–240 whole minutes; seconds round down, under a minute sends nothing, more than 4 h is capped at 240", () => {
    expect([FOCUS_MINUTES_MIN, FOCUS_MINUTES_MAX]).toEqual([1, 240]);
    for (const ok of [1, 25, 240]) expect(isFocusMinutes(ok)).toBe(true);
    for (const bad of [0, -1, 1.5, 241, 1e9, Number.NaN, Number.POSITIVE_INFINITY, "25", null, undefined, true, [25], {}]) expect(isFocusMinutes(bad)).toBe(false);
    expect(focusMinutesFromSeconds(59.9)).toBeUndefined();
    expect(focusMinutesFromSeconds(60)).toBe(1);
    expect(focusMinutesFromSeconds(25 * 60 + 59)).toBe(25);
    expect(focusMinutesFromSeconds(10 * 3600)).toBe(240);
    expect(focusMinutesFromSeconds(Number.NaN)).toBeUndefined();
    expect(focusMinutesFromSeconds(-120)).toBeUndefined();
  });
});

describe("POST /goals/:id/complete with focusMinutes", () => {
  it("stores whole minutes with the completion; without the field nothing is stored (the usual completion)", async () => {
    const a = await make({ title: "Отчёт", sphere: "career" });
    const res = await complete(a, { focusMinutes: 25 });
    expect(res.statusCode).toBe(200);
    expect(res.json().goal).toMatchObject({ status: "done", focusMinutes: 25 });
    const b = await make({ title: "Почта", sphere: "career" });
    const plain = await complete(b);
    expect(plain.statusCode).toBe(200);
    expect(plain.json().goal.status).toBe("done");
    expect("focusMinutes" in plain.json().goal).toBe(false);
    expect("focusMinutes" in goal(b)).toBe(false);
    const c = await make({ title: "Звонок", sphere: "career" });
    expect((await complete(c, {})).json().goal.focusMinutes).toBeUndefined();
  });

  it("boundaries: 1 and 240 are accepted", async () => {
    for (const minutes of [1, 240]) {
      const id = await make({ title: `Граница ${minutes}`, sphere: "career" });
      expect((await complete(id, { focusMinutes: minutes })).json().goal.focusMinutes).toBe(minutes);
    }
  });

  it("0, negative, non-integer, too big, a string, null: 400, the goal stays open and XP does not move", async () => {
    for (const bad of [0, -5, 2.5, 241, 100000, 1e300, "25", null, true, [25], { m: 25 }]) {
      const id = await make({ title: `Плохо ${JSON.stringify(bad)}`, sphere: "career" });
      const before = (await player()).progress.xp;
      const res = await complete(id, { focusMinutes: bad });
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
      expect(res.json().error).toBe("focusMinutes must be a whole number from 1 to 240");
      expect(goal(id).status).toBe("open");
      expect(goal(id).focusMinutes).toBeUndefined();
      expect((await player()).progress.xp).toBe(before);
    }
  });

  it("other unknown fields are still refused", async () => {
    const id = await make({ title: "Поле", sphere: "career" });
    expect((await complete(id, { focusMinutes: 10, bonus: 5 })).statusCode).toBe(400);
    expect(goal(id).status).toBe("open");
  });

  it("repeated posts cannot inflate or add minutes: only the first completion records them", async () => {
    const a = await make({ title: "Кусок", sphere: "career" });
    await complete(a, { focusMinutes: 10 });
    for (const more of [200, 240, 1]) {
      const again = await complete(a, { focusMinutes: more });
      expect(again.statusCode).toBe(200);
      expect(again.json().goal.focusMinutes).toBe(10);
      expect(again.json().awarded).toBe(false);
    }
    const b = await make({ title: "Без таймера", sphere: "career" });
    await complete(b);
    expect((await complete(b, { focusMinutes: 30 })).json().goal.focusMinutes).toBeUndefined();
    expect(goal(b).focusMinutes).toBeUndefined();
  });

  it("«Отменить» removes the minutes with the record; «Вернуть» without a timer records none", async () => {
    const a = await make({ title: "Встреча", sphere: "career" });
    await complete(a, { focusMinutes: 40 });
    const undone = await post(`/goals/${a}/undo`);
    expect(undone.statusCode).toBe(200);
    expect(undone.json().goal.focusMinutes).toBeUndefined();
    expect(goal(a).focusMinutes).toBeUndefined();
    expect((await complete(a)).json().goal.focusMinutes).toBeUndefined();
    await post(`/goals/${a}/undo`);
    expect((await complete(a, { focusMinutes: 15 })).json().goal.focusMinutes).toBe(15);
  });

  it("works for own missions and for templates alike", async () => {
    const own = await make({ title: "Своё дело", sphere: "health" });
    expect((await complete(own, { focusMinutes: 12 })).json().goal).toMatchObject({ focusMinutes: 12, xpGranted: 10 });
    const tpl = await make({ templateId: "career-finish" });
    expect((await complete(tpl, { focusMinutes: 33 })).json().goal).toMatchObject({ focusMinutes: 33, xpGranted: 10 });
  });
});

describe("minutes never change XP", () => {
  /** The same day of completions, once with minutes and once without; everything XP-related must match. */
  async function run(withMinutes: boolean) {
    openStore(null);
    resetStore(false);
    const answers: Array<{ awarded: boolean; xpGranted: number; reason?: string }> = [];
    const plan: object[] = [
      { templateId: "career-focus" }, { title: "Своё 1", sphere: "health" }, { title: "Своё 2", sphere: "health" },
      { title: "Своё 3", sphere: "health" }, { title: "Своё 4", sphere: "health" }, { templateId: "career-inbox" },
      { templateId: "career-meeting" }, { templateId: "career-wrapup" },
    ];
    for (const [i, payload] of plan.entries()) {
      const id = await make(payload);
      const res = (await complete(id, withMinutes ? { focusMinutes: [240, 1, 25, 100, 60, 5, 239, 45][i] } : undefined)).json();
      answers.push({ awarded: res.awarded, xpGranted: res.goal.xpGranted, ...(res.reason ? { reason: res.reason } : {}) });
    }
    const p = await player();
    return { answers, xp: p.progress.xp, level: p.progress.level, bySphere: p.progress.xpBySphere, today: p.today };
  }

  it("identical XP, awards, reasons, levels and daily counters with and without minutes (5 / 3 caps hold)", async () => {
    const without = await run(false);
    const withMinutes = await run(true);
    expect(withMinutes).toEqual(without);
    expect(without.xp).toBe(50);
    expect(without.today).toMatchObject({ awarded: 5, awardCap: 5, ownAwarded: 3, ownAwardCap: 3 });
    expect(without.answers.map((a) => a.reason ?? "ok")).toEqual(["ok", "ok", "ok", "ok", "own_cap", "ok", "daily_cap", "daily_cap"]);
  });
});

describe("data file", () => {
  function tempFile(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "levex-focus-"));
    temps.push(dir);
    return path.join(dir, "levexp.json");
  }

  it("minutes are saved and read back; an old file without them loads unchanged", async () => {
    const file = tempFile();
    openStore(file);
    resetStore(true);
    const a = await make({ title: "Сохранить", sphere: "career" });
    await complete(a, { focusMinutes: 50 });
    const b = await make({ title: "Старая запись", sphere: "career" });
    await complete(b);
    openStore(file);
    expect(goal(a).focusMinutes).toBe(50);
    expect("focusMinutes" in goal(b)).toBe(false);
    // An "old" file: strip the field everywhere, load, nothing else changes.
    const data = JSON.parse(readFileSync(file, "utf8"));
    for (const g of data.goals) delete g.focusMinutes;
    writeFileSync(file, JSON.stringify(data));
    const before = (await player()).progress;
    openStore(file);
    expect(listGoals().every((g) => g.focusMinutes === undefined)).toBe(true);
    expect((await player()).progress).toEqual(before);
  });

  it("a broken focusMinutes value in the file is dropped, the rest of the game still loads", async () => {
    const file = tempFile();
    openStore(file);
    resetStore(true);
    const ids: string[] = [];
    for (const title of ["А", "Б", "В", "Г"]) {
      const id = await make({ title, sphere: "career" });
      await complete(id, { focusMinutes: 20 });
      ids.push(id);
    }
    const open = await make({ title: "Открытая", sphere: "career" });
    const data = JSON.parse(readFileSync(file, "utf8"));
    const bad: unknown[] = [999, -3, "20", 2.5];
    for (const g of data.goals) {
      const index = ids.indexOf(g.id);
      if (index >= 0) g.focusMinutes = bad[index];
      if (g.id === open) g.focusMinutes = 30; // minutes on an open goal make no sense
    }
    writeFileSync(file, JSON.stringify(data));
    openStore(file);
    for (const id of [...ids, open]) expect(goal(id).focusMinutes).toBeUndefined();
    expect(goal(ids[0]!).status).toBe("done");
  });
});
