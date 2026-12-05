/**
 * C3 migration. Fixtures live under the OS temp directory. Nothing here opens apps/api/data:
 * the child is traced, DATA_FILE is pointed at the real player file, and cwd is apps/api,
 * so a stray import of store.ts (it opens ./data/levexp.json) would show up in the trace.
 */
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  chmodSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  rmSync,
  renameSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { API_DIR, REAL_DEFAULT_DATA_FILE } from "../demo/guard.js";
import { DENIED, STAGING_DIR, migrationAllowRoots, runC3 } from "./c3.js";
import { getPlayer, getRoom, listArtifacts, listGoals, openStore, resetStore } from "../store.js";

const repo = path.resolve(API_DIR, "../..");
const SCRIPT = path.join(repo, "apps/api/scripts/migrate-c3.ts");
const require = createRequire(path.join(repo, "package.json"));
const tsx = require.resolve("tsx/cli");

const UP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png";
const UP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png";
/** Fixed temp root. Fixtures must not follow `os.tmpdir()` / `TMPDIR`. */
const FIXED_TMP = realpathSync("/tmp");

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
  traceRoot = mkdtempSync(path.join(FIXED_TMP, "levex-c3-trace-"));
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
  const dir = mkdtempSync(path.join(FIXED_TMP, "levex-c3-"));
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
function run(
  args: string[],
  env: Record<string, string | undefined> = {},
  cwd = API_DIR,
): { status: number; stdout: string; stderr: string } {
  const log = path.join(traceRoot, `log-${randomBytes(4).toString("hex")}`);
  writeFileSync(log, "");
  const res = spawnSync(process.execPath, ["--import", traceFile, tsx, SCRIPT, ...args], {
    cwd,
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
    const hardName = "cccccccc-cccc-4ccc-8ccc-cccccccccccc.png";
    const aliasName = "dddddddd-dddd-4ddd-8ddd-dddddddddddd.png";
    linkSync(outside, path.join(dir, "uploads", hardName));
    symlinkSync(UP_A, path.join(dir, "uploads", aliasName));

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

  it("apply on a temp directory succeeds, and the child does not open apps/api/data when DATA_FILE points there and cwd is apps/api", () => {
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

  it.each(["0", "false", ""])("does not refuse when LEVEX_PHOTOS=%j", (value) => {
    const { dir } = writeFixture();
    const res = run(["--dir", dir], { LEVEX_PHOTOS: value });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("dry-run");
  });

  it("refuses a directory named levex_play_data inside tmp and does not change it", () => {
    const parent = tempDir();
    const play = path.join(parent, "levex_play_data");
    mkdirSync(path.join(play, "uploads"), { recursive: true });
    writeFileSync(path.join(play, "levexp.json"), `${JSON.stringify(buildStore(), null, 2)}\n`);
    writeFileSync(path.join(play, "uploads", UP_A), "photo-a");
    const before = treeHash(play);
    const res = run(["--dir", play, "--apply"]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("Лии");
    expect(treeHash(play)).toBe(before);
  });

  it("refuses a symlink to levex_play_data and the relative path x/../levex_play_data", () => {
    const parent = tempDir();
    const play = path.join(parent, "levex_play_data");
    mkdirSync(play);
    writeFileSync(path.join(play, "levexp.json"), `${JSON.stringify(buildStore(), null, 2)}\n`);
    const link = path.join(parent, "link");
    symlinkSync(play, link);
    mkdirSync(path.join(parent, "x"));
    const before = treeHash(play);
    const viaLink = run(["--dir", link, "--apply"]);
    expect(viaLink.status).not.toBe(0);
    expect(viaLink.stderr).toContain("Лии");
    const viaDots = run(["--dir", path.join(parent, "x", "..", "levex_play_data"), "--apply"]);
    expect(viaDots.status).not.toBe(0);
    expect(viaDots.stderr).toContain("Лии");
    expect(treeHash(play)).toBe(before);
  });

  it("refuses a directory outside tmp and staging", () => {
    const { dir } = writeFixture();
    const before = treeHash(dir);
    expect(() => runC3(dir, true, { allowRoots: [STAGING_DIR], denyInodes: [] })).toThrow(/каталог не в tmp\/staging/);
    expect(treeHash(dir)).toBe(before);
  });

  it.each([
    { name: "TMPDIR", env: (root: string): Record<string, string | undefined> => ({ TMPDIR: root, TMP: undefined, TEMP: undefined }) },
    { name: "TMP", env: (root: string): Record<string, string | undefined> => ({ TMPDIR: undefined, TMP: root, TEMP: undefined }) },
    { name: "TEMP", env: (root: string): Record<string, string | undefined> => ({ TMPDIR: undefined, TMP: undefined, TEMP: root }) },
    { name: "relative TMPDIR", env: (): Record<string, string | undefined> => ({ TMPDIR: ".", TMP: undefined, TEMP: undefined }) },
  ])("dry-run refuses a directory outside /tmp when the temp env is $name", ({ env }) => {
    const saved = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
    const parent = mkdtempSync(path.join(homedir(), "levex-c3-outside-"));
    temps.push(parent);
    const dir = path.join(parent, "player");
    mkdirSync(path.join(dir, "uploads"), { recursive: true });
    writeFileSync(path.join(dir, "levexp.json"), `${JSON.stringify(buildStore(), null, 2)}\n`);
    writeFileSync(path.join(dir, "uploads", UP_A), "photo-a");
    const before = treeHash(dir);
    const next = env(parent);
    try {
      for (const key of ["TMPDIR", "TMP", "TEMP"] as const) {
        if (next[key] === undefined) delete process.env[key];
        else process.env[key] = next[key];
      }
      const res = run(["--dir", dir], next, parent);
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("каталог не в tmp/staging");
      expect(treeHash(dir)).toBe(before);
      expect(migrationAllowRoots().includes("/")).toBe(false);
      expect(migrationAllowRoots().some((root) => root === parent || root.startsWith(`${parent}/`))).toBe(false);
    } finally {
      for (const key of ["TMPDIR", "TMP", "TEMP"] as const) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });

  it("TMPDIR=/ does not make the filesystem root an allow root", () => {
    const saved = { TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP };
    const parent = mkdtempSync(path.join(homedir(), "levex-c3-outside-"));
    temps.push(parent);
    const dir = path.join(parent, "player");
    mkdirSync(path.join(dir, "uploads"), { recursive: true });
    writeFileSync(path.join(dir, "levexp.json"), `${JSON.stringify(buildStore(), null, 2)}\n`);
    const before = treeHash(dir);
    try {
      delete process.env.TMP;
      delete process.env.TEMP;
      process.env.TMPDIR = "/";
      expect(migrationAllowRoots().includes("/")).toBe(false);
      expect(() => runC3(dir, false)).toThrow(/каталог не в tmp\/staging/);
      expect(treeHash(dir)).toBe(before);
    } finally {
      for (const key of ["TMPDIR", "TMP", "TEMP"] as const) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });

  it("refuses JSON without version 1 or player.id and does not accept package.json", () => {
    const missingVersion = tempDir();
    mkdirSync(path.join(missingVersion, "uploads"));
    writeFileSync(path.join(missingVersion, "levexp.json"), JSON.stringify({
      player: { id: "p", nickname: "Игрок" },
      goals: [],
    }));
    const beforeVersion = treeHash(missingVersion);
    const noVersion = run(["--dir", missingVersion, "--apply"]);
    expect(noVersion.status).not.toBe(0);
    expect(treeHash(missingVersion)).toBe(beforeVersion);

    const missingId = tempDir();
    writeFileSync(path.join(missingId, "levexp.json"), JSON.stringify({
      version: 1,
      player: { nickname: "Игрок" },
      goals: [],
    }));
    const beforeId = treeHash(missingId);
    const noId = run(["--dir", missingId, "--apply"]);
    expect(noId.status).not.toBe(0);
    expect(treeHash(missingId)).toBe(beforeId);

    const onlyPackage = tempDir();
    writeFileSync(path.join(onlyPackage, "package.json"), JSON.stringify({
      version: 1,
      player: { id: "not-a-player" },
      goals: [],
    }));
    const beforePackage = treeHash(onlyPackage);
    const packaged = run(["--dir", onlyPackage, "--apply"]);
    expect(packaged.status).not.toBe(0);
    expect(treeHash(onlyPackage)).toBe(beforePackage);
  });

  it("refuses a foreign upload (notes.txt, a pdf, a subdirectory file) and deletes nothing", () => {
    for (const extra of ["notes.txt", "scan.pdf", path.join("nested", "notes.txt")]) {
      const { dir } = writeFixture();
      const target = path.join(dir, "uploads", extra);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, "foreign");
      const before = treeHash(dir);
      const res = run(["--dir", dir, "--apply"]);
      expect(res.status, extra).not.toBe(0);
      expect(res.stderr).toContain("в uploads есть чужой файл");
      expect(treeHash(dir)).toBe(before);
      expect(readFileSync(path.join(dir, "uploads", UP_A), "utf8")).toBe("photo-a");
    }
  });

  it("does not delete an outside file when the upload subdirectory is swapped before unlink", () => {
    const { dir } = writeFixture();
    rmSync(path.join(dir, "uploads", UP_A));
    rmSync(path.join(dir, "uploads", UP_B));
    const sub = path.join(dir, "uploads", "sub");
    mkdirSync(sub);
    const name = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.png";
    writeFileSync(path.join(sub, name), "inside");
    const outside = tempDir();
    writeFileSync(path.join(outside, name), "outside-secret");
    expect(() => runC3(dir, true, {
      denyInodes: [],
      beforeUnlink: () => {
        renameSync(sub, path.join(dir, "uploads", "sub-real"));
        symlinkSync(outside, sub);
      },
    })).toThrow(/uploads изменился/);
    expect(readFileSync(path.join(outside, name), "utf8")).toBe("outside-secret");
    expect(readFileSync(path.join(dir, "uploads", "sub-real", name), "utf8")).toBe("inside");
  });

  it("keeps mode 0600 on the player file and leaves no tmp file", () => {
    const { dir, file } = writeFixture();
    chmodSync(file, 0o600);
    const res = run(["--dir", dir, "--apply"]);
    expect(res.status).toBe(0);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir).some((name) => name.endsWith(".tmp") || name.includes(".bak"))).toBe(false);
  });

  it("removes an empty uploads subdirectory and keeps the migration", () => {
    const { dir } = writeFixture();
    mkdirSync(path.join(dir, "uploads", "empty-sub"));
    const res = run(["--dir", dir, "--apply"]);
    expect(res.status).toBe(0);
    expect(readdirSync(path.join(dir, "uploads"))).toEqual([]);
  });

  it("refuses levex_play_data when the process cwd is another clone under tmp", () => {
    const clone = tempDir();
    const play = path.join(clone, "levex_play_data");
    mkdirSync(play);
    writeFileSync(path.join(play, "levexp.json"), `${JSON.stringify(buildStore(), null, 2)}\n`);
    const before = treeHash(play);
    const res = run(["--dir", play, "--apply"], {}, clone);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("Лии");
    expect(treeHash(play)).toBe(before);
    expect(DENIED.segments).toContain("levex_play_data");
    expect(DENIED.liaDir).toBe("/workspace/levex_play_data");
  });

  it("refuses apps/api/data of another clone under tmp", () => {
    const clone = tempDir();
    const data = path.join(clone, "apps", "api", "data");
    mkdirSync(data, { recursive: true });
    writeFileSync(path.join(data, "levexp.json"), `${JSON.stringify(buildStore(), null, 2)}\n`);
    const before = treeHash(data);
    const res = run(["--dir", data, "--apply"]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("Лии");
    expect(treeHash(data)).toBe(before);
  });

  it("refuses when LEVEX_REAL_DATA_FILE points at the directory", () => {
    const { dir, file } = writeFixture();
    const before = treeHash(dir);
    const res = run(["--dir", dir, "--apply"], { LEVEX_REAL_DATA_FILE: file });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("Лии");
    expect(treeHash(dir)).toBe(before);
  });

  it("refuses a directory that has the same inode as a denied data directory", () => {
    const { dir } = writeFixture();
    const before = treeHash(dir);
    expect(() => runC3(dir, true, { denyInodes: [dir] })).toThrow(/Лии/);
    expect(treeHash(dir)).toBe(before);
  });

  it("keeps demo progression 240 / level 3, goals and avatar through dry-run, apply and a repeat", () => {
    const parent = tempDir();
    const file = path.join(parent, "demo.json");
    const store = buildStore() as {
      player: {
        progression: { level: number; totalXp: number; xpBySphere: Record<string, number> };
        avatarConfig: unknown;
        avatarUrl?: string;
      };
      goals: Array<{ id: string; title: string; sphere: string; xpReward: number; xpGranted?: number; status: string; completedAt?: string }>;
      avatar: { usage: { day: string; count: number }; candidates: unknown[] };
      artifacts: unknown[];
      room: { placements: unknown[] };
    };
    store.player.progression = {
      level: 3,
      totalXp: 240,
      xpBySphere: { health: 50, career: 110, mind: 20, relationships: 20, finance: 30, spirit: 10 },
    };
    store.goals = [
      { id: "g-health", title: "Прогулка у дома", sphere: "health", xpReward: 10, xpGranted: 50, status: "done", completedAt: "2026-11-01T00:00:00.000Z" },
      { id: "g-career", title: "Фокус", sphere: "career", xpReward: 10, xpGranted: 110, status: "done", completedAt: "2026-11-02T00:00:00.000Z" },
      { id: "g-mind", title: "Слова", sphere: "mind", xpReward: 10, xpGranted: 20, status: "done", completedAt: "2026-11-03T00:00:00.000Z" },
      { id: "g-rel", title: "Письмо", sphere: "relationships", xpReward: 10, xpGranted: 20, status: "done", completedAt: "2026-11-04T00:00:00.000Z" },
      { id: "g-fin", title: "Траты", sphere: "finance", xpReward: 10, xpGranted: 30, status: "done", completedAt: "2026-11-05T00:00:00.000Z" },
      { id: "g-spirit", title: "Тишина", sphere: "spirit", xpReward: 10, xpGranted: 10, status: "done", completedAt: "2026-11-06T00:00:00.000Z" },
    ];
    writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`);
    mkdirSync(path.join(parent, "uploads"));
    writeFileSync(path.join(parent, "uploads", UP_A), "photo-a");
    const plantedHash = treeHash(parent);

    const dry = run(["--dir", parent]);
    expect(dry.status).toBe(0);
    expect(treeHash(parent)).toBe(plantedHash);

    const applied = run(["--dir", parent, "--apply"]);
    expect(applied.status).toBe(0);
    const after = JSON.parse(readFileSync(file, "utf8")) as typeof store;
    expect(after.goals).toEqual(store.goals);
    expect(after.goals.map((goal) => goal.xpGranted)).toEqual([50, 110, 20, 20, 30, 10]);
    expect(after.player.progression).toEqual(store.player.progression);
    expect(after.player.progression.totalXp).toBe(240);
    expect(after.player.progression.level).toBe(3);
    expect(after.player.progression.xpBySphere).toEqual(store.player.progression.xpBySphere);
    expect(after.player.avatarConfig).toEqual(store.player.avatarConfig);
    expect(after.avatar.usage).toEqual(store.avatar.usage);
    expect(after.avatar.candidates).toEqual([]);
    expect(after.player.avatarUrl).toBeUndefined();
    expect(after.artifacts).toEqual([]);

    const againHash = treeHash(parent);
    const again = run(["--dir", parent, "--apply"]);
    expect(again.status).toBe(0);
    expect(again.stdout).toContain("photoArtifacts: 0");
    expect(again.stdout).toContain("uploadFiles: 0");
    expect(treeHash(parent)).toBe(againHash);
    openStore(file);
    expect(getPlayer().progress).toEqual({
      xp: 240,
      level: 3,
      xpBySphere: store.player.progression.xpBySphere,
    });
  });
});
