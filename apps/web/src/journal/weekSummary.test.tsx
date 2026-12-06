// @vitest-environment jsdom
/**
 * P8 «Итог недели»: the plain-text summary of a journal week (sample weeks, empty week, the Asia/Jerusalem
 * Sunday→Monday midnight, pinned-then-completed, undo, neutral words) and the «Итог недели» / «Скопировать» UI.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App } from "../App";
import { journalWeek } from "./journal";
import { COPY_DONE, COPY_FAILED } from "./copyText";
import { weekHe, weekRu } from "../i18n/cycleText";
import { WEEK_SUMMARY_EMPTY, WEEK_SUMMARY_XP_NOTE, marksWord, weekSummary } from "./weekSummary";
import type { Goal } from "../api";
const NOW = new Date("2026-12-01T12:00:00.000Z"); // вт 1 декабря, 14:00 в Израиле
const base = { xpReward: 10, status: "done" as const };
const SAMPLE: Goal[] = [
  // Sunday 29.11, 23:59 in Israel — the week before.
  { ...base, id: "sun", title: "Прогулка в воскресенье", sphere: "health", completedAt: "2026-11-29T21:59:00.000Z", xpGranted: 10 },
  // Monday 30.11, 00:00 in Israel (UTC still Sunday) — this week.
  { ...base, id: "mon0", title: "Утренняя прогулка 20 мин", sphere: "health", templateId: "seed-walk", completedAt: "2026-11-29T22:00:00.000Z", xpGranted: 10, focusMinutes: 20, reflection: { felt: "easy", note: "Без спешки", at: "2026-11-29T22:05:00.000Z" } },
  { ...base, id: "mon1", title: "Прочитать 10 страниц", sphere: "mind", templateId: "seed-read", completedAt: "2026-11-30T09:00:00.000Z", xpGranted: 10 },
  { ...base, id: "mon2", title: "Своя миссия 1", sphere: "health", completedAt: "2026-11-30T10:00:00.000Z", xpGranted: 10, focusMinutes: 15 },
  { ...base, id: "tue0", title: "25 минут над важной задачей", sphere: "career", templateId: "career-focus", completedAt: "2026-12-01T08:00:00.000Z", xpGranted: 10, focusMinutes: 25, pinnedWhenDone: true, reflection: { felt: "hard", at: "2026-12-01T08:10:00.000Z" } },
  { ...base, id: "tue1", title: "Подвести итог рабочего дня", sphere: "career", templateId: "career-wrapup", completedAt: "2026-12-01T09:00:00.000Z", xpGranted: 0, noXpReason: "daily_cap" },
  // Taken back today with «Отменить»: open again, its pin record gone — not in the summary.
  { id: "undone", title: "Разобрать входящие — 15 минут", sphere: "career", xpReward: 10, status: "open", templateId: "career-inbox", undoneAt: "2026-12-01T09:30:00.000Z" },
  // Pinned today, still open — not mentioned.
  { id: "open", title: "Подготовиться к встрече", sphere: "career", xpReward: 10, status: "open", templateId: "career-meeting", pinnedOn: "2026-12-01" },
];

const FULL_WITH_NOTES = `Итог недели: 30 ноября — 6 декабря

По дням
Пн, 30 нояб. — 3 отметки: Здоровье ×2, Разум. Фокус: 35 мин
Вт, 1 дек. — 2 отметки: Работа и карьера ×2. Фокус: 25 мин

По сферам
Работа и карьера — 2
Здоровье — 2
Разум — 1

Фокус за неделю: 60 мин

Выполненное «Главное»
• «25 минут над важной задачей» — Вт, 1 дек.

Заметки после миссий
• Пн, 30 нояб., «Утренняя прогулка 20 мин»: Легко — Без спешки
• Вт, 1 дек., «25 минут над важной задачей»: Было трудно

XP за неделю: 40
Это собственные отметки: XP начисляется за самоотчёт, без проверки.`;

/** Default: no «Заметки после миссий» — neither feelings nor note texts (notes are private). */
const FULL = FULL_WITH_NOTES.replace(/\n\nЗаметки после миссий\n[^]*?(?=\n\nXP за неделю)/, "");
const NOTE_BITS = ["Заметки после миссий", "Без спешки", "Легко", "Было трудно", "Нормально"];

