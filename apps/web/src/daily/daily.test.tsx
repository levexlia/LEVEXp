// @vitest-environment jsdom
/** Usefulness v1 (spec 24.11.2026): «Повторить завтра» + empty-day plan, «Начать», micro-reflection, limit texts. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, SEED_TEMPLATES as SEED_TEMPLATES_FOR_TEST, SPHERE_TEMPLATES, playerDay, builtInTemplate, dailyLedger, noXpMessage, templateNoXpReason, xpPromiseLabel } from "@levex/domain";
import { App } from "../App";
import type { Goal } from "../api";
import { ownBoard, placelessBoard, planChips, todayBoard, workRotation } from "../map/missions";
import { sphereHint, sphereRows } from "../map/resources";
import { activityAid, clock } from "./activity";
import { notePlaceholder } from "./AfterMission";
import { planBlocks } from "../Missions";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** In-memory API with the new fields. `capped` makes the next completion a no-XP record (daily_cap). */
function server(initial: Goal[], options: { level?: number; awarded?: number; capped?: boolean; xpBySphere?: Record<string, number> } = {}) {
  const goals = initial.map((goal) => ({ ...goal }));
  const level = options.level ?? 1;
  const player = {
    id: "p1",
    nickname: "Игрок",
    avatarConfig: DEFAULT_AVATAR_CONFIG,
    progress: { xp: (level - 1) * 100, level, xpBySphere: { ...(options.xpBySphere ?? {}) } as Record<string, number> },
    streak: 1,
    energy: { current: 50, max: 50 },
    today: { day: "2026-11-24", awarded: options.awarded ?? 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
  };
  const calls: Array<{ method: string; url: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (url === "/player") return json(player);
    if (url === "/room") return json({ placements: [] });
    if (url === "/goals" && method === "GET") return json(goals);
    const del = url.match(/^\/goals\/([^/]+)$/);
    if (del && method === "DELETE") {
      const index = goals.findIndex((goal) => goal.id === del[1]);
      if (index < 0) return json({ error: "goal not found" }, 404);
      if (goals[index]!.status !== "open") return json({ error: "only an open mission can be deleted" }, 409);
      goals.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    if (url === "/goals" && method === "POST") {
      const source = goals.find((goal) => goal.id === body.repeatOf);
      const goal: Goal = {
        id: `n${calls.length}`,
        title: source?.title ?? body.title ?? builtInTemplate(body.templateId)?.title ?? "Прочитать 10 страниц",
        sphere: source?.sphere ?? body.sphere ?? builtInTemplate(body.templateId)?.sphere ?? "health",
        xpReward: 10,
        status: "open",
        templateId: body.templateId ?? source?.templateId,
        repeatOf: body.repeatOf,
        ...(body.forTomorrow ? { availableFrom: "2099-01-01" } : {}),
      };
      goals.push(goal);
      return json(goal, 201);
    }
    const reflection = url.match(/^\/goals\/(.+)\/reflection$/);
    if (reflection) {
      const goal = goals.find((item) => item.id === reflection[1])!;
      goal.reflection = { felt: body.felt, ...(body.note ? { note: body.note } : {}), at: new Date().toISOString() };
      return json(goal);
    }
    const done = url.match(/^\/goals\/(.+)\/complete$/);
    if (done) {
      const goal = goals.find((item) => item.id === done[1])!;
      goal.status = "done";
      goal.completedAt = new Date().toISOString();
      if (typeof body?.focusMinutes === "number") goal.focusMinutes = body.focusMinutes;
      if (options.capped) {
        goal.xpGranted = 0;
        goal.noXpReason = "daily_cap";
        return json({ goal, progress: player.progress, awarded: false, reason: "daily_cap", message: noXpMessage("daily_cap"), awardedToday: 5, awardCap: 5 });
      }
      goal.xpGranted = goal.xpReward;
      player.progress = { ...player.progress, xp: player.progress.xp + goal.xpReward };
      player.today = { ...player.today, awarded: player.today.awarded + 1 };
      return json({ goal, progress: player.progress, awarded: true, awardedToday: player.today.awarded, awardCap: 5 });
    }
    return json({ error: "not found" }, 404);
  }));
  return { goals, calls };
}

const WALK: Goal = { id: "g1", title: "Утренняя прогулка 20 мин", sphere: "health", xpReward: 10, status: "open", templateId: "seed-walk" };
const READ: Goal = { id: "g2", title: "Прочитать 10 страниц", sphere: "mind", xpReward: 10, status: "open", templateId: "seed-read" };

async function renderApp() {
  const view = render(<App />);
  await screen.findByText(/с отметками из 7/);
  return view;
}

describe("activity aid (spec №2)", () => {
  it("reads minutes, pages, or falls back to a stopwatch", () => {
    expect(activityAid("Утренняя прогулка 20 мин")).toEqual({ kind: "timer", minutes: 20 });
    expect(activityAid("Прочитать 10 страниц")).toEqual({ kind: "pages", pages: 10 });
    expect(activityAid("Позвонить маме")).toEqual({ kind: "stopwatch" });
    expect(clock(65)).toBe("01:05");
    expect(clock(3725)).toBe("1:02:05");
  });
});

describe("empty-day plan and «Сегодня» day (spec №1, R-XP-5)", () => {
  it("offers both seeds after they are done, plus repeated own templates; skips open and locked ones", () => {
    const done = (goal: Goal): Goal => ({ ...goal, status: "done", completedAt: "2026-11-23T08:00:00.000Z" });
    const own: Goal = { id: "c1", title: "Зарядка", sphere: "health", xpReward: 10, status: "done", templateId: "own:o1", completedAt: "2026-11-23T09:00:00.000Z" };
    const art: Goal = { id: "a1", title: "Скетч", sphere: "creativity", xpReward: 10, status: "done", templateId: "own:a0" };
    const chips = planChips([done(WALK), done(READ), own, art], 1);
    // Only done-before templates, newest first; max 3; the locked Мастерская copy is skipped.
    expect(chips.map((chip) => chip.title)).toEqual(["Зарядка", "Утренняя прогулка 20 мин", "Прочитать 10 страниц"]);
    expect(chips.every((chip) => chip.kind === "repeat")).toBe(true);
    expect(chips[1]).toMatchObject({ repeatOf: "g1" });
    // A fresh player without seed goals gets the seed template ids.
    // P6: the work suggestion of the day comes from the rotation (all 7 work templates are never done here).
    const work = SPHERE_TEMPLATES.filter((t) => t.sphere === "career")[workRotation(playerDay(new Date()), 7)]!.id;
    expect(planChips([], 1).map((chip) => [chip.kind, chip.templateId])).toEqual([["new", "seed-walk"], ["new", "seed-read"], ["new", work]]);
    // An open seed is not offered again.
    expect(planChips([WALK, done(READ)], 1).map((chip) => chip.key)).toEqual(["seed-read", work, "finance-spend"]);
  });

  it("counts «Выполнено сегодня» by the Israeli day and keeps tomorrow's copies out of today", () => {
    const night = new Date("2026-11-23T23:30:00.000Z"); // 01:30 on 24.11 in Israel
    const goals: Goal[] = [
      { ...WALK, status: "done", completedAt: "2026-11-23T22:10:00.000Z" }, // 00:10 on 24.11 → today
      { ...READ, status: "done", completedAt: "2026-11-23T21:50:00.000Z" }, // 23:50 on 23.11 → yesterday
      { ...WALK, id: "g3", availableFrom: "2026-11-25" },
    ];
    const board = todayBoard(goals, night);
    expect(board.doneToday).toBe(1);
    expect(board.open).toHaveLength(0);
    expect(board.later.map((row) => row.from)).toEqual(["25.11"]);
    // seed-walk already paid today, but tomorrow's copy is judged tomorrow: no «без XP сегодня» on it.
    expect(board.later[0]!.noXpToday).toBe(false);
  });
});

