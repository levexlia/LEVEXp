/**
 * P4: write a fresh demo file (guard first, then the store on the demo path, then the history).
 * Separate from run.ts so a test can drive it in a child process with its own DATA_FILE.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { playerDay, shiftDay } from "@levex/domain";
import { DEMO_PLAYER_ID, assertSafeDemoFile, realDataFiles } from "./guard.js";

/**
 * `demoFile` is checked against the real files of `env` BEFORE the store module is imported (importing it
 * opens `DATA_FILE`). `keep`: an existing demo file is used as it is.
 */
export async function prepareDemoFile(demoFile: string, env: Readonly<Record<string, string | undefined>>, options: { keep?: boolean; now?: Date } = {}): Promise<string> {
  const file = assertSafeDemoFile(demoFile, realDataFiles(env));
  if (options.keep && existsSync(file)) return file;
  rmSync(file, { force: true });
  process.env.DATA_FILE = file;
  process.env.LEVEX_DEMO = "1";
  try {
    const store = await import("../store.js");
    if (store.currentDataFile() === null) store.openStore(file); // under Vitest the store does not boot by itself
    const { generateDemoHistory, DEMO_PLAN } = await import("./history.js");
    const now = options.now ?? new Date();
    generateDemoHistory(now);
    store.openStore(null);
    // Mark the file as the demo's (fixed player id), so the guard lets the next `npm run demo` replace it.
    const data = JSON.parse(readFileSync(file, "utf8")) as { player: { id: string; createdAt: string } };
    data.player.id = DEMO_PLAYER_ID;
    data.player.createdAt = `${shiftDay(playerDay(now), -(DEMO_PLAN.length - 1))}T05:00:00.000Z`;
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  } catch (err) {
    rmSync(file, { force: true }); // a half-written demo file would be refused next time
    throw err;
  }
  return file;
}
