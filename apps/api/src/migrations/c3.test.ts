/**
 * C3 migration. Fixtures live under the OS temp directory. Nothing here opens apps/api/data:
 * the child is traced, DATA_FILE is pointed at the real player file, and cwd is apps/api,
 * so a stray import of store.ts (it opens ./data/levexp.json) would show up in the trace.
 */
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { API_DIR, REAL_DEFAULT_DATA_FILE } from "../demo/guard.js";
import { getPlayer, getRoom, listArtifacts, listGoals, openStore, resetStore } from "../store.js";

const repo = path.resolve(API_DIR, "../..");
const SCRIPT = path.join(repo, "apps/api/scripts/migrate-c3.ts");
const require = createRequire(path.join(repo, "package.json"));
const tsx = require.resolve("tsx/cli");

const UP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png";
const UP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png";

const forbidden = [...new Set([
  path.resolve(path.dirname(REAL_DEFAULT_DATA_FILE)),
  path.resolve(path.join(realpathSync(API_DIR), "data")),
])];

const TRACE_SOURCE = `import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const fs = require("node:fs");
const append = fs.appendFileSync.bind(fs);
const logFile = process.env.C3_TRACE_LOG || "";
const forbidden = (process.env.C3_FORBIDDEN_DIRS || "").split("\\n").filter(Boolean);
function inside(candidate, parent) {
  const rel = path.relative(parent, candidate);
  if (rel === "") return true;
  if (path.isAbsolute(rel)) return false;
  return !rel.split(path.sep).includes("..");
}
function note(value) {
  if (!logFile) return;
  const texts = [];
  if (typeof value === "string") texts.push(value);
  else if (value instanceof URL) texts.push(value.pathname);
  for (const text of texts) {
    const abs = path.resolve(text);
    const hit = forbidden.some((dir) => inside(abs, dir) || inside(path.resolve(text), dir))
      || text.includes(path.sep + "apps" + path.sep + "api" + path.sep + "data");
    if (hit) append(logFile, abs + "\\n");
  }
}
const NAMES = [
  "access", "accessSync", "appendFile", "appendFileSync", "chmod", "chmodSync",
  "chown", "chownSync", "copyFile", "copyFileSync", "cp", "cpSync", "existsSync",
  "lstat", "lstatSync", "link", "linkSync", "mkdir", "mkdirSync", "open", "openSync",
  "opendir", "opendirSync", "readFile", "readFileSync", "readdir", "readdirSync",
  "readlink", "readlinkSync", "realpath", "realpathSync", "rename", "renameSync",
  "rm", "rmSync", "rmdir", "rmdirSync", "stat", "statSync", "symlink", "symlinkSync",
  "truncate", "truncateSync", "unlink", "unlinkSync", "writeFile", "writeFileSync",
  "glob", "globSync",
];
function wrap(obj) {
  if (!obj) return;
  for (const name of NAMES) {
    const orig = obj[name];
    if (typeof orig !== "function") continue;
    const wrapped = function (...args) {
      for (const arg of args) note(arg);
      return orig.apply(this, args);
    };
    if (typeof orig.native === "function") {
      const native = orig.native;
      wrapped.native = function (...args) {
        for (const arg of args) note(arg);
        return native.apply(this, args);
      };
    }
    obj[name] = wrapped;
  }
}
wrap(fs);
wrap(fs.promises);
`;

const temps: string[] = [];
let traceRoot = "";
let traceFile = "";

beforeAll(() => {
  traceRoot = mkdtempSync(path.join(tmpdir(), "levex-c3-trace-"));
  traceFile = path.join(traceRoot, "trace.mjs");
  writeFileSync(traceFile, TRACE_SOURCE);
});

