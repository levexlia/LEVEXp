import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { buildApp } from "./app.js";
import { getPlayer, listGoals, openStore, resetStore, setClockForTests, setStoreWriterForTests, updatePlayer } from "./store.js";

describe("vector avatar", () => {
  const temps: string[] = [];

  beforeEach(() => {
    setStoreWriterForTests(null);
    setClockForTests(() => new Date("2026-11-15T12:00:00.000Z"));
    openStore(null);
    resetStore(false);
  });

  afterEach(() => {
    setStoreWriterForTests(null);
    setClockForTests(null);
    openStore(null);
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempFile(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-look-"));
    temps.push(dir);
    return path.join(dir, "levexp.json");
  }

  const look = {
    hairStyle: "hair_ponytail",
    hairColor: "cyan",
    skinTone: "tan",
    outfit: "outfit_cyan_jacket",
    expression: "proud",
    accessory: "acc_glasses",
  };

  it("rejects an unknown part and stores a valid look across a restart", async () => {
    const file = tempFile();
    openStore(file);
    const a = buildApp({ logger: false });
    const bad = await a.inject({
      method: "PUT",
      url: "/player/avatar",
      payload: { ...look, hair: "mohawk" },
    });
    expect(bad.statusCode).toBe(400);
    expect(getPlayer().avatarConfig).toBeUndefined();

    const extra = await a.inject({
      method: "PUT",
      url: "/player/avatar",
      payload: { ...look, cape: "red" },
    });
    expect(extra.statusCode).toBe(400);

    const saved = await a.inject({ method: "PUT", url: "/player/avatar", payload: look });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().avatarConfig).toEqual(look);

    openStore(null);
    resetStore(false);
    openStore(file);
    expect(getPlayer().avatarConfig).toEqual(look);
    expect(JSON.parse(readFileSync(file, "utf8")).player.avatarConfig).toEqual(look);
  });

  it("does not keep a look when the save fails", async () => {
    const file = tempFile();
    openStore(file);
    resetStore(false);
    const before = readFileSync(file, "utf8");
    setStoreWriterForTests(() => {
      throw new Error("simulated persist failure");
    });
    const failed = await buildApp({ logger: false }).inject({
      method: "PUT",
      url: "/player/avatar",
      payload: look,
    });
    expect(failed.statusCode).toBe(500);
    expect(getPlayer().avatarConfig).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("loads a saved file that still has streak and energy fields, and the next save drops them", () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({
      version: 1,
      streak: 9,
      energy: { current: 50, max: 50 },
      player: {
        id: "p1",
        nickname: "Игрок",
        createdAt: "2026-01-01T00:00:00.000Z",
        streak: 4,
        energy: { current: 15, max: 50 },
        progression: { level: 9, totalXp: 250, xpBySphere: { health: 20 } },
      },
      goals: [{
        id: "g1",
        title: "Прогулка",
        xpReward: 10,
        status: "done",
        completedAt: "2026-11-14T08:00:00.000Z",
        xpGranted: 10,
        streak: 4,
        energy: 15,
      }],
    }));
    openStore(file);
    const loaded = getPlayer();
    expect(loaded.nickname).toBe("Игрок");
    // Level follows totalXp. The old fields are not a counter and do not change XP.
    expect(loaded.progress).toEqual({ xp: 250, level: 3, xpBySphere: { health: 20 } });
    expect(loaded).not.toHaveProperty("streak");
    expect(loaded).not.toHaveProperty("energy");
    expect(listGoals()).toHaveLength(1);
    expect(listGoals()[0]).not.toHaveProperty("streak");
    expect(listGoals()[0]).not.toHaveProperty("energy");
    updatePlayer({ nickname: "Игрок" });
    const saved = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    expect(saved).not.toHaveProperty("streak");
    expect(saved).not.toHaveProperty("energy");
    const player = saved.player as Record<string, unknown>;
    expect(player).not.toHaveProperty("streak");
    expect(player).not.toHaveProperty("energy");
    expect(player.progression).toMatchObject({ totalXp: 250 });
    const goal = (saved.goals as Record<string, unknown>[])[0]!;
    expect(goal).not.toHaveProperty("streak");
    expect(goal).not.toHaveProperty("energy");
    expect(goal.completedAt).toBe("2026-11-14T08:00:00.000Z");
  });

  it("reads a legacy avatarConfig as the default kit and still rejects garbage", () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({
      version: 1,
      player: {
        id: "p1",
        nickname: "Player",
        createdAt: "2026-01-01T00:00:00.000Z",
        avatarConfig: {
          skin: "peach",
          hair: "wavy",
          hairColor: "brown",
          eyes: "round",
          outfit: "hoodie",
          accessory: "glasses",
          emotion: "proud",
        },
        progression: { level: 1, totalXp: 0, xpBySphere: {} },
      },
      goals: [],
    }));
    openStore(file);
    expect(getPlayer().avatarConfig).toEqual(DEFAULT_AVATAR_CONFIG);

    const bad = tempFile();
    writeFileSync(bad, JSON.stringify({
      version: 1,
      player: {
        id: "p1",
        nickname: "Player",
        createdAt: "2026-01-01T00:00:00.000Z",
        avatarConfig: { hairStyle: "mohawk" },
        progression: { level: 1, totalXp: 0, xpBySphere: {} },
      },
      goals: [],
    }));
    expect(() => openStore(bad)).toThrow(/avatarConfig invalid/);
  });
});
