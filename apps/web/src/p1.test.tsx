// @vitest-environment jsdom
// P1 «Готово к показу» (pro_space_v1.md §3.1): honest server-down screen, unique React keys on «Миссии»,
// the own-missions counter and the «дубль» explained, no Google Fonts, theme colour.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, playerDay } from "@levex/domain";
import { App } from "./App";
import { ApiError, NO_CONNECTION, completeGoal, isServerDown, type Goal } from "./api";
import { ownBoard } from "./map/missions";
import { SERVER_DOWN_TEXT, SERVER_DOWN_TITLE } from "./ServerDown";
import html from "../index.html?raw";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const player = {
  id: "p1",
  nickname: "Игрок",
  avatarConfig: DEFAULT_AVATAR_CONFIG,
  progress: { xp: 150, level: 2, xpBySphere: { health: 150 } },
  streak: 2,
  energy: { current: 40, max: 50 },
  today: { day: playerDay(new Date()), awarded: 1, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
};

/** The shape of the data in 02_missions_390.png: own missions 1–5 done, one «Повторить завтра» copy of «Своя миссия 5» open. */
const LIA_LIKE: Goal[] = [
  { id: "walk", title: "Утренняя прогулка 20 мин", sphere: "health", xpReward: 10, status: "done", templateId: "seed-walk", completedAt: "2026-11-24T00:13:19.228Z", xpGranted: 10 },
  ...[1, 2, 3, 4, 5].map((n): Goal => ({ id: `own${n}`, title: `Своя миссия ${n}`, sphere: "health", xpReward: 10, status: "done", completedAt: `2026-11-24T00:14:${10 + n}.000Z`, xpGranted: 10 })),
  { id: "own5r", title: "Своя миссия 5", sphere: "health", xpReward: 10, status: "open", templateId: "own:own5", repeatOf: "own5", availableFrom: "2026-11-25" },
  { id: "focus", title: "25 минут над важной задачей", sphere: "career", xpReward: 10, status: "open", templateId: "career-focus" },
];

type Route = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
/** Normal API; `override` answers first (return undefined to fall through). */
function server(goals: Goal[], override?: Route) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const custom = await override?.(url, init);
    if (custom) return custom;
    if (url === "/player") return json(player);
    if (url === "/goals") return json(goals);
    if (url === "/room") return json({ placements: [] });
    return json({ error: "not found" }, 404);
  }));
  return calls;
}

const headerZeros = () => document.querySelector(".top .meters, .top .xp-line, .lvl-hex");

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("1. «Сервер игры не отвечает» instead of a zero-progress header", () => {
  it("502 from the proxy on /player: no header with 0/100 / level / energy, no map; «Обновить» loads again and shows the usual header", async () => {
    let down = true;
    const calls = server(LIA_LIKE, (url) => (down && url === "/player" ? new Response("", { status: 502 }) : undefined));
    render(<App />);
    expect(await screen.findByRole("heading", { name: SERVER_DOWN_TITLE })).toBeTruthy();
    expect(screen.getByText(SERVER_DOWN_TEXT)).toBeTruthy();
    expect(headerZeros()).toBeNull();
    expect(document.body.textContent).not.toMatch(/0\/100|Уровень|50\/50|Запрос не выполнен/);
    expect(document.querySelector(".map-frame, .tabs, nav")).toBeNull();
    const playerCalls = () => calls.filter((call) => call === "GET /player").length;
    expect(playerCalls()).toBe(1);
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Обновить" }));
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    expect(playerCalls()).toBe(2);
    expect(screen.queryByRole("heading", { name: SERVER_DOWN_TITLE })).toBeNull();
    expect(document.querySelector(".xp-line")?.textContent).toContain("50/100");
  });

  it("a network failure (fetch throws) gives the same screen; a failed retry keeps it with a calm line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    render(<App />);
    expect(await screen.findByRole("heading", { name: SERVER_DOWN_TITLE })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Обновить" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Пока не отвечает"));
    expect(headerZeros()).toBeNull();
  });

  it("504 / 500 on the first load are the same «server down»", async () => {
    for (const status of [504, 500]) {
      server(LIA_LIKE, (url) => (url === "/goals" ? new Response("Bad gateway", { status }) : undefined));
      render(<App />);
      expect(await screen.findByRole("heading", { name: SERVER_DOWN_TITLE })).toBeTruthy();
      cleanup();
    }
  });

  it("after a good load, an action that hits 502: the banner says the change was not saved (the game stays)", async () => {
    server(LIA_LIKE, (_url, init) => (init?.method === "POST" ? new Response("", { status: 502 }) : undefined));
    render(<App />);
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    fireEvent.click(within(today).getAllByRole("button", { name: /^Выполнить: / })[0]!);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Не удалось связаться с сервером. Изменения не сохранены — попробуй ещё раз.");
    expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02");
  });

  it("api: a 5xx with the server's own error keeps its message (e.g. the assistant), proxy 5xx / network become «unreachable»", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "could not save avatar" }, 500)));
    const own = await completeGoal("x").catch((err: unknown) => err);
    expect(own).toBeInstanceOf(ApiError);
    expect((own as ApiError).unreachable).toBe(false);
    expect((own as ApiError).message).toBe("Не удалось сохранить персонажа. Попробуйте ещё раз");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    const proxy = await completeGoal("x").catch((err: unknown) => err);
    expect((proxy as ApiError).unreachable).toBe(true);
    expect((proxy as ApiError).message).toBe(NO_CONNECTION);
    expect(isServerDown(proxy)).toBe(true);
    expect(isServerDown(new ApiError("Цель не найдена", 404))).toBe(false);
    // The developer hint («npm run dev:api») is not shown to players any more.
    expect(NO_CONNECTION).not.toContain("npm");
  });
});