afterEach(() => {
  openStore(null);
  resetStore(false);
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterAll(() => {
  if (traceRoot) rmSync(traceRoot, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "levex-c3-"));
  temps.push(dir);
  return dir;
}

function sha(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function treeHash(root: string): string {
  const hash = createHash("sha256");
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const st = lstatSync(full);
      hash.update(path.relative(root, full));
      hash.update(st.isSymbolicLink() ? "l" : st.isDirectory() ? "d" : "f");
      if (st.isSymbolicLink()) hash.update(readlinkSync(full));
      else if (st.isDirectory()) walk(full);
      else hash.update(readFileSync(full));
    }
  };
  walk(root);
  return hash.digest("hex");
}

function buildStore() {
  return {
    version: 1,
    streak: 4,
    player: {
      id: "player-c3",
      nickname: "Игрок",
      createdAt: "2026-01-01T00:00:00.000Z",
      title: "Следопыт",
      avatarUrl: `/uploads/${UP_A}`,
      avatarConfig: {
        hairStyle: "hair_bob",
        hairColor: "black",
        skinTone: "fair",
        outfit: "outfit_hoodie",
        expression: "sleepy",
        accessory: "acc_headphones",
      },
      // 130 is not the sum of xpGranted (25). A migration that recomputes XP would move these.
      progression: { level: 2, totalXp: 130, xpBySphere: { creativity: 40, health: 90 } },
    },
    goals: [
      {
        id: "goal-art",
        title: "Нарисовать эскиз",
        sphere: "creativity",
        xpReward: 15,
        xpGranted: 15,
        status: "done",
        completedAt: "2026-11-01T00:00:00.000Z",
        energy: 2,
      },
      {
        id: "goal-walk",
        title: "Прогулка у дома",
        sphere: "health",
        xpReward: 10,
        xpGranted: 10,
        status: "done",
        completedAt: "2026-11-02T00:00:00.000Z",
        templateId: "seed-walk",
        focusMinutes: 12,
        pinnedWhenDone: true,
        reflection: { felt: "ok", at: "2026-11-02T00:00:00.000Z", note: "тихо" },
        energy: 3,
      },
      {
        id: "goal-cap",
        title: "Ещё одна",
        sphere: "creativity",
        xpReward: 10,
        xpGranted: 0,
        noXpReason: "daily_cap",
        status: "done",
        completedAt: "2026-11-03T00:00:00.000Z",
      },
      {
        id: "goal-open",
        title: "Своя миссия",
        sphere: "health",
        xpReward: 10,
        status: "open",
      },
    ],
    artifacts: [
      {
        id: "art-1",
        title: "Свет",
        kind: "photo",
        imageUrl: `/uploads/${UP_A}`,
        sphere: "creativity",
        createdAt: "2026-11-01T00:00:00.000Z",
        goalId: "goal-art",
      },
      {
        id: "art-2",
        title: "Холст",
        kind: "photo",
        sphere: "creativity",
        createdAt: "2026-11-01T01:00:00.000Z",
      },
    ],
    room: { placements: [{ artifactId: "art-1" }, { artifactId: "art-2" }] },
    avatar: {
      usage: { day: "2026-11-15", count: 2 },
      candidates: [
        {
          id: "cand-1",
          url: `/uploads/${UP_B}`,
          createdAt: "2026-11-15T00:00:00.000Z",
          generationId: "gen-1",
        },
      ],
    },
  };
}

function writeFixture(name = "levexp.json"): { dir: string; file: string; store: ReturnType<typeof buildStore> } {
  const dir = tempDir();
  mkdirSync(path.join(dir, "uploads"));
  writeFileSync(path.join(dir, "uploads", UP_A), "photo-a");
  writeFileSync(path.join(dir, "uploads", UP_B), "photo-b");
  const store = buildStore();
  const file = path.join(dir, name);
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`);
  return { dir, file, store };
}

function childEnv(extra: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.LEVEX_PHOTOS;
  // Absolute path of the real player file. The script must not open it.
  env.DATA_FILE = REAL_DEFAULT_DATA_FILE;
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

/** Runs the migration script. Fails the test if the child opens apps/api/data. */
function run(args: string[], env: Record<string, string | undefined> = {}): { status: number; stdout: string; stderr: string } {
  const log = path.join(traceRoot, `log-${randomBytes(4).toString("hex")}`);
  writeFileSync(log, "");
  const res = spawnSync(process.execPath, ["--import", traceFile, tsx, SCRIPT, ...args], {
    cwd: API_DIR,
    encoding: "utf8",
    timeout: 60_000,
    env: childEnv({
      ...env,
      C3_TRACE_LOG: log,
      C3_FORBIDDEN_DIRS: forbidden.join("\n"),
    }),
  });
  if (res.error) throw res.error;
  const opened = readFileSync(log, "utf8").trim();
  expect(opened, `opened apps/api/data\n${opened}\nstdout:${res.stdout}\nstderr:${res.stderr}`).toBe("");
  return { status: res.status ?? 1, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

describe("migrate:c3", () => {
  it("dry-run prints counts and does not change a byte", () => {
    const { dir, file } = writeFixture();
    const before = treeHash(dir);
    const fileHash = sha(readFileSync(file));
    const res = run(["--dir", dir]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("migrate:c3 dry-run");
    expect(res.stdout).toContain("photoArtifacts: 2");
    expect(res.stdout).toContain("placements: 2");
    expect(res.stdout).toContain("avatarCandidates: 1");
    expect(res.stdout).toContain("avatarUrl: 1");
    expect(res.stdout).toContain("uploadFiles: 2");
    expect(treeHash(dir)).toBe(before);
    expect(sha(readFileSync(file))).toBe(fileHash);
  });

  it("apply removes photos and uploads, keeps goals and XP, and readState accepts the file", () => {
    const { dir, file, store } = writeFixture();
    writeFileSync(path.join(dir, "keep.png"), "sibling-outside-uploads");
    const outsideDir = tempDir();
    const outside = path.join(outsideDir, "outside.png");
    writeFileSync(outside, "hard-link-target");
    linkSync(outside, path.join(dir, "uploads", "hard.png"));
    symlinkSync(UP_A, path.join(dir, "uploads", "alias.png"));

    const res = run(["--dir", dir, "--apply"], { LEVEX_PHOTOS: "0" });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("migrate:c3 apply");
    expect(res.stdout).toContain("photoArtifacts: 2");
    expect(res.stdout).toContain("placements: 2");
    expect(res.stdout).toContain("avatarCandidates: 1");
    expect(res.stdout).toContain("avatarUrl: 1");
    expect(res.stdout).toContain("uploadFiles: 4");

    expect(readdirSync(path.join(dir, "uploads"))).toEqual([]);
    expect(readFileSync(path.join(dir, "keep.png"), "utf8")).toBe("sibling-outside-uploads");
    expect(readFileSync(outside, "utf8")).toBe("hard-link-target");
    expect(readdirSync(dir, { recursive: true }).map(String).some((name) => name.includes(".bak"))).toBe(false);

    const data = JSON.parse(readFileSync(file, "utf8")) as typeof store;
    const player = { ...store.player };
    delete (player as { avatarUrl?: string }).avatarUrl;
    expect(data.player).toEqual(player);
    expect(data.goals).toEqual(store.goals);
    expect(data.player.progression).toEqual({ level: 2, totalXp: 130, xpBySphere: { creativity: 40, health: 90 } });
    expect(data.goals.map((goal) => goal.xpGranted ?? null)).toEqual([15, 10, 0, null]);
    expect(data.artifacts).toEqual([]);
    expect(data.room.placements).toEqual([]);
    expect(data.avatar.candidates).toEqual([]);
    expect(data.avatar.usage).toEqual(store.avatar.usage);
    expect(data.streak).toBe(4);
    expect(JSON.stringify(data)).not.toContain("imageUrl");
    expect(JSON.stringify(data)).not.toContain("avatarUrl");
    const placed = new Set(data.room.placements.map((placement) => placement.artifactId));
    expect(data.artifacts.map((artifact) => artifact.id).every((id) => placed.has(id))).toBe(true);
    expect(placed.size).toBe(data.artifacts.length);

    const hash = sha(readFileSync(file));
    expect(() => openStore(file)).not.toThrow();
    expect(sha(readFileSync(file))).toBe(hash);
    expect(listArtifacts()).toEqual([]);
    expect(getRoom()).toEqual({ placements: [] });
    expect(getPlayer().avatarUrl).toBeUndefined();
    expect(getPlayer().title).toBe("Следопыт");
    expect(getPlayer().progress).toEqual({ xp: 130, level: 2, xpBySphere: { creativity: 40, health: 90 } });
    expect(listGoals().map((goal) => ({
      id: goal.id,
      xpReward: goal.xpReward,
      xpGranted: goal.xpGranted,
      status: goal.status,
      title: goal.title,
    }))).toEqual([
      { id: "goal-art", xpReward: 15, xpGranted: 15, status: "done", title: "Нарисовать эскиз" },
      { id: "goal-walk", xpReward: 10, xpGranted: 10, status: "done", title: "Прогулка у дома" },
      { id: "goal-cap", xpReward: 10, xpGranted: 0, status: "done", title: "Ещё одна" },
      { id: "goal-open", xpReward: 10, xpGranted: undefined, status: "open", title: "Своя миссия" },
    ]);
  });

  it("a second apply is a no-op", () => {
    const { dir } = writeFixture();
    const first = run(["--dir", dir, "--apply"]);
    expect(first.status).toBe(0);
    const hash = treeHash(dir);
    const second = run(["--dir", dir, "--apply"]);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain("photoArtifacts: 0");
    expect(second.stdout).toContain("placements: 0");
    expect(second.stdout).toContain("avatarCandidates: 0");
    expect(second.stdout).toContain("avatarUrl: 0");
    expect(second.stdout).toContain("uploadFiles: 0");
    expect(treeHash(dir)).toBe(hash);
    expect(readdirSync(dir, { recursive: true }).map(String).some((name) => name.includes(".bak") || name.endsWith(".tmp"))).toBe(false);
  });

  it("refuses a symlink inside uploads that points outside and deletes nothing", () => {
    const { dir, file } = writeFixture();
    const outsideDir = tempDir();
    const secret = path.join(outsideDir, "secret.png");
    writeFileSync(secret, "do-not-delete");
    symlinkSync(secret, path.join(dir, "uploads", "escape.png"));
    const before = treeHash(dir);
    const secretHash = sha(readFileSync(secret));
    const res = run(["--dir", dir, "--apply"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("uploads");
    expect(res.stderr).toContain("Ничего не изменено");
    expect(treeHash(dir)).toBe(before);
    expect(sha(readFileSync(secret))).toBe(secretHash);
    expect(readFileSync(file, "utf8")).toContain("art-1");
    expect(readFileSync(path.join(dir, "uploads", UP_A), "utf8")).toBe("photo-a");
  });

  it("refuses when uploads itself is a symlink and does not delete the target", () => {
    const { dir } = writeFixture();
    const outsideDir = tempDir();
    const secret = path.join(outsideDir, "secret.png");
    writeFileSync(secret, "do-not-delete");
    rmSync(path.join(dir, "uploads"), { recursive: true });
    symlinkSync(outsideDir, path.join(dir, "uploads"));
    const before = sha(readFileSync(path.join(dir, "levexp.json")));
    const res = run(["--dir", dir, "--apply"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("uploads");
    expect(sha(readFileSync(secret))).toBe(sha(Buffer.from("do-not-delete")));
    expect(sha(readFileSync(path.join(dir, "levexp.json")))).toBe(before);
    expect(lstatSync(path.join(dir, "uploads")).isSymbolicLink()).toBe(true);
  });

  it("refuses without --dir and does not open apps/api/data", () => {
    const res = run([]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("--dir");
    expect(res.stderr).toContain("Каталога по умолчанию нет");
  });

  it("refuses Лия's player file without opening it", () => {
    const res = run(["--dir", REAL_DEFAULT_DATA_FILE, "--apply"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("Лии");
  });

  it("refuses Лия's data directory without opening it", () => {
    const res = run(["--dir", path.dirname(REAL_DEFAULT_DATA_FILE), "--apply"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("Лии");
  });

  it("refuses a symlink to Лия's data directory without opening it", () => {
    const dir = tempDir();
    const link = path.join(dir, "link");
    symlinkSync(path.dirname(REAL_DEFAULT_DATA_FILE), link);
    const res = run(["--dir", link, "--apply"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("Лии");
  });

  it.each(["1", "true", "yes", "on", "YES", "  on  "])(
    "refuses when LEVEX_PHOTOS=%j even for another directory",
    (value) => {
      const { dir } = writeFixture();
      const before = treeHash(dir);
      const res = run(["--dir", dir, "--apply"], { LEVEX_PHOTOS: value });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("LEVEX_PHOTOS");
      expect(treeHash(dir)).toBe(before);
    },
  );

  it("never opens apps/api/data when DATA_FILE points there and cwd is apps/api", () => {
    const { dir } = writeFixture();
    const res = run(["--dir", dir, "--apply"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("photoArtifacts: 2");
  });

  it("refuses an unknown flag and changes nothing", () => {
    const { dir } = writeFixture();
    const before = treeHash(dir);
    const res = run(["--dir", dir, "--force", "--apply"]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("неизвестный аргумент");
    expect(treeHash(dir)).toBe(before);
  });

  it("migrates demo.json when it is the only player file", () => {
    const { dir, file } = writeFixture("demo.json");
    const res = run([`--dir=${dir}`, "--apply"]);
    expect(res.status).toBe(0);
    const data = JSON.parse(readFileSync(file, "utf8")) as { artifacts: unknown[]; player: { avatarUrl?: string } };
    expect(data.artifacts).toEqual([]);
    expect(data.player.avatarUrl).toBeUndefined();
    expect(readdirSync(path.join(dir, "uploads"))).toEqual([]);
  });
});
