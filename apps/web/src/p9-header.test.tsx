// @vitest-environment jsdom
// P9 «Шапка без давления»: days with marks out of 7, no separate resource in the header, «Сегодня» has no extra line.
import { cleanup, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG, markWindow, playerDay, shiftDay } from "@levex/domain";
import { App } from "./App";
import type { Goal } from "./api";

const ROOT = process.cwd();
/** «серия» / «энергия» and their case forms. */
const PRESSURE = /сери[яиюей]|серий|энерги/iu;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Russian string and JSX text, without code comments. CSS is scanned whole, comments stripped. */
function texts(source: string, css: boolean): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  if (css) return [code];
  return [...code.matchAll(/"([^"\n]*)"|`([^`]*)`|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

describe("visible text has no «серия» and no «энергия»", () => {
  it("fails if those words appear in UI strings, the assistant prompt, demo copy, or the README", () => {
    const hits: string[] = [];
    const roots = ["apps/web/src", "apps/api/src/assistant", "apps/api/src/demo"].map((dir) => path.join(ROOT, dir));
    for (const dir of roots) {
      for (const file of files(dir)) {
        const css = file.endsWith(".css");
        for (const text of texts(readFileSync(file, "utf8"), css)) {
          if (PRESSURE.test(text)) hits.push(`${path.relative(ROOT, file)}: ${text.trim().slice(0, 120)}`);
        }
      }
    }
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    if (PRESSURE.test(readme)) hits.push("README.md");
    expect(hits).toEqual([]);
    expect(PRESSURE.test("Серия")).toBe(true);
    expect(PRESSURE.test("энергии")).toBe(true);
    expect(PRESSURE.test("0 дней с отметками из 7")).toBe(false);
  });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** 10:00 UTC is still the same calendar day in Asia/Jerusalem (UTC+2 or UTC+3). */
function atDay(day: string): string {
  return `${day}T10:00:00.000Z`;
}

const player = {
  id: "p1",
  nickname: "Игрок",
  avatarConfig: DEFAULT_AVATAR_CONFIG,
  progress: { xp: 50, level: 1, xpBySphere: { health: 50 } },
  today: { day: "2026-11-24", awarded: 1, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
};

function goal(id: string, completedAt?: string): Goal {
  return {
    id,
    title: "Прогулка",
    sphere: "health",
    xpReward: 10,
    status: completedAt ? "done" : "open",
    ...(completedAt ? { completedAt, xpGranted: completedAt.endsWith("no-xp") ? 0 : 10 } : {}),
  };
}

function server(goals: Goal[]) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/player") return json(player);
    if (url === "/goals") return json(goals);
    if (url === "/room") return json({ placements: [] });
    return json({ error: "not found" }, 404);
  }));
}

function squares(): string[] {
  return [...document.querySelectorAll(".marks__days i")].map((node) => node.getAttribute("data-mark") ?? "");
}

async function header(goals: Goal[]) {
  server(goals);
  render(<App />);
  await screen.findByText(/с отметками из 7/);
}

describe("header squares", () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("a gap in the middle only clears that square", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00.000Z"));
    const today = playerDay(new Date());
    await header([
      goal("a", atDay(shiftDay(today, -6))),
      goal("b", atDay(shiftDay(today, -4))),
      goal("c", atDay(shiftDay(today, -2))),
    ]);
    expect(squares()).toEqual(["yes", "no", "yes", "no", "yes", "no", "no"]);
    expect(screen.getByText("3 дня с отметками из 7")).toBeTruthy();
    expect(document.querySelector(".marks__days i.on")).toBeTruthy();
    expect(document.querySelector(".lvl-hex b")?.textContent).toBe("01");
    expect(document.querySelector(".xp-line")?.textContent).toContain("50/100");
  });

  it("zero marks and all 7 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00.000Z"));
    await header([goal("open")]);
    expect(squares()).toEqual(["no", "no", "no", "no", "no", "no", "no"]);
    expect(screen.getByText("0 дней с отметками из 7")).toBeTruthy();
    cleanup();

    const today = playerDay(new Date());
    await header(Array.from({ length: 7 }, (_, index) => goal(`d${index}`, atDay(shiftDay(today, index - 6)))));
    expect(squares()).toEqual(["yes", "yes", "yes", "yes", "yes", "yes", "yes"]);
    expect(screen.getByText("7 дней с отметками из 7")).toBeTruthy();
  });

  it("the square flips at midnight in Jerusalem", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T23:30:00.000Z"));
    await header([goal("night", "2026-11-23T22:30:00.000Z")]);
    expect(squares()).toEqual(["no", "no", "no", "no", "no", "no", "yes"]);
    expect(screen.getByText("1 день с отметками из 7")).toBeTruthy();
    cleanup();
    await header([goal("eve", "2026-11-23T21:30:00.000Z")]);
    expect(squares()).toEqual(["no", "no", "no", "no", "no", "yes", "no"]);
    expect(markWindow(["2026-11-23T21:30:00.000Z"], new Date()).count).toBe(1);
  });

  it("«Сегодня» has no extra line, and an empty square is not marked as a loss", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00.000Z"));
    await header([goal("open")]);
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    expect(today.querySelector(".streak-line")).toBeNull();
    expect(today.textContent).not.toMatch(PRESSURE);
    expect(today.textContent).toContain("Выполнено сегодня");
    const empty = document.querySelector(".marks__days i")!;
    expect(empty.className).not.toMatch(/bad|alarm|loss|off/);
    const css = readFileSync(path.join(ROOT, "apps/web/src/theme/levex-pro.css"), "utf8");
    const rule = css.match(/\.marks__days i \{([^}]*)\}/)?.[1] ?? "";
    const on = css.match(/\.marks__days i\.on \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/#5d6eae/);
    expect(rule).not.toMatch(/ff7a45|ff0000|#f00\b|red/i);
    expect(on).toContain("var(--lx-cyan)");
    expect(on).not.toMatch(/ff7a45|ff0000|red/i);
    expect(document.body.textContent).not.toMatch(PRESSURE);
  });
});