const EMPTY = `Итог недели: 30 ноября — 6 декабря

За неделю отметок нет.`;

describe("weekSummary text", () => {
  it("a sample week: days with marks, per sphere, focus, completed «Главное», XP with the self-report note", () => {
    expect(weekSummary(SAMPLE, 0, NOW)).toBe(FULL);
  });

  it("notes are private: by default (and with notes: false) neither the section nor any feeling or note text", () => {
    for (const text of [weekSummary(SAMPLE, 0, NOW), weekSummary(SAMPLE, 0, NOW, {}), weekSummary(SAMPLE, 0, NOW, { notes: false })]) {
      for (const bit of NOTE_BITS) expect(text, bit).not.toContain(bit);
    }
    expect(FULL).toContain("XP за неделю: 40");
  });

  it("with notes: true the section comes back with feelings and note texts, the rest is the same", () => {
    const text = weekSummary(SAMPLE, 0, NOW, { notes: true });
    expect(text).toBe(FULL_WITH_NOTES);
    expect(text).toContain("Заметки после миссий\n• Пн, 30 нояб., «Утренняя прогулка 20 мин»: Легко — Без спешки\n• Вт, 1 дек., «25 минут над важной задачей»: Было трудно");
    expect(text.replace(/\n\nЗаметки после миссий\n[^]*?(?=\n\nXP за неделю)/, "")).toBe(FULL);
  });

  it("an empty week: only the title and «За неделю отметок нет.» — no XP line, no rating", () => {
    expect(weekSummary([], 0, NOW)).toBe(EMPTY);
    // Open, undone and pinned-but-open missions are not marks either.
    expect(weekSummary(SAMPLE.filter((goal) => goal.status === "open"), 0, NOW)).toBe(EMPTY);
    expect(WEEK_SUMMARY_EMPTY).toBe("За неделю отметок нет.");
  });

  it("the week boundary is Monday 00:00 in Israel: Sunday 23:59 local goes to the week before, 00:00 to this one", () => {
    const sunday = weekSummary(SAMPLE, -1, NOW);
    expect(sunday).toBe(`Итог недели: 23 — 29 ноября

По дням
Вс, 29 нояб. — 1 отметка: Здоровье.

По сферам
Здоровье — 1

XP за неделю: 10
${WEEK_SUMMARY_XP_NOTE}`);
    expect(weekSummary(SAMPLE, 0, NOW)).toContain("Пн, 30 нояб. — 3 отметки");
    expect(weekSummary(SAMPLE, 0, NOW)).not.toContain("Прогулка в воскресенье");
  });

  it("the text matches the journal week: same days, per-sphere counts and focus minutes", () => {
    const week = journalWeek(SAMPLE, 0, NOW);
    const text = weekSummary(SAMPLE, 0, NOW);
    for (const item of week.sum) expect(text).toContain(`${item.name} — ${item.count}`);
    expect(text).toContain(`Фокус за неделю: ${week.focusMinutes} мин`);
    expect(week.days.filter((day) => day.marks.length > 0)).toHaveLength(2);
  });

  it("«Главное»: only records completed while pinned (pinnedWhenDone); undo removes them; an open pin is not listed", () => {
    const pinnedToday = weekSummary(SAMPLE, 0, NOW);
    expect(pinnedToday).toContain("• «25 минут над важной задачей» — Вт, 1 дек.");
    expect(pinnedToday).not.toContain("Подготовиться к встрече");
    // «Отменить» on the pinned record: the API makes it open again without pinnedWhenDone.
    const undone = SAMPLE.map((goal) => (goal.id === "tue0" ? { ...goal, status: "open" as const, completedAt: undefined, pinnedWhenDone: undefined, focusMinutes: undefined, xpGranted: undefined, reflection: undefined, undoneAt: "2026-12-01T10:00:00.000Z" } : goal));
    const after = weekSummary(undone, 0, NOW);
    expect(after).not.toContain("Выполненное «Главное»");
    expect(after).not.toContain("25 минут над важной задачей");
    expect(after).toContain("Вт, 1 дек. — 1 отметка: Работа и карьера.");
    expect(after).toContain("Фокус за неделю: 35 мин");
    expect(after).toContain("XP за неделю: 30");
    // Old records without the field: simply no «Главное» section.
    expect(weekSummary(SAMPLE.map(({ pinnedWhenDone: _, ...goal }) => goal), 0, NOW)).not.toContain("«Главное»");
  });

  it("neutral words only: no rating, no comparison, nothing about undone things; XP is «XP»", () => {
    const forbidden = ["хорош", "плох", "лучше", "хуже", "прошл", "рекорд", "сравн", "не выполн", "не сдела", "невыполн", "пропущ", "пропуст", "упущ", "должн", "надо", "молодец", "отличн", "успе", "провал", "мало", "всего лишь", "сделала", "сделал ", "опыт", "очк", "%"];
    for (const text of [FULL, FULL_WITH_NOTES, EMPTY, weekSummary(SAMPLE, -1, NOW)]) {
      for (const word of forbidden) expect(text.toLowerCase(), word).not.toContain(word);
    }
    expect(FULL).toContain("XP за неделю: 40");
    expect(FULL).toContain("самоотчёт");
  });

  it("plural of marks", () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(marksWord)).toEqual([
      "1 отметка", "2 отметки", "4 отметки", "5 отметок", "11 отметок", "12 отметок", "14 отметок", "21 отметка", "22 отметки", "25 отметок", "101 отметка", "111 отметок",
    ]);
  });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function server(goals: Goal[]) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url === "/player") return json({ id: "p1", nickname: "Игрок", avatarConfig: DEFAULT_AVATAR_CONFIG, progress: { xp: 40, level: 1, xpBySphere: {} }, streak: 1, energy: { current: 50, max: 50 }, today: { day: "2026-12-01", awarded: 2, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 } });
    if (url === "/room") return json({ placements: [] });
    if (url === "/goals") return json(goals);
    return json({ error: "not found" }, 404);
  }));
  return calls;
}

