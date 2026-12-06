// P7 «Главное сегодня»: POST /goals/:id/pin and /unpin — max 3 per player day, open missions only, idempotent,
// quiet reset at the Asia/Jerusalem day boundary, completion frees the slot, old files load, XP never changes.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PIN_LIMIT_MESSAGE, PINS_PER_DAY, isPinnedOn, pinnedCount } from "@levex/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { listGoals, openStore, resetStore, setClockForTests } from "./store.js";

let now = new Date("2026-11-24T08:00:00.000Z"); // 10:00 in Israel
const app = () => buildApp({ logger: false });
type Res = Awaited<ReturnType<ReturnType<typeof buildApp>["inject"]>>;
const post = (url: string, payload?: unknown): Promise<Res> =>
  app().inject({ method: "POST", url, ...(payload === undefined ? {} : { payload: payload as object }) });
const make = async (payload: object): Promise<string> => (await post("/goals", payload)).json().id;
const pin = (id: string) => post(`/goals/${id}/pin`);
const unpin = (id: string) => post(`/goals/${id}/unpin`);
const complete = (id: string) => post(`/goals/${id}/complete`);
const player = async () => (await app().inject({ method: "GET", url: "/player" })).json();
const goal = (id: string) => listGoals().find((item) => item.id === id)!;
const pinnedIds = () => listGoals().filter((g) => g.pinnedOn !== undefined && g.status === "open").map((g) => g.id);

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
  it("3 per day; only an open goal with today's day counts", () => {
    expect(PINS_PER_DAY).toBe(3);
    expect(PIN_LIMIT_MESSAGE).toBe("Главных дел на сегодня уже 3. Чтобы выбрать другое, сними отметку с одного из них.");
    expect(isPinnedOn({ status: "open", pinnedOn: "2026-11-24" }, "2026-11-24")).toBe(true);
    expect(isPinnedOn({ status: "open", pinnedOn: "2026-11-23" }, "2026-11-24")).toBe(false);
    expect(isPinnedOn({ status: "done", pinnedOn: "2026-11-24" }, "2026-11-24")).toBe(false);
    expect(isPinnedOn({ status: "open" }, "2026-11-24")).toBe(false);
    expect(pinnedCount([{ status: "open", pinnedOn: "2026-11-24" }, { status: "open", pinnedOn: "2026-11-23" }, { status: "done", pinnedOn: "2026-11-24" }], "2026-11-24")).toBe(1);
  });
});

describe("pin limits and validation", () => {
  it("pins up to 3 for today's player day; the 4th gets 409 pin_limit with the calm message and changes nothing", async () => {
    const ids = [];
    for (const title of ["Отчёт", "Почта", "Звонок", "Четвёртое"]) ids.push(await make({ title, sphere: "career" }));
    for (const id of ids.slice(0, 3)) {
      const res = await pin(id);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id, status: "open", pinnedOn: "2026-11-24" });
    }
    const fourth = await pin(ids[3]);
    expect(fourth.statusCode).toBe(409);
    expect(fourth.json()).toEqual({ error: "pin_limit", message: PIN_LIMIT_MESSAGE });
    expect(goal(ids[3]).pinnedOn).toBeUndefined();
    expect(pinnedIds()).toEqual(ids.slice(0, 3));
    // Unpin one → the 4th fits.
    expect((await unpin(ids[1])).statusCode).toBe(200);
    expect((await pin(ids[3])).statusCode).toBe(200);
    expect(pinnedIds().sort()).toEqual([ids[0], ids[2], ids[3]].sort());
  });

  it("idempotent: pinning twice keeps one pin (does not use a 2nd slot), unpinning twice / an unpinned goal is fine", async () => {
    const a = await make({ title: "Отчёт", sphere: "career" });
    const b = await make({ title: "Почта", sphere: "career" });
    const c = await make({ title: "Звонок", sphere: "career" });
    for (let i = 0; i < 5; i++) expect((await pin(a)).statusCode).toBe(200);
    expect(pinnedIds()).toEqual([a]);
    expect((await pin(b)).statusCode).toBe(200);
    expect((await pin(c)).statusCode).toBe(200);
    expect((await pin(a)).statusCode).toBe(200); // already pinned: still fine at the limit
    for (let i = 0; i < 3; i++) {
      const res = await unpin(a);
      expect(res.statusCode).toBe(200);
      expect("pinnedOn" in res.json()).toBe(false);
    }
    const d = await make({ title: "Без отметки", sphere: "career" });
    expect((await unpin(d)).statusCode).toBe(200);
    expect(pinnedIds().sort()).toEqual([b, c].sort());
  });

  it("only open missions that exist and can be done today: 404 unknown, 409 done / later copy / locked place", async () => {
    expect((await pin("nope")).statusCode).toBe(404);
    expect((await unpin("nope")).statusCode).toBe(404);
    const done = await make({ title: "Сделано", sphere: "career" });
    await complete(done);
    const res = await pin(done);
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe("«Главное» можно отметить только у открытой миссии.");
    // «Повторить завтра» copy: for tomorrow, not pinnable today.
    const copy = await post("/goals", { repeatOf: done, forTomorrow: true });
    expect(copy.statusCode).toBe(201);
    const later = await pin(copy.json().id);
    expect(later.statusCode).toBe(409);
    expect(later.json().message).toBe("Эту миссию можно отметить в её день.");
    // Tomorrow it can be pinned.
    now = new Date("2026-11-25T08:00:00.000Z");
    expect((await pin(copy.json().id)).statusCode).toBe(200);
  });

  it("a mission in a locked place cannot be pinned", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-pins-"));
    temps.push(dir);
    const file = path.join(dir, "levexp.json");
    writeFileSync(file, JSON.stringify({
      version: 1,
      player: { id: "p", nickname: "Игрок", createdAt: "2026-11-01T00:00:00.000Z", progression: { level: 1, totalXp: 0, xpBySphere: {} } },
      goals: [{ id: "old-open", title: "Тишина", sphere: "spirit", xpReward: 10, status: "open" }],
    }));
    openStore(file);
    const res = await pin("old-open");
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe("Это место пока закрыто.");
  });
});

