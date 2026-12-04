// @vitest-environment jsdom
// P3 «Строгий вид в коде» (scene19): header placeholders while /player loads, screen titles, «Портрет» in Профиль,
// one glowing primary button per screen, the current place glow, the 64px map robot.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, playerDay } from "@levex/domain";
import { App } from "./App";
import type { Goal } from "./api";
import { ASSISTANT_ROBOT_SIZE } from "./assistant/art";
import { PORTRAIT_VIEWBOX } from "./avatar/Avatar";
import { HomeMap } from "./HomeMap";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const player = {
  id: "p1",
  nickname: "Игрок",
  avatarConfig: DEFAULT_AVATAR_CONFIG,
  progress: { xp: 150, level: 2, xpBySphere: { health: 150 } },
  streak: 3,
  energy: { current: 40, max: 50 },
  today: { day: playerDay(new Date()), awarded: 1, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
};
const GOALS: Goal[] = [
  { id: "walk", title: "Утренняя прогулка 20 мин", sphere: "health", xpReward: 10, status: "open", templateId: "seed-walk" },
  { id: "focus", title: "25 минут над важной задачей", sphere: "career", xpReward: 10, status: "open", templateId: "career-focus" },
];

/** API whose /player answer waits for `release()`. */
function slowServer() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/player") {
      await gate;
      return json(player);
    }
    if (url === "/goals") return json(GOALS);
    if (url === "/room") return json({ placements: [] });
    return json({ error: "not found" }, 404);
  }));
  return { release: () => release() };
}

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("header while /player is loading", () => {
  it("shows neutral placeholders, never 0/100, 00, 50/50 or «Уровень 01»; the real numbers replace them", async () => {
    const api = slowServer();
    render(<App />);
    const top = document.querySelector("header.top")!;
    expect(top.classList.contains("is-loading")).toBe(true);
    expect(top.getAttribute("aria-busy")).toBe("true");
    expect(top.textContent).not.toMatch(/\d/);
    expect(top.querySelectorAll(".skel").length).toBe(3);
    expect(top.querySelector(".lvl-hex b")).toBeNull();
    const bar = screen.getByRole("progressbar", { name: "XP до следующего уровня" });
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    expect(bar.querySelectorAll("i.on")).toHaveLength(0);
    expect(top.textContent).toContain("Загружаю прогресс…");
    // The body is a placeholder too: no level-1 map, no «Сегодня» with zeros.
    expect(document.querySelector("[data-loading]")).not.toBeNull();
    expect(document.querySelector(".map-frame, .stage-side")).toBeNull();

    api.release();
    await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
    expect(top.classList.contains("is-loading")).toBe(false);
    expect(top.getAttribute("aria-busy")).toBeNull();
    expect(top.querySelector(".meters")!.textContent).toContain("02");
    expect(top.querySelector(".marks__label")!.textContent).toBe("0 дней с отметками из 7");
    expect(top.textContent).not.toContain("40/50");
    expect(top.textContent).not.toContain("50/50");
    expect(top.querySelector(".xp-line")!.textContent).toContain("50/100");
    expect(screen.getByRole("progressbar", { name: "XP до следующего уровня" }).getAttribute("aria-valuenow")).toBe("50");
    expect(document.querySelector("[data-loading]")).toBeNull();
    expect(document.querySelector(".map-frame")).not.toBeNull();
  });
});

async function loaded() {
  const api = slowServer();
  render(<App />);
  api.release();
  await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
}

describe("first load fails with an answer that is not game data", () => {
  function failing(first: () => Response) {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/player") return ++calls === 1 ? first() : json(player);
      if (url === "/goals") return json(GOALS);
      if (url === "/room") return json({ placements: [] });
      return json({ error: "not found" }, 404);
    }));
  }

  for (const [name, first] of [
    ["4xx", () => json({ error: "Игрок не найден" }, 404)],
    ["invalid JSON", () => new Response("<html>oops", { status: 200, headers: { "content-type": "text/html" } })],
    ["an empty body", () => new Response("", { status: 200 })],
  ] as const) {
    it(`${name}: the error screen with «Обновить», not endless placeholders; «Обновить» loads the game`, async () => {
      failing(first);
      render(<App />);
      const box = await waitFor(() => {
        const el = document.querySelector("[data-server-down]");
        expect(el).not.toBeNull();
        return el!;
      });
      expect(box.getAttribute("data-server-down")).toBe("failed");
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Не получилось загрузить игру");
      expect(document.querySelector("[data-loading], header.top.is-loading")).toBeNull();
      expect(document.body.textContent).not.toMatch(/0\/100|Уровень\s*01/);
      fireEvent.click(screen.getByRole("button", { name: "Обновить" }));
      await waitFor(() => expect(document.querySelector(".lvl-hex b")?.textContent).toBe("02"));
      expect(document.querySelector("[data-server-down]")).toBeNull();
    });
  }
});

