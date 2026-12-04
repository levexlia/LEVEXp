// P4 «Демо-данные»: the generated two-week history obeys the same rules as the game (5 awards a day, 3 own
// missions with XP, 20 own missions, one award per template a day, XP sums), reaches level 2–3, is the same
// on every run for the same moment, looks alive in the current week, and contains nothing personal or test-like.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ACTIVE_OWN_MISSIONS_MAX,
  DAILY_AWARD_CAP,
  DAILY_OWN_AWARD_CAP,
  OWN_TEMPLATE_PREFIX,
  levelForXp,
  playerDay,
  playerDayOf,
  shiftDay,
  type Goal,
} from "@levex/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getPlayer, listGoals, openStore, resetStore } from "../store.js";
import { DEMO_PLAYER_ID, DemoGuardError, REAL_DEFAULT_DATA_FILE } from "./guard.js";
import { DEMO_NICKNAME, DEMO_OWN, DEMO_PLAN, generateDemoHistory } from "./history.js";
import { prepareDemoFile } from "./prepare.js";

const temps: string[] = [];
const savedEnv = { DATA_FILE: process.env.DATA_FILE, LEVEX_DEMO: process.env.LEVEX_DEMO };
beforeEach(() => {
  openStore(null);
  resetStore(false);
});
afterEach(() => {
  openStore(null);
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const NOW = new Date("2026-12-01T16:00:00.000Z"); // Tuesday 18:00 in Israel
const MOMENTS = [
  NOW,
  new Date("2026-11-30T22:20:00.000Z"), // 00:20 local: today almost empty
  new Date("2026-12-06T21:50:00.000Z"), // 23:50 local, Sunday
  new Date("2026-03-30T09:00:00.000Z"), // two weeks span the spring DST switch
  new Date("2026-10-27T09:00:00.000Z"), // … and the autumn one
];

function generate(now: Date) {
  openStore(null);
  generateDemoHistory(now);
  return { goals: listGoals(), player: getPlayer() };
}

const isOwn = (goal: Goal) => !goal.templateId || goal.templateId.startsWith(OWN_TEMPLATE_PREFIX);

/** All the day-by-day rules of the game, checked on the finished history. */
function ruleViolations(goals: readonly Goal[]): string[] {
  const problems: string[] = [];
  const byDay = new Map<string, Goal[]>();
  for (const goal of goals) {
    if (goal.status !== "done") continue;
    const day = playerDayOf(goal.completedAt);
    if (!day) problems.push(`no completedAt: ${goal.title}`);
    else byDay.set(day, [...(byDay.get(day) ?? []), goal]);
    if ((goal.xpGranted ?? 0) > goal.xpReward) problems.push(`more XP than the reward: ${goal.title}`);
  }
  for (const [day, done] of byDay) {
    const awarded = done.filter((goal) => (goal.xpGranted ?? 0) > 0);
    if (awarded.length > DAILY_AWARD_CAP) problems.push(`${day}: ${awarded.length} awards`);
    const own = awarded.filter(isOwn);
    if (own.length > DAILY_OWN_AWARD_CAP) problems.push(`${day}: ${own.length} own awards`);
    const templates = awarded.filter((goal) => !isOwn(goal)).map((goal) => goal.templateId);
    if (new Set(templates).size !== templates.length) problems.push(`${day}: a template awarded twice`);
  }
  const own = goals.filter(isOwn);
  if (own.length > ACTIVE_OWN_MISSIONS_MAX) problems.push(`${own.length} own missions`);
  if (own.filter((goal) => goal.status === "open").length > ACTIVE_OWN_MISSIONS_MAX) problems.push("too many open own missions");
  return problems;
}

describe("demo history: the rules of the game", () => {
  it.each(MOMENTS.map((now) => [now.toISOString(), now] as const))("valid for now = %s", (_label, now) => {
    const { goals, player } = generate(now);
    expect(ruleViolations(goals)).toEqual([]);
    const sum = goals.reduce((total, goal) => total + (goal.xpGranted ?? 0), 0);
    expect(player.progression.totalXp).toBe(sum);
    expect(player.progression.level).toBe(levelForXp(sum));
    expect(player.progression.level).toBeGreaterThanOrEqual(2);
    expect(player.progression.level).toBeLessThanOrEqual(3);
    const bySphere = Object.values(player.progression.xpBySphere ?? {}).reduce((a, b) => a + (b ?? 0), 0);
    expect(bySphere).toBe(sum);
    // dates: inside the two weeks, nothing in the future
    const today = playerDay(now);
    const first = shiftDay(today, -(DEMO_PLAN.length - 1));
    for (const goal of goals) {
      if (goal.completedAt) {
        expect(new Date(goal.completedAt).getTime()).toBeLessThanOrEqual(now.getTime());
        expect(playerDayOf(goal.completedAt)! >= first, goal.title).toBe(true);
      }
    }
  });

  it("level 3 with 260 XP for an evening run; varied spheres, work templates, focus, «Главное», notes, own missions", () => {
    const { goals, player } = generate(NOW);
    expect(player.nickname).toBe(DEMO_NICKNAME);
    expect(player.progression).toMatchObject({ level: 3, totalXp: 260 });
    expect(Object.keys(player.progression.xpBySphere ?? {}).sort()).toEqual(["career", "finance", "health", "mind", "relationships", "spirit"]);
    const done = goals.filter((goal) => goal.status === "done");
    expect(done.filter((goal) => goal.templateId?.startsWith("career-")).length).toBeGreaterThanOrEqual(8);
    expect(done.filter((goal) => (goal.focusMinutes ?? 0) > 0).length).toBeGreaterThanOrEqual(6);
    expect(done.filter((goal) => goal.pinnedWhenDone).length).toBeGreaterThanOrEqual(5);
    expect(done.filter((goal) => goal.reflection).length).toBe(3);
    const ownTitles = new Set(goals.filter(isOwn).map((goal) => goal.title));
    expect(ownTitles).toEqual(new Set(Object.values(DEMO_OWN).map((own) => own.title)));
    // today: some done, «Главное» still open, a couple of open missions
    const today = playerDay(NOW);
    expect(done.filter((goal) => playerDayOf(goal.completedAt) === today).length).toBe(2);
    const open = goals.filter((goal) => goal.status === "open");
    expect(open.length).toBe(3);
    expect(open.filter((goal) => goal.pinnedOn === today).length).toBe(1);
    // the current week (from Sunday, Israel) is not empty
    expect(done.filter((goal) => playerDayOf(goal.completedAt)! >= "2026-11-29").length).toBeGreaterThanOrEqual(5);
  });

  it("the demo player has no fields beyond a fresh one, besides the nickname", () => {
    openStore(null);
    resetStore(false);
    const fresh = getPlayer();
    const { player } = generate(NOW);
    expect(Object.keys(player).sort()).toEqual(Object.keys(fresh).sort());
  });

  it("deterministic: the same moment gives the same history (ids aside)", () => {
    const strip = (goals: readonly Goal[]) =>
      goals.map(({ id: _id, repeatOf: _repeatOf, templateId, ...rest }) => ({ ...rest, own: templateId?.startsWith(OWN_TEMPLATE_PREFIX) ? "own" : templateId })).sort((a, b) => ((a.completedAt ?? "") + a.title).localeCompare((b.completedAt ?? "") + b.title));
    const one = strip(generate(NOW).goals);
    const two = strip(generate(NOW).goals);
    expect(two).toEqual(one);
  });
});

/** Words that must never show up in a demo: test traces, personal names, gendered forms. */
const FORBIDDEN = [
  /тест/iu, /test/i, /провер(ка|ить) кнопк/iu, /кнопк/iu, /lorem/i, /asdf|qwerty|йцукен/iu, /foo|bar\b/i, /todo/i, /xxx/i,
  /ли[яи]\b|lia\b|levex(lia)?@|игрок\b/iu,
  /(^|[^а-яё])(закончил|закончила|сделал|сделала|устал|устала|смог|смогла|готов|готова|рад|рада|сам|сама)(?![а-яё])|\((а|ла)\)/iu,
  /сери[яиюей]|серий|энерги/iu,
];

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) strings([key, item], out);
  return out;
}