describe("2. «Миссии»: no duplicate React keys", () => {
  it("no «same key» error under every filter", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    server([...LIA_LIKE, { id: "old", title: "Тест кнопки", sphere: "health", xpReward: 10, status: "done", completedAt: "2026-11-24T11:45:18.807Z", xpGranted: 10 }]);
    render(<App />);
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const filter = screen.getByRole("group", { name: "Место" });
    for (const chip of within(filter).getAllByRole("button")) fireEvent.click(chip);
    fireEvent.click(within(filter).getByRole("button", { name: "Все" }));
    const keyErrors = errors.mock.calls.filter((call) => call.some((part) => String(part).includes("same key")));
    expect(keyErrors).toEqual([]);
  });
});

describe("3. own missions counter and the «дубль»", () => {
  it("ownBoard on the 02_missions data: 0 new in the limit, 1 repeat, the row is a repeat", () => {
    const own = ownBoard(LIA_LIKE);
    expect(own.count).toBe(0);
    expect(own.repeats).toBe(1);
    expect(own.rows.map((row) => [row.id, row.repeat])).toEqual([["own5r", true]]);
  });

  it("«Новых: 0 из 20» + «Повторы на завтра в лимит не входят», the row says «повтор» and «также в «Доступны»»", async () => {
    server(LIA_LIKE);
    render(<App />);
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const own = screen.getByRole("region", { name: "Свои миссии" });
    expect(own.querySelector(".own-missions__count")?.textContent).toBe("Новых: 0 из 20");
    expect(own.querySelector(".own-missions__note")?.textContent).toBe("Повторы на завтра в лимит не входят.");
    const row = own.querySelector('[data-mission="own5r"]')!;
    expect(row.querySelector(".mission__meta")?.textContent).toMatch(/^Дом · повтор · доступна/);
    expect(row.querySelector(".mission__also")?.textContent).toBe("также в «Доступны»");
    // It really is in «Доступны» too: the note explains the second appearance.
    expect(document.querySelectorAll('[data-mission="own5r"]').length).toBe(2);
  });

  it("a copy for a later day: «повтор · … · с DD.MM» and «также в «Завтра»»; no note without repeats", async () => {
    const later = LIA_LIKE.map((goal) => (goal.id === "own5r" ? { ...goal, availableFrom: "2099-01-02" } : goal));
    server(later);
    render(<App />);
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const own = screen.getByRole("region", { name: "Свои миссии" });
    const row = own.querySelector('[data-mission="own5r"]')!;
    expect(row.querySelector(".mission__meta")?.textContent).toMatch(/повтор · .* · с 02\.01$/);
    expect(row.querySelector(".mission__also")?.textContent).toBe("также в «Завтра»");
    cleanup();
    server(LIA_LIKE.filter((goal) => goal.id !== "own5r").concat({ id: "fresh", title: "Разобрать стол", sphere: "health", xpReward: 10, status: "open" }));
    render(<App />);
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const own2 = screen.getByRole("region", { name: "Свои миссии" });
    expect(own2.querySelector(".own-missions__count")?.textContent).toBe("Новых: 1 из 20");
    expect(own2.querySelector(".own-missions__note")).toBeNull();
  });
});

describe("5. no Google Fonts (Fredoka), theme colour of the page", () => {
  it("index.html loads nothing from fonts.googleapis.com / gstatic, no Fredoka; theme-color #04060f", () => {
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|Fredoka/i);
    expect(html).toMatch(/<meta name="theme-color" content="#04060f" \/>/);
  });
});

describe("keys stay on the server", () => {
  it("no API key names or key-like strings in the web source", () => {
    const files = import.meta.glob("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const offenders = Object.entries(files)
      .filter(([path]) => !path.includes(".test."))
      .filter(([, text]) => /OPENROUTER_API_KEY|OPENAI_API_KEY|XAI_API_KEY|sk-[A-Za-z0-9]{16,}|xai-[A-Za-z0-9]{16,}/.test(text))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