describe("scene19 screens", () => {
  it("screen title (h1) per section; the logo lives in the navigation", async () => {
    await loaded();
    const title = () => document.querySelector("header.top h1.screen-title")!;
    expect(title().textContent).toBe("Карта");
    expect(title().classList.contains("is-map")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    expect(title().textContent).toBe("Миссии");
    expect(title().classList.contains("is-map")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    expect(title().textContent).toBe("Профиль");
    expect(screen.getByRole("navigation", { name: "Разделы" }).querySelector(".brand")?.textContent).toBe("LEVEX");
    expect(document.querySelector("header.top .brand")).toBeNull();
    // 960–1023px: a header copy of the logo (CSS shows it only there, the tab bar is at the bottom).
    expect(document.querySelector("header.top .top-brand")?.textContent).toBe("LEVEX");
  });

  it("Tab reaches the navigation before the content: DOM order, no positive tabindex", async () => {
    await loaded();
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    const main = document.querySelector("main")!;
    expect(nav.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const focusable = [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")].filter((e) => !e.hasAttribute("disabled"));
    expect(focusable.filter((e) => Number(e.getAttribute("tabindex")) > 0)).toEqual([]);
    const firstInMain = focusable.findIndex((e) => main.contains(e));
    const lastInNav = focusable.map((e) => nav.contains(e)).lastIndexOf(true);
    expect(lastInNav).toBeGreaterThanOrEqual(0);
    expect(firstInMain).toBeGreaterThan(lastInNav);
  });

  it("one glowing primary button per screen: Proof on the map, «Добавить миссию» on Миссии, «Готово — отметить» in «Начать»", async () => {
    await loaded();
    const primaries = () => [...document.querySelectorAll(".lx-btn--primary")].map((button) => button.textContent);
    expect(primaries()).toEqual(["Proof"]);
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    expect(primaries()).toEqual(["Добавить миссию"]);
    fireEvent.click(screen.getAllByRole("button", { name: /^Начать:/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect([...dialog.querySelectorAll(".lx-btn--primary")].map((button) => button.textContent)).toEqual(["Готово — отметить"]);
  });

  it("two-column wrappers on Миссии: the board, then «Свои миссии / Новая миссия / Выполнены»", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Миссии" }));
    const view = screen.getByRole("region", { name: "Миссии" });
    const main = view.querySelector(":scope > .missions-main")!;
    const aside = view.querySelector(":scope > .missions-aside")!;
    expect(main.textContent).toContain("Доступны");
    expect(aside.querySelector(".own-missions")).not.toBeNull();
    expect(aside.querySelector(".new-mission")).not.toBeNull();
  });

  it("Профиль: always «Портрет» (shoulders up, two tones, hex frame), no view switcher", async () => {
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Профиль" }));
    const portrait = document.querySelector(".profile-avatar[data-portrait='duo']")!;
    expect(portrait).not.toBeNull();
    const svg = screen.getByRole("img", { name: "Мой персонаж" });
    expect(portrait.contains(svg)).toBe(true);
    expect(svg.getAttribute("viewBox")).toBe(PORTRAIT_VIEWBOX);
    expect(svg.getAttribute("data-tone")).toBe("duo");
    expect(svg.querySelector("filter feColorMatrix")).not.toBeNull();
    expect(svg.querySelector("filter feComponentTransfer")).not.toBeNull();
    expect(portrait.querySelector(".portrait__frame polygon")?.getAttribute("stroke-width")).toBe("1.6");
    expect(document.body.textContent).not.toMatch(/Силуэт|Инициалы|Вид в профиле/);
    // Hero, then journal, then gallery in the DOM (phone order); ≥ 1024px grid areas put them in two columns.
    const profile = document.querySelector("section.profile")!;
    expect([...profile.children].map((child) => child.className).filter(Boolean)).toEqual(["sr-only", "profile-hero", "journal", "gallery-block"]);
    expect(profile.querySelector(".profile-level")?.textContent).toBe("Уровень 2 · 50/100 XP");
  });

  it("map robot is 64×96 (was 80×120)", async () => {
    await loaded();
    expect(ASSISTANT_ROBOT_SIZE).toEqual({ width: 64, height: 96 });
    const img = document.querySelector(".map-robot img:not(.map-robot__marker)")!;
    expect(img.getAttribute("width")).toBe("64");
    expect(img.getAttribute("height")).toBe("96");
  });
});

describe("map glow", () => {
  it("only the current place's dome carries the glow class", () => {
    const states = new Map([["home", "current"], ["study", "available"], ["park", "locked"], ["workshop", "locked"], ["center", "locked"]] as const);
    const { container } = render(<HomeMap states={states} reducedMotion onOpen={() => {}} />);
    const domes = [...container.querySelectorAll("image.dome")];
    expect(domes).toHaveLength(5);
    const current = domes.filter((dome) => dome.classList.contains("is-current"));
    expect(current).toHaveLength(1);
    expect(current[0]!.getAttribute("href")).toContain("home_current");
    expect((current[0] as SVGElement).style.getPropertyValue("--place")).toBe("var(--lx-place-home)");
  });
});