const CAPTION = "Текст собирается на этом устройстве и никуда не отправляется. Скопировать — только по кнопке. Названия вещей Верстака входят в текст; вещи сферы „здоровье“ пишутся как „одна вещь“. Заметки после миссий — только если отмечено „Включить заметки“.";

describe("workshop lines in the week summary", () => {
  const done = (id: string, projectId: string, title: string, sphere: string, bench: string): Goal => ({
    id,
    title,
    sphere,
    projectId,
    xpReward: 10,
    status: "done",
    completedAt: "2026-12-01T08:00:00.000Z",
    benchLabel: `Верстак: ${bench}`,
  });

  function sample(): Goal[] {
    return [
      done("a", "thing", "Шаг раз", "creativity", "Тестовая вещь"),
      done("b", "thing", "Шаг два", "creativity", "Тестовая вещь"),
      done("c", "quiet", "Тихий вечер", "health", "Тихий вечер"),
    ];
  }

  function benchBlock(text: string): string {
    const start = text.indexOf("\nВерстак\n");
    const he = text.indexOf("\nמשטח עבודה\n");
    const at = start >= 0 ? start : he;
    const rest = text.slice(at + 1);
    const next = rest.indexOf("\n\n");
    return next >= 0 ? rest.slice(0, next) : rest;
  }

  it("collapses steps, hides a health thing's name, and ignores notes", () => {
    const plain = weekSummary(sample(), 0, NOW);
    const noted = weekSummary(sample(), 0, NOW, { notes: true });
    expect(benchBlock(plain)).toBe(benchBlock(noted));
    const block = benchBlock(plain);
    expect(block.match(/Тестовая вещь/g)).toHaveLength(1);
    expect(block).toContain("одна вещь");
    expect(block).not.toContain("Шаг раз");
    expect(block).not.toContain("Шаг два");
    expect(block).not.toContain("Тихий вечер");
    expect(plain).toContain("По сферам");
    expect(plain).toContain("Здоровье");
    expect(plain).not.toContain("idea");
    expect(plain).not.toContain("resultNote");
  });

  it("uses the Hebrew bench labels the same way", () => {
    const labels = { heading: weekHe.bench, name: weekHe.bench, oneThing: weekHe.oneThing };
    const plain = weekSummary(sample(), 0, NOW, { bench: labels });
    const noted = weekSummary(sample(), 0, NOW, { notes: true, bench: labels });
    expect(benchBlock(plain)).toBe(benchBlock(noted));
    const block = benchBlock(plain);
    expect(block.match(/Тестовая вещь/g)).toHaveLength(1);
    expect(block).toContain(weekHe.oneThing);
    expect(block).not.toContain("Шаг раз");
    expect(block).not.toContain("Тихий вечер");
    expect(plain).toContain("Здоровье");
    expect(weekRu.oneThing).toBe("одна вещь");
  });
});