describe("App: usefulness v1", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("after «Выполнить»: «Повторить завтра?» creates one copy for tomorrow; «Как прошло?» saves felt + note", async () => {
    const api = server([WALK, READ]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" }));
    const sheet = await screen.findByRole("dialog", { name: "«Утренняя прогулка 20 мин» выполнена" });
    expect(within(sheet).getByText("+10 XP")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Да, на завтра" }));
    await within(sheet).findByText(/Поставлено на завтра/);
    expect(api.calls.find((call) => call.method === "POST" && call.url === "/goals")?.body).toEqual({ repeatOf: "g1", forTomorrow: true });
    // Tomorrow's copy is listed under «Завтра», not in today's list.
    await waitFor(() => expect(today.textContent).toContain("Завтра: «Утренняя прогулка 20 мин»"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Было трудно" }));
    fireEvent.change(within(sheet).getByLabelText("Заметка (необязательно)"), { target: { value: "Дождь" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /выполнена/ })).toBeNull());
    expect(api.calls.find((call) => call.url === "/goals/g1/reflection")?.body).toEqual({ felt: "hard", note: "Дождь" });
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    expect(screen.getByRole("region", { name: "Миссии" }).querySelector('[data-mission="g1"]')!.textContent).toContain("Было трудно · Дождь");
  });

  it("«Пропустить» saves nothing; «Сохранить» is off until a feeling is picked", async () => {
    const api = server([WALK]);
    await renderApp();
    fireEvent.click(within(screen.getByRole("complementary", { name: "Сегодня" })).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" }));
    const sheet = await screen.findByRole("dialog", { name: /выполнена/ });
    expect((within(sheet).getByRole("button", { name: "Сохранить" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole("button", { name: "Пропустить" }));
    expect(screen.queryByRole("dialog", { name: /выполнена/ })).toBeNull();
    expect(api.calls.some((call) => call.url.endsWith("/reflection"))).toBe(false);
    expect(api.calls.filter((call) => call.method === "POST" && call.url === "/goals")).toHaveLength(0);
  });

  it("a completion without XP shows the calm limit text and the row says «без XP»", async () => {
    server([WALK], { capped: true, awarded: 5 });
    const { container } = await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    expect(today.textContent).toContain("Можно записать дело без начисления: лимит XP на сегодня исчерпан (5/5).");
    fireEvent.click(within(today).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" }));
    const sheet = await screen.findByRole("dialog", { name: /выполнена/ });
    expect(within(sheet).getByText(/Записано без начисления: лимит XP на сегодня 5\/5/)).toBeTruthy();
    expect(container.querySelector(".toast")?.textContent).toMatch(/лимит XP на сегодня 5\/5/);
    fireEvent.click(within(sheet).getByRole("button", { name: "Пропустить" }));
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    expect(screen.getByRole("region", { name: "Миссии" }).querySelector('[data-mission="g1"]')!.textContent).toContain("без XP · записано");
  });

  it("empty day: a plan chip creates today's copy", async () => {
    const api = server([{ ...WALK, status: "done", completedAt: "2026-11-20T08:00:00.000Z" }]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    expect(today.textContent).toContain("На сегодня дел нет — день свободен.");
    expect(today.querySelector('[data-plan-block="repeat"]')?.textContent).toBe("Можно снова:+ Утренняя прогулка 20 мин");
    expect(today.querySelector('[data-plan-block="new"]')?.textContent).toContain("Можно взять:");
    expect(today.textContent).toContain("Отдых тоже нормален.");
    expect(within(today).getByRole("button", { name: "Все миссии" })).toBeTruthy();
    expect(within(today).getByRole("button", { name: "+ Прочитать 10 страниц" })).toBeTruthy();
    fireEvent.click(within(today).getByRole("button", { name: "+ Утренняя прогулка 20 мин" }));
    await waitFor(() => expect(within(today).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" })).toBeTruthy());
    // A done seed is copied for today (repeatOf); a seed never played would go by templateId (planChips test).
    expect(api.calls.find((call) => call.method === "POST" && call.url === "/goals")?.body).toEqual({ repeatOf: "g1", forTomorrow: false });
    // Today is no longer empty: the plan gives way to the list.
    expect(today.querySelector("[data-plan]")).toBeNull();
  });

  it("«Начать» opens the activity screen; «Не сейчас» keeps the goal open; marking works without the timer", async () => {
    const api = server([WALK, READ]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getByRole("button", { name: "Начать: Утренняя прогулка 20 мин" }));
    let screenSheet = await screen.findByRole("dialog", { name: "Утренняя прогулка 20 мин" });
    expect(screenSheet.getAttribute("data-activity")).toBe("timer");
    expect(within(screenSheet).getByText("20:00")).toBeTruthy();
    expect(within(screenSheet).getByText("Таймер необязателен: отметить можно в любой момент.")).toBeTruthy();
    fireEvent.click(within(screenSheet).getByRole("button", { name: "Не сейчас" }));
    expect(screen.queryByRole("dialog", { name: "Утренняя прогулка 20 мин" })).toBeNull();
    expect(api.calls.some((call) => call.url.endsWith("/complete"))).toBe(false);

    fireEvent.click(within(today).getByRole("button", { name: "Начать: Прочитать 10 страниц" }));
    screenSheet = screen.getByRole("dialog", { name: "Прочитать 10 страниц" });
    expect(screenSheet.getAttribute("data-activity")).toBe("pages");
    fireEvent.click(within(screenSheet).getByRole("button", { name: "Плюс страница" }));
    expect(screenSheet.textContent).toContain("1 / 10");
    fireEvent.click(within(screenSheet).getByRole("button", { name: "Готово — отметить" }));
    await screen.findByRole("dialog", { name: "«Прочитать 10 страниц» выполнена" });
    expect(api.calls.some((call) => call.method === "POST" && call.url === "/goals/g2/complete")).toBe(true);
  });

  it("«Начать» in the Дом place sheet opens the activity screen for its open mission", async () => {
    server([WALK, READ]);
    const { container } = await renderApp();
    fireEvent.click(container.querySelector('.map-node[data-node="home"]')!);
    const sheet = await screen.findByRole("dialog", { name: "Дом" });
    fireEvent.click(within(sheet).getByRole("button", { name: /Начать|Войти/ }));
    expect(screen.getByRole("dialog", { name: "Утренняя прогулка 20 мин" }).getAttribute("data-activity")).toBe("timer");
  });

  it("R-XP-8 in the UI: map Proof explains the locked Мастерская without an upload; locked rows are disabled", async () => {
    server([WALK, { id: "w1", title: "Скетч", sphere: "creativity", xpReward: 10, status: "open" }]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Proof" }));
    const sheet = screen.getByRole("dialog", { name: "Proof: текст к миссии" });
    expect(within(sheet).getByText(/Место «Мастерская» откроется на уровне 2/)).toBeTruthy();
    expect(sheet.querySelector('input[type="file"]')).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "К миссиям" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    const locked = within(view).getByRole("button", { name: "Место «Мастерская» откроется на уровне 2: Скетч" }) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);
    expect(within(view).queryByRole("button", { name: "Proof: Скетч" })).toBeNull();
  });

  it("open missions say «без XP сегодня» once the daily cap is reached (no «+10 XP» promise)", async () => {
    const paid: Goal[] = Array.from({ length: 5 }, (_, i) => ({
      id: `p${i}`, title: `Дело ${i}`, sphere: "career", xpReward: 10, xpGranted: 10, status: "done", completedAt: new Date().toISOString(),
    }));
    server([...paid, { id: "o1", title: "Разобрать стол", sphere: "health", xpReward: 10, status: "open" }], { awarded: 5 });
    await renderApp();
    const row = screen.getByRole("complementary", { name: "Сегодня" }).querySelector('[data-mission="o1"]')!;
    expect(row.textContent).toContain("без XP сегодня");
    expect(row.textContent).not.toContain("+10 XP");
  });

  it("an own mission after 3 own awards and a same-template repeat also say «без XP сегодня»", () => {
    const now = new Date();
    const at = now.toISOString();
    const goals: Goal[] = [
      ...[1, 2, 3].map((i) => ({ id: `s${i}`, title: `Своя ${i}`, sphere: "health", xpReward: 10, xpGranted: 10, status: "done" as const, completedAt: at })),
      { ...WALK, status: "done", completedAt: at, xpGranted: 10 },
      { id: "own4", title: "Своя 4", sphere: "health", xpReward: 10, status: "open" },
      { id: "walk2", title: WALK.title, sphere: "health", xpReward: 10, status: "open", templateId: "seed-walk" },
      { id: "read", title: READ.title, sphere: "mind", xpReward: 10, status: "open", templateId: "seed-read" },
    ];
    const rows = new Map(todayBoard(goals, now, 10).open.map((row) => [row.id, row.noXpToday]));
    expect(rows.get("own4")).toBe(true);
    expect(rows.get("walk2")).toBe(true);
    expect(rows.get("read")).toBe(false);
  });

  it("Миссии: tomorrow's copy is in its own «Завтра» group, not under «Доступны»", async () => {
    server([{ ...WALK, id: "t1", availableFrom: "2099-01-01" }, READ]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    const headings = [...view.querySelectorAll("h3")].map((h) => h.textContent);
    expect(headings).toContain("Завтра");
    const lists = [...view.querySelectorAll("ul.missions")];
    expect(lists[0]!.querySelector('[data-mission="t1"]')).toBeNull();
    expect(lists[1]!.querySelector('[data-mission="t1"]')).not.toBeNull();
  });

  it("«Отменить» after «Да, на завтра» deletes the copy and asks again", async () => {
    const api = server([WALK]);
    await renderApp();
    fireEvent.click(within(screen.getByRole("complementary", { name: "Сегодня" })).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" }));
    const sheet = await screen.findByRole("dialog", { name: /выполнена/ });
    fireEvent.click(within(sheet).getByRole("button", { name: "Да, на завтра" }));
    fireEvent.click(await within(sheet).findByRole("button", { name: "Отменить" }));
    await within(sheet).findByRole("button", { name: "Да, на завтра" });
    const created = api.calls.find((call) => call.method === "POST" && call.url === "/goals")!;
    expect(created).toBeTruthy();
    const deleted = api.calls.filter((call) => call.method === "DELETE");
    expect(deleted).toHaveLength(1);
    expect(api.goals.some((goal) => goal.repeatOf === "g1")).toBe(false);
  });

  it("20 open own missions: the form is off with the calm text; «Удалить» frees a place", async () => {
    const own: Goal[] = Array.from({ length: 20 }, (_, i) => ({ id: `o${i}`, title: `Своя ${i}`, sphere: "career", xpReward: 10, status: "open" }));
    const api = server(own);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    expect(within(view).getByText("Активных своих миссий уже 20. Закрой или удали одну, чтобы добавить новую.")).toBeTruthy();
    fireEvent.change(within(view).getByLabelText("Что сделать"), { target: { value: "Ещё" } });
    expect((within(view).getByRole("button", { name: "Добавить миссию" }) as HTMLButtonElement).disabled).toBe(true);
    // «Удалить» asks first: «Отмена» keeps the mission, nothing is sent.
    fireEvent.click(within(view).getByRole("button", { name: "Удалить: Своя 0" }));
    expect(within(view).getByText("Удалить миссию?")).toBeTruthy();
    fireEvent.click(within(view).getByRole("button", { name: "Отмена" }));
    expect(within(view).queryByText("Удалить миссию?")).toBeNull();
    expect(api.calls.some((call) => call.method === "DELETE")).toBe(false);
    fireEvent.click(within(view).getByRole("button", { name: "Удалить: Своя 0" }));
    fireEvent.click(within(view).getByRole("button", { name: "Да, удалить" }));
    await waitFor(() => expect(view.querySelector('[data-own-full="true"]')).toBeNull());
    expect(api.calls.some((call) => call.method === "DELETE" && call.url === "/goals/o0")).toBe(true);
    expect((within(view).getByRole("button", { name: "Добавить миссию" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("activity: «Запустить таймер» is the main button and nothing starts by itself; pages say «Цель достигнута»", async () => {
    server([WALK, READ]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getByRole("button", { name: "Начать: Утренняя прогулка 20 мин" }));
    const walk = screen.getByRole("dialog", { name: "Утренняя прогулка 20 мин" });
    const start = within(walk).getByRole("button", { name: "Запустить таймер" });
    expect(start.className).toContain("activity__start");
    expect(start.className).not.toContain("lx-btn--secondary");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(within(walk).getByText("20:00")).toBeTruthy();
    fireEvent.click(within(walk).getByRole("button", { name: "Не сейчас" }));
    fireEvent.click(within(today).getByRole("button", { name: "Начать: Прочитать 10 страниц" }));
    const read = screen.getByRole("dialog", { name: "Прочитать 10 страниц" });
    for (let i = 0; i < 9; i += 1) fireEvent.click(within(read).getByRole("button", { name: "Плюс страница" }));
    expect(within(read).queryByText("Цель достигнута")).toBeNull();
    fireEvent.click(within(read).getByRole("button", { name: "Плюс страница" }));
    expect(within(read).getByText("Цель достигнута")).toBeTruthy();
    fireEvent.click(within(read).getByRole("button", { name: "Плюс страница" }));
    expect(read.textContent).toContain("11 / 10");
    expect(within(read).getByText("Цель достигнута")).toBeTruthy();
  });

  it("locked Мастерская: 50 XP a day pace, and a caption for the disabled «Войти»; Proof explains itself", async () => {
    server([WALK], { level: 2 });
    const view = await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Proof" }));
    expect(screen.getByText("Proof — фото того, что сделано своими руками. Оно попадёт в галерею.")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    view.unmount();
    server([WALK]);
    const fresh = await renderApp();
    fireEvent.click(fresh.container.querySelector('.map-node[data-node="workshop"]')!);
    const sheet = await screen.findByRole("dialog", { name: "Мастерская" });
    // A fresh player needs 100 XP: at most 50 a day, so honestly 2–3 days (1–2 once 50 XP are in).
    expect(within(sheet).getByText("За день можно получить до 50 XP, поэтому обычно это 2–3 дня.")).toBeTruthy();
    expect(within(sheet).getByText("Войти можно с уровня 2")).toBeTruthy();
  });

  it("Ресурсы: all 8 spheres; the empty ones are dimmed with a hint where they grow", async () => {
    server([WALK], { xpBySphere: { health: 20, mind: 10 } });
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Ресурсы" }));
    const rows = document.querySelectorAll(".bars li");
    expect(rows.length).toBe(8);
    expect(document.querySelectorAll(".bars li.is-zero").length).toBe(6);
    const health = document.querySelector('[data-sphere="health"]')!;
    expect(health.classList.contains("is-zero")).toBe(false);
    expect(health.querySelector(".bars__hint")).toBeNull();
    const park = document.querySelector('[data-sphere="spirit"]')!;
    expect(park.querySelector(".bars__hint")?.textContent).toBe("Растёт от миссий в месте «Парк»: тишина, прогулка без телефона. Место откроется на уровне 2.");
    expect(document.querySelector('[data-sphere="finance"] .bars__hint')?.textContent).toBe("Растёт от миссий без места на карте, например «Записать траты за день». Добавить можно во вкладке «Миссии».");
  });

  it("sphereRows: «Работа и карьера» first (P5), then the domain order, 0 for missing, the lock note disappears once the place is open", () => {
    const rows = sphereRows({ creativity: 15 }, 2);
    expect(rows.map((row) => row.id)).toEqual(["career", "health", "mind", "finance", "relationships", "creativity", "spirit", "community"]);
    expect(rows[0]!.name).toBe("Работа и карьера");
    expect(rows.find((row) => row.id === "creativity")).toMatchObject({ xp: 15, zero: false, hint: null });
    expect(rows.find((row) => row.id === "spirit")?.hint).toBe("Растёт от миссий в месте «Парк»: тишина, прогулка без телефона.");
    expect(sphereHint("community", 2)).toBe("Растёт от миссий в месте «Центр LEVEX»: помощь другим. Место откроется на уровне 4.");
    expect(sphereHint("health", 1)).toBe("Растёт от миссий в месте «Дом»: прогулка, зарядка, сон.");
  });

  it("Ресурсы and Профиль have clear empty states", async () => {
    server([WALK]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Ресурсы" }));
    expect(document.querySelector('[data-empty="resources"]')?.textContent).toBe("Сферы заполнятся после первой миссии.");
    expect(document.querySelector('[data-empty="resources"] img')?.getAttribute("src")).toMatch(/\/art\/scene17\/(static\/)?empty_resources(_static)?\.svg$/);
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    expect(document.querySelector('[data-empty="gallery"]')?.textContent).toMatch(/Галерея пока пуста.*уровне 2/s);
  });
});

describe("placeless sphere missions (Карьера, Финансы, Отношения)", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("each template brings its own aid: a timer, steps or (P5 «Закончить один небольшой рабочий кусок») a stopwatch", () => {
    expect(activityAid("25 минут над важной задачей", "career-focus")).toEqual({ kind: "timer", minutes: 25 });
    const steps = activityAid("Записать траты за день", "finance-spend");
    expect(steps.kind).toBe("steps");
    for (const t of SPHERE_TEMPLATES) expect(activityAid(t.title, t.id)).toEqual(t.aid);
    expect(SPHERE_TEMPLATES.filter((t) => t.aid.kind === "stopwatch").map((t) => t.id)).toEqual(["career-finish"]);
  });

  it("placelessBoard: open today → «open», gave XP today → «noXp», otherwise «add»", () => {
    const now = new Date("2026-11-24T08:00:00.000Z");
    const goals: Goal[] = [
      { id: "a", title: "Проверить одну подписку", sphere: "finance", xpReward: 10, status: "open", templateId: "finance-sub" },
      { id: "b", title: "Поблагодарить кого-то", sphere: "relationships", xpReward: 10, status: "done", templateId: "rel-thanks", completedAt: "2026-11-24T07:00:00.000Z", xpGranted: 10 },
    ];
    const board = placelessBoard(goals, now);
    expect(board.map((group) => group.name)).toEqual(["Работа и карьера", "Финансы", "Отношения"]);
    const state = (id: string) => board.flatMap((group) => group.rows).find((row) => row.template.id === id)!.state;
    expect(state("finance-sub")).toBe("open");
    expect(state("rel-thanks")).toBe("noXp");
    expect(state("career-focus")).toBe("add");
  });

  it("Миссии tab at level 1: 13 placeless missions (7 work ones first); adding one sends only the template id and shows its sphere", async () => {
    const api = server([WALK, READ], { level: 1 });
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    const block = within(view).getByRole("region", { name: "Без места на карте" });
    expect(block.querySelectorAll("[data-template]")).toHaveLength(13);
    expect(block.querySelector(".placeless__group")?.getAttribute("data-sphere")).toBe("career");
    expect(block.querySelector(".placeless__name")?.textContent).toBe("Работа и карьера");
    fireEvent.click(within(block).getByRole("button", { name: "Добавить: Записать траты за день" }));
    await waitFor(() => expect(within(block).getByRole("button", { name: "Записать траты за день: уже в списке" })).toBeTruthy());
    const post = api.calls.find((call) => call.method === "POST" && call.url === "/goals")!;
    expect(post.body).toEqual({ templateId: "finance-spend" });
    const row = view.querySelector(`[data-mission="${api.goals.at(-1)!.id}"]`)!;
    expect(row.textContent).toContain("Финансы");
    expect(row.querySelector(".mission__icon img")?.getAttribute("src")).toBe("/map/sp_finance.svg");
    // scene18 B2: a mission without a map place says «где угодно» and has the anywhere card style.
    expect(row.querySelector(".mission__meta")?.textContent).toMatch(/^Финансы · где угодно · доступна/);
    expect(row.classList.contains("is-anywhere-b")).toBe(true);
  });

  it("«Начать» on a finance mission: steps, no amounts, and «Готово — отметить» closes it with +10 XP", async () => {
    const spend: Goal = { id: "f1", title: "Записать траты за день", sphere: "finance", xpReward: 10, status: "open", templateId: "finance-spend" };
    const api = server([spend]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getByRole("button", { name: "Начать: Записать траты за день" }));
    const sheet = screen.getByRole("dialog", { name: "Записать траты за день" });
    expect(sheet.textContent).toContain("Занятие · Финансы");
    expect(sheet.querySelector('[data-no-amounts="true"]')?.textContent).toBe("Суммы в игре не нужны и нигде не сохраняются.");
    expect(sheet.querySelector("input[type=number]")).toBeNull();
    const boxes = within(sheet).getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    for (const box of boxes) fireEvent.click(box);
    expect(within(sheet).getByText("Все шаги пройдены")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(document.querySelector(".after")).toBeTruthy());
    const complete = api.calls.find((call) => call.url === "/goals/f1/complete")!;
    expect(complete.body ?? {}).toEqual({});
    expect(api.goals[0]).toMatchObject({ status: "done", xpGranted: 10 });
  });

  it("P5: «Закончить один небольшой рабочий кусок» has «Начать» with an optional stopwatch; work shows as «Работа и карьера»", async () => {
    const piece: Goal = { id: "w1", title: "Закончить один небольшой рабочий кусок", sphere: "career", xpReward: 10, status: "open", templateId: "career-finish" };
    const api = server([piece]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    const row = today.querySelector('[data-mission="w1"]')!;
    expect(row.querySelector(".mission__meta")?.textContent).toMatch(/^Работа и карьера · где угодно · доступна/);
    fireEvent.click(within(today).getByRole("button", { name: "Начать: Закончить один небольшой рабочий кусок" }));
    const sheet = screen.getByRole("dialog", { name: "Закончить один небольшой рабочий кусок" });
    expect(sheet.getAttribute("data-activity") ?? sheet.querySelector("[data-activity]")?.getAttribute("data-activity")).toBe("stopwatch");
    expect(sheet.textContent).toContain("Занятие · Работа и карьера");
    expect(sheet.textContent).toContain("Секундомер необязателен: отметить можно в любой момент.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(api.goals[0]).toMatchObject({ status: "done", xpGranted: 10 }));
  });

  it("P6 (T-4): an own mission with no time in the title has «Начать» with an optional stopwatch", async () => {
    const own: Goal = { id: "o1", title: "Позвонить в банк", sphere: "health", xpReward: 10, status: "open" };
    server([own]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getByRole("button", { name: "Начать: Позвонить в банк" }));
    expect(screen.getByRole("dialog", { name: "Позвонить в банк" }).getAttribute("data-activity")).toBe("stopwatch");
  });

  it("plan: new missions come from the spheres with the least XP, one per sphere, max 3", () => {
    const now = new Date("2026-11-24T08:00:00.000Z");
    const chips = planChips([], 1, now, { health: 20, mind: 10, career: 30 });
    expect(chips.map((chip) => chip.templateId)).toEqual(["finance-spend", "rel-write", "seed-read"]);
    expect(chips.every((chip) => chip.kind === "new")).toBe(true);
    // A bigger limit cycles the spheres again in the same order.
    expect(planChips([], 1, now, { health: 20, mind: 10, career: 30 }, 6).map((chip) => chip.templateId))
      .toEqual(["finance-spend", "rel-write", "seed-read", "seed-walk", "career-finish", "finance-sub"]);
  });

  it("P6: the work suggestion rotates by player day over all work templates — deterministic, no randomness", () => {
    const workIds = SPHERE_TEMPLATES.filter((t) => t.sphere === "career").map((t) => t.id);
    const workOf = (iso: string, goals: Goal[] = []) => planChips(goals, 1, new Date(iso), { health: 50, mind: 50 }).find((chip) => chip.sphere === "career" && chip.kind === "new")?.templateId;
    // Seven days in a row (08:00 UTC = 10:00 in Israel) give seven different work templates, so the P5 ones come up too.
    const week = Array.from({ length: 7 }, (_, i) => workOf(`2026-11-${String(23 + i).padStart(2, "0")}T08:00:00.000Z`));
    expect(new Set(week)).toEqual(new Set(workIds));
    for (const id of ["career-inbox", "career-meeting", "career-finish", "career-wrapup"]) expect(week).toContain(id);
    // Same day → same answer (no Math.random); the day changes at midnight in Israel, not UTC.
    expect(workOf("2026-11-24T08:00:00.000Z")).toBe(workOf("2026-11-24T20:00:00.000Z"));
    expect(workOf("2026-11-24T21:30:00.000Z")).toBe(workOf("2026-11-24T08:00:00.000Z")); // 23:30 in Israel
    expect(workOf("2026-11-24T22:30:00.000Z")).toBe(workOf("2026-11-25T08:00:00.000Z")); // 00:30 on 25.11 in Israel
    expect(workRotation("2026-11-24", 7)).toBe(5);
    expect(workOf("2026-11-24T08:00:00.000Z")).toBe("career-finish");
    // Done work templates leave the rotation; the rest still take turns.
    const doneGoal = (templateId: string): Goal => ({ id: templateId, title: templateId, sphere: "career", xpReward: 10, status: "done", templateId, completedAt: "2026-11-20T08:00:00.000Z", xpGranted: 10 });
    const left = workIds.filter((id) => id !== "career-finish");
    const week2 = Array.from({ length: 6 }, (_, i) => workOf(`2026-11-${String(23 + i).padStart(2, "0")}T08:00:00.000Z`, [doneGoal("career-finish")]));
    expect(week2.every((id) => left.includes(id!))).toBe(true);
    expect(new Set(week2).size).toBe(6);
  });

  it("plan: repeats that can still give XP first, then new ones, then repeats «без XP сегодня»; never more than 3", () => {
    const now = new Date("2026-11-24T08:00:00.000Z");
    const g = (id: string, templateId: string, title: string, sphere: string, completedAt: string): Goal =>
      ({ id, title, sphere, xpReward: 10, status: "done", templateId, completedAt, xpGranted: 10 });
    const todaySpend = g("t", "finance-spend", "Записать траты за день", "finance", "2026-11-24T07:00:00.000Z");
    const oldCall = g("c", "rel-call", "Позвонить родным или другу", "relationships", "2026-11-20T07:00:00.000Z");
    const chips = planChips([todaySpend, oldCall], 1, now, {});
    // The rewarded repeat (finance-spend) goes after the new ones and is cut by the cap of 3.
    expect(chips.map((chip) => [chip.kind, chip.key])).toEqual([["repeat", "rel-call"], ["new", "seed-walk"], ["new", "seed-read"]]);
    // With room for it, it comes last and is marked.
    const wide = planChips([todaySpend, oldCall], 1, now, {}, 20);
    expect(wide.at(-1)).toMatchObject({ kind: "repeat", key: "finance-spend", noXpToday: true });
    expect(wide.slice(1, -1).every((chip) => chip.kind === "new")).toBe(true);
    expect(wide[0]!.noXpToday).toBeUndefined();
    // Placeless repeats go by templateId (no copy of an old goal needed).
    expect(chips[0]).toMatchObject({ templateId: "rel-call" });
    expect(chips[0]!.repeatOf).toBeUndefined();
    // Four repeats: only the first three are shown, and no «Можно взять» at all.
    const four = ["career-focus", "career-plan", "rel-thanks", "finance-sub"].map((id, i) =>
      g(`r${i}`, id, id, "career", `2026-11-2${i}T07:00:00.000Z`));
    const top = planChips(four, 1, now, {});
    expect(top).toHaveLength(3);
    expect(top.every((chip) => chip.kind === "repeat")).toBe(true);
    expect(top.map((chip) => chip.key)).toEqual(["finance-sub", "rel-thanks", "career-plan"]);
  });

  it("planBlocks keeps the order: «Можно снова» · «Можно взять» · «Можно снова» (без XP сегодня)", () => {
    const chip = (key: string, kind: "repeat" | "new", noXpToday?: boolean) => ({ key, title: key, place: null, kind, ...(noXpToday ? { noXpToday } : {}) });
    const blocks = planBlocks([chip("a", "repeat"), chip("b", "new"), chip("c", "repeat", true)]);
    expect(blocks.map((block) => [block.kind, block.chips.map((c) => c.key)])).toEqual([["repeat", ["a"]], ["new", ["b"]], ["repeat", ["c"]]]);
  });

  it("plan: a repeat already rewarded today is shown after the new ones with «без XP сегодня»", async () => {
    // Every new template is done on an earlier day except one, so the plan has room for the rewarded repeat.
    const old = "2026-11-01T07:00:00.000Z";
    const nowIso = new Date().toISOString();
    const all = [...SEED_TEMPLATES_FOR_TEST, ...SPHERE_TEMPLATES];
    const goals: Goal[] = all
      .filter((t) => t.id !== "rel-thanks")
      .map((t, i) => ({ id: `d${i}`, title: t.title, sphere: t.sphere, xpReward: 10, status: "open" as const, templateId: t.id }));
    // Keep these open so they are not offered; the two below are done.
    const rewardedToday: Goal = { id: "rt", title: "Записать траты за день", sphere: "finance", xpReward: 10, status: "done", templateId: "finance-spend", completedAt: nowIso, xpGranted: 10 };
    const doneLongAgo: Goal = { id: "la", title: "Позвонить родным или другу", sphere: "relationships", xpReward: 10, status: "done", templateId: "rel-call", completedAt: old, xpGranted: 10 };
    const plan = planChips([...goals.filter((g) => g.templateId !== "finance-spend" && g.templateId !== "rel-call"), rewardedToday, doneLongAgo], 1, new Date());
    expect(plan.map((c) => [c.kind, c.key, c.noXpToday ?? false])).toEqual([
      ["repeat", "rel-call", false], ["new", "rel-thanks", false], ["repeat", "finance-spend", true],
    ]);
  });

  it("App: an empty day hides an empty block («Можно взять» only for a fresh plan)", async () => {
    server([]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    expect(today.querySelector('[data-plan-block="repeat"]')).toBeNull();
    expect(today.querySelectorAll('[data-plan-block="new"] [data-plan]')).toHaveLength(3);
  });

  it("finance note placeholder does not invite amounts; others stay neutral", () => {
    expect(notePlaceholder("finance")).toBe("Что запомнилось? (без сумм)");
    expect(notePlaceholder("career")).toBe("Что запомнилось?");
    expect(notePlaceholder(undefined)).toBe("Что запомнилось?");
  });
});

describe("honest XP labels at the caps (R-XP-6 / R-XP-7)", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const nowIso = () => new Date().toISOString();
  const doneToday = (id: string, templateId: string | undefined, title = id): Goal => ({
    id, title, sphere: "health", xpReward: 10, status: "done", completedAt: nowIso(), xpGranted: 10, ...(templateId ? { templateId } : {}),
  });
  /** 5 awards today: the two seeds plus three placeless templates. */
  const fiveToday = (): Goal[] => [
    doneToday("s1", "seed-walk", "Утренняя прогулка 20 мин"),
    doneToday("s2", "seed-read", "Прочитать 10 страниц"),
    doneToday("t1", "career-focus"),
    doneToday("t2", "finance-sub"),
    doneToday("t3", "rel-call"),
  ];
  const ownOpen: Goal = { id: "o1", title: "Разобрать стол", sphere: "health", xpReward: 10, status: "open" };
  const tplOpen: Goal = { id: "o2", title: "Поблагодарить кого-то", sphere: "relationships", xpReward: 10, status: "open", templateId: "rel-thanks" };

  it("shared helper: «+10 XP» or «без XP сегодня»; a template probe follows the same rules", () => {
    expect(xpPromiseLabel(false, 10)).toBe("+10 XP");
    expect(xpPromiseLabel(true, 10)).toBe("без XP сегодня");
    const ledger = dailyLedger(fiveToday(), new Date());
    expect(templateNoXpReason("rel-write", ledger)).toBe("daily_cap");
    expect(templateNoXpReason(null, ledger)).toBe("daily_cap");
    const two = dailyLedger(fiveToday().slice(0, 2), new Date());
    expect(templateNoXpReason("rel-write", two)).toBeNull();
    expect(templateNoXpReason("seed-walk", two)).toBe("template_already_awarded");
  });

  it("at 5/5 no «+10 XP» is promised anywhere: «Сегодня», Миссии list, «Без места на карте», place sheet", async () => {
    server([...fiveToday(), ownOpen, tplOpen], { awarded: 5 });
    const { container } = await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    expect(today.textContent).not.toContain("+10 XP");
    expect(within(today).getAllByText("без XP сегодня").length).toBeGreaterThanOrEqual(2);
    fireEvent.click(container.querySelector('.map-node[data-node="home"]')!);
    const sheet = await screen.findByRole("dialog");
    // Done rows state what they gave («+10 XP получено»); open ones must not promise «+10 XP».
    expect(sheet.textContent).toContain("+10 XP получено");
    expect(sheet.textContent!.replace(/\+10 XP получено/g, "")).not.toMatch(/\+10 XP/);
    expect(sheet.textContent).toContain("без XP сегодня");
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    expect(view.textContent!.replace(/\+10 XP получено/g, "")).not.toContain("+10 XP");
    const block = within(view).getByRole("region", { name: "Без места на карте" });
    const write = within(block).getByRole("button", { name: "Добавить: Написать близкому человеку" });
    expect(write.textContent).toContain("без XP сегодня");
    expect(block.querySelector('[data-capped="true"]')?.textContent).toContain("Сегодня лимит XP уже набран");
    // The whole page: no «+10 XP» promise left (done rows say «+10 XP получено», which is a fact, not a promise).
    expect(document.body.textContent!.replace(/\+10 XP получено/g, "")).not.toContain("+10 XP");
  });

  it("own cap 3/3: own missions say «без XP сегодня», templates still promise «+10 XP»", async () => {
    const own = ["А", "Б", "В"].map((title, i) => doneToday(`own${i}`, undefined, title));
    server([...own, ownOpen, tplOpen], { awarded: 3 });
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    const row = (id: string) => today.querySelector(`[data-mission="${id}"] .mission__xp`)?.textContent;
    expect(row("o1")).toBe("без XP сегодня");
    expect(row("o2")).toBe("+10 XP");
  });

  it("plan at the cap: plain recency for repeats (no with/without XP split), every button «без XP сегодня»", () => {
    const now = new Date();
    const earlier = (id: string, templateId: string, title: string, iso: string): Goal =>
      ({ id, title, sphere: "relationships", xpReward: 10, status: "done", templateId, completedAt: iso, xpGranted: 10 });
    // rel-write was done long ago (could give XP on a normal day), the five today are capped.
    const goals = [...fiveToday(), earlier("w", "rel-write", "Написать близкому человеку", "2026-11-01T07:00:00.000Z")];
    const chips = planChips(goals, 1, now, {}, 10);
    expect(chips.every((chip) => chip.noXpToday)).toBe(true);
    const repeats = chips.filter((chip) => chip.kind === "repeat");
    // Newest first, rel-write (oldest) last among repeats — not pulled ahead as «can still give XP».
    expect(repeats.at(-1)!.key).toBe("rel-write");
    expect(chips.findIndex((chip) => chip.kind === "new")).toBe(repeats.length);
    expect(planChips(goals, 1, now)).toHaveLength(3);
  });

  it("App plan at the cap: buttons are marked «без XP сегодня» and there is one «Можно снова» block", async () => {
    server(fiveToday(), { awarded: 5 });
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    // cycle2 P-C5: five records today — the plan opens under «Ещё идеи».
    fireEvent.click(within(today).getByRole("button", { name: "Ещё идеи" }));
    const chips = today.querySelectorAll("[data-plan]");
    expect(chips).toHaveLength(3);
    for (const chip of chips) expect(chip.textContent).toContain("без XP сегодня");
    expect(today.querySelectorAll('[data-plan-block="repeat"]')).toHaveLength(1);
  });
});

describe("scene17/18 UI: B2 «где угодно», empty states, «Свои миссии», assistant hint", () => {
  beforeEach(() => {
    vi.useRealTimers();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const nowIso = () => new Date().toISOString();
  const SPEND: Goal = { id: "f1", title: "Записать траты за день", sphere: "finance", xpReward: 10, status: "open", templateId: "finance-spend" };
  const ownDone = (i: number): Goal => ({ id: `od${i}`, title: `Своя готовая ${i}`, sphere: "health", xpReward: 10, status: "done", completedAt: nowIso(), xpGranted: 10 });

  it("«Где угодно» chip (globe only there) shows just the missions without a map place, in the B2 layout", async () => {
    server([WALK, SPEND]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    const chip = within(view).getByRole("button", { name: "Где угодно" });
    expect(chip.querySelector("img")?.getAttribute("src")).toBe("/art/scene18/ic_anywhere_a_glyph.svg");
    // Variants A and B are history: no ic_anywhere_a.svg / ic_anywhere_b.svg / .is-anywhere in the DOM.
    expect(document.querySelector('img[src$="ic_anywhere_a.svg"], img[src$="ic_anywhere_b.svg"], .is-anywhere, .lx-anywhere')).toBeNull();
    expect(view.querySelectorAll(".mission img[src*='anywhere']")).toHaveLength(0);
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    const open = within(view).getByRole("heading", { name: "Доступны" }).nextElementSibling!;
    expect(open.querySelector('[data-mission="g1"]')).toBeNull();
    const row = open.querySelector('[data-mission="f1"]')!;
    expect(row.className).toContain("is-b2");
    expect(row.className).toContain("is-anywhere-b");
    expect(row.querySelector(".lx-sp img")?.getAttribute("src")).toBe("/map/sp_finance.svg");
    expect(row.querySelector(".mission__meta")?.textContent).toBe("Финансы · где угодно · доступна · +10 XP");
    // The «Без места на карте» catalog stays under the anywhere filter.
    expect(within(view).getByRole("region", { name: "Без места на карте" })).toBeTruthy();
    fireEvent.click(within(view).getByRole("button", { name: "Все" }));
    expect(view.querySelector('[data-mission="g1"] .mission__meta')?.textContent).toBe("Здоровье · Дом · доступна · +10 XP");
    expect(view.querySelector('[data-mission="g1"]')?.className).not.toContain("is-anywhere-b");
  });

  it("empty states: day (art + one line, plan below), own missions «0 из 20», Ресурсы", async () => {
    server([{ ...WALK, status: "done", completedAt: "2026-11-01T08:00:00.000Z", xpGranted: 10 }]);
    await renderApp();
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    const empty = today.querySelector('.lx-empty[data-art="empty_day"]')!;
    expect(empty.querySelector(".lx-empty__line")?.textContent).toBe("На сегодня дел нет — день свободен.");
    expect(empty.querySelector("img")?.getAttribute("src")).toMatch(/\/art\/scene17\/(static\/)?empty_day(_static)?\.svg$/);
    // The plan chips stay below the art.
    expect(empty.compareDocumentPosition(today.querySelector("[data-plan]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const own = screen.getByRole("region", { name: "Свои миссии" });
    expect(own.querySelector(".own-missions__count")?.textContent).toBe("Новых: 0 из 20");
    expect(own.querySelector('[data-empty="own"] .lx-empty__line')?.textContent).toBe("Своих миссий пока нет.");
    fireEvent.click(screen.getByRole("button", { name: "Ресурсы" }));
    expect(document.querySelector('.lx-empty[data-empty="resources"] .lx-empty__line')?.textContent).toBe("Сферы заполнятся после первой миссии.");
  });

  it("«Свои миссии»: counter of open own ones, trash only on open rows, violet «Да, удалить» sends DELETE /goals/:id", async () => {
    const mine: Goal[] = [
      { id: "o1", title: "Зарядка 10 мин", sphere: "health", xpReward: 10, status: "open" },
      { id: "o2", title: "Разобрать стол", sphere: "health", xpReward: 10, status: "open" },
      ownDone(1),
      { id: "old", title: "Старая своя", sphere: "health", xpReward: 10, status: "done", completedAt: "2026-10-01T08:00:00.000Z", xpGranted: 10 },
    ];
    const api = server([WALK, ...mine]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    const own = within(view).getByRole("region", { name: "Свои миссии" });
    // Above the «Новая миссия» form.
    expect(own.compareDocumentPosition(within(view).getByRole("form", { name: "Новая миссия" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(own.querySelector(".own-missions__count")?.textContent).toBe("Новых: 2 из 20");
    expect([...own.querySelectorAll("[data-mission]")].map((row) => row.getAttribute("data-mission"))).toEqual(["o1", "o2", "od1"]);
    expect(own.querySelector('[data-mission="od1"] .mission__trash')).toBeNull();
    expect(own.querySelector('[data-mission="od1"] .mission__meta')?.textContent).toBe("Дом · выполнена · +10 XP получено");
    expect(own.querySelector('[data-mission="o1"] .mission__meta')?.textContent).toBe("Дом · доступна · +10 XP");
    expect(own.querySelector('[data-mission="o1"] .mission__trash img')?.getAttribute("src")).toBe("/art/scene17/ic_trash.svg");
    // The B2 list cards keep «Выполнить» and no trash: deleting lives in «Свои миссии».
    const list = within(view).getByRole("heading", { name: "Доступны" }).nextElementSibling!;
    expect(list.querySelector('[data-mission="o1"] .mission__trash')).toBeNull();
    expect(list.querySelector('[data-mission="g1"] .mission__trash')).toBeNull();
    expect(within(list as HTMLElement).getByRole("button", { name: "Выполнить: Зарядка 10 мин" })).toBeTruthy();
    fireEvent.click(within(own).getByRole("button", { name: "Удалить: Разобрать стол" }));
    const confirm = within(own).getByRole("group", { name: "Удалить «Разобрать стол»?" });
    const yes = within(confirm).getByRole("button", { name: "Да, удалить" });
    expect(yes.className).toContain("is-confirm");
    expect(yes.className).not.toContain("is-danger");
    expect(own.querySelector('[data-mission="o2"]')?.className).toContain("is-confirming");
    fireEvent.click(yes);
    await waitFor(() => expect(own.querySelector('[data-mission="o2"]')).toBeNull());
    expect(api.calls.some((call) => call.method === "DELETE" && call.url === "/goals/o2")).toBe(true);
    expect(own.querySelector(".own-missions__count")?.textContent).toBe("Новых: 1 из 20");
  });

  it("«Свои миссии» lists only missions the player created: no template / catalog / seed missions, even done today", async () => {
    const today = nowIso();
    const goals: Goal[] = [
      { id: "tpl", title: "Написать близкому человеку", sphere: "relationships", xpReward: 10, status: "done", completedAt: today, xpGranted: 10, templateId: "rel-write" },
      // Same title + sphere as the catalog mission but without templateId (only possible through the API).
      { id: "dup", title: "Написать близкому человеку", sphere: "relationships", xpReward: 10, status: "done", completedAt: today, xpGranted: 10 },
      { ...WALK, status: "done", completedAt: today, xpGranted: 10 },
      { id: "o1", title: "Зарядка 10 мин", sphere: "health", xpReward: 10, status: "done", completedAt: today, xpGranted: 10 },
      { id: "o2", title: "Разобрать стол", sphere: "health", xpReward: 10, status: "open" },
      { id: "o1r", title: "Зарядка 10 мин", sphere: "health", xpReward: 10, status: "open", templateId: "own:o1", repeatOf: "o1", availableFrom: "2099-01-01" },
    ];
    expect(ownBoard(goals).rows.map((row) => row.id)).toEqual(["o2", "o1r", "o1"]);
    expect(ownBoard(goals).count).toBe(1);
    // P1 (S-3): the «Повторить завтра» copy is listed but not in the 20 limit.
    expect(ownBoard(goals).repeats).toBe(1);
    expect(ownBoard(goals).rows.map((row) => row.repeat)).toEqual([false, true, false]);
    server(goals);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const own = screen.getByRole("region", { name: "Свои миссии" });
    expect([...own.querySelectorAll("[data-mission]")].map((row) => row.getAttribute("data-mission"))).toEqual(["o2", "o1r", "o1"]);
    expect(own.textContent).not.toContain("Написать близкому человеку");
    expect(own.textContent).not.toContain("Утренняя прогулка");
    expect(own.querySelector(".own-missions__count")?.textContent).toBe("Новых: 1 из 20");
  });

  it("hint «Помощник» on an empty day: robot_hint_left, no tap marker; × hides it until the next player day", async () => {
    server([{ ...WALK, status: "done", completedAt: "2026-11-01T08:00:00.000Z", xpGranted: 10 }]);
    const view = await renderApp();
    await waitFor(() => expect(document.querySelector('[data-hint="empty_day"]')).not.toBeNull());
    const hint = document.querySelector('[data-hint="empty_day"]')!;
    expect(hint.querySelector(".lx-hint__meta")?.textContent).toBe("Помощник");
    expect(hint.querySelector(".lx-hint__txt")?.textContent).toBe("Можно повторить миссию из плана дня.");
    const robot = document.querySelector(".map-robot img")!;
    expect(robot.getAttribute("src")).toMatch(/\/art\/scene17\/(static\/)?robot_hint_left(_static)?\.svg$/);
    expect(document.querySelector(".map-robot__marker")).toBeNull();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
    expect(localStorage.getItem("levex.hint.empty_day")).toBe(today);
    fireEvent.click(within(hint as HTMLElement).getByRole("button", { name: "Скрыть до завтра" }));
    expect(document.querySelector("[data-hint]")).toBeNull();
    expect(document.querySelector(".map-robot img")?.getAttribute("src")).toMatch(/robot_idle/);
    // Same player day after a reload: not again.
    view.unmount();
    await renderApp();
    expect(document.querySelector("[data-hint]")).toBeNull();
    // Next player day: the hint may show once more.
    cleanup();
    localStorage.setItem("levex.hint.empty_day", "2000-01-01");
    await renderApp();
    expect(document.querySelector('[data-hint="empty_day"]')).not.toBeNull();
  });

  it("hint after own missions 3/3 with XP: the calm text, once a day; nothing on a normal day", async () => {
    server([WALK, ownDone(1), ownDone(2), ownDone(3)]);
    const view = await renderApp();
    const hint = document.querySelector('[data-hint="own_cap"]')!;
    expect(hint.querySelector(".lx-hint__txt")?.textContent).toBe("Свои миссии с XP на сегодня есть. Дальше они запишутся без XP.");
    expect(hint.getAttribute("role")).toBe("status");
    view.unmount();
    await renderApp();
    expect(document.querySelector("[data-hint]")).toBeNull();
    cleanup();
    localStorage.clear();
    server([WALK, ownDone(1), ownDone(2)]);
    await renderApp();
    expect(document.querySelector("[data-hint]")).toBeNull();
  });
});

describe("P6 focus minutes from «Начать»", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  function clockAt(start: number) {
    let t = start;
    vi.spyOn(Date, "now").mockImplementation(() => t);
    return (seconds: number) => { t = start + seconds * 1000; };
  }
  const startScreen = async (title: string) => {
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getByRole("button", { name: `Начать: ${title}` }));
    return screen.getByRole("dialog", { name: title });
  };
  const completeBody = (api: ReturnType<typeof server>, id: string) => api.calls.find((call) => call.url === `/goals/${id}/complete`);

  it("a finished timer sends its whole minutes (a countdown counts up to its length); the screen says what goes to the journal", async () => {
    const api = server([WALK]);
    await renderApp();
    const sheet = await startScreen(WALK.title);
    const set = clockAt(1_800_000_000_000);
    fireEvent.click(within(sheet).getByRole("button", { name: "Запустить таймер" }));
    set(25 * 60); // ran past the 20 minutes
    fireEvent.click(within(sheet).getByRole("button", { name: "Пауза" }));
    expect(sheet.querySelector(".activity__focus")?.textContent).toBe("В журнал запишется: 20 мин фокуса");
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(completeBody(api, "g1")).toBeTruthy());
    expect(completeBody(api, "g1")!.body).toEqual({ focusMinutes: 20 });
    expect(api.goals[0]).toMatchObject({ status: "done", xpGranted: 10, focusMinutes: 20 });
  });

  it("a stopwatch on an own mission sends minutes rounded down, also while still running", async () => {
    const own: Goal = { id: "o1", title: "Написать отчёт", sphere: "health", xpReward: 10, status: "open" };
    const api = server([own]);
    await renderApp();
    const sheet = await startScreen("Написать отчёт");
    const set = clockAt(1_800_000_000_000);
    fireEvent.click(within(sheet).getByRole("button", { name: "Запустить секундомер" }));
    set(12 * 60 + 59);
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(completeBody(api, "o1")).toBeTruthy());
    expect(completeBody(api, "o1")!.body).toEqual({ focusMinutes: 12 });
  });

  it("without a timer, or under one minute, the completion is the usual one: no focusMinutes field", async () => {
    const api = server([WALK]);
    await renderApp();
    const sheet = await startScreen(WALK.title);
    expect(sheet.querySelector(".activity__focus")).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(completeBody(api, "g1")).toBeTruthy());
    expect(completeBody(api, "g1")!.body).toBeUndefined();
  });

  it("a page counter is not a focus session: no focusMinutes field", async () => {
    const api = server([READ]);
    await renderApp();
    const sheet = await startScreen(READ.title);
    fireEvent.click(within(sheet).getByRole("button", { name: "Плюс страница" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(completeBody(api, "g2")).toBeTruthy());
    expect(completeBody(api, "g2")!.body).toBeUndefined();
  });

  it("59 seconds of a stopwatch send nothing", async () => {
    const own: Goal = { id: "o2", title: "Короткое дело", sphere: "health", xpReward: 10, status: "open" };
    const api = server([own]);
    await renderApp();
    const sheet = await startScreen("Короткое дело");
    const set = clockAt(1_800_000_000_000);
    fireEvent.click(within(sheet).getByRole("button", { name: "Запустить секундомер" }));
    set(59);
    fireEvent.click(within(sheet).getByRole("button", { name: "Пауза" }));
    expect(sheet.querySelector(".activity__focus")).toBeNull();
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    await waitFor(() => expect(completeBody(api, "o2")).toBeTruthy());
    expect(completeBody(api, "o2")!.body).toBeUndefined();
  });
});
