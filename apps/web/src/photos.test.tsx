// @vitest-environment jsdom
/** Teen default: selfie and photo upload stay hidden. The manual avatar and a text proof still work. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App } from "./App";

type G = { id: string; title: string; sphere?: string; xpReward: number; status: "open" | "done" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function server(initial: G[], options: { level?: number; photos?: boolean } = {}) {
  const goals = initial.map((goal) => ({ ...goal }));
  const player: {
    id: string;
    nickname: string;
    avatarConfig: typeof DEFAULT_AVATAR_CONFIG;
    photos?: boolean;
    progress: { xp: number; level: number; xpBySphere: Record<string, number> };
  } = {
    id: "p1",
    nickname: "Игрок",
    avatarConfig: DEFAULT_AVATAR_CONFIG,
    progress: { xp: ((options.level ?? 1) - 1) * 100, level: options.level ?? 1, xpBySphere: {} },
  };
  if (options.photos) player.photos = true;
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (url === "/player" && method === "GET") return json(player);
    if (url === "/goals" && method === "GET") return json(goals);
    if (url === "/goals" && method === "POST") {
      const goal: G = { id: `n${goals.length}`, title: body.title, sphere: body.sphere, xpReward: 10, status: "open" };
      goals.push(goal);
      return json(goal, 201);
    }
    const done = url.match(/^\/goals\/(.+)\/complete$/);
    if (done && method === "POST") {
      const goal = goals.find((item) => item.id === done[1])!;
      if (goal.status === "open") {
        goal.status = "done";
        player.progress.xp += goal.xpReward;
      }
      return json({ goal, progress: player.progress, awarded: true });
    }
    if (url === "/room") return json({ placements: [] });
    if (url === "/player/avatar" && method === "PUT") {
      player.avatarConfig = body;
      return json({ ...player, avatarConfig: body });
    }
    return json({ error: "not found" }, 404);
  }));
  return { calls, player };
}

async function renderApp() {
  render(<App />);
  await screen.findByText(/с отметками из 7/);
}

describe("photo controls follow player.photos", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("hides selfie and upload controls and still saves a manual avatar", async () => {
    const api = server([]);
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    fireEvent.click(screen.getByRole("button", { name: "Собрать персонажа" }));
    const bob = await screen.findByRole("button", { name: "Каре" });
    expect(screen.queryByRole("button", { name: "Создать по фото" })).toBeNull();
    expect(screen.queryByText(/На фото реальный человек/)).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    fireEvent.click(bob);
    fireEvent.click(screen.getByRole("button", { name: "Гордость" }));
    fireEvent.click(screen.getByRole("button", { name: "Готово" }));
    await screen.findByRole("img", { name: "Мой персонаж" });
    const saved = api.calls.find((call) => call.method === "PUT" && call.url === "/player/avatar");
    expect(saved?.body).toMatchObject({ hairStyle: "hair_bob", expression: "proud", hairColor: "chestnut" });
    expect(api.calls.some((call) => call.url === "/avatar/generate" || call.url === "/uploads")).toBe(false);
  });

  it("finishes a creativity mission from a caption, without a photo or +5", async () => {
    const api = server(
      [{ id: "w1", title: "Нарисовать закат", sphere: "creativity", xpReward: 10, status: "open" }],
      { level: 2 },
    );
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    fireEvent.click(screen.getByRole("button", { name: "Proof: Нарисовать закат" }));
    const sheet = screen.getByRole("dialog", { name: "Proof: текст к миссии" });
    expect(sheet.querySelector('input[type="file"]')).toBeNull();
    expect(within(sheet).queryByText("Выбрать фото")).toBeNull();
    expect(within(sheet).queryByText("Фото")).toBeNull();
    const mark = sheet.querySelector("h2 bdi");
    expect(mark?.getAttribute("dir")).toBe("ltr");
    expect(mark?.textContent).toBe("Proof");
    expect(sheet.querySelector("h2")?.textContent).toBe("Proof: текст к миссии");
    fireEvent.change(within(sheet).getByLabelText("Подпись"), { target: { value: "Тёплый свет" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Повесить и закрыть" }));
    await waitFor(() => expect(api.calls.some((call) => call.url === "/goals/w1/complete")).toBe(true));
    expect(api.calls.some((call) => call.url === "/uploads" || call.url === "/artifacts" || call.url === "/avatar/generate")).toBe(false);
    expect(api.player.progress.xp).toBe(110);
  });

  it("shows the selfie form and the photo picker only when the server says photos are on", async () => {
    server([], { level: 2, photos: true });
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Proof" }));
    const sheet = screen.getByRole("dialog", { name: "Proof: фото к миссии" });
    expect(within(sheet).getByText("Выбрать фото")).toBeTruthy();
    expect(sheet.querySelector('input[type="file"]')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Закрыть" }));
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    fireEvent.click(screen.getByRole("button", { name: "Собрать персонажа" }));
    expect(await screen.findByRole("button", { name: "Создать по фото" })).toBeTruthy();
    expect(screen.getByText(/На фото реальный человек/)).toBeTruthy();
  });

  it("uses a text-only Proof heading in Hebrew and keeps the word Proof left to right", async () => {
    server([], { level: 2 });
    await renderApp();
    fireEvent.change(screen.getByRole("combobox", { name: "Язык" }), { target: { value: "he" } });
    fireEvent.click(screen.getByRole("button", { name: "Proof" }));
    const sheet = screen.getByRole("dialog", { name: "Proof: טקסט למשימה" });
    const mark = sheet.querySelector("h2 bdi");
    expect(mark?.getAttribute("dir")).toBe("ltr");
    expect(mark?.textContent).toBe("Proof");
    expect(sheet.querySelector("h2")?.textContent).toBe("Proof: טקסט למשימה");
    expect(sheet.textContent).not.toContain("תמונה למשימה");
  });
});
