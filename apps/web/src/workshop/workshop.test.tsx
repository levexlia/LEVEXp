// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LENGTH_LIMIT_TEXT, type DailyLedger, type Project } from "@levex/domain";
import type { Goal } from "../api";
import { ReadyMoment } from "./moments";
import { WorkshopScreen } from "./WorkshopScreen";
import { WS } from "./copy";
import { HE_LIMIT_DRAFT, HE_WORKSHOP_DRAFT, HEBREW_DRAFT_STATUS } from "./he-draft";
import { READY_SEEN_KEY, THINGS_FILENAME, buildThingsFile, stepXpLabel } from "./model";

const now = new Date("2026-12-06T10:00:00.000Z");

function project(patch: Partial<Project> & Pick<Project, "id" | "status" | "stage">): Project {
  return {
    title: "Фонарь",
    sphere: "creativity",
    createdAt: "2026-12-01T08:00:00.000Z",
    steps: [{ id: "s1", title: "Сложить бумагу", status: "doing" }],
    ...patch,
  };
}

function goal(patch: Partial<Goal> = {}): Goal {
  return { id: "g1", title: "Сложить бумагу", sphere: "creativity", xpReward: 10, status: "open", projectId: "p1", stepId: "s1", ...patch };
}

function screenOf(projects: Project[], goals: Goal[] = [goal()], capLedger?: DailyLedger) {
  return render(
    <WorkshopScreen
      projects={projects}
      goals={goals}
      level={1}
      now={now}
      busy={false}
      reducedMotion={false}
      sphereName={(id) => id}
      onBack={() => undefined}
      onChanged={() => undefined}
      onActivity={() => undefined}
      onComplete={() => undefined}
      onQuickProof={() => undefined}
      capLedger={capLedger}
    />,
  );
}

