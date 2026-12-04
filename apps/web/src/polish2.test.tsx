// @vitest-environment jsdom
/**
 * Polish 2: (1) «Главное» in «Сегодня» covers only the pinned rows — the others sit under «Ещё на сегодня» with a
 * clear gap (regression: with one pin of three, «Главное» looked like the heading of all three rows);
 * (2) demo mode on a phone: the sticky header folds its screen-title row after scrolling, with hysteresis,
 * keeping the badge, the bars and the h1 in the accessibility tree.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, playerDay } from "@levex/domain";
import { App, COMPACT_TOP_OFF, COMPACT_TOP_ON, nextCompactTop } from "./App";
import type { Goal } from "./api";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function server(goals: Goal[]) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/player") return json({ id: "p1", nickname: "Демо", avatarConfig: DEFAULT_AVATAR_CONFIG, progress: { xp: 260, level: 3, xpBySphere: {} }, streak: 1, energy: { current: 50, max: 50 }, today: { day: playerDay(new Date()), awarded: 2, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 } });
    if (url === "/room") return json({ placements: [] });
    if (url === "/goals") return json(goals);
    return json({ error: "not found" }, 404);
  }));
}
const g = (id: string, title: string, extra: Partial<Goal> = {}): Goal => ({ id, title, sphere: "career", xpReward: 10, status: "open", ...extra });
const todayPanel = () => screen.getByRole("complementary", { name: "Сегодня" });
const titles = (root: HTMLElement) => [...root.querySelectorAll(".mission__ttl")].map((node) => node.textContent);

let scrollY = 0;
function stubMedia(narrow: boolean) {
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: query === "(max-width: 599px)" ? narrow : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  })));
}
function scrollTo(y: number) {
  scrollY = y;
  act(() => {
    window.dispatchEvent(new Event("scroll"));
  });
}

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  scrollY = 0;
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("«Главное» covers only the pinned missions (regression)", () => {
  const today = () => playerDay(new Date());

  it("one pinned of three: «Главное» holds 1 row, «Ещё на сегодня» the other 2", async () => {
    server([g("a", "Первое"), g("b", "Второе", { pinnedOn: today() }), g("c", "Третье")]);
    render(<App />);
    await screen.findByText(/с отметками из 7/);
    const pinned = within(todayPanel()).getByRole("region", { name: "Главное" });
    expect(titles(pinned)).toEqual(["Второе"]);
    expect(within(pinned).getByRole("button", { name: "Снять «Главное»: Второе" }).getAttribute("aria-pressed")).toBe("true");
    const rest = within(todayPanel()).getByRole("region", { name: "Ещё на сегодня" });
    expect(titles(rest).sort()).toEqual(["Первое", "Третье"]);
    for (const row of rest.querySelectorAll(".mission")) expect(row.classList.contains("is-pinned")).toBe(false);
    // the headings come in this order, each right above its own rows
    expect(within(todayPanel()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Главное", "Ещё на сегодня"]);
  });

  it("no pins: no headings at all, the three rows as before; all pinned: no «Ещё на сегодня»", async () => {
    server([g("a", "Первое"), g("b", "Второе"), g("c", "Третье")]);
    const first = render(<App />);
    await screen.findByText(/с отметками из 7/);
    expect(within(todayPanel()).queryByRole("region", { name: "Главное" })).toBeNull();
    expect(within(todayPanel()).queryByRole("region", { name: "Ещё на сегодня" })).toBeNull();
    expect(titles(todayPanel())).toHaveLength(3);
    first.unmount();
    server([g("a", "Первое", { pinnedOn: today() }), g("b", "Второе", { pinnedOn: today() }), g("c", "Третье", { pinnedOn: today() })]);
    render(<App />);
    await screen.findByText(/с отметками из 7/);
    expect(titles(within(todayPanel()).getByRole("region", { name: "Главное" }))).toHaveLength(3);
    expect(within(todayPanel()).queryByRole("region", { name: "Ещё на сегодня" })).toBeNull();
  });

  it("yesterday's pin does not count: no «Главное» heading over today's rows", async () => {
    server([g("a", "Первое", { pinnedOn: "2020-01-01" }), g("b", "Второе"), g("c", "Третье")]);
    render(<App />);
    await screen.findByText(/с отметками из 7/);
    expect(within(todayPanel()).queryByRole("region", { name: "Главное" })).toBeNull();
  });

  it("CSS (same at 390 and 1280): the gap after «Главное» is clearly larger than the gap between rows", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(join(here, "theme/levex-pro.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const gap = Number(css.match(/\.today-pinned \{ margin: 0 0 (\d+)px; \}/)?.[1]);
    expect(gap).toBeGreaterThanOrEqual(16);
    // no width-specific override of the group spacing
    expect(css.match(/\.today-pinned \{/g)).toHaveLength(1);
  });
});

describe("folding the demo header on phones", () => {
  it("hysteresis: folds after 96px, unfolds only below 24px; never on wide screens", () => {
    expect(COMPACT_TOP_ON - COMPACT_TOP_OFF).toBeGreaterThan(50); // more than the folded row (34px at 390)
    expect(nextCompactTop(false, 96, true)).toBe(false);
    expect(nextCompactTop(false, 97, true)).toBe(true);
    expect(nextCompactTop(true, 60, true)).toBe(true); // the page moving up after the fold keeps it folded
    expect(nextCompactTop(true, 25, true)).toBe(true);
    expect(nextCompactTop(true, 24, true)).toBe(false);
    expect(nextCompactTop(false, 60, true)).toBe(false); // unfolding near the top does not fold again
    expect(nextCompactTop(true, 500, false)).toBe(false);
  });

  async function renderDemo(narrow: boolean) {
    vi.stubEnv("VITE_LEVEX_DEMO", "1");
    stubMedia(narrow);
    server([g("a", "Первое")]);
    const view = render(<App />);
    await screen.findByText(/с отметками из 7/);
    return view.container.querySelector("header.top") as HTMLElement;
  }

  it("phone: scrolling folds the title row; the badge, the bars and the h1 stay (in the DOM and as a heading)", async () => {
    const header = await renderDemo(true);
    expect(header.classList.contains("top--compact")).toBe(false);
    scrollTo(200);
    expect(header.classList.contains("top--compact")).toBe(true);
    expect(within(header).getByRole("heading", { level: 1 })).toBeTruthy();
    expect(header.querySelector("[data-demo-badge]")).not.toBeNull();
    expect(header.querySelector(".xp-seg")).not.toBeNull();
    expect(header.querySelector(".meters")).not.toBeNull();
    scrollTo(60);
    expect(header.classList.contains("top--compact")).toBe(true);
    scrollTo(10);
    expect(header.classList.contains("top--compact")).toBe(false);
  });

  it("wide screen in demo mode and normal mode on a phone: never folds", async () => {
    const wide = await renderDemo(false);
    scrollTo(400);
    expect(wide.classList.contains("top--compact")).toBe(false);
    cleanup();
    vi.unstubAllEnvs();
    stubMedia(true);
    server([g("a", "Первое")]);
    const { container } = render(<App />);
    await screen.findByText(/с отметками из 7/);
    scrollTo(400);
    expect(container.querySelector("header.top")!.classList.contains("top--compact")).toBe(false);
  });

  it("CSS: folded visually only (no display:none / visibility), phones only, no transition under reduced motion", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(join(here, "theme/levex-pro.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const folded = css.match(/@media \(max-width: 599px\) \{[^@]*?\.top\.top--sticky\.top--compact \.screen-title \{([^}]*)\}/)?.[1] ?? "";
    expect(folded).toMatch(/max-height: 0/);
    expect(folded).toMatch(/opacity: 0/);
    expect(folded).not.toMatch(/display|visibility/);
    expect(css).toMatch(/@media \(max-width: 599px\) and \(prefers-reduced-motion: reduce\) \{\s*\.top\.top--sticky \.screen-title \{ transition: none; \}/);
    // the badge and the bars are never folded
    expect(css).not.toMatch(/top--compact (\.demo-badge|\.meters|\.xp-line)/);
  });
});
