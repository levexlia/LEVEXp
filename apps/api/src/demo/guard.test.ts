// P4 «Демо-данные»: the demo never opens the real player file — same path, `..` detours, symlinks, hard links,
// the shell's DATA_FILE, a directory, or a file that is not the demo's are all refused; ports avoid the
// ones taken by Лия and other agents.
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bootDataFile } from "../store.js";
import {
  DEFAULT_DEMO_DATA_FILE,
  DEMO_API_PORT,
  DEMO_PLAYER_ID,
  DEMO_WEB_PORT,
  DemoGuardError,
  REAL_DEFAULT_DATA_FILE,
  RESERVED_PORTS,
  assertDemoNotReal,
  assertSafeDemoFile,
  demoPorts,
  realDataFiles,
} from "./guard.js";

const temps: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "levex-demo-guard-"));
  temps.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const player = (id: string) => JSON.stringify({ version: 1, player: { id, nickname: "x" }, goals: [] });

describe("demo guard: the real player file", () => {
  it("defaults: separate file in its own folder (separate uploads), not the real one", () => {
    expect(path.dirname(DEFAULT_DEMO_DATA_FILE)).not.toBe(path.dirname(REAL_DEFAULT_DATA_FILE));
    expect(path.basename(path.dirname(DEFAULT_DEMO_DATA_FILE))).toBe("demo");
    expect(assertSafeDemoFile(DEFAULT_DEMO_DATA_FILE, [REAL_DEFAULT_DATA_FILE])).toBe(DEFAULT_DEMO_DATA_FILE);
  });

  it("refuses the real default file, also through `..` and relative paths", () => {
    expect(() => assertSafeDemoFile(REAL_DEFAULT_DATA_FILE, realDataFiles({}))).toThrow(DemoGuardError);
    const detour = path.join(path.dirname(REAL_DEFAULT_DATA_FILE), "demo", "..", "levexp.json");
    expect(() => assertSafeDemoFile(detour, realDataFiles({}))).toThrow(/совпадает с настоящим файлом/);
    // relative paths are resolved from apps/api, like the API resolves DATA_FILE
    expect(() => assertSafeDemoFile("data/levexp.json", realDataFiles({}))).toThrow(DemoGuardError);
    expect(() => assertSafeDemoFile("./data/demo/../levexp.json", realDataFiles({}))).toThrow(DemoGuardError);
  });

  it("refuses the shell's own DATA_FILE and LEVEX_REAL_DATA_FILE", () => {
    const dir = tempDir();
    const real = path.join(dir, "player.json");
    writeFileSync(real, player("real-uuid"));
    expect(() => assertSafeDemoFile(real, realDataFiles({ DATA_FILE: real }))).toThrow(DemoGuardError);
    expect(() => assertSafeDemoFile(real, realDataFiles({ LEVEX_REAL_DATA_FILE: real }))).toThrow(DemoGuardError);
    // even when the real file does not exist yet
    const later = path.join(dir, "later", "player.json");
    expect(() => assertSafeDemoFile(later, realDataFiles({ DATA_FILE: later }))).toThrow(DemoGuardError);
  });

  it("refuses a symlink and a hard link to the real file", () => {
    const dir = tempDir();
    const real = path.join(dir, "player.json");
    writeFileSync(real, player(DEMO_PLAYER_ID)); // even a demo-looking id does not help
    const sym = path.join(dir, "sym.json");
    symlinkSync(real, sym);
    const hard = path.join(dir, "hard.json");
    linkSync(real, hard);
    expect(() => assertSafeDemoFile(sym, [real])).toThrow(DemoGuardError);
    expect(() => assertSafeDemoFile(hard, [real])).toThrow(DemoGuardError);
    // a symlinked folder on the way
    const linkedDir = path.join(dir, "linked");
    symlinkSync(dir, linkedDir);
    expect(() => assertSafeDemoFile(path.join(linkedDir, "player.json"), [real])).toThrow(DemoGuardError);
  });

  it("refuses a directory and an existing file that is not the demo's; allows a missing file and a demo file", () => {
    const dir = tempDir();
    expect(() => assertSafeDemoFile(dir, [])).toThrow(DemoGuardError);
    const other = path.join(dir, "other.json");
    writeFileSync(other, player("3f1c-real-player"));
    expect(() => assertSafeDemoFile(other, [])).toThrow(/не демо-файл/);
    const broken = path.join(dir, "broken.json");
    writeFileSync(broken, "{not json");
    expect(() => assertSafeDemoFile(broken, [])).toThrow(DemoGuardError);
    const demo = path.join(dir, "demo.json");
    expect(assertSafeDemoFile(demo, [])).toBe(demo);
    writeFileSync(demo, player(DEMO_PLAYER_ID));
    expect(assertSafeDemoFile(demo, [])).toBe(demo);
  });

  it("API side: in demo mode the store refuses a real DATA_FILE before opening it", () => {
    expect(() => bootDataFile({ LEVEX_DEMO: "1", DATA_FILE: REAL_DEFAULT_DATA_FILE })).toThrow(DemoGuardError);
    expect(() => bootDataFile({ LEVEX_DEMO: "1" })).toThrow(DemoGuardError); // the default is the real file
    const dir = tempDir();
    const real = path.join(dir, "player.json");
    mkdirSync(dir, { recursive: true });
    expect(() => bootDataFile({ LEVEX_DEMO: "1", DATA_FILE: real, LEVEX_REAL_DATA_FILE: real })).toThrow(DemoGuardError);
    expect(() => assertDemoNotReal("data/levexp.json", {}, path.dirname(path.dirname(REAL_DEFAULT_DATA_FILE)))).toThrow(DemoGuardError);
    expect(bootDataFile({ LEVEX_DEMO: "1", DATA_FILE: DEFAULT_DEMO_DATA_FILE })).toBe(DEFAULT_DEMO_DATA_FILE);
    // outside demo mode nothing changes
    expect(bootDataFile({ DATA_FILE: REAL_DEFAULT_DATA_FILE })).toBe(REAL_DEFAULT_DATA_FILE);
  });
});

describe("demo guard: ports", () => {
  it("own defaults, none of the reserved ones (Лия 3100/5273, agents 3000/5173, 3110/5190, 3130/5200)", () => {
    expect(demoPorts({})).toEqual({ api: DEMO_API_PORT, web: DEMO_WEB_PORT });
    expect(RESERVED_PORTS).toEqual(expect.arrayContaining([3100, 5273, 3000, 5173, 3110, 5190, 3130, 5200]));
    expect(RESERVED_PORTS).not.toContain(DEMO_API_PORT);
    expect(RESERVED_PORTS).not.toContain(DEMO_WEB_PORT);
  });

  it("overrides are checked", () => {
    expect(demoPorts({ DEMO_API_PORT: "3191", DEMO_WEB_PORT: "5291" })).toEqual({ api: 3191, web: 5291 });
    expect(() => demoPorts({ DEMO_API_PORT: "3100" })).toThrow(DemoGuardError);
    expect(() => demoPorts({ DEMO_WEB_PORT: "5273" })).toThrow(DemoGuardError);
    expect(() => demoPorts({ DEMO_API_PORT: "abc" })).toThrow(DemoGuardError);
    expect(() => demoPorts({ DEMO_API_PORT: "5290" })).toThrow(DemoGuardError);
  });
});
