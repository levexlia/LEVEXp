import { describe, expect, it } from "vitest";
import { DRAFT_HE_FRAMES, DRAFT_RU_FRAMES } from "./projectFrames.draft.js";
import {
  PROJECT_ERRORS,
  checkIdea,
  checkProjectTitle,
  checkResultNote,
  checkStepsInput,
  criteriaAffectNothing,
  displayStage,
  exportThings,
  hasFreeSlot,
  nextStage,
  publishedFrames,
  shelfBoards,
  shelfHeading,
  slotLimit,
  stageFromCounts,
  type Project,
  type ProjectStage,
  type ProjectStep,
} from "./projects.js";

function step(status: ProjectStep["status"]): ProjectStep {
  return { id: status + Math.random().toString(16).slice(2), title: "Шаг", status };
}

describe("R5 stage", () => {
  it("follows ceil(4 · done / total) and never drops", () => {
    expect(stageFromCounts(0, 7)).toBe(0);
    expect(stageFromCounts(1, 7)).toBe(1);
    expect(stageFromCounts(2, 7)).toBe(2);
    expect(stageFromCounts(3, 7)).toBe(2);
    expect(stageFromCounts(4, 7)).toBe(3);
    expect(stageFromCounts(6, 7)).toBe(4);
    expect(stageFromCounts(7, 7)).toBe(4);
    const steps = [step("done"), step("todo"), step("todo")];
    expect(nextStage(0, steps)).toBe(2);
    // Adding steps would lower the formula; the watermark stays.
    const grew = nextStage(4, [step("done"), step("todo")]);
    expect(grew).toBe(4);
    // Skipped steps are outside the total.
    expect(stageFromCounts(1, 1)).toBe(4);
  });

  it("draws at most stage 3 until the project is done, then the light", () => {
    expect(displayStage({ status: "active", stage: 4 })).toBe(3);
    expect(displayStage({ status: "parked", stage: 4 })).toBe(3);
    expect(displayStage({ status: "active", stage: 2 })).toBe(2);
    expect(displayStage({ status: "done", stage: 4 })).toBe(4);
    expect(displayStage({ status: "done", stage: 2 })).toBe(4);
  });
});

describe("R1 slots", () => {
  it("opens the 2nd slot after one finished thing and the 3rd after three", () => {
    expect(slotLimit(0)).toBe(1);
    expect(slotLimit(1)).toBe(2);
    expect(slotLimit(2)).toBe(2);
    expect(slotLimit(3)).toBe(3);
    expect(hasFreeSlot([{ status: "active" }])).toBe(false);
    expect(hasFreeSlot([{ status: "parked" }])).toBe(true);
    expect(hasFreeSlot([{ status: "done" }, { status: "active" }])).toBe(true);
    expect(hasFreeSlot([{ status: "done" }, { status: "active" }, { status: "active" }])).toBe(false);
  });
});

describe("shelf", () => {
  it("keeps every thing and drops the N-of-M heading after the first board", () => {
    const items = ["a", "b", "c", "d", "e", "f", "g"];
    const boards = shelfBoards(items);
    expect(boards).toHaveLength(2);
    expect(boards[0]).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(boards[1]).toEqual(["g"]);
    expect(boards.flat()[0]).toBe("a");
    expect(shelfHeading(3)).toBe("Полка: 3 из 6 мест");
    expect(shelfHeading(6)).toBe("Полка: 6 из 6 мест");
    expect(shelfHeading(7)).toBeNull();
  });
});

describe("text checks", () => {
  it("rejects an empty title, a title over 60, and a 13th step", () => {
    expect(checkProjectTitle("  ")).toEqual({ ok: false, error: PROJECT_ERRORS.title });
    expect(checkProjectTitle("а".repeat(61)).ok).toBe(false);
    expect(checkProjectTitle("  Фонарь ").ok && checkProjectTitle("  Фонарь ")).toMatchObject({ ok: true, value: "Фонарь" });
    expect(checkStepsInput([]).ok).toBe(false);
    expect(checkStepsInput(Array.from({ length: 13 }, () => ({ title: "Шаг" }))).ok).toBe(false);
    expect(checkResultNote("").ok).toBe(false);
    expect(checkResultNote("я".repeat(141)).ok).toBe(false);
    expect(checkIdea("з".repeat(201)).ok).toBe(false);
    expect(checkIdea(undefined)).toEqual({ ok: true });
  });
});

