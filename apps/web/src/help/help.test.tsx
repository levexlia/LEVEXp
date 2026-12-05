// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, HELP_LINES } from "@levex/domain";
import { App } from "../App";
import { HelpScreen } from "./HelpScreen";

const css = readFileSync(path.join(process.cwd(), "apps/web/src/styles.css"), "utf8");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderHelp(now: Date, russian = false) {
  return render(<HelpScreen onBack={() => {}} now={now} russian={russian} />);
}

describe("עזרה screen", () => {
  const ordinary = new Date("2026-06-15T09:00:00.000Z");

  it("renders every bundled service, not only 100, 105 and 1201", () => {
    renderHelp(ordinary);
    const ids = HELP_LINES.map((line) => line.id);
    expect(ids).toEqual(["100", "101", "105", "1201", "118", "sahar"]);
    for (const line of HELP_LINES) {
      const card = document.querySelector(`[data-service="${line.id}"]`);
      expect(card, line.id).toBeTruthy();
      expect(card!.textContent).toContain(line.name);
      if (line.num) expect(card!.textContent).toContain(line.num);
    }
    expect(screen.getByRole("heading", { name: "עזרה" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "סכנה עכשיו" }).textContent).toContain("100");
    expect(screen.getByRole("region", { name: "סכנה עכשיו" }).textContent).toContain("101");
    expect(screen.getByRole("region", { name: "סכנה עכשיו" }).textContent).not.toContain("1201");
  });

  it("has no level, XP, marks, or tab bar, and scrolls", () => {
    const view = renderHelp(ordinary);
    expect(view.container.querySelector("nav")).toBeNull();
    expect(view.container.querySelector(".marks")).toBeNull();
    expect(view.container.querySelector("[role=progressbar]")).toBeNull();
    expect(view.container.textContent).not.toContain("Уровень");
    expect(view.container.querySelector("[data-help-screen]")?.getAttribute("data-remote-updates")).toBe("off");
    expect(css).toMatch(/\.help-app\s*\{[^}]*overflow:\s*auto/);
    expect(css).toMatch(/\.help-tel\s*\{[^}]*min-height:\s*44px/);
  });

  it("opens every control outside the app, at least 44px, with no extra query", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderHelp(ordinary);
    const back = screen.getByRole("button", { name: "חזרה" });
    expect(Number.parseFloat(back.style.minHeight)).toBeGreaterThanOrEqual(44);
    fireEvent.click(back);
    const links = [...document.querySelectorAll("a")];
    expect(links.length).toBeGreaterThanOrEqual(6);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.getAttribute("rel")).toContain("noreferrer");
      expect(link.getAttribute("href")).not.toMatch(/[?#]/);
      expect(Number.parseFloat((link as HTMLElement).style.minHeight)).toBeGreaterThanOrEqual(44);
      const bdi = link.querySelector("bdi");
      if (bdi) expect(bdi.getAttribute("dir")).toBe("ltr");
    }
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(links[0]!);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("ПРИМЕР");
    expect(document.body.textContent).not.toContain("דוגמה /");
  });

  it("marks 105 as calmer and does not put a WhatsApp number or «אנונימי» on סה\"ר", () => {
    renderHelp(ordinary);
    const hotline = document.querySelector('[data-service="105"]')!;
    expect(hotline.className).toContain("calm");
    expect(hotline.textContent).toContain("לא שירות חירום");
    expect(hotline.textContent).toContain("ביום כיפור");
    expect(hotline.querySelector('a[href="tel:105"]')).toBeTruthy();
    expect(hotline.querySelector('a[href="https://wa.me/972521210105"]')).toBeTruthy();
    expect(hotline.querySelector('a[href^="tel:052"]')).toBeNull();
    expect(document.querySelector('[data-service="1201"] a[href="https://wa.me/972528451201"]')).toBeTruthy();
    const sms = document.querySelector('[data-service="118"] a[href="sms:0502270118"]');
    expect(sms?.textContent).toContain("הודעה");
    expect(sms?.textContent).not.toContain("וואטסאפ");
    expect(document.querySelector('[data-service="118"] a[href^="https://wa.me"]')).toBeNull();
    expect(document.querySelector('[data-service="100"] a[href^="https://wa.me"]')).toBeNull();
    expect(document.querySelector('[data-service="101"] a[href^="https://wa.me"]')).toBeNull();
    expect(document.querySelector('[data-service="sahar"] a[href^="https://wa.me"]')).toBeNull();
    for (const link of document.querySelectorAll("a")) {
      const href = link.getAttribute("href") ?? "";
      const label = link.textContent ?? "";
      if (href.startsWith("https://wa.me/")) {
        expect(href).toMatch(/^https:\/\/wa\.me\/972\d{9}$/);
        expect(link.getAttribute("rel")).toContain("noopener");
        expect(link.getAttribute("rel")).toContain("noreferrer");
      }
      if (/^(tel:|sms:)/.test(href)) expect(label).not.toContain("וואטסאפ");
      if (label.includes("וואטסאפ") && !href.startsWith("https://sahar.org.il/help")) {
        expect(href).toMatch(/^https:\/\/wa\.me\/972\d{9}$/);
      }
    }
    expect(document.body.textContent).not.toContain("ПРИМЕР");
    expect(document.body.textContent).not.toContain("דוגמה");
    const sahar = document.querySelector('[data-service="sahar"]')!;
    expect(sahar.textContent).not.toContain("אנונימי");
    expect(sahar.textContent).not.toMatch(/05\d/);
    expect(sahar.querySelector("a")?.getAttribute("href")).toBe("https://sahar.org.il/help/");
    const hours = [...document.querySelectorAll("bdi")].map((node) => node.textContent);
    expect(hours).toContain("24/7");
    expect(hours).toContain("08:00–02:00");
  });

  it("dials 100 for 105 on Yom Kippur and adds the Russian Sahar note only then", () => {
    renderHelp(new Date("2026-09-21T09:00:00.000Z"), true);
    const hotline = document.querySelector('[data-service="105"]')!;
    expect(hotline.querySelector('a[href="tel:105"]')).toBeNull();
    expect(hotline.querySelector('a[href="tel:100"]')?.textContent).toContain("100");
    expect(hotline.textContent).toContain("105");
    expect(document.querySelector('[data-service="sahar"]')!.textContent).toContain("на иврите и арабском");
    cleanup();
    renderHelp(ordinary, false);
    expect(document.body.textContent).not.toContain("на иврите и арабском");
  });
});

