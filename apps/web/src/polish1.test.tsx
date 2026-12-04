// @vitest-environment jsdom
/**
 * Polish 1: in demo mode the header with «Демо-данные» is sticky (opaque, below dialogs and the toast, safe-area,
 * scroll-padding from its real height); map places show a keyboard focus ring on :focus-visible — an outline with
 * enough contrast, never a glow.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App } from "./App";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/player") return json({ id: "p1", nickname: "Демо", avatarConfig: DEFAULT_AVATAR_CONFIG, progress: { xp: 260, level: 3, xpBySphere: {} }, streak: 1, energy: { current: 50, max: 50 }, today: { day: "2026-12-01", awarded: 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 } });
    if (url === "/room") return json({ placements: [] });
    if (url === "/goals") return json([]);
    return json({ error: "not found" }, 404);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const here = dirname(fileURLToPath(import.meta.url));
const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const pro = strip(readFileSync(join(here, "theme/levex-pro.css"), "utf8"));
const base = strip(readFileSync(join(here, "styles.css"), "utf8"));
/** [selector, body] of every rule, media blocks flattened. */
const rules = (css: string) => [...css.replace(/@media[^{]*\{/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!] as const);
const body = (css: string, selector: string) => rules(css).filter(([sel]) => sel === selector).map(([, b]) => b).join(";");
const zOf = (css: string, selector: string) => Number(body(css, selector).match(/z-index:\s*(\d+)/)?.[1]);

describe("sticky demo header", () => {
  it("demo mode: the header is sticky and its height feeds scroll-padding; cleaned up on unmount", async () => {
    vi.stubEnv("VITE_LEVEX_DEMO", "1");
    const { container, unmount } = render(<App />);
    await screen.findByText(/с отметками из 7/);
    const header = container.querySelector("header.top")!;
    expect(header.classList.contains("top--sticky")).toBe(true);
    expect(header.querySelector("[data-demo-badge]")).not.toBeNull();
    expect(document.documentElement.classList.contains("has-sticky-top")).toBe(true);
    expect(document.documentElement.style.getPropertyValue("--lx-top-h")).toMatch(/^\d+px$/);
    unmount();
    expect(document.documentElement.classList.contains("has-sticky-top")).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--lx-top-h")).toBe("");
  });

  it("normal mode: the header scrolls as before", async () => {
    const { container } = render(<App />);
    await screen.findByText(/с отметками из 7/);
    expect(container.querySelector("header.top")!.classList.contains("top--sticky")).toBe(false);
    expect(document.documentElement.classList.contains("has-sticky-top")).toBe(false);
  });

  it("CSS: opaque, above the map, below the sheet, the chat and the toast; safe-area; scroll-padding top and bottom", () => {
    const sticky = body(pro, ".top.top--sticky");
    expect(sticky).toMatch(/position: sticky/);
    expect(sticky).toMatch(/top: 0/);
    expect(sticky).toMatch(/background: var\(--lx-bg\)/);
    expect(sticky).toMatch(/env\(safe-area-inset-top\)/);
    const z = zOf(pro, ".top.top--sticky");
    expect(z).toBeGreaterThan(zOf(base, ".proof-row"));
    expect(z).toBeLessThan(zOf(base, ".lx-chat-root"));
    expect(z).toBeLessThan(zOf(base, ".toast-live"));
    expect(base).toMatch(/\.sheet-back \{[^}]*z-index: 5/);
    expect(body(pro, "html.has-sticky-top")).toMatch(/scroll-padding-top: calc\(var\(--lx-top-h, 0px\) \+ 12px\)/);
    expect(body(pro, "html.has-sticky-top")).toMatch(/scroll-padding-bottom: calc\(68px \+ env\(safe-area-inset-bottom\)/);
    // the map's own layers (hint z 5) stay under the header; the builder preview stops below it
    expect(body(pro, "html.has-sticky-top .map-column")).toMatch(/isolation: isolate/);
    expect(body(pro, "html.has-sticky-top .platform")).toMatch(/top: calc\(var\(--lx-top-h/);
  });
});

/** WCAG relative luminance contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
const token = (name: string) => pro.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "i"))![1]!;

describe("map places: keyboard focus ring", () => {
  it("every place has the two-tone ring (hidden from screen readers)", async () => {
    const { container } = render(<App />);
    await screen.findByText(/с отметками из 7/);
    const nodes = [...container.querySelectorAll(".map-node")];
    expect(nodes.length).toBeGreaterThan(0);
    for (const node of nodes) {
      expect(node.getAttribute("tabindex")).toBe("0");
      expect(node.querySelectorAll(".map-node__ring--halo").length).toBe(1);
      expect(node.querySelectorAll(".map-node__ring--line").length).toBe(1);
      for (const ring of node.querySelectorAll(".map-node__ring")) expect(ring.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("CSS: shown only on :focus-visible, an outline-like stroke, not a glow (no filter or shadow on map places)", () => {
    expect(body(pro, ".map-node__ring")).toMatch(/stroke-opacity: 0/);
    expect(body(pro, ".map-node:focus-visible .map-node__ring")).toMatch(/stroke-opacity: 1/);
    expect(body(pro, ".map-node__ring--line")).toMatch(/stroke: var\(--lx-cyan-soft\); stroke-width: 3px/);
    expect(body(pro, ".map-node__ring--halo")).toMatch(/stroke: var\(--lx-bg-deep\)/);
    for (const [selector, declarations] of [...rules(pro), ...rules(base)]) {
      if (!selector.includes("map-node")) continue;
      expect(declarations, selector).not.toMatch(/filter|shadow|--lx-glow/);
    }
  });

  it("contrast: the light line ≥ 3:1 against the night background and against its dark halo", () => {
    expect(contrast(token("--lx-cyan-soft"), token("--lx-bg"))).toBeGreaterThanOrEqual(3);
    expect(contrast(token("--lx-cyan-soft"), token("--lx-bg-deep"))).toBeGreaterThanOrEqual(3);
    expect(contrast(token("--lx-cyan-soft"), token("--lx-bg-sky"))).toBeGreaterThanOrEqual(3);
  });
});
