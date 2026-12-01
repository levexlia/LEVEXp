// Placeless missions for Карьера, Финансы, Отношения (package «sphere missions», 24.11.2026).
import { describe, expect, it } from "vitest";
import {
  ACTIVE_OWN_MISSIONS_MAX,
  DAILY_AWARD_CAP,
  DAILY_OWN_AWARD_CAP,
  MAP_NODES,
  PLACELESS_SPHERES,
  SEED_TEMPLATES,
  SPHERE_TEMPLATES,
  awardDecision,
  builtInTemplate,
  dailyLedger,
  lockedPlaceFor,
  sphereTemplate,
  templateKeyOf,
  xpForGoal,
  type DailyGoal,
} from "./index.js";

const NOW = new Date("2026-11-24T08:00:00.000Z");
const doneAt = "2026-11-24T07:00:00.000Z";

describe("placeless sphere templates", () => {
  it("Карьера 7 (3 + 4 from P5 «Рабочий день»), Финансы 3, Отношения 3; unique ids, none of them a seed", () => {
    expect([...PLACELESS_SPHERES]).toEqual(["career", "finance", "relationships"]);
    expect(SPHERE_TEMPLATES.filter((t) => t.sphere === "career")).toHaveLength(7);
    expect(SPHERE_TEMPLATES.filter((t) => t.sphere === "finance")).toHaveLength(3);
    expect(SPHERE_TEMPLATES.filter((t) => t.sphere === "relationships")).toHaveLength(3);
    const ids = SPHERE_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(13);
    expect(ids.some((id) => SEED_TEMPLATES.some((seed) => seed.id === id))).toBe(false);
  });

  it("these spheres really have no map place, so nothing locks them at level 1 (R-XP-8)", () => {
    for (const sphere of PLACELESS_SPHERES) {
      expect(MAP_NODES.some((node) => node.sphere === sphere)).toBe(false);
      expect(lockedPlaceFor(sphere, 1)).toBeUndefined();
    }
  });

  it("small and realistic: 5–25 minutes, and every one has an activity aid (timer, stopwatch or steps)", () => {
    for (const t of SPHERE_TEMPLATES) {
      expect(t.minutes).toBeGreaterThanOrEqual(5);
      expect(t.minutes).toBeLessThanOrEqual(25);
      if (t.aid.kind === "timer") expect(t.aid.minutes).toBe(t.minutes);
      else if (t.aid.kind === "steps") expect(t.aid.steps.length).toBeGreaterThanOrEqual(2);
      expect(t.title.length).toBeLessThanOrEqual(60);
    }
  });

  it("+10 XP each (the standard reward, no photo bonus)", () => {
    for (const t of SPHERE_TEMPLATES) expect(xpForGoal({ sphere: t.sphere })).toBe(10);
  });

  it("finance templates never ask for an amount: no digits with currency, no «сколько» in titles or steps", () => {
    for (const t of SPHERE_TEMPLATES.filter((item) => item.sphere === "finance")) {
      const text = [t.title, ...(t.aid.kind === "steps" ? t.aid.steps : [])].join(" ");
      expect(text).not.toMatch(/\d|₪|\$|€|руб|шекел|сколько/iu);
    }
  });

  it("lookup helpers: sphereTemplate / builtInTemplate / templateKeyOf", () => {
    expect(sphereTemplate("finance-sub")?.title).toBe("Проверить одну подписку");
    expect(sphereTemplate("seed-walk")).toBeUndefined();
    expect(builtInTemplate("seed-walk")?.sphere).toBe("health");
    expect(builtInTemplate("rel-call")?.sphere).toBe("relationships");
    expect(builtInTemplate("own:x")).toBeUndefined();
    expect(templateKeyOf({ title: "Проверить одну подписку", sphere: "finance", templateId: "finance-sub" })).toBe("finance-sub");
  });
});

describe("R-XP-6/7/10 apply to placeless templates like to seeds", () => {
  const goal = (id: string, templateId: string | undefined, done = false): DailyGoal => ({
    id, title: id, sphere: "finance", xpReward: 10, templateId,
    status: done ? "done" : "open", ...(done ? { completedAt: doneAt, xpGranted: 10 } : {}),
  });

  it("a template gives XP once a day (R-XP-10)", () => {
    const ledger = dailyLedger([goal("a", "finance-spend", true)], NOW);
    expect(awardDecision(goal("b", "finance-spend"), ledger)).toEqual({ award: false, reason: "template_already_awarded" });
    expect(awardDecision(goal("c", "finance-sub"), ledger)).toEqual({ award: true });
  });

  it("they are not own missions: 3 own awards today do not stop them (R-XP-7)", () => {
    const own = ["o1", "o2", "o3"].map((id) => goal(id, undefined, true));
    const ledger = dailyLedger(own, NOW);
    expect(ledger.ownAwarded).toBe(3);
    expect(awardDecision(goal("x", "rel-thanks"), ledger)).toEqual({ award: true });
  });

  it("the day cap of 5 counts them (R-XP-6)", () => {
    const five = SPHERE_TEMPLATES.slice(0, DAILY_AWARD_CAP).map((t, i) => goal(`d${i}`, t.id, true));
    const ledger = dailyLedger(five, NOW);
    expect(ledger.awarded).toBe(5);
    expect(awardDecision(goal("y", SPHERE_TEMPLATES[8]!.id), ledger)).toEqual({ award: false, reason: "daily_cap" });
  });
});

