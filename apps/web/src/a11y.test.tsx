// @vitest-environment jsdom
/**
 * Accessibility names of the key controls (tab bar, header, Proof, mission actions, week summary, demo badge)
 * and the notes checkbox sharing the inner focus ring.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App } from "./App";

type G = { id: string; title: string; sphere?: string; xpReward: number; status: "open" | "done" };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function server(goals: G[]) {
  const player = {
    id: "p1",
    nickname: "Игрок",
    avatarConfig: DEFAULT_AVATAR_CONFIG,
    progress: { xp: 100, level: 2, xpBySphere: {} as Record<string, number> },
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/player") return json(player);
    if (url === "/goals") return json(goals);
    if (url === "/room") return json({ placements: [] });
    return json({ error: "not found" }, 404);
  }));
}

const GOALS: G[] = [
  { id: "walk", title: "Утренняя прогулка 20 мин", sphere: "health", xpReward: 10, status: "open" },
  { id: "draw", title: "Нарисовать закат", sphere: "creativity", xpReward: 10, status: "open" },
];

/** Buttons a screen reader can reach that have neither an aria-label nor visible text. */
function unnamedButtons(root: ParentNode = document): string[] {
  return [...root.querySelectorAll("button")].flatMap((button) => {
    if (button.closest("[aria-hidden='true']")) return [];
    const name = (button.getAttribute("aria-label") || button.textContent || "").replace(/\s+/g, " ").trim();
    return name ? [] : [button.className || button.outerHTML.slice(0, 80)];
  });
}

async function renderApp() {
  render(<App />);
  await screen.findByText(/с отметками из 7/);
}

describe("accessible names", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
    server(GOALS);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("tab bar, header, Proof and the map places", async () => {
    await renderApp();
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    for (const name of ["Карта", "Миссии", "Ресурсы", "Профиль"]) {
      expect(within(nav).getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getByRole("progressbar", { name: "XP до следующего уровня" })).toBeTruthy();
    expect(screen.getByText(/с отметками из 7/).textContent).toMatch(/^\d+ (день|дня|дней) с отметками из 7$/);
    expect(screen.getByRole("button", { name: "Proof" }).className).toContain("lx-btn--primary");
    expect(screen.getByRole("button", { name: "ИИ-помощник: открыть чат" })).toBeTruthy();
    for (const place of ["Дом", "Учебный центр", "Парк", "Мастерская", "Центр LEVEX"]) {
      expect(screen.getByRole("button", { name: new RegExp(`^${place}: `) })).toBeTruthy();
    }
    // Tab order: the navigation is before the page, and nothing uses a positive tabindex.
    const focusable = [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")];
    expect(focusable.filter((el) => Number(el.getAttribute("tabindex")) > 0)).toEqual([]);
    const navIndex = focusable.indexOf(within(nav).getByRole("button", { name: "Карта" }));
    const proofIndex = focusable.indexOf(screen.getByRole("button", { name: "Proof" }));
    expect(navIndex).toBeGreaterThanOrEqual(0);
    expect(navIndex).toBeLessThan(proofIndex);
    expect(unnamedButtons()).toEqual([]);
  });

  it("mission actions: Начать, Выполнить, Proof, Добавить миссию, and «Готово — отметить»", async () => {
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    expect(within(view).getByRole("button", { name: "Начать: Утренняя прогулка 20 мин" })).toBeTruthy();
    expect(within(view).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" })).toBeTruthy();
    expect(within(view).getByRole("button", { name: "Proof: Нарисовать закат" })).toBeTruthy();
    expect(within(view).getByRole("button", { name: "Главное сегодня: Утренняя прогулка 20 мин" })).toBeTruthy();
    const add = within(view).getByRole("button", { name: "Добавить миссию" });
    expect(add.className).toContain("lx-btn--primary");
    expect(unnamedButtons(view)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Карта" }));
    fireEvent.click(screen.getByRole("button", { name: "Начать: Утренняя прогулка 20 мин" }));
    const sheet = await screen.findByRole("dialog", { name: "Утренняя прогулка 20 мин" });
    const done = within(sheet).getByRole("button", { name: "Готово — отметить" });
    expect(done.className).toContain("lx-btn--primary");
    expect(within(sheet).getByRole("button", { name: "Не сейчас" })).toBeTruthy();
    expect(unnamedButtons(sheet)).toEqual([]);
  });

  it("week summary controls, including the notes checkbox inner ring", async () => {
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    const profile = screen.getByRole("region", { name: "Профиль" });
    expect(await within(profile).findByRole("button", { name: "Прошлая неделя" })).toBeTruthy();
    expect(within(profile).getByRole("button", { name: "Следующая неделя" })).toBeTruthy();
    fireEvent.click(within(profile).getByRole("button", { name: "Итог недели" }));
    const notes = within(profile).getByRole("checkbox", { name: "Включить заметки" });
    expect(notes.nextElementSibling?.className).toContain("lx-check__box");
    expect(notes.closest("label")?.className).toContain("lx-check");
    expect(notes.getAttribute("aria-describedby")).toBe("week-summary-note");
    const copy = within(profile).getByRole("button", { name: "Скопировать" });
    expect(copy.className).toContain("lx-btn--primary");
    expect(unnamedButtons(profile)).toEqual([]);
  });

  it("avatar swatches are named in Russian", async () => {
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    fireEvent.click(screen.getByRole("button", { name: "Собрать персонажа" }));
    expect(await screen.findByRole("button", { name: "Каштановый" })).toBeTruthy();
    for (const name of ["Каштановый", "Чёрный", "Блонд", "Рыжий", "Розовый", "Бирюзовый"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("tab", { name: "Лицо" }));
    for (const name of ["Фарфор", "Светлый", "Средний", "Загар", "Коричневый", "Тёмный"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: "chestnut" })).toBeNull();
    expect(screen.queryByRole("button", { name: "porcelain" })).toBeNull();
    expect(unnamedButtons()).toEqual([]);
  });

  it("demo badge is named text, not colour alone", async () => {
    vi.stubEnv("VITE_LEVEX_DEMO", "1");
    await renderApp();
    const badge = document.querySelector("[data-demo-badge]");
    expect(badge?.textContent).toMatch(/^Демо-данные/);
    expect(screen.getByText(/Демо-данные/)).toBeTruthy();
  });
});