describe("export", () => {
  it("keeps the thing and leaves out nickname, player id, notes and chat", () => {
    const project: Project = {
      id: "proj-1",
      title: "Фонарь",
      idea: "IDEA_SECRET",
      sphere: "creativity",
      status: "done",
      stage: 4,
      createdAt: "2026-12-01T10:00:00.000Z",
      finishedAt: "2026-12-06T10:00:00.000Z",
      resultNote: "RESULT_SECRET",
      readyWhen: ["Понятно"],
      criteriaMet: [true],
      steps: [{ id: "s1", title: "Сложить", status: "done", goalId: "g1", doneAt: "2026-12-02T10:00:00.000Z" }],
    };
    const file = exportThings([project], [{ id: "g1", stepId: "s1", projectId: "proj-1", focusMinutes: 12 }]);
    const dumped = JSON.stringify(file);
    expect(file.projects[0]).toMatchObject({
      title: "Фонарь",
      resultNote: "RESULT_SECRET",
      idea: "IDEA_SECRET",
      readyWhen: ["Понятно"],
      criteriaMet: [true],
      minutes: 12,
      finishedAt: "2026-12-06T10:00:00.000Z",
    });
    expect(file.projects[0]!.steps[0]).toMatchObject({ title: "Сложить", minutes: 12, doneAt: "2026-12-02T10:00:00.000Z" });
    expect(dumped).not.toContain("proj-1");
    expect(dumped).not.toContain("g1");
    expect(dumped).not.toContain("nickname");
    expect(dumped).not.toContain("playerId");
    expect(dumped).not.toContain("reflection");
    for (const key of ["id", "goalId", "nickname", "playerId", "reflection", "note", "chat"] as const) {
      expect(Object.hasOwn(file, key)).toBe(false);
      expect(Object.hasOwn(file.projects[0]!, key)).toBe(false);
    }
  });
});

describe("criteriaMet", () => {
  it("does not change closing, XP, slots or stage", () => {
    const before = { closeOk: true, xp: 40, slots: 2, stage: 3 as ProjectStage };
    expect(criteriaAffectNothing(before)).toEqual(before);
    expect(criteriaAffectNothing({ ...before, closeOk: false })).toEqual({ ...before, closeOk: false });
  });
});

describe("catalog drafts", () => {
  const banned = [
    "тело", "вес", "диет", "внешност", "порез", "оруж", "пистолет", "нож", "деньг", "рубл",
    "встреч", "позвон", "геолокац", "покуп", "фото", "огонь", "электри", "розет", "остр",
    "победить", "свидан", "алкогол", "наркот", "вейп", "челлендж", "паспорт", "животн",
    "украсть", "мам", "пап",
  ];

  it("ships no frames, keeps Hebrew empty, and the Russian drafts stay inside the rules", () => {
    expect(publishedFrames()).toEqual([]);
    expect(DRAFT_HE_FRAMES).toEqual([]);
    expect(DRAFT_RU_FRAMES).toHaveLength(6);
    for (const frame of DRAFT_RU_FRAMES) {
      expect(frame.lang).toBe("ru");
      expect(frame.steps.length).toBeGreaterThanOrEqual(4);
      expect(frame.steps.length).toBeLessThanOrEqual(8);
      expect(frame.readyWhen.length).toBeLessThanOrEqual(3);
      expect(frame.readyWhen.length).toBeGreaterThan(0);
      const blob = [frame.title, frame.outcome, ...frame.steps, ...frame.readyWhen].join("\n").toLowerCase();
      for (const word of banned) expect(blob, `${frame.id} ${word}`).not.toContain(word);
    }
  });
});
