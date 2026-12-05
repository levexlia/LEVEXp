// @vitest-environment jsdom
/**
 * P7 «Главное сегодня» (web): the star toggle, pinned rows first in «Сегодня», the calm 4th-pin message,
 * the quiet reset on the next Asia/Jerusalem day, and the P6 add-on «Записать N мин?» after a stopwatch over 2 h.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, PIN_LIMIT_MESSAGE, PINS_PER_DAY, isPinnedOn, playerDay } from "@levex/domain";
import { App } from "../App";
import type { Goal } from "../api";
import { pinnedToday, todayBoard } from "../map/missions";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** In-memory API with the P7 pin rules of apps/api (max 3 for today's player day, idempotent, open only). */
function server(initial: Goal[], options: { refusePin?: string } = {}) {
  const goals = initial.map((goal) => ({ ...goal }));
  const player = {
    id: "p1",
    nickname: "Игрок",
    avatarConfig: DEFAULT_AVATAR_CONFIG,
    progress: { xp: 0, level: 1, xpBySphere: {} as Record<string, number> },
    streak: 1,
    energy: { current: 50, max: 50 },
    today: { day: "2026-11-24", awarded: 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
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
    const pin = url.match(/^\/goals\/([^/]+)\/(pin|unpin)$/);
    if (pin) {
      const goal = goals.find((item) => item.id === pin[1]);
      if (!goal) return json({ error: "goal not found" }, 404);
      const today = playerDay(new Date());
      if (pin[2] === "unpin") {
        delete goal.pinnedOn;
        return json(goal);
      }
      if (options.refusePin === goal.id) return json({ error: "pin_limit", message: PIN_LIMIT_MESSAGE }, 409);
      if (isPinnedOn(goal, today)) return json(goal);
      if (goals.filter((item) => isPinnedOn(item, today)).length >= PINS_PER_DAY) return json({ error: "pin_limit", message: PIN_LIMIT_MESSAGE }, 409);
      goal.pinnedOn = today;
      return json(goal);
    }
    const done = url.match(/^\/goals\/(.+)\/complete$/);
    if (done) {
      const goal = goals.find((item) => item.id === done[1])!;
      goal.status = "done";
      goal.completedAt = new Date().toISOString();
      delete goal.pinnedOn;
      if (typeof body?.focusMinutes === "number") goal.focusMinutes = body.focusMinutes;
      goal.xpGranted = goal.xpReward;
      player.progress = { ...player.progress, xp: player.progress.xp + goal.xpReward };
      return json({ goal, progress: player.progress, awarded: true, awardedToday: 1, awardCap: 5 });
    }
    return json({ error: "not found" }, 404);
  }));
  return { goals, calls };
}

const g = (id: string, title: string, extra: Partial<Goal> = {}): Goal => ({ id, title, sphere: "career", xpReward: 10, status: "open", ...extra });
const today = () => playerDay(new Date());

async function renderApp() {
  const view = render(<App />);
  await screen.findByText(/с отметками из 7/);
  return view;
}
const todayPanel = () => screen.getByRole("complementary", { name: "Сегодня" });
const rowTitles = (root: HTMLElement) => [...root.querySelectorAll(".mission__ttl")].map((node) => node.textContent);

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("todayBoard: pinned first", () => {
  const now = new Date("2026-11-24T10:00:00.000Z");
  it("today's pins come first (usual order among them), the rest fills up to 3; the board stays 3 rows", () => {
    // Own missions: the usual «Сегодня» order is newest first (e, d, c, b, a).
    const goals = [g("a", "А"), g("b", "Б"), g("c", "В", { pinnedOn: "2026-11-24" }), g("d", "Г"), g("e", "Д", { pinnedOn: "2026-11-24" })];
    expect(todayBoard(goals.map(({ pinnedOn: _, ...goal }) => goal), now).open.map((row) => row.id)).toEqual(["e", "d", "c"]);
    const board = todayBoard(goals, now);
    expect(board.pinned).toBe(2);
    expect(board.open.map((row) => row.id)).toEqual(["e", "c", "d"]);
    expect(board.open.map((row) => row.pinned)).toEqual([true, true, false]);
    expect(board.openTotal).toBe(5);
    // With 3 pins only the pins are shown (the rest: «Ещё 2 — во вкладке «Миссии»»), even the oldest one.
    const three = todayBoard(goals.map((goal) => (goal.id === "a" ? { ...goal, pinnedOn: "2026-11-24" } : goal)), now);
    expect(three.open.map((row) => row.id)).toEqual(["e", "c", "a"]);
    expect(three.pinned).toBe(3);
    // Templates keep the API order among the pinned too; a planned copy still goes first.
    const mixed = [g("t1", "Разобрать входящие", { templateId: "career-inbox", pinnedOn: "2026-11-24" }), g("o", "Своё", { pinnedOn: "2026-11-24" }), g("t2", "Подготовиться к встрече", { templateId: "career-meeting" })];
    expect(todayBoard(mixed, now).open.map((row) => row.id)).toEqual(["t1", "o", "t2"]);
  });

  it("the Asia/Jerusalem day boundary: a pin of the 24th counts until 23:59 local and is gone at 00:00 local", () => {
    const goals = [g("b", "Б", { pinnedOn: "2026-11-24" }), g("a", "А")];
    const late = new Date("2026-11-24T21:59:00.000Z"); // 23:59 in Israel
    const next = new Date("2026-11-24T22:00:00.000Z"); // 00:00 on the 25th in Israel, UTC still the 24th
    expect(todayBoard(goals, late).open.map((row) => row.id)).toEqual(["b", "a"]);
    expect(pinnedToday(goals, late)).toBe(1);
    expect(todayBoard(goals, next).open.map((row) => row.id)).toEqual(["a", "b"]);
    expect(todayBoard(goals, next).pinned).toBe(0);
    expect(pinnedToday(goals, next)).toBe(0);
  });

  it("a done goal never counts as pinned, a later copy is not shown at all", () => {
    const goals = [g("a", "А", { status: "done", completedAt: "2026-11-24T09:00:00.000Z", pinnedOn: "2026-11-24" }), g("b", "Б", { availableFrom: "2026-11-25", pinnedOn: "2026-11-24" }), g("c", "В")];
    const board = todayBoard(goals, now);
    expect(board.pinned).toBe(0);
    expect(board.open.map((row) => row.id)).toEqual(["c"]);
  });
});