describe("עזרה from the app", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("replaces the game chrome and does not fetch when opened, including while the server is down", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === "/player") {
        return new Response(JSON.stringify({
          id: "p1",
          nickname: "Игрок",
          avatarConfig: DEFAULT_AVATAR_CONFIG,
          progress: { xp: 10, level: 1, xpBySphere: {} },
          today: { day: "2026-11-24", awarded: 0, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/goals") return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
      if (url === "/room") return new Response(JSON.stringify({ placements: [] }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response("no", { status: 404 });
    }));
    render(<App />);
    await screen.findByRole("button", { name: "עזרה" });
    const before = calls.length;
    fireEvent.click(screen.getByRole("button", { name: "עזרה" }));
    expect(screen.getByRole("heading", { name: "עזרה" })).toBeTruthy();
    expect(document.querySelector("nav")).toBeNull();
    expect(document.querySelector("[role=progressbar]")).toBeNull();
    expect(document.querySelectorAll("[data-service]")).toHaveLength(HELP_LINES.length);
    expect(calls.length).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "חזרה" }));
    await waitFor(() => expect(document.querySelector("nav")).toBeTruthy());
    cleanup();

    const downCalls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      downCalls.push(String(input));
      return new Response("down", { status: 502 });
    }));
    render(<App />);
    await screen.findByRole("heading", { name: "Сервер игры не отвечает" });
    const fetched = downCalls.length;
    fireEvent.click(screen.getByRole("button", { name: "עזרה" }));
    expect(screen.getByRole("heading", { name: "עזרה" })).toBeTruthy();
    expect(document.querySelectorAll("[data-service]")).toHaveLength(6);
    expect(downCalls.length).toBe(fetched);
    expect(downCalls.some((url) => url.includes("prefilter") || url.includes("help"))).toBe(false);
  });
});

describe("help lines stay out of the web phrase bundle", () => {
  it("does not reference the server phrase file", () => {
    const root = path.join(process.cwd(), "apps/web/src");
    const files = walk(root).filter((file) => /\.(ts|tsx|css)$/.test(file) && !/\.test\.tsx?$/.test(file));
    const hits = files.filter((file) => readFileSync(file, "utf8").includes("prefilter-phrases") || readFileSync(file, "utf8").includes("sh-he-001"));
    expect(hits).toEqual([]);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