describe("workbench screens", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("empty bench offers only «Своя идея»", () => {
    screenOf([]);
    expect(screen.getByRole("heading", { name: WS.emptyTitle })).toBeTruthy();
    expect(screen.getByRole("button", { name: WS.ownIdea })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /ночник|комикс|плейлист|рецепт/i })).toBeNull();
  });

  it("draws at most stage 3 while the project is active, and stage 4 only on the shelf", () => {
    const view = screenOf([project({ id: "p1", status: "active", stage: 4 })]);
    expect(view.container.querySelector("[data-display-stage]")?.getAttribute("data-display-stage")).toBe("3");
    expect(view.container.querySelector("[data-display-stage] [data-stage='4']")).toBeNull();
    view.unmount();
    const done = project({
      id: "p1",
      status: "done",
      stage: 4,
      finishedAt: "2026-12-06T09:00:00.000Z",
      resultNote: "Свет",
      steps: [{ id: "s1", title: "Сложить бумагу", status: "done", doneAt: "2026-12-06T09:00:00.000Z" }],
    });
    const shelf = screenOf([done], []);
    fireEvent.click(screen.getByRole("button", { name: /Полка/ }));
    expect(shelf.container.querySelector("[data-workshop-view='shelf'] [data-stage='4']")).not.toBeNull();
    expect(screen.getByText("Полка: 1 из 6 мест")).toBeTruthy();
  });

  it("says +10 XP until the own cap is spent, then a calm «без XP»", () => {
    const paid = [1, 2, 3].map((n) => goal({
      id: `d${n}`,
      title: `Дело ${n}`,
      status: "done",
      xpGranted: 10,
      completedAt: "2026-12-06T08:00:00.000Z",
      projectId: undefined,
      stepId: undefined,
    }));
    expect(stepXpLabel(goal(), [goal()], now)).toEqual({ text: "+10 XP", quiet: false });
    expect(stepXpLabel(goal(), [...paid, goal()], now)).toEqual({ text: "без XP", quiet: true });
    const view = screenOf([project({ id: "p1", status: "active", stage: 1 })], [...paid, goal()]);
    const line = view.container.querySelector("[data-xp]")!;
    expect(line.textContent).toBe("без XP");
    expect(line.className).toContain("is-quiet");
    expect(line.className).not.toMatch(/danger|error|red/i);
    view.unmount();
    const open = screenOf([project({ id: "p1", status: "active", stage: 1 })], [goal()]);
    expect(open.container.querySelector("[data-xp]")?.textContent).toBe("+10 XP");
  });

  it("the ready moment closes on a tap or Esc, does not trap the page, and is static when motion is reduced", () => {
    vi.useFakeTimers();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const view = render(<ReadyMoment title="Фонарь" tint="var(--lx-place-workshop)" reducedMotion={false} onClose={onClose} />);
    const moment = view.container.querySelector("[data-ready-moment]")!;
    expect(moment.getAttribute("role")).toBe("status");
    expect(moment.getAttribute("aria-modal")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: WS.close }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(document.activeElement).toBe(opener);
    const again = render(<ReadyMoment title="Фонарь" tint="var(--lx-place-park)" reducedMotion onClose={onClose} />);
    expect(again.container.querySelector("[data-reduced]")?.getAttribute("data-reduced")).toBe("true");
    fireEvent.click(again.container.querySelector("[data-ready-moment]")!);
    expect(onClose).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2000);
    expect(onClose).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
    opener.remove();
  });

  it("opening and closing «Показать вживую» from the shelf sends no request and writes nothing", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const before = JSON.stringify(localStorage);
    const done = project({
      id: "p1",
      status: "done",
      stage: 4,
      resultNote: "Свет",
      finishedAt: "2026-12-06T09:00:00.000Z",
      steps: [{ id: "s1", title: "Сложить", status: "done" }],
    });
    screenOf([done], []);
    fireEvent.click(screen.getByRole("button", { name: /Полка/ }));
    fireEvent.click(screen.getByRole("button", { name: WS.show }));
    expect(screen.getByText(WS.showNote)).toBeTruthy();
    expect(screen.queryByText(/мам|поделиться|qr/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: WS.close }));
    expect(screen.queryByText(WS.showNote)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(localStorage)).toBe(before);
  });

  it("an open step says «без XP» when the cap is already used, even if those goals are gone", () => {
    const ledger: DailyLedger = {
      day: "2026-12-06",
      awarded: 3,
      ownAwarded: 3,
      awardCap: 5,
      ownAwardCap: 3,
      templates: new Set(),
      goalIds: new Set(["gone-1", "gone-2", "gone-3"]),
    };
    const view = screenOf([project({ id: "p1", status: "active", stage: 1 })], [goal()], ledger);
    expect(view.container.querySelector("[data-xp]")?.textContent).toBe("без XP");
    expect(view.container.querySelector("[data-xp]")?.className).toContain("is-quiet");
  });

  it("deleting a thing drops its ready-moment mark", async () => {
    localStorage.setItem(READY_SEEN_KEY, JSON.stringify(["p1", "keep"]));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/projects/p1" && init?.method === "DELETE") return new Response(null, { status: 204 });
      return new Response("no", { status: 500 });
    }));
    const done = project({
      id: "p1",
      status: "done",
      stage: 4,
      finishedAt: "2026-12-06T09:00:00.000Z",
      steps: [{ id: "s1", title: "Сложить", status: "done" }],
    });
    screenOf([done], []);
    fireEvent.click(screen.getByRole("button", { name: /Полка/ }));
    fireEvent.click(screen.getByRole("button", { name: WS.remove }));
    fireEvent.click(screen.getByRole("button", { name: WS.yesDelete }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(READY_SEEN_KEY) ?? "[]")).toEqual(["keep"]));
  });

  it("the device file has the thing and not the nickname, player id, notes or chat", () => {
    const done = project({
      id: "SECRET_PROJECT",
      status: "done",
      stage: 4,
      idea: "IDEA_SECRET",
      resultNote: "RESULT_SECRET",
      finishedAt: "2026-12-06T09:00:00.000Z",
      readyWhen: ["Светит"],
      criteriaMet: [true],
      steps: [{ id: "s1", title: "Сложить", status: "done", goalId: "SECRET_GOAL", doneAt: "2026-12-06T09:00:00.000Z" }],
    });
    const file = buildThingsFile([done], [goal({ id: "SECRET_GOAL", status: "done", xpGranted: 10, focusMinutes: 15, reflection: { felt: "ok", note: "NOTE_SECRET", at: "2026-12-06T09:00:00.000Z" } })]);
    expect(file.filename).toBe(THINGS_FILENAME);
    expect(file.filename).not.toMatch(/ник|Лия|player/i);
    expect(file.text).toContain("RESULT_SECRET");
    expect(file.text).toContain("Светит");
    expect(file.text).toContain("15");
    expect(file.text).not.toContain("SECRET_PROJECT");
    expect(file.text).not.toContain("SECRET_GOAL");
    expect(file.text).not.toContain("NOTE_SECRET");
    expect(file.text).not.toContain("nickname");
    expect(file.text).not.toContain("Лия");
  });

  it("a seventh thing opens a second board and the first thing stays", () => {
    const done = Array.from({ length: 7 }, (_, index) => project({
      id: `p${index}`,
      title: `Вещь ${index}`,
      status: "done",
      stage: 4,
      finishedAt: `2026-12-0${index + 1}T09:00:00.000Z`,
      steps: [{ id: `s${index}`, title: "Шаг", status: "done" }],
    }));
    screenOf(done, []);
    fireEvent.click(screen.getByRole("button", { name: /Полка/ }));
    expect(screen.queryByText(/из 6|из 7/)).toBeNull();
    const boards = document.querySelectorAll("[data-board]");
    expect(boards).toHaveLength(2);
    expect(boards[0]?.textContent).toContain("Вещь 0");
    expect(boards[1]?.textContent).toContain("Вещь 6");
  });

  it("an undone step can be removed after a confirmation, and «Закончить» stays quiet until the thing can close", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(input)}`);
      return new Response(JSON.stringify({ id: "p1" }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const open = project({
      id: "p1",
      status: "active",
      stage: 1,
      steps: [
        { id: "s1", title: "Сложить бумагу", status: "doing" },
        { id: "s2", title: "Склеить", status: "todo" },
      ],
    });
    const view = screenOf([open]);
    expect(screen.queryByRole("button", { name: WS.removeStep })).toBeTruthy();
    expect(screen.queryByRole("button", { name: WS.removeStep })?.closest("li")?.textContent).toContain("Склеить");
    fireEvent.click(screen.getByRole("button", { name: WS.removeStep }));
    const ask = screen.getByRole("group", { name: WS.confirmStep });
    fireEvent.keyDown(ask, { key: "Escape" });
    expect(screen.queryByRole("group", { name: WS.confirmStep })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: WS.removeStep }));
    fireEvent.click(screen.getByRole("button", { name: WS.yesRemove }));
    await waitFor(() => expect(calls).toContain("DELETE /projects/p1/steps/s2"));

    fireEvent.click(screen.getByRole("button", { name: WS.more }));
    const blocked = screen.getByRole("menuitem", { name: WS.finish });
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById("ws-close-hint")?.textContent).toBe(WS.stepsLeft);
    fireEvent.click(blocked);
    expect(screen.queryByText(WS.resultTitle)).toBeNull();
    view.unmount();

    const ready = project({
      id: "p1",
      status: "active",
      stage: 2,
      steps: [
        { id: "s1", title: "Сложить бумагу", status: "done" },
        { id: "s2", title: "Склеить", status: "done" },
      ],
    });
    screenOf([ready], []);
    expect(screen.queryByRole("button", { name: WS.removeStep })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: WS.more }));
    const finish = screen.getByRole("menuitem", { name: WS.finish });
    expect(finish.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(finish);
    expect(screen.getByText(WS.resultTitle)).toBeTruthy();
  });

  it("a rejected title shows the calm length text, not an English or red error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: "title_too_long",
      message: "body/title must NOT have more than 60 characters",
    }), { status: 400, headers: { "content-type": "application/json" } })));
    screenOf([]);
    fireEvent.click(screen.getByRole("button", { name: "Своя идея" }));
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "Фонарь" } });
    fireEvent.change(screen.getByLabelText("Шаги 1"), { target: { value: "Сложить" } });
    fireEvent.click(screen.getByRole("button", { name: "Начать проект" }));
    const note = await screen.findByText(LENGTH_LIMIT_TEXT.title_too_long);
    expect(note.getAttribute("role")).toBe("status");
    expect(note.className).not.toMatch(/bad|danger|error|red/i);
    expect(note.textContent).not.toMatch(/must NOT|Bad Request/);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("workshop copy stays inside the rules", () => {
  const read = (name: string) => readFileSync(path.join(process.cwd(), name), "utf8");

  it("Hebrew drafts are marked and are not in the Hebrew catalog or the screen", () => {
    const he = read("apps/web/src/i18n/he.ts");
    const screenSource = read("apps/web/src/workshop/WorkshopScreen.tsx");
    expect(HEBREW_DRAFT_STATUS).toBe("ждёт носителя");
    expect(HE_WORKSHOP_DRAFT.noXp).toBe("בלי XP");
    expect(HE_WORKSHOP_DRAFT.ownIdea).toBe("רעיון משלי");
    expect(he).not.toContain("רעיון משלי");
    expect(he).not.toContain("מה בא לך להכין");
    expect(he).not.toContain("הצעד שעל השולחן");
    expect(he).not.toContain(HE_LIMIT_DRAFT.message);
    expect(he).not.toContain(HE_LIMIT_DRAFT.title);
    expect(screenSource).not.toContain("he-draft");
    expect(screenSource).not.toContain("רעיון");
    expect(read("apps/web/src/api.ts")).not.toContain("he-draft");
    expect(read("apps/web/src/assistant/AssistantChat.tsx")).not.toContain("he-draft");
  });

  it("has no share, prize, rank or decor, and «без XP» is not red", () => {
    const css = read("apps/web/src/workshop/workshop.css");
    const copy = read("apps/web/src/workshop/copy.ts");
    const screenSource = read("apps/web/src/workshop/WorkshopScreen.tsx");
    const blob = `${copy}\n${screenSource}`;
    for (const word of ["покажи маме", "поделиться", "navigator.share", "лучш", "приз", "рейтинг", "дедлайн", "успей", "давно", "не забудь"]) {
      expect(blob.toLowerCase()).not.toContain(word);
    }
    expect(css).toMatch(/prefers-reduced-motion/);
    expect(css).toMatch(/\.ws-xp\.is-quiet/);
    expect(css).not.toMatch(/\.ws-xp\.is-quiet[^}]*red|#f00|#ff0000/i);
    expect(screenSource).not.toContain("rank_");
    expect(screenSource).not.toContain("bench_decor");
    expect(screenSource).not.toContain("/uploads");
    expect(screenSource).not.toContain("/artifacts");
  });
});