describe("«Главное» in the app", () => {
  it("a star toggle (a real button with aria-pressed and a label) pins a mission; it moves to «Главное» at the top of «Сегодня»", async () => {
    const api = server([g("a", "Отчёт"), g("b", "Почта"), g("c", "Звонок")]);
    await renderApp();
    expect(within(todayPanel()).queryByRole("heading", { name: "Главное" })).toBeNull();
    // Own missions: newest first.
    expect(rowTitles(todayPanel())).toEqual(["Звонок", "Почта", "Отчёт"]);
    const star = within(todayPanel()).getByRole("button", { name: "Главное сегодня: Отчёт" });
    expect(star.tagName).toBe("BUTTON");
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);
    await waitFor(() => expect(api.calls.some((call) => call.method === "POST" && call.url === "/goals/a/pin")).toBe(true));
    const pinned = await within(todayPanel()).findByRole("region", { name: "Главное" });
    expect(rowTitles(pinned)).toEqual(["Отчёт"]);
    expect(rowTitles(todayPanel())).toEqual(["Отчёт", "Звонок", "Почта"]);
    const on = within(todayPanel()).getByRole("button", { name: "Снять «Главное»: Отчёт" });
    expect(on.getAttribute("aria-pressed")).toBe("true");
    // P8: the star of scene19_pro/star; the one-time «click» right after the tap, gone after animationend.
    expect(on.querySelector("svg.lx-star path.lx-star__shape")).not.toBeNull();
    expect(on.querySelector("svg.lx-star path.lx-star__facet")).not.toBeNull();
    expect(on.className).toBe("mission__pin is-on is-just-on");
    fireEvent.animationEnd(on);
    expect(on.className).toBe("mission__pin is-on");
    // Other stars never got it.
    expect(todayPanel().querySelectorAll(".is-just-on")).toHaveLength(0);
    expect(await screen.findByText("«Отчёт» — главное сегодня")).toBeTruthy();
  });

  it("unpinning sends /unpin and the row goes back to its usual place", async () => {
    const api = server([g("a", "Отчёт", { pinnedOn: today() }), g("b", "Почта")]);
    await renderApp();
    expect(rowTitles(todayPanel())).toEqual(["Отчёт", "Почта"]);
    // P8: a pin that was already there does not «click» on load.
    expect(document.querySelectorAll(".is-just-on")).toHaveLength(0);
    fireEvent.click(within(todayPanel()).getByRole("button", { name: "Снять «Главное»: Отчёт" }));
    // Unpinning has no animation either.
    expect(document.querySelectorAll(".is-just-on")).toHaveLength(0);
    await waitFor(() => expect(api.calls.some((call) => call.url === "/goals/a/unpin")).toBe(true));
    await waitFor(() => expect(within(todayPanel()).queryByRole("region", { name: "Главное" })).toBeNull());
    expect(rowTitles(todayPanel())).toEqual(["Почта", "Отчёт"]);
    expect(await screen.findByText("Отметка «Главное» снята")).toBeTruthy();
  });

  it("a 4th pin is refused calmly: no request, the explanation in the live region, nothing else changes", async () => {
    const day = today();
    const api = server([g("a", "А", { pinnedOn: day }), g("b", "Б", { pinnedOn: day }), g("c", "В", { pinnedOn: day }), g("d", "Четвёртое")]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const star = await screen.findByRole("button", { name: "Главное сегодня: Четвёртое" });
    fireEvent.click(star);
    await waitFor(() => expect(document.querySelector(".toast__text")?.textContent).toBe(PIN_LIMIT_MESSAGE));
    // P8 review: announced in exactly one live region (the toast), and the text is on the page once.
    const live = [...document.querySelectorAll("[aria-live], [role=status], [role=alert], [role=log]")].filter((node) => node.textContent?.includes(PIN_LIMIT_MESSAGE));
    expect(live).toHaveLength(1);
    expect(live[0]!.className).toBe("toast-live");
    expect(live[0]!.getAttribute("aria-live")).toBe("polite");
    expect(live[0]!.hasAttribute("role")).toBe(false);
    expect(live[0]!.querySelector("[aria-live], [role=status], [role=alert]")).toBeNull();
    expect(document.querySelectorAll(".toast__text")).toHaveLength(1);
    expect(api.calls.some((call) => call.url.endsWith("/pin"))).toBe(false);
    expect(api.goals.filter((goal) => goal.pinnedOn === day).map((goal) => goal.id)).toEqual(["a", "b", "c"]);
    expect(document.querySelector(".error, [role=alert]")).toBeNull();
  });

  it("the server's 409 pin_limit shows the same calm message, not an error", async () => {
    server([g("a", "А")], { refusePin: "a" });
    await renderApp();
    fireEvent.click(within(todayPanel()).getByRole("button", { name: "Главное сегодня: А" }));
    await waitFor(() => expect(document.querySelector(".toast__text")?.textContent).toBe(PIN_LIMIT_MESSAGE));
    expect(document.querySelector("[role=alert]")).toBeNull();
  });

  it("no star on done missions, later copies or locked places", async () => {
    server([
      g("done", "Сделано", { status: "done", completedAt: new Date().toISOString(), xpGranted: 10 }),
      g("later", "Завтрашнее", { availableFrom: "2099-01-01" }),
      g("locked", "Скетч", { sphere: "creativity" }),
      g("open", "Открытое"),
    ]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    await screen.findByRole("button", { name: "Главное сегодня: Открытое" });
    for (const title of ["Сделано", "Завтрашнее", "Скетч"]) {
      expect(screen.queryByRole("button", { name: `Главное сегодня: ${title}` })).toBeNull();
    }
  });

  it("next day: yesterday's pins are simply gone — no «Главное» block, no texts about yesterday, all stars off", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T22:05:00.000Z")); // 00:05 on the 25th in Israel
    server([g("a", "Отчёт", { pinnedOn: "2026-11-24" }), g("b", "Почта", { pinnedOn: "2026-11-24" }), g("c", "Звонок")]);
    await renderApp();
    const panel = todayPanel();
    expect(within(panel).queryByRole("region", { name: "Главное" })).toBeNull();
    expect(rowTitles(panel)).toEqual(["Звонок", "Почта", "Отчёт"]);
    expect([...panel.querySelectorAll(".mission__pin")].map((node) => node.getAttribute("aria-pressed"))).toEqual(["false", "false", "false"]);
    const text = document.body.textContent ?? "";
    for (const word of ["вчера", "не выполн", "не сдела", "пропущ", "упущ"]) expect(text.toLowerCase()).not.toContain(word);
  });
});