describe("day boundary (Asia/Jerusalem) and completion", () => {
  it("pins reset quietly at local midnight, not at UTC midnight; yesterday's pins do not block today's 3", async () => {
    const ids = [];
    for (const title of ["А", "Б", "В", "Г"]) ids.push(await make({ title, sphere: "career" }));
    now = new Date("2026-11-24T21:59:00.000Z"); // 23:59 in Israel, still the 24th
    for (const id of ids.slice(0, 3)) expect((await pin(id)).json().pinnedOn).toBe("2026-11-24");
    expect((await pin(ids[3])).statusCode).toBe(409);
    now = new Date("2026-11-24T22:01:00.000Z"); // 00:01 on the 25th in Israel (UTC still the 24th)
    const today = "2026-11-25";
    expect(listGoals().filter((g) => isPinnedOn(g, today))).toEqual([]);
    // Nothing about yesterday in the answers: the goals are plain open missions again, no counters.
    expect((await player()).today).not.toHaveProperty("pins");
    // A fresh day: 3 new pins fit (old ones are overwritten, not counted).
    expect((await pin(ids[3])).json().pinnedOn).toBe(today);
    expect((await pin(ids[0])).json().pinnedOn).toBe(today);
    expect((await pin(ids[1])).json().pinnedOn).toBe(today);
    expect((await pin(ids[2])).statusCode).toBe(409);
  });

  it("completing a pinned mission frees its slot; «Отменить» brings the mission back without the pin", async () => {
    const ids = [];
    for (const title of ["А", "Б", "В", "Г"]) ids.push(await make({ title, sphere: "career" }));
    for (const id of ids.slice(0, 3)) await pin(id);
    const done = await complete(ids[0]);
    expect(done.statusCode).toBe(200);
    expect(done.json().goal.status).toBe("done");
    expect("pinnedOn" in done.json().goal).toBe(false);
    expect((await pin(ids[3])).statusCode).toBe(200);
    const undone = await post(`/goals/${ids[0]}/undo`);
    expect(undone.statusCode).toBe(200);
    expect(goal(ids[0]).status).toBe("open");
    expect(goal(ids[0]).pinnedOn).toBeUndefined();
    expect(pinnedIds().sort()).toEqual(ids.slice(1).sort());
  });
});

describe("pins never change XP", () => {
  async function run(withPins: boolean) {
    openStore(null);
    resetStore(false);
    const answers: Array<{ awarded: boolean; xpGranted: number; reason?: string }> = [];
    const plan: object[] = [
      { templateId: "career-focus" }, { title: "Своё 1", sphere: "health" }, { title: "Своё 2", sphere: "health" },
      { title: "Своё 3", sphere: "health" }, { title: "Своё 4", sphere: "health" }, { templateId: "career-inbox" },
      { templateId: "career-meeting" }, { templateId: "career-wrapup" },
    ];
    const ids: string[] = [];
    for (const payload of plan) ids.push(await make(payload));
    const xpBefore = (await player()).progress.xp;
    if (withPins) {
      for (const id of ids.slice(0, 3)) await pin(id);
      await unpin(ids[2]);
      await pin(ids[4]);
      await pin(ids[5]); // 4th: refused
    }
    const xpAfterPins = (await player()).progress.xp;
    for (const id of ids) {
      const res = (await complete(id)).json();
      answers.push({ awarded: res.awarded, xpGranted: res.goal.xpGranted, ...(res.reason ? { reason: res.reason } : {}) });
    }
    const p = await player();
    return { xpBefore, xpAfterPins, answers, xp: p.progress.xp, level: p.progress.level, bySphere: p.progress.xpBySphere, today: p.today };
  }

  it("identical XP, awards, reasons, levels and daily counters with and without pins (5 / 3 caps hold)", async () => {
    const without = await run(false);
    const withPins = await run(true);
    expect(withPins).toEqual(without);
    expect(without.xpAfterPins).toBe(without.xpBefore);
    expect(without.xp).toBe(50);
    expect(without.today).toMatchObject({ awarded: 5, awardCap: 5, ownAwarded: 3, ownAwardCap: 3 });
  });
});