describe("P5 «Рабочий день»: 4 work templates", () => {
  const NEW = ["career-inbox", "career-meeting", "career-finish", "career-wrapup"];

  it("exact texts and aids, after the 3 old work templates (finance and relationships unchanged)", () => {
    expect(SPHERE_TEMPLATES.filter((t) => t.sphere === "career").map((t) => t.id)).toEqual(["career-focus", "career-plan", "career-learn", ...NEW]);
    expect(NEW.map((id) => sphereTemplate(id))).toEqual([
      { id: "career-inbox", title: "Разобрать входящие — 15 минут", sphere: "career", minutes: 15, aid: { kind: "timer", minutes: 15 } },
      {
        id: "career-meeting", title: "Подготовиться к встрече", sphere: "career", minutes: 10,
        aid: { kind: "steps", steps: ["Записать цель встречи", "Записать два вопроса", "Отметить, что нужно от меня"] },
      },
      { id: "career-finish", title: "Закончить один небольшой рабочий кусок", sphere: "career", minutes: 25, aid: { kind: "stopwatch" } },
      {
        id: "career-wrapup", title: "Подвести итог рабочего дня", sphere: "career", minutes: 5,
        aid: { kind: "steps", steps: ["Записать, что получилось сделать", "Записать, что мешало", "Выбрать первое дело на завтра"] },
      },
    ]);
    expect(SPHERE_TEMPLATES.filter((t) => t.sphere !== "career").map((t) => t.id)).toEqual(["finance-spend", "finance-sub", "finance-save", "rel-write", "rel-call", "rel-thanks"]);
  });

  it("calm wording: no pressure, deadlines, «продуктивность», rewards or exclamation marks", () => {
    for (const id of NEW) {
      const t = sphereTemplate(id)!;
      const text = [t.title, ...(t.aid.kind === "steps" ? t.aid.steps : [])].join(" ");
      expect(text).not.toMatch(/продуктив|эффектив|срочно|дедлайн|успей|обязательно|должн|нужно успеть|быстрее|бонус|награ|сюрприз|!/iu);
    }
  });

  it("each new template gives +10 XP once a day; a second copy the same day gives nothing (R-XP-10)", () => {
    const g = (id: string, templateId: string, done = false): DailyGoal => ({
      id, title: id, sphere: "career", xpReward: 10, templateId,
      status: done ? "done" : "open", ...(done ? { completedAt: doneAt, xpGranted: 10 } : {}),
    });
    for (const id of NEW) {
      expect(xpForGoal({ sphere: "career" })).toBe(10);
      expect(awardDecision(g("x", id), dailyLedger([], NOW))).toEqual({ award: true });
      expect(awardDecision(g("y", id), dailyLedger([g("x", id, true)], NOW))).toEqual({ award: false, reason: "template_already_awarded" });
    }
  });

  it("limits unchanged: 5 awards a day (all 7 work templates cannot pass it), 3 own with XP, 20 open own missions", () => {
    expect(DAILY_AWARD_CAP).toBe(5);
    expect(DAILY_OWN_AWARD_CAP).toBe(3);
    expect(ACTIVE_OWN_MISSIONS_MAX).toBe(20);
    const work = SPHERE_TEMPLATES.filter((t) => t.sphere === "career");
    const done: DailyGoal[] = [];
    let awarded = 0;
    for (const [i, t] of work.entries()) {
      const goal: DailyGoal = { id: `w${i}`, title: t.title, sphere: "career", xpReward: 10, templateId: t.id, status: "open" };
      const decision = awardDecision(goal, dailyLedger(done, NOW));
      if (decision.award) awarded += 1;
      else expect(decision).toEqual({ award: false, reason: "daily_cap" });
      done.push({ ...goal, status: "done", completedAt: doneAt, xpGranted: decision.award ? 10 : 0 });
    }
    expect(awarded).toBe(5);
    expect(dailyLedger(done, NOW).awarded).toBe(5);
  });
});