describe("P6 add-on: «Записать N мин?» after a stopwatch over 2 h", () => {
  const own = g("o1", "Написать отчёт");
  function clockAt(start: number) {
    let t = start;
    vi.spyOn(Date, "now").mockImplementation(() => t);
    return (seconds: number) => { t = start + seconds * 1000; };
  }
  async function stopwatchFor(seconds: number) {
    const api = server([own]);
    await renderApp();
    fireEvent.click(within(todayPanel()).getByRole("button", { name: "Начать: Написать отчёт" }));
    const sheet = await screen.findByRole("dialog", { name: "Написать отчёт" });
    const set = clockAt(1_800_000_000_000);
    fireEvent.click(within(sheet).getByRole("button", { name: "Запустить секундомер" }));
    set(seconds);
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    return { api, sheet };
  }
  const completeCall = (api: ReturnType<typeof server>) => api.calls.find((call) => call.url === "/goals/o1/complete");

  it("exactly 2 h records 120 without a question", async () => {
    const { api, sheet } = await stopwatchFor(2 * 3600);
    expect(within(sheet).queryByText(/^Записать \d+ мин\?$/)).toBeNull();
    await waitFor(() => expect(completeCall(api)).toBeTruthy());
    expect(completeCall(api)!.body).toEqual({ focusMinutes: 120 });
  });

  it("over 2 h: nothing is sent yet; the question with the number, a labelled field in focus, «Записать» sends the edited number", async () => {
    const { api, sheet } = await stopwatchFor(2 * 3600 + 30 * 60 + 40);
    expect(completeCall(api)).toBeUndefined();
    const group = within(sheet).getByRole("group", { name: "Записать 150 мин?" });
    const field = within(group).getByLabelText("Минуты фокуса, от 1 до 240") as HTMLInputElement;
    expect(field.value).toBe("150");
    expect(document.activeElement).toBe(field);
    expect(field.min).toBe("1");
    expect(field.max).toBe("240");
    // The stopwatch paused while asking.
    expect(within(sheet).getByRole("button", { name: "Продолжить" })).toBeTruthy();
    fireEvent.change(field, { target: { value: "90" } });
    // P8 review: the question follows the edited number.
    expect(within(sheet).getByRole("group", { name: "Записать 90 мин?" })).toBe(group);
    expect(within(group).getByText("Записать 90 мин?")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Записать" }));
    await waitFor(() => expect(completeCall(api)).toBeTruthy());
    expect(completeCall(api)!.body).toEqual({ focusMinutes: 90 });
  });

  it("only whole numbers 1–240: 0, 241, 1.5, empty, text keep «Записать» disabled with a calm hint", async () => {
    const { api, sheet } = await stopwatchFor(3 * 3600);
    const group = within(sheet).getByRole("group", { name: "Записать 180 мин?" });
    const field = within(group).getByLabelText("Минуты фокуса, от 1 до 240");
    for (const bad of ["0", "241", "1.5", "", "-3", "1e2"]) {
      fireEvent.change(field, { target: { value: bad } });
      // P8 review: no stale number in the question while the field is not a valid one.
      expect(group.querySelector(".activity__ask")?.textContent, bad).toBe("Записать минуты?");
      expect(within(group).getByRole("button", { name: "Записать" }), bad).toHaveProperty("disabled", true);
      expect(within(group).getByText("Нужно целое число от 1 до 240.")).toBeTruthy();
      expect(field.getAttribute("aria-invalid")).toBe("true");
    }
    fireEvent.change(field, { target: { value: "240" } });
    expect(group.querySelector(".activity__ask")?.textContent).toBe("Записать 240 мин?");
    expect(within(group).getByRole("button", { name: "Записать" })).toHaveProperty("disabled", false);
    fireEvent.change(field, { target: { value: "1" } });
    expect(within(group).getByRole("button", { name: "Записать" })).toHaveProperty("disabled", false);
    expect(completeCall(api)).toBeUndefined();
  });

  it("«Не записывать» completes the mission without minutes", async () => {
    const { api, sheet } = await stopwatchFor(5 * 3600);
    const group = within(sheet).getByRole("group", { name: "Записать 240 мин?" });
    fireEvent.click(within(group).getByRole("button", { name: "Не записывать" }));
    await waitFor(() => expect(completeCall(api)).toBeTruthy());
    expect(completeCall(api)!.body).toBeUndefined();
    expect(api.goals[0]).toMatchObject({ status: "done" });
    expect(api.goals[0]!.focusMinutes).toBeUndefined();
  });

  it("Escape and «Назад к секундомеру» go back to the screen without sending", async () => {
    const { api, sheet } = await stopwatchFor(2 * 3600 + 61);
    expect(within(sheet).getByRole("group", { name: "Записать 121 мин?" })).toBeTruthy();
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(within(sheet).queryByRole("group", { name: /Записать/ })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Написать отчёт" })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Готово — отметить" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Назад к секундомеру" }));
    expect(within(sheet).queryByRole("group", { name: /Записать/ })).toBeNull();
    expect(completeCall(api)).toBeUndefined();
  });

  it("the buttons and the field keep the 44px tap zone (classes of the strict look)", async () => {
    const { sheet } = await stopwatchFor(2 * 3600 + 120);
    const group = within(sheet).getByRole("group", { name: /Записать/ });
    expect(within(group).getByRole("button", { name: "Записать" }).className).toContain("lx-btn");
    expect(within(group).getByRole("button", { name: "Не записывать" }).className).toContain("lx-btn");
    expect(within(group).getByRole("button", { name: "Назад к секундомеру" }).className).toContain("quiet");
  });
});