describe("data file", () => {
  function tempFile(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "levex-pins-"));
    temps.push(dir);
    return path.join(dir, "levexp.json");
  }

  it("pins are saved and read back; an old file without them loads unchanged; broken values are dropped", async () => {
    const file = tempFile();
    openStore(file);
    resetStore(true);
    const a = await make({ title: "Главное", sphere: "career" });
    const b = await make({ title: "Обычное", sphere: "career" });
    await pin(a);
    openStore(file);
    expect(goal(a).pinnedOn).toBe("2026-11-24");
    expect("pinnedOn" in goal(b)).toBe(false);
    const data = JSON.parse(readFileSync(file, "utf8"));
    const before = (await player()).progress;
    for (const g of data.goals) delete g.pinnedOn;
    writeFileSync(file, JSON.stringify(data));
    openStore(file);
    expect(listGoals().every((g) => g.pinnedOn === undefined)).toBe(true);
    expect((await player()).progress).toEqual(before);
    for (const g of data.goals) g.pinnedOn = g.id === a ? 42 : "вчера";
    writeFileSync(file, JSON.stringify(data));
    openStore(file);
    expect(listGoals().every((g) => g.pinnedOn === undefined)).toBe(true);
    expect(listGoals()).toHaveLength(data.goals.length);
  });
});

describe("P8: pinnedWhenDone (a completed «Главное» for the week summary)", () => {
  it("a completion of a mission pinned today keeps pinnedWhenDone: true; an unpinned one, or one pinned yesterday, does not", async () => {
    const a = await make({ title: "Главное", sphere: "career" });
    const b = await make({ title: "Обычное", sphere: "career" });
    const c = await make({ title: "Вчерашнее", sphere: "career" });
    now = new Date("2026-11-23T08:00:00.000Z");
    await pin(c);
    now = new Date("2026-11-24T08:00:00.000Z");
    await pin(a);
    const done = (await complete(a)).json().goal;
    expect(done).toMatchObject({ status: "done", pinnedWhenDone: true });
    expect("pinnedOn" in done).toBe(false);
    expect("pinnedWhenDone" in (await complete(b)).json().goal).toBe(false);
    expect("pinnedWhenDone" in (await complete(c)).json().goal).toBe(false);
  });

  it("«Отменить» removes it; «Вернуть» (a new completion, the pin is gone) does not bring it back; a repeated POST changes nothing", async () => {
    const a = await make({ title: "Главное", sphere: "career" });
    await pin(a);
    await complete(a);
    expect(goal(a).pinnedWhenDone).toBe(true);
    expect((await complete(a)).statusCode).toBe(200);
    expect(goal(a).pinnedWhenDone).toBe(true);
    await post(`/goals/${a}/undo`);
    expect(goal(a).pinnedWhenDone).toBeUndefined();
    await complete(a);
    expect(goal(a).pinnedWhenDone).toBeUndefined();
  });

  it("XP is the same whether the completed mission was pinned or not", async () => {
    const a = await make({ title: "Главное", sphere: "career" });
    await pin(a);
    const pinned = (await complete(a)).json();
    const b = await make({ title: "Обычное", sphere: "career" });
    const plain = (await complete(b)).json();
    expect(pinned.goal.xpGranted).toBe(plain.goal.xpGranted);
    expect(pinned.awarded).toBe(plain.awarded);
    expect((await player()).progress.xp).toBe(20);
  });

  it("data file: saved and read back; old files load unchanged; anything but true on a done goal is dropped", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "levex-p8-"));
    temps.push(dir);
    const file = path.join(dir, "levexp.json");
    openStore(file);
    resetStore(true);
    const a = await make({ title: "Главное", sphere: "career" });
    await pin(a);
    await complete(a);
    const open = await make({ title: "Открытая", sphere: "career" });
    openStore(file);
    expect(goal(a).pinnedWhenDone).toBe(true);
    const data = JSON.parse(readFileSync(file, "utf8"));
    const before = (await player()).progress;
    for (const g of data.goals) g.pinnedWhenDone = g.id === a ? "yes" : true;
    writeFileSync(file, JSON.stringify(data));
    openStore(file);
    expect(goal(a).pinnedWhenDone).toBeUndefined();
    expect(goal(open).pinnedWhenDone).toBeUndefined();
    expect(listGoals().filter((g) => g.pinnedWhenDone).every((g) => g.status === "done")).toBe(true);
    for (const g of data.goals) delete g.pinnedWhenDone;
    writeFileSync(file, JSON.stringify(data));
    openStore(file);
    expect(listGoals().every((g) => g.pinnedWhenDone === undefined)).toBe(true);
    expect((await player()).progress).toEqual(before);
  });
});
