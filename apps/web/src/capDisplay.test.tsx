// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, playerDay } from "@levex/domain";
import { App } from "./App";
import type { Goal } from "./api";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("create, check 3, delete: missions, today and the place sheet show no XP for a new own mission", async () => {
  const goals: Goal[] = [];
  const awards: string[] = [];
  let n = 0;
  const day = playerDay(new Date());
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as { title?: string; sphere?: string } : undefined;
    if (url === "/player") {
      return json({
        id: "p1",
        nickname: "Игрок",
        avatarConfig: DEFAULT_AVATAR_CONFIG,
        progress: { xp: awards.length * 10, level: 1, xpBySphere: { health: awards.length * 10 } },
        today: { day, awarded: awards.length, awardCap: 5, ownAwarded: awards.length, ownAwardCap: 3 },
      });
    }
    if (url === "/room") return json({ placements: [] });
    if (url === "/projects") return json({ error: "not found" }, 404);
    if (url === "/goals" && method === "GET") return json(goals);
    if (url === "/goals" && method === "POST") {
      const goal: Goal = {
        id: `g${++n}`,
        title: body?.title ?? "Дело",
        sphere: body?.sphere ?? "health",
        xpReward: 10,
        status: "open",
      };
      goals.push(goal);
      return json(goal, 201);
    }
    const done = url.match(/^\/goals\/([^/]+)\/complete$/);
    if (done && method === "POST") {
      const goal = goals.find((item) => item.id === done[1]);
      if (!goal) return json({ error: "goal not found" }, 404);
      goal.status = "done";
      goal.completedAt = new Date().toISOString();
      const pay = awards.length < 3;
      goal.xpGranted = pay ? 10 : 0;
      if (pay) awards.push(goal.id);
      return json({
        goal,
        progress: { xp: awards.length * 10, level: 1, xpBySphere: { health: awards.length * 10 } },
        awarded: pay,
        awardedToday: awards.length,
        awardCap: 5,
      });
    }
    // Same as deleting a project: the goal leaves, the award stays.
    const del = url.match(/^\/goals\/([^/]+)$/);
    if (del && method === "DELETE") {
      const index = goals.findIndex((item) => item.id === del[1]);
      if (index >= 0) goals.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    return json({ error: "not found" }, 404);
  }));

  for (const title of ["Раз", "Два", "Три"]) {
    const created = await (await fetch("/goals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, sphere: "health" }),
    })).json() as Goal;
    await fetch(`/goals/${created.id}/complete`, { method: "POST" });
    await fetch(`/goals/${created.id}`, { method: "DELETE" });
  }
  await fetch("/goals", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Новое дело", sphere: "health" }),
  });
  expect(awards).toHaveLength(3);
  expect(goals.map((goal) => goal.title)).toEqual(["Новое дело"]);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;

  render(<App />);
  await screen.findByText(/с отметками из 7/);

  const today = screen.getByRole("complementary", { name: "Сегодня" });
  const todayXp = within(today).getByText("Новое дело").closest("[data-mission]")!.querySelector(".mission__xp")!;
  expect(todayXp.textContent).toBe("без XP сегодня");
  expect(todayXp.className).toContain("is-quiet");
  expect(todayXp.className).not.toMatch(/danger|error|red/i);

  fireEvent.click(document.querySelector('.map-node[data-node="home"]')!);
  const sheet = await screen.findByRole("dialog");
  const sheetXp = within(sheet).getByText("Новое дело").closest("li")!.querySelector(".xpv")!;
  expect(sheetXp.textContent).toBe("без XP сегодня");
  expect(sheetXp.className).toContain("is-quiet");
  expect(sheetXp.className).not.toMatch(/danger|error|red/i);
  fireEvent.keyDown(window, { key: "Escape" });

  fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
  const view = screen.getByRole("region", { name: "Миссии" });
  const rows = within(view).getAllByText("Новое дело").map((node) => node.closest("[data-mission]")!.querySelector(".mission__xp")!);
  expect(rows.length).toBeGreaterThan(0);
  for (const xp of rows) {
    expect(xp.textContent).toBe("без XP сегодня");
    expect(xp.className).toContain("is-quiet");
    expect(xp.className).not.toMatch(/danger|error|red/i);
  }
});
