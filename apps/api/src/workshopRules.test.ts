import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WORK_TEXT } from "@levex/domain";
import { buildApp } from "./app.js";
import { getProgress, listGoals, openStore, resetStore, setClockForTests } from "./store.js";

describe("workbench rules", () => {
  const temps: string[] = [];
  beforeEach(() => {
    setClockForTests(() => new Date("2026-12-06T08:00:00.000Z"));
    openStore(null);
    resetStore(false);
  });
  afterEach(() => {
    setClockForTests(null);
    openStore(null);
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function app() {
    return buildApp({ logger: false });
  }

  async function twoSteps() {
    const created = await app().inject({
      method: "POST",
      url: "/projects",
      payload: { title: "Фонарь", steps: [{ title: "Первый" }, { title: "Второй" }] },
    });
    return created.json() as { id: string; steps: Array<{ id: string; status: string }> };
  }

  it("parking takes the open mission off today and blocks every next step", async () => {
    const project = await twoSteps();
    const goal = listGoals().find((item) => item.projectId === project.id)!;
    const parked = await app().inject({ method: "PATCH", url: `/projects/${project.id}`, payload: { status: "parked" } });
    expect(parked.statusCode).toBe(200);
    expect(parked.json().steps[0].status).toBe("todo");
    expect(listGoals().some((item) => item.id === goal.id)).toBe(false);
    const again = await app().inject({ method: "POST", url: `/goals/${goal.id}/complete` });
    expect(again.statusCode).toBe(404);
    for (const url of [
      `/projects/${project.id}/steps/${project.steps[1].id}/start`,
      `/projects/${project.id}/finish`,
    ]) {
      const res = await app().inject({ method: "POST", url, payload: url.endsWith("/finish") ? { resultNote: "Готово" } : undefined });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ error: "project_parked", message: WORK_TEXT.project_parked });
    }
  });

  it("closing needs every remaining step and at least two done ones, and does not skip", async () => {
    const project = await twoSteps();
    const first = listGoals().find((item) => item.projectId === project.id)!;
    await app().inject({ method: "POST", url: `/goals/${first.id}/complete` });
    const one = await app().inject({ method: "POST", url: `/projects/${project.id}/finish`, payload: { resultNote: "Рано" } });
    expect(one.statusCode).toBe(400);
    expect(one.json().error).toBe("steps_left");
    expect(one.json().message).toBe(WORK_TEXT.steps_left);
    await app().inject({ method: "PATCH", url: `/projects/${project.id}`, payload: { status: "parked" } });
    const only = (await app().inject({
      method: "POST",
      url: "/projects",
      payload: { title: "Мало", steps: [{ title: "А" }] },
    })).json();
    await app().inject({ method: "POST", url: `/goals/${listGoals().find((item) => item.projectId === only.id)!.id}/complete` });
    const short = await app().inject({ method: "POST", url: `/projects/${only.id}/finish`, payload: { resultNote: "Мало" } });
    expect(short.json().error).toBe("need_two_steps");
  });

  it("a deleted finished thing does not close a slot that was already opened", async () => {
    const project = await twoSteps();
    const first = listGoals().find((item) => item.projectId === project.id)!;
    await app().inject({ method: "POST", url: `/goals/${first.id}/complete` });
    await app().inject({ method: "POST", url: `/projects/${project.id}/steps/${project.steps[1].id}/start` });
    await app().inject({ method: "POST", url: `/goals/${listGoals().find((item) => item.stepId === project.steps[1].id)!.id}/complete` });
    expect((await app().inject({ method: "POST", url: `/projects/${project.id}/finish`, payload: { resultNote: "Готово" } })).statusCode).toBe(200);
    expect((await app().inject({ method: "GET", url: "/player" })).json().slotsOpened).toBe(1);
    expect((await app().inject({ method: "DELETE", url: `/projects/${project.id}` })).statusCode).toBe(204);
    expect((await app().inject({ method: "GET", url: "/player" })).json().slotsOpened).toBe(1);
    expect((await app().inject({ method: "POST", url: "/projects", payload: { title: "А", steps: [{ title: "1" }] } })).statusCode).toBe(201);
    expect((await app().inject({ method: "POST", url: "/projects", payload: { title: "Б", steps: [{ title: "1" }] } })).statusCode).toBe(201);
    const third = await app().inject({ method: "POST", url: "/projects", payload: { title: "В", steps: [{ title: "1" }] } });
    expect(third.statusCode).toBe(409);
    expect(third.json().message).toMatch(/свободного места/);
  });

  it("undo is only the latest done step and never deletes another mission", async () => {
    const project = await twoSteps();
    const first = listGoals().find((item) => item.projectId === project.id)!;
    await app().inject({ method: "POST", url: `/goals/${first.id}/complete` });
    await app().inject({ method: "POST", url: `/projects/${project.id}/steps/${project.steps[1].id}/start` });
    const second = listGoals().find((item) => item.stepId === project.steps[1].id)!;
    const blocked = await app().inject({ method: "POST", url: `/goals/${first.id}/undo` });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ error: "undo_next_started", message: WORK_TEXT.undo_next_started });
    expect(listGoals().some((item) => item.id === second.id)).toBe(true);
    await app().inject({ method: "POST", url: `/goals/${second.id}/complete` });
    const earlier = await app().inject({ method: "POST", url: `/goals/${first.id}/undo` });
    expect(earlier.json().error).toBe("undo_not_last");
    expect((await app().inject({ method: "POST", url: `/goals/${second.id}/undo` })).statusCode).toBe(200);
  });

  it("undo after the thing is on the shelf is refused and changes nothing", async () => {
    const project = await twoSteps();
    const first = listGoals().find((item) => item.projectId === project.id)!;
    await app().inject({ method: "POST", url: `/goals/${first.id}/complete` });
    await app().inject({ method: "POST", url: `/projects/${project.id}/steps/${project.steps[1].id}/start` });
    const second = listGoals().find((item) => item.stepId === project.steps[1].id)!;
    await app().inject({ method: "POST", url: `/goals/${second.id}/complete` });
    expect((await app().inject({ method: "POST", url: `/projects/${project.id}/finish`, payload: { resultNote: "Готово" } })).statusCode).toBe(200);
    const xp = getProgress().xp;
    const undo = await app().inject({ method: "POST", url: `/goals/${second.id}/undo` });
    expect(undo.statusCode).toBe(409);
    expect(undo.json()).toEqual({ error: "undo_project_done", message: WORK_TEXT.undo_project_done });
    expect(getProgress().xp).toBe(xp);
    expect(listGoals().find((item) => item.id === first.id)?.status).toBe("done");
    expect(listGoals().find((item) => item.id === second.id)?.status).toBe("done");
    const stored = (await app().inject({ method: "GET", url: "/projects" })).json() as Array<{ status: string; steps: Array<{ status: string }> }>;
    expect(stored[0]?.status).toBe("done");
    expect(stored[0]?.steps.map((step) => step.status)).toEqual(["done", "done"]);
  });

  it("an already closed project with skipped steps is left as stored", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-old-"));
    temps.push(dir);
    const file = path.join(dir, "levexp.json");
    const body = {
      version: 1,
      player: { id: "p", nickname: "Игрок", createdAt: "2026-12-01T00:00:00.000Z", progression: { level: 1, totalXp: 10, xpBySphere: { creativity: 10 } } },
      goals: [],
      projects: [{
        id: "old",
        title: "Старое",
        sphere: "creativity",
        status: "done",
        stage: 4,
        createdAt: "2026-12-01T08:00:00.000Z",
        finishedAt: "2026-12-02T08:00:00.000Z",
        resultNote: "Было",
        steps: [
          { id: "s1", title: "Сделан", status: "done" },
          { id: "s2", title: "Пропуск", status: "skipped" },
        ],
      }],
      artifacts: [],
      room: { placements: [] },
    };
    writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
    const before = readFileSync(file, "utf8");
    openStore(file);
    const list = (await app().inject({ method: "GET", url: "/projects" })).json();
    expect(list[0].status).toBe("done");
    expect(list[0].steps[1].status).toBe("skipped");
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("an old parked thing with an open mission is settled, and a clean file is not rewritten", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-park-"));
    temps.push(dir);
    const file = path.join(dir, "levexp.json");
    const body = {
      version: 1,
      player: { id: "p", nickname: "Игрок", createdAt: "2026-12-01T00:00:00.000Z", progression: { level: 1, totalXp: 0, xpBySphere: {} } },
      goals: [{ id: "g-open", title: "Второй", sphere: "creativity", xpReward: 10, status: "open", projectId: "old", stepId: "s2" }],
      projects: [{
        id: "old",
        title: "Отложенное",
        sphere: "creativity",
        status: "parked",
        stage: 0,
        createdAt: "2026-12-01T08:00:00.000Z",
        parkedAt: "2026-12-02T08:00:00.000Z",
        steps: [
          { id: "s1", title: "Первый", status: "todo" },
          { id: "s2", title: "Второй", status: "doing", goalId: "g-open" },
        ],
      }],
      artifacts: [],
      awards: [],
      room: { placements: [] },
    };
    writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
    openStore(file);
    const list = (await app().inject({ method: "GET", url: "/projects" })).json() as Array<{ steps: Array<{ status: string; goalId?: string }> }>;
    expect(list[0]?.steps[1]?.status).toBe("todo");
    expect(list[0]?.steps[1]?.goalId).toBeUndefined();
    expect((await app().inject({ method: "GET", url: "/goals" })).json()).toEqual([]);
    const settled = readFileSync(file, "utf8");
    expect(settled).not.toContain("g-open");
    expect(settled).toContain("\"status\": \"todo\"");
    openStore(file);
    expect(readFileSync(file, "utf8")).toBe(settled);
  });

  it("deleting a finished thing keeps today's header mark", async () => {
    const project = await twoSteps();
    const goal = listGoals().find((item) => item.projectId === project.id)!;
    await app().inject({ method: "POST", url: `/goals/${goal.id}/complete` });
    expect((await app().inject({ method: "DELETE", url: `/projects/${project.id}` })).statusCode).toBe(204);
    expect((await app().inject({ method: "GET", url: "/player" })).json().keptMarks).toContain("2026-12-06");
  });
});