describe("«Итог недели» and «Скопировать» in Профиль", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openSummary(goals: Goal[]) {
    const calls = server(goals);
    render(<App />);
    await screen.findByText(/с отметками из 7/);
    fireEvent.click(screen.getAllByRole("button", { name: "Профиль" })[0]!);
    const week = await screen.findByRole("region", { name: "Журнал недели" });
    const toggle = within(week).getByRole("button", { name: "Итог недели" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(week.querySelector("#week-summary")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-controls")).toBe("week-summary");
    const field = within(week).getByLabelText("Текст итога") as HTMLTextAreaElement;
    const notes = within(week).getByRole("checkbox", { name: "Включить заметки" }) as HTMLInputElement;
    return { calls, week, field, notes, toggle, before: calls.length };
  }
  const liveWith = (text: string) => [...document.querySelectorAll("[aria-live], [role=status], [role=alert]")].filter((node) => node.textContent?.includes(text));

  it("the button shows the summary text locally (read-only field with a label), nothing is sent", async () => {
    const { calls, field, before, week } = await openSummary(SAMPLE);
    expect(field.value).toBe(FULL);
    expect(field.readOnly).toBe(true);
    expect(within(week).getByText(CAPTION)).toBeTruthy();
    expect(calls.length).toBe(before);
  });

  it("«Скопировать» uses the Clipboard API and confirms calmly in the one live region; still no request", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const { calls, week, before } = await openSummary(SAMPLE);
    fireEvent.click(within(week).getByRole("button", { name: "Скопировать" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FULL));
    expect(await screen.findByText(COPY_DONE)).toBeTruthy();
    expect(liveWith(COPY_DONE)).toHaveLength(1);
    expect(calls.length).toBe(before);
  });

  it("fallback without the Clipboard API: selects the text and uses execCommand('copy')", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    const exec = vi.fn(() => true);
    document.execCommand = exec as unknown as typeof document.execCommand;
    const { week, field } = await openSummary(SAMPLE);
    fireEvent.click(within(week).getByRole("button", { name: "Скопировать" }));
    expect(await screen.findByText(COPY_DONE)).toBeTruthy();
    expect(exec).toHaveBeenCalledWith("copy");
    expect(document.activeElement).toBe(field);
  });

  it("when nothing can copy (Clipboard refused, execCommand false): a calm line, the text stays selected for copying by hand", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    document.execCommand = vi.fn(() => false) as unknown as typeof document.execCommand;
    const { week, field } = await openSummary(SAMPLE);
    fireEvent.click(within(week).getByRole("button", { name: "Скопировать" }));
    expect(await screen.findByText(COPY_FAILED)).toBeTruthy();
    expect(COPY_FAILED).toBe("Скопировать не получилось. Текст выделен — его можно скопировать вручную.");
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, FULL.length]);
    expect(liveWith(COPY_FAILED)).toHaveLength(1);
  });

  it("an empty week: the button is there and the text is «За неделю отметок нет.»", async () => {
    const { field } = await openSummary([]);
    expect(field.value).toBe(EMPTY);
  });

  it("paging to the week before changes the summary to that week", async () => {
    const { week, field } = await openSummary(SAMPLE);
    fireEvent.click(within(week).getByRole("button", { name: "Прошлая неделя" }));
    expect(field.value.startsWith("Итог недели: 23 — 29 ноября")).toBe(true);
  });
});

