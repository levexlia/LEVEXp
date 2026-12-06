// @vitest-environment jsdom
/** After the first creativity step is done, the place is «пройдено» and the bench must still open. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App } from "../App";
import { setLocale } from "../i18n/useI18n";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("workshop place stays open onto the bench", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    setLocale("ru");
  });

  it("a done Workshop still has «Войти», and it opens the active project", async () => {
    const goals = [{
      id: "g1",
      title: "Первый",
      sphere: "creativity",
      xpReward: 10,
      xpGranted: 10,
      status: "done",
      completedAt: "2026-12-06T08:00:00.000Z",
      projectId: "pr1",
      stepId: "s1",
    }, {
      id: "g2",
      title: "Второй",
      sphere: "creativity",
      xpReward: 10,
      status: "open",
      projectId: "pr1",
      stepId: "s2",
    }];
    const projects = [{
      id: "pr1",
      title: "Фонарь",
      sphere: "creativity",
      status: "active",
      stage: 1,
      createdAt: "2026-12-06T07:00:00.000Z",
      steps: [
        { id: "s1", title: "Первый", status: "done", goalId: "g1" },
        { id: "s2", title: "Второй", status: "doing", goalId: "g2" },
      ],
    }];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/player") {
        return json({
          id: "p1",
          nickname: "Игрок",
          avatarConfig: DEFAULT_AVATAR_CONFIG,
          progress: { xp: 10, level: 1, xpBySphere: { creativity: 10 } },
          today: { day: "2026-12-06", awarded: 1, awardCap: 5, ownAwarded: 1, ownAwardCap: 3 },
        });
      }
      if (url === "/goals") return json(goals);
      if (url === "/room") return json({ placements: [] });
      if (url === "/projects") return json(projects);
      return json({ error: "not found" }, 404);
    }));
    const view = render(<App />);
    await screen.findByText(/с отметками из 7/);
    expect(view.container.querySelector('.map-node[data-node="workshop"]')?.getAttribute("data-state")).toBe("done");
    fireEvent.click(view.container.querySelector('.map-node[data-node="workshop"]')!);
    const sheet = await screen.findByRole("dialog", { name: "Мастерская" });
    expect(sheet.textContent).toContain("Миссии места");
    fireEvent.click(screen.getByRole("button", { name: "Войти" }));
    const bench = await screen.findByText("Фонарь");
    expect(bench.closest("[data-workshop-view='bench']")?.textContent).toContain("Второй");
  });

  it("hebrew opens Proof and does not mount the bench", async () => {
    setLocale("he");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/player") {
        return json({
          id: "p1",
          nickname: "Игрок",
          avatarConfig: DEFAULT_AVATAR_CONFIG,
          progress: { xp: 0, level: 1, xpBySphere: {} },
          today: { day: "2026-12-06", awarded: 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
        });
      }
      if (url === "/goals") return json([]);
      if (url === "/room") return json({ placements: [] });
      if (url === "/projects") return json([]);
      return json({ error: "not found" }, 404);
    }));
    const view = render(<App />);
    await screen.findByText(/מתוך 7|из 7/);
    fireEvent.click(view.container.querySelector('.map-node[data-node="workshop"]')!);
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "להתחיל" }));
    expect(view.container.querySelector("[data-workshop]")).toBeNull();
    expect(sheet.textContent).not.toContain("Верстак");
    expect(document.body.textContent).toMatch(/Proof/);
    setLocale("ru");
  });

  it("switching to hebrew from the bench opens Proof and keeps the map", async () => {
    setLocale("ru");
    const projects = [{
      id: "pr1",
      title: "Фонарь",
      sphere: "creativity",
      status: "active",
      stage: 0,
      createdAt: "2026-12-06T07:00:00.000Z",
      steps: [{ id: "s1", title: "Первый", status: "doing" }],
    }];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/player") {
        return json({
          id: "p1",
          nickname: "Игрок",
          avatarConfig: DEFAULT_AVATAR_CONFIG,
          progress: { xp: 0, level: 1, xpBySphere: {} },
          today: { day: "2026-12-06", awarded: 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
        });
      }
      if (url === "/goals") return json([]);
      if (url === "/room") return json({ placements: [] });
      if (url === "/projects") return json(projects);
      return json({ error: "not found" }, 404);
    }));
    const view = render(<App />);
    await screen.findByText(/с отметками из 7/);
    fireEvent.click(view.container.querySelector('.map-node[data-node="workshop"]')!);
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Начать" }));
    expect(await screen.findByText("Фонарь")).toBeTruthy();
    expect(view.container.querySelector("[data-workshop]")).not.toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Язык" }), { target: { value: "he" } });
    await waitFor(() => {
      expect(view.container.querySelector("[data-workshop]")).toBeNull();
      expect(document.body.textContent).toMatch(/Proof/);
    });
    expect(view.container.querySelector(".map-wrap")).not.toBeNull();
    expect(view.container.querySelector("main")?.textContent?.trim().length).toBeGreaterThan(0);
    setLocale("ru");
  });
});
