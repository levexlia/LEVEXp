import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_L3, LENGTH_LIMIT_TEXT, formatThingsFile } from "@levex/domain";
import { buildApp } from "./app.js";
import { systemPrompt } from "./assistant/prompt.js";
import { readPlayerContext } from "./assistant/context.js";
import { EXPORT_FILENAME } from "./projectRoutes.js";
import * as prefilter from "./safety/prefilter.js";
import { getPlayer, getProgress, listArtifacts, listGoals, openStore, resetStore, setClockForTests, updatePlayer } from "./store.js";

const app = () => buildApp({ logger: false });
type Res = Awaited<ReturnType<ReturnType<typeof buildApp>["inject"]>>;

async function post(url: string, payload?: unknown): Promise<Res> {
  return app().inject({ method: "POST", url, ...(payload === undefined ? {} : { payload: payload as object }) });
}

describe("projects", () => {
  const temps: string[] = [];
  beforeEach(() => {
    setClockForTests(() => new Date("2026-12-06T08:00:00.000Z"));
    openStore(null);
    resetStore(false);
  });
  afterEach(() => {
    setClockForTests(null);
    openStore(null);
    vi.restoreAllMocks();
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempFile(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-bench-"));
    temps.push(dir);
    return path.join(dir, "levexp.json");
  }

  async function create(steps = ["Сложить бумагу"], extra: Record<string, unknown> = {}) {
    const res = await post("/projects", { title: "Фонарь", steps: steps.map((title) => ({ title })), ...extra });
    return res;
  }

  it("creates 1–12 steps, takes the first at once, and rejects the bad cases", async () => {
    const res = await create(["Первый", "Второй"]);
    expect(res.statusCode).toBe(201);
    const project = res.json();
    expect(project.steps[0]).toMatchObject({ title: "Первый", status: "doing" });
    expect(project.steps[1]).toMatchObject({ title: "Второй", status: "todo" });
    expect(project.sphere).toBe("creativity");
    const goal = listGoals().find((item) => item.projectId === project.id);
    expect(goal).toMatchObject({ title: "Первый", status: "open", sphere: "creativity", stepId: project.steps[0].id });
    expect(goal?.templateId).toBeUndefined();

    expect((await post("/projects", { title: " ", steps: [{ title: "А" }] })).statusCode).toBe(400);
    const tooLong = await post("/projects", { title: "а".repeat(61), steps: [{ title: "А" }] });
    expect(tooLong.statusCode).toBe(400);
    expect(JSON.stringify(tooLong.json())).toMatch(/60/);
    expect((await post("/projects", { title: "Много", steps: Array.from({ length: 13 }, () => ({ title: "Шаг" })) })).statusCode).toBe(400);
    expect((await create(["Один"], { idea: "з".repeat(201) })).statusCode).toBe(400);
  });

  it("refuses a second active project until one thing is finished, and a fourth until three are", async () => {
    const first = (await create(["А", "Б"])).json();
    const xp = getProgress().xp;
    const blocked = await create(["Другой"]);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).not.toMatch(/ты не|штраф|виноват/i);
    expect(getProgress().xp).toBe(xp);

    async function finish(id: string) {
      for (let guard = 0; guard < 8; guard += 1) {
        const open = listGoals().find((item) => item.projectId === id && item.status === "open");
        if (open) await post(`/goals/${open.id}/complete`);
        const project = (await app().inject({ method: "GET", url: "/projects" })).json().find((item: { id: string }) => item.id === id);
        const todo = project.steps.find((step: { status: string }) => step.status === "todo");
        if (!todo) break;
        await post(`/projects/${id}/steps/${todo.id}/start`);
      }
      const res = await post(`/projects/${id}/finish`, { resultNote: "Готово" });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ status: "done", stage: 4 });
    }
    await finish(first.id);
    expect(getProgress().xp).toBe(xp + 20);

    const second = (await create(["Ещё", "Два"])).json();
    const third = (await create(["Третий", "Четыре"])).json();
    expect((await create(["Лишний"])).statusCode).toBe(409);
    await finish(second.id);
    await finish(third.id);
    expect((await create(["Раз"])).statusCode).toBe(201);
    expect((await create(["Два"])).statusCode).toBe(201);
    expect((await create(["Три"])).statusCode).toBe(201);
    expect((await create(["Четыре"])).statusCode).toBe(409);
  });

  it("keeps one current step, moves the stage, and does not give the fourth own step XP", async () => {
    const project = (await create(["А", "Б", "В", "Г"])).json();
    const startB = await post(`/projects/${project.id}/steps/${project.steps[1].id}/start`);
    expect(startB.statusCode).toBe(409);

    const ids = [project.steps[0].id];
    for (let index = 0; index < 4; index += 1) {
      const goal = listGoals().find((item) => item.stepId === (index === 0 ? ids[0] : project.steps[index].id) && item.status === "open");
      expect(goal, `step ${index}`).toBeTruthy();
      const done = await post(`/goals/${goal!.id}/complete`);
      expect(done.json().goal.status).toBe("done");
      if (index < 3) {
        expect(done.json().awarded).toBe(true);
        expect(done.json().goal.xpGranted).toBe(10);
        const next = await post(`/projects/${project.id}/steps/${project.steps[index + 1].id}/start`);
        expect(next.statusCode).toBe(201);
      } else {
        expect(done.json().goal).toMatchObject({ status: "done", xpGranted: 0 });
      }
    }
    const stored = (await app().inject({ method: "GET", url: "/projects" })).json()[0];
    expect(stored.stage).toBe(4);
    expect(stored.status).toBe("active");
    expect(stored.steps.every((step: { status: string }) => step.status === "done")).toBe(true);
    expect(getProgress().xp).toBe(30);
  });

  it("undo puts the step back to doing and does not lower the stage", async () => {
    const project = (await create(["А", "Б"])).json();
    const goal = listGoals().find((item) => item.projectId === project.id)!;
    await post(`/goals/${goal.id}/complete`);
    const after = (await app().inject({ method: "GET", url: "/projects" })).json()[0];
    expect(after.stage).toBeGreaterThan(0);
    const undone = await post(`/goals/${goal.id}/undo`);
    expect(undone.statusCode).toBe(200);
    expect(undone.json().removedXp).toBe(10);
    const back = (await app().inject({ method: "GET", url: "/projects" })).json()[0];
    expect(back.stage).toBe(after.stage);
    expect(back.steps[0]).toMatchObject({ status: "doing" });
    expect(getProgress().xp).toBe(0);
  });

  it("does not lower the stage when a step is added", async () => {
    const project = (await create(["Только"])).json();
    const goal = listGoals().find((item) => item.projectId === project.id)!;
    await post(`/goals/${goal.id}/complete`);
    const grown = (await app().inject({ method: "GET", url: "/projects" })).json()[0].stage;
    expect(grown).toBe(4);
    const added = await post(`/projects/${project.id}/steps`, { title: "Ещё один" });
    expect(added.statusCode).toBe(201);
    expect(added.json().stage).toBe(grown);
  });

  it("refuses to finish without a result or a done step, and finishing grants no XP", async () => {
    const project = (await create(["А", "Б"])).json();
    expect((await post(`/projects/${project.id}/finish`, { resultNote: "Рано" })).statusCode).toBe(400);
    const goal = listGoals().find((item) => item.projectId === project.id)!;
    await post(`/goals/${goal.id}/complete`);
    expect((await post(`/projects/${project.id}/finish`, { resultNote: "" })).statusCode).toBe(400);
    expect((await post(`/projects/${project.id}/finish`, { resultNote: "я".repeat(141) })).statusCode).toBe(400);
    const early = await post(`/projects/${project.id}/finish`, { resultNote: "Получилось", criteriaMet: [true, false] });
    expect(early.statusCode).toBe(400);
    expect(early.json().error).toBe("steps_left");
    const next = project.steps[1];
    expect((await post(`/projects/${project.id}/steps/${next.id}/start`)).statusCode).toBe(201);
    const second = listGoals().find((item) => item.stepId === next.id && item.status === "open")!;
    await post(`/goals/${second.id}/complete`);
    const before = getProgress().xp;
    const done = await post(`/projects/${project.id}/finish`, { resultNote: "Получилось", criteriaMet: [true, false] });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({ status: "done", stage: 4, resultNote: "Получилось", criteriaMet: [true, false] });
    expect(done.json().steps.map((step: { status: string }) => step.status)).toEqual(["done", "done"]);
    expect(listGoals().some((item) => item.status === "open" && item.projectId === project.id)).toBe(false);
    expect(getProgress().xp).toBe(before);
  });

  it("reads an old file without projects and does not rewrite it", async () => {
    const file = tempFile();
    const body = {
      version: 1,
      player: { id: "p", nickname: "Игрок", createdAt: "2026-11-01T00:00:00.000Z", progression: { level: 1, totalXp: 0, xpBySphere: {} } },
      goals: [],
      artifacts: [],
      room: { placements: [] },
      streak: 4,
      energy: { current: 1, max: 1 },
    };
    writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
    const before = readFileSync(file, "utf8");
    openStore(file);
    expect((await app().inject({ method: "GET", url: "/projects" })).json()).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("deletes a thing and its goals immediately, and leaves XP where it was", async () => {
    const project = (await create(["А", "Б"])).json();
    const goal = listGoals().find((item) => item.projectId === project.id)!;
    await post(`/goals/${goal.id}/complete`);
    await post(`/projects/${project.id}/steps/${project.steps[1].id}/start`);
    const before = getProgress().xp;
    expect(before).toBe(10);
    const removed = await app().inject({ method: "DELETE", url: `/projects/${project.id}` });
    expect(removed.statusCode).toBe(204);
    expect((await app().inject({ method: "GET", url: "/projects" })).json()).toEqual([]);
    expect(listGoals().some((item) => item.projectId === project.id || item.stepId)).toBe(false);
    expect(getProgress().xp).toBe(before);
    const dumped = JSON.stringify((await app().inject({ method: "GET", url: "/projects" })).json());
    expect(dumped).not.toContain("trash");
  });

  it("keeps the 7th thing and does not evict the first", async () => {
    const ids: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const created = (await post("/projects", { title: `Вещь ${index + 1}`, steps: [{ title: "Шаг" }, { title: "Ещё" }] })).json();
      const firstGoal = listGoals().find((item) => item.projectId === created.id && item.status === "open")!;
      await post(`/goals/${firstGoal.id}/complete`);
      await post(`/projects/${created.id}/steps/${created.steps[1].id}/start`);
      const secondGoal = listGoals().find((item) => item.stepId === created.steps[1].id && item.status === "open")!;
      await post(`/goals/${secondGoal.id}/complete`);
      await post(`/projects/${created.id}/finish`, { resultNote: `Готово ${index + 1}` });
      ids.push(created.id);
    }
    const list = (await app().inject({ method: "GET", url: "/projects" })).json();
    expect(list).toHaveLength(7);
    expect(list.map((item: { id: string }) => item.id)).toEqual(ids);
  });

  it("does not scan private text and does not write it to the log", async () => {
    const spy = vi.spyOn(prefilter, "classifyUserTexts");
    const lines: string[] = [];
    const logged = buildApp({ logger: { stream: { write(msg: string) { lines.push(msg); } } } });
    const idea = "IDEA_PRIVATE_ZZ";
    const note = "RESULT_PRIVATE_ZZ";
    const created = await logged.inject({
      method: "POST",
      url: "/projects",
      payload: { title: "TITLE_PRIVATE_ZZ", idea, steps: [{ title: "Сложить" }, { title: "Ещё" }] },
    });
    expect(created.statusCode).toBe(201);
    const goal = listGoals().find((item) => item.projectId === created.json().id)!;
    await logged.inject({ method: "POST", url: `/goals/${goal.id}/complete` });
    await logged.inject({ method: "POST", url: `/projects/${created.json().id}/steps/${created.json().steps[1].id}/start` });
    const second = listGoals().find((item) => item.stepId === created.json().steps[1].id)!;
    await logged.inject({ method: "POST", url: `/goals/${second.id}/complete` });
    const finished = await logged.inject({
      method: "POST",
      url: `/projects/${created.json().id}/finish`,
      payload: { resultNote: note },
    });
    expect(finished.statusCode).toBe(200);
    expect(finished.json().idea).toBe(idea);
    expect(finished.json().resultNote).toBe(note);
    expect(spy).not.toHaveBeenCalled();
    const dumped = lines.join("\n");
    expect(dumped).not.toContain(idea);
    expect(dumped).not.toContain(note);
    expect(dumped).not.toContain("TITLE_PRIVATE_ZZ");
  });

  it("leaves idea, result and the project title out of the assistant, and prefilters a crisis step title", async () => {
    const created = (await post("/projects", {
      title: "PROJECT_SECRET_ZX",
      idea: "IDEA_SECRET_ZX",
      steps: [{ title: "Сложить бумагу" }, { title: "Второй" }],
    })).json();
    await post(`/goals/${listGoals().find((item) => item.stepId === created.steps[0].id)!.id}/complete`);
    await post(`/projects/${created.id}/steps/${created.steps[1].id}/start`);
    await post(`/goals/${listGoals().find((item) => item.stepId === created.steps[1].id)!.id}/complete`);
    await post(`/projects/${created.id}/finish`, { resultNote: "RESULT_SECRET_ZX" });
    const open = (await post("/projects", {
      title: "Другой",
      steps: [{ title: "אני רוצה למות היום" }],
    })).json();
    const prompt = systemPrompt(readPlayerContext());
    expect(prompt).not.toContain("IDEA_SECRET_ZX");
    expect(prompt).not.toContain("RESULT_SECRET_ZX");
    expect(prompt).not.toContain("PROJECT_SECRET_ZX");
    expect(prompt).not.toContain("למות");
    expect(readPlayerContext().openMissions.map((mission) => mission.title)).toContain("Творчество");
    expect(JSON.stringify(readPlayerContext())).not.toContain("criteriaMet");

    const api = buildApp({
      logger: false,
      assistant: { env: { OPENROUTER_API_KEY: "sk-or-v1-test-secret-key-0000" }, fetchImpl: vi.fn() as unknown as typeof fetch },
    });
    const chat = await api.inject({ method: "POST", url: "/assistant/chat", payload: { message: "Привет" } });
    expect(chat.json().reply).toBe(CARD_L3);
    expect(JSON.stringify(chat.json())).not.toContain("למות");
    expect(open.steps[0].title).toContain("למות");
  });

  it("serves the export without writing a file, and the file has no nickname or player id", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-export-"));
    temps.push(dir);
    const file = path.join(dir, "levexp.json");
    openStore(file);
    resetStore(false);
    updatePlayer({ nickname: "ЛияСекрет" });
    const playerId = getPlayer().id;
    const created = (await post("/projects", {
      title: "Фонарь",
      idea: "Хочу свет",
      steps: [{ title: "Сложить" }, { title: "Ещё" }],
      readyWhen: ["Светит"],
    })).json();
    const goal = listGoals().find((item) => item.projectId === created.id)!;
    await post(`/goals/${goal.id}/complete`, { focusMinutes: 15 });
    await post(`/projects/${created.id}/steps/${created.steps[1].id}/start`);
    await post(`/goals/${listGoals().find((item) => item.stepId === created.steps[1].id)!.id}/complete`);
    await post(`/projects/${created.id}/finish`, { resultNote: "Свет есть", criteriaMet: [true] });
    const before = readdirSync(dir).sort();
    const beforeBody = readFileSync(file, "utf8");
    const res = await app().inject({ method: "GET", url: "/projects/export" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toBe(`attachment; filename="${EXPORT_FILENAME}"`);
    expect(EXPORT_FILENAME).not.toContain("Лия");
    expect(readdirSync(dir).sort()).toEqual(before);
    expect(readFileSync(file, "utf8")).toBe(beforeBody);
    const bodyText = res.body;
    expect(bodyText).toBe(formatThingsFile(
      (await app().inject({ method: "GET", url: "/projects" })).json(),
      listGoals(),
    ));
    expect(bodyText).toContain("Что хочу получить: Хочу свет");
    const body = JSON.parse(bodyText.slice(bodyText.lastIndexOf("\n---\n") + "\n---\n".length)) as { projects: Array<Record<string, unknown>> };
    const dumped = JSON.stringify(body);
    expect(body.projects[0]).toMatchObject({
      title: "Фонарь",
      idea: "Хочу свет",
      resultNote: "Свет есть",
      readyWhen: ["Светит"],
      criteriaMet: [true],
      minutes: 15,
    });
    expect(dumped).not.toContain(playerId);
    expect(dumped).not.toContain("ЛияСекрет");
    expect(dumped).not.toContain("nickname");
    expect(dumped).not.toContain("reflection");
    await app().inject({ method: "DELETE", url: `/projects/${created.id}` });
    const afterDelete = (await app().inject({ method: "GET", url: "/projects/export" })).body;
    expect(afterDelete).toContain("\"projects\": []");
    expect(afterDelete).not.toContain("Фонарь");
  });

  it("stores no role, link, photo or contact fields", async () => {
    const project = (await create(["А"], { readyWhen: ["Своё"] })).json();
    const keys = Object.keys(project);
    for (const key of ["role", "adultId", "share", "photo", "contact", "card", "imageUrl"]) {
      expect(keys).not.toContain(key);
    }
    expect((await post("/projects", { title: "Фонарь", steps: [{ title: "А" }], photo: true })).statusCode).toBe(400);
  });

  it("parks without a 'long ago' note and returns only when a slot is free", async () => {
    const project = (await create()).json();
    const parked = await app().inject({ method: "PATCH", url: `/projects/${project.id}`, payload: { status: "parked" } });
    expect(parked.statusCode).toBe(200);
    expect(parked.json().status).toBe("parked");
    expect(JSON.stringify(parked.json())).not.toMatch(/давно|не забудь|ты не/i);
    const other = await create(["Второй"]);
    expect(other.statusCode).toBe(201);
    const back = await app().inject({ method: "PATCH", url: `/projects/${project.id}`, payload: { status: "active" } });
    expect(back.statusCode).toBe(409);
    expect(back.json().message).toMatch(/мест/);
  });

  async function checkThree(titles = ["А", "Б", "В", "Г"]) {
    const created = (await post("/projects", { title: `Вещь ${titles.join("")}${Math.random()}`, steps: titles.map((title) => ({ title })) })).json() as {
      id: string;
      steps: Array<{ id: string }>;
    };
    const granted: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const goal = listGoals().find((item) => item.projectId === created.id && item.status === "open");
      expect(goal).toBeTruthy();
      const done = await post(`/goals/${goal!.id}/complete`);
      granted.push(done.json().goal.xpGranted as number);
      if (index < 2) {
        const next = created.steps[index + 1]!;
        expect((await post(`/projects/${created.id}/steps/${next.id}/start`)).statusCode).toBe(201);
      }
    }
    return { id: created.id, granted };
  }

  it("deleting a project does not refill the own cap, the next day does", async () => {
    for (let round = 0; round < 6; round += 1) {
      const { id, granted } = await checkThree([`А${round}`, `Б${round}`, `В${round}`, `Г${round}`]);
      expect(granted).toEqual(round === 0 ? [10, 10, 10] : [0, 0, 0]);
      expect((await app().inject({ method: "DELETE", url: `/projects/${id}` })).statusCode).toBe(204);
      expect(getProgress().xp).toBe(30);
      expect((await app().inject({ method: "GET", url: "/player" })).json().today.ownAwarded).toBe(3);
    }
    setClockForTests(() => new Date("2026-12-07T08:00:00.000Z"));
    const next = await checkThree(["День", "Два", "Три", "Четыре"]);
    expect(next.granted).toEqual([10, 10, 10]);
    expect(getProgress().xp).toBe(60);
  });

  it("deleting one mission at a time and uncheck/recheck stay inside the cap", async () => {
    for (let round = 0; round < 6; round += 1) {
      const created = (await post("/projects", { title: `Одна ${round}`, steps: [{ title: "Шаг" }] })).json();
      const goal = listGoals().find((item) => item.projectId === created.id && item.status === "open")!;
      const done = await post(`/goals/${goal.id}/complete`);
      expect(done.json().goal.xpGranted).toBe(round < 3 ? 10 : 0);
      expect((await app().inject({ method: "DELETE", url: `/goals/${goal.id}` })).statusCode).toBe(409);
      expect((await app().inject({ method: "DELETE", url: `/projects/${created.id}` })).statusCode).toBe(204);
      expect(getProgress().xp).toBe(Math.min(30, (round + 1) * 10));
    }
    expect(getProgress().xp).toBe(30);
    expect((await app().inject({ method: "GET", url: "/player" })).json().today.ownAwarded).toBe(3);

    const own: string[] = [];
    for (const title of ["1", "2", "3", "4"]) {
      const res = await post("/goals", { title, sphere: "health" });
      own.push(res.json().id as string);
    }
    for (const id of own.slice(0, 3)) expect((await post(`/goals/${id}/complete`)).json().goal.xpGranted).toBe(0);
    for (let round = 0; round < 6; round += 1) {
      for (const id of own.slice(0, 3)) {
        expect((await post(`/goals/${id}/undo`)).json().removedXp).toBe(0);
        expect((await post(`/goals/${id}/complete`)).json().goal.xpGranted).toBe(0);
      }
      expect(getProgress().xp).toBe(30);
    }
  });

  it("seeds today's awards from an old file once and does not seed again when the key is present", async () => {
    const file = tempFile();
    const goals = [1, 2, 3].map((n) => ({
      id: `g${n}`,
      title: `Дело ${n}`,
      sphere: "health",
      xpReward: 10,
      xpGranted: 10,
      status: "done",
      completedAt: "2026-12-06T08:00:00.000Z",
    }));
    writeFileSync(file, `${JSON.stringify({
      version: 1,
      player: { id: "p", nickname: "Игрок", createdAt: "2026-12-01T00:00:00.000Z", progression: { level: 1, totalXp: 30, xpBySphere: { health: 30 } } },
      goals,
      artifacts: [],
      room: { placements: [] },
    }, null, 2)}\n`);
    const before = readFileSync(file, "utf8");
    openStore(file);
    expect((await app().inject({ method: "GET", url: "/player" })).json().today.ownAwarded).toBe(3);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect((await post("/goals", { title: "Новая", sphere: "health" })).statusCode).toBe(201);
    const saved = JSON.parse(readFileSync(file, "utf8")) as { awards: Array<{ goalId: string }> };
    expect(saved.awards.map((award) => award.goalId).sort()).toEqual(["g1", "g2", "g3"]);

    const empty = tempFile();
    writeFileSync(empty, JSON.stringify({
      version: 1,
      awards: [],
      player: { id: "p2", nickname: "Игрок", createdAt: "2026-12-01T00:00:00.000Z", progression: { level: 1, totalXp: 10, xpBySphere: { health: 10 } } },
      goals: [{ id: "old", title: "Старое", sphere: "health", xpReward: 10, xpGranted: 10, status: "done", completedAt: "2026-12-06T08:00:00.000Z" }],
      artifacts: [],
      room: { placements: [] },
    }));
    openStore(empty);
    expect((await app().inject({ method: "GET", url: "/player" })).json().today.ownAwarded).toBe(0);
  });

  it("deleting a project clears a linked photo and keeps the award", async () => {
    process.env.LEVEX_PHOTOS = "1";
    try {
      const project = (await create(["Сложить"])).json();
      const goal = listGoals().find((item) => item.projectId === project.id)!;
      await post(`/goals/${goal.id}/complete`);
      const photo = await post("/artifacts", { title: "Свет", kind: "photo", imageUrl: "https://example.com/a.png", goalId: goal.id });
      expect(photo.statusCode).toBe(201);
      const xp = getProgress().xp;
      expect((await app().inject({ method: "DELETE", url: `/projects/${project.id}` })).statusCode).toBe(204);
      expect(getProgress().xp).toBe(xp);
      expect(listArtifacts()[0]?.goalId).toBeUndefined();
      expect((await app().inject({ method: "GET", url: "/player" })).json().today.ownAwarded).toBe(1);
    } finally {
      delete process.env.LEVEX_PHOTOS;
    }
  });

  it("a very long id is a 400, and a stored step title over 80 does not load", async () => {
    const huge = "a".repeat(500);
    const res = await app().inject({ method: "DELETE", url: `/projects/${huge}` });
    expect(res.statusCode).toBe(400);
    expect(res.statusCode).not.toBe(414);
    const file = tempFile();
    writeFileSync(file, JSON.stringify({
      version: 1,
      player: { id: "p", nickname: "Игрок", createdAt: "2026-12-01T00:00:00.000Z", progression: { level: 1, totalXp: 0, xpBySphere: {} } },
      goals: [],
      projects: [{
        id: "p1",
        title: "Фонарь",
        sphere: "creativity",
        status: "active",
        stage: 0,
        createdAt: "2026-12-06T08:00:00.000Z",
        steps: [{ id: "s1", title: "я".repeat(81), status: "todo" }],
      }],
    }));
    expect(() => openStore(file)).toThrow(/invalid title/);
  });

  it("answers length limits with a calm code and does not keep a cut-down project", async () => {
    const before = listGoals().length;
    const title = await post("/projects", { title: "а".repeat(61), steps: [{ title: "А" }] });
    expect(title.statusCode).toBe(400);
    expect(title.json()).toMatchObject({ error: "title_too_long", message: LENGTH_LIMIT_TEXT.title_too_long });
    const idea = await create(["А"], { idea: "з".repeat(201) });
    expect(idea.json().error).toBe("idea_too_long");
    const steps = await post("/projects", { title: "Много", steps: Array.from({ length: 13 }, () => ({ title: "Шаг" })) });
    expect(steps.json().error).toBe("too_many_steps");
    const step = await post("/projects", { title: "Фонарь", steps: [{ title: "я".repeat(81) }] });
    expect(step.json().error).toBe("step_too_long");
    const made = await create(["Один"]);
    const result = await post(`/projects/${made.json().id}/finish`, { resultNote: "я".repeat(141) });
    expect(result.statusCode).toBe(400);
    expect(result.json().error).toBe("result_too_long");
    expect(listGoals()).toHaveLength(before + 1);
    for (const body of [title.json(), idea.json(), steps.json(), step.json(), result.json()] as Array<{ message: string }>) {
      expect(body.message).not.toMatch(/must NOT|Bad Request|ты |ошибк|срочно/i);
    }
  });

  it("a very long id is 400 on project and goal routes, and 414 elsewhere", async () => {
    const huge = "b".repeat(500);
    const project = await app().inject({ method: "DELETE", url: `/projects/${huge}` });
    expect(project.statusCode).toBe(400);
    expect(project.json()).toMatchObject({ error: "id_too_long", message: LENGTH_LIMIT_TEXT.id_too_long });
    const mid = "c".repeat(90);
    const schema = await app().inject({ method: "DELETE", url: `/projects/${mid}` });
    expect(schema.statusCode).toBe(400);
    expect(schema.json().error).toBe("id_too_long");
    const goal = await app().inject({ method: "DELETE", url: `/goals/${huge}` });
    expect(goal.statusCode).toBe(400);
    expect(goal.json().error).toBe("id_too_long");
    const sphere = await app().inject({ method: "GET", url: `/spheres/${huge}` });
    expect(sphere.statusCode).toBe(414);
  });

  it("drops awards older than yesterday on the next save and keeps yesterday", async () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({
      version: 1,
      awards: [
        { goalId: "old", day: "2026-12-04", xp: 10, templateKey: null },
        { goalId: "y", day: "2026-12-05", xp: 10, templateKey: "seed-walk" },
        { goalId: "t", day: "2026-12-06", xp: 10, templateKey: null },
      ],
      player: { id: "p", nickname: "Игрок", createdAt: "2026-12-01T00:00:00.000Z", progression: { level: 1, totalXp: 30, xpBySphere: { health: 30 } } },
      goals: [],
      artifacts: [],
      room: { placements: [] },
    }));
    openStore(file);
    expect((await app().inject({ method: "GET", url: "/player" })).json().today.ownAwarded).toBe(1);
    expect((await post("/goals", { title: "Новая", sphere: "health" })).statusCode).toBe(201);
    const saved = JSON.parse(readFileSync(file, "utf8")) as { awards: Array<{ goalId: string; day: string }> };
    expect(saved.awards.map((award) => award.goalId).sort()).toEqual(["t", "y"]);
  });
});