describe("«Включить заметки»", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openSummary() {
    server(SAMPLE);
    render(<App />);
    await screen.findByText(/с отметками из 7/);
    fireEvent.click(screen.getAllByRole("button", { name: "Профиль" })[0]!);
    const week = await screen.findByRole("region", { name: "Журнал недели" });
    const toggle = within(week).getByRole("button", { name: "Итог недели" });
    fireEvent.click(toggle);
    return { week, toggle, field: within(week).getByLabelText("Текст итога") as HTMLTextAreaElement, notes: () => within(week).getByRole("checkbox", { name: "Включить заметки" }) as HTMLInputElement };
  }

  it("unchecked by default, labelled, described by the caption; the text has no notes", async () => {
    const { field, notes } = await openSummary();
    expect(notes().checked).toBe(false);
    expect(document.getElementById(notes().getAttribute("aria-describedby")!)?.textContent).toBe(CAPTION);
    expect(field.value).toBe(FULL);
    for (const bit of NOTE_BITS) expect(field.value, bit).not.toContain(bit);
  });

  it("checking rebuilds the text with notes, unchecking removes them again", async () => {
    const { field, notes } = await openSummary();
    fireEvent.click(notes());
    expect(notes().checked).toBe(true);
    expect(field.value).toBe(FULL_WITH_NOTES);
    fireEvent.click(notes());
    expect(field.value).toBe(FULL);
  });

  it("«Скопировать» copies the text currently shown (without, then with notes)", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const { week, notes } = await openSummary();
    fireEvent.click(within(week).getByRole("button", { name: "Скопировать" }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(FULL));
    fireEvent.click(notes());
    fireEvent.click(within(week).getByRole("button", { name: "Скопировать" }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(FULL_WITH_NOTES));
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it("not remembered: closing and opening the summary starts unchecked again", async () => {
    const { week, toggle, notes } = await openSummary();
    fireEvent.click(notes());
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(notes().checked).toBe(false);
    expect((within(week).getByLabelText("Текст итога") as HTMLTextAreaElement).value).toBe(FULL);
    expect(localStorage.length).toBe(0);
  });

  it("P4: wrapped lines never clip — the field grows to its content (and stays as is when it fits)", async () => {
    // jsdom has no layout: pretend the wrapped text is taller than the rows give.
    const proto = HTMLTextAreaElement.prototype;
    vi.spyOn(proto, "scrollHeight", "get").mockImplementation(() => 487);
    vi.spyOn(proto, "clientHeight", "get").mockImplementation(() => 426);
    vi.spyOn(proto, "offsetHeight", "get").mockImplementation(() => 428);
    const { field } = await openSummary();
    expect(field.style.minHeight).toBe("489px");
    vi.spyOn(proto, "scrollHeight", "get").mockImplementation(() => 400);
    window.dispatchEvent(new Event("resize"));
    expect(field.style.minHeight).toBe("");
  });
});
