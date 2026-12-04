// @vitest-environment jsdom
/**
 * P4 «Демо-данные» (web): the header badge shows only under `npm run demo` (VITE_LEVEX_DEMO=1), is readable text
 * (not colour alone) with a screen-reader explanation; and the P4 fix — at phone width the week summary field
 * has one more row of height.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App, isDemoMode } from "./App";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function server() {
  const player = {
    id: "p1",
    nickname: "Демо",
    avatarConfig: DEFAULT_AVATAR_CONFIG,
    progress: { xp: 250, level: 3, xpBySphere: {} as Record<string, number> },
    streak: 1,
    energy: { current: 50, max: 50 },
    today: { day: "2026-12-01", awarded: 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/player") return json(player);
    if (url === "/room") return json({ placements: [] });
    if (url === "/goals") return json([]);
    return json({ error: "not found" }, 404);
  }));
}

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  localStorage.clear();
  server();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("«Демо-данные» badge", () => {
  it("demo mode: in the header, visible text plus an explanation for screen readers", async () => {
    vi.stubEnv("VITE_LEVEX_DEMO", "1");
    expect(isDemoMode()).toBe(true);
    const { container } = render(<App />);
    await screen.findByText(/с отметками из 7/);
    const badge = container.querySelector("header.top [data-demo-badge]") as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe("Демо-данные: это показ на примерном игроке, не настоящий прогресс");
    expect(badge.querySelector(".sr-only")).not.toBeNull();
    expect(screen.getByText(/Демо-данные/)).toBe(badge);
  });

  it("normal mode (no env, or anything but 1): no badge", async () => {
    for (const value of [undefined, "0", "true"]) {
      if (value === undefined) vi.unstubAllEnvs();
      else vi.stubEnv("VITE_LEVEX_DEMO", value);
      const { container, unmount } = render(<App />);
      await screen.findByText(/с отметками из 7/);
      expect(container.querySelector("[data-demo-badge]")).toBeNull();
      expect(screen.queryByText(/Демо-данные/)).toBeNull();
      unmount();
    }
  });
});

describe("CSS", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(join(here, "theme/levex-pro.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("badge: not colour alone (border + text), tokens, never wraps", () => {
    const rule = css.match(/\.top \.demo-badge \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/border: 1px solid var\(--lx-gold\)/);
    expect(rule).toMatch(/color: var\(--lx-gold\)/);
    expect(rule).toMatch(/white-space: nowrap/);
  });

  it("week summary at phone width: one more row of height (the last line is not clipped)", () => {
    const block = css.match(/@media \(max-width: 599px\) \{\s*\.lx-week__summary-text \{([^}]*)\}/)?.[1] ?? "";
    expect(block).toMatch(/padding-bottom: calc\(10px \+ 1lh\)/);
    expect(block).toMatch(/padding-bottom: calc\(10px \+ 1\.5em\)/); // fallback before lh
  });
});