describe("demo content", () => {
  it("nothing personal and nothing test-like, gender-neutral (whole generated state and the plan)", () => {
    const { goals, player } = generate(NOW);
    const texts = strings([goals, player, DEMO_PLAN, DEMO_OWN]).filter((text) => /[a-zа-яё]{3}/iu.test(text));
    const hits = texts.filter((text) => FORBIDDEN.some((re) => re.test(text)) && !/^[0-9a-f-]{36}$/.test(text));
    expect(hits).toEqual([]);
    // the scan itself works
    expect(FORBIDDEN.some((re) => re.test("Тест кнопки"))).toBe(true);
    expect(FORBIDDEN.some((re) => re.test("Сделала зарядку"))).toBe(true);
  });
});

describe("prepareDemoFile: writes only the demo file", () => {
  const tempDemo = () => {
    const dir = mkdtempSync(path.join(tmpdir(), "levex-demo-file-"));
    temps.push(dir);
    return path.join(dir, "demo", "demo.json");
  };

  it("writes a marked demo file, replaces it on the next run, keeps it with keep", async () => {
    const realBefore = existsSync(REAL_DEFAULT_DATA_FILE) ? readFileSync(REAL_DEFAULT_DATA_FILE) : null;
    const file = tempDemo();
    expect(await prepareDemoFile(file, {}, { now: NOW })).toBe(file);
    const first = JSON.parse(readFileSync(file, "utf8"));
    expect(first.player).toMatchObject({ id: DEMO_PLAYER_ID, nickname: "Демо", progression: { level: 3, totalXp: 260 } });
    expect(ruleViolations(first.goals)).toEqual([]);
    // a second run replaces the demo file (the reset)
    writeFileSync(file, JSON.stringify({ ...first, player: { ...first.player, nickname: "Изменено" } }));
    await prepareDemoFile(file, {}, { now: NOW });
    expect(JSON.parse(readFileSync(file, "utf8")).player.nickname).toBe("Демо");
    // keep: left as it is
    writeFileSync(file, JSON.stringify({ ...first, player: { ...first.player, nickname: "Изменено" } }));
    await prepareDemoFile(file, {}, { now: NOW, keep: true });
    expect(JSON.parse(readFileSync(file, "utf8")).player.nickname).toBe("Изменено");
    // the real default file was neither created nor changed
    expect(existsSync(REAL_DEFAULT_DATA_FILE) ? readFileSync(REAL_DEFAULT_DATA_FILE) : null).toEqual(realBefore);
  });

  it("refuses the shell's real DATA_FILE and a non-demo file, and leaves them byte for byte", async () => {
    const file = tempDemo();
    const real = path.join(path.dirname(path.dirname(file)), "player.json");
    writeFileSync(real, JSON.stringify({ version: 1, player: { id: "3f1c-real" }, goals: [] }));
    const bytes = readFileSync(real);
    await expect(prepareDemoFile(real, { DATA_FILE: real }, { now: NOW })).rejects.toThrow(DemoGuardError);
    await expect(prepareDemoFile(real, {}, { now: NOW })).rejects.toThrow(DemoGuardError);
    expect(readFileSync(real)).toEqual(bytes);
    expect(process.env.DATA_FILE).toBe(savedEnv.DATA_FILE); // refused before anything was set
  });
});
