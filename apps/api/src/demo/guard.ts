/**
 * P4 «Демо-данные»: where the demo lives and the guard that keeps it away from the real player file.
 * Pure (no store import): the demo script calls it BEFORE the store module is loaded, because importing
 * store.ts opens `DATA_FILE` / `./data/levexp.json` at once.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** apps/api — the working directory of `npm run start -w @levex/api`, so `./data/levexp.json` is relative to it. */
export const API_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
/** The real player's default file (store.ts DEFAULT_DATA_FILE, resolved from apps/api). */
export const REAL_DEFAULT_DATA_FILE = path.join(API_DIR, "data", "levexp.json");
/** The demo file, in its own folder so its pictures go to `data/demo/uploads/`, never to the real `data/uploads/`. */
export const DEFAULT_DEMO_DATA_FILE = path.join(API_DIR, "data", "demo", "demo.json");
/**
 * Own ports of the demo, not used by anyone else on this box: Лия 3100/5273, the default dev pair 3000/5173,
 * other agents 3110/5190 and 3130/5200. `DEMO_API_PORT` / `DEMO_WEB_PORT` override them.
 */
export const DEMO_API_PORT = 3190;
export const DEMO_WEB_PORT = 5290;
export const RESERVED_PORTS: readonly number[] = [3000, 3100, 3110, 3130, 5173, 5190, 5200, 5273];
/** The demo player's fixed id: a file at the demo path is overwritten only when it carries this id. */
export const DEMO_PLAYER_ID = "levex-demo-player";

export class DemoGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DemoGuardError";
  }
}

/**
 * The real path of `file`, following symlinks of the part that exists (the file or its nearest existing
 * parent folder), so `data/../data/levexp.json`, a symlinked folder or a symlink to the file all compare equal.
 */
export function canonicalPath(file: string, base = process.cwd()): string {
  let current = path.resolve(base, file);
  const rest: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  const real = existsSync(current) ? realpathSync(current) : current;
  return path.join(real, ...rest);
}

function sameFile(a: string, b: string): boolean {
  if (canonicalPath(a) === canonicalPath(b)) return true;
  // A hard link to the real file has another path but the same inode.
  if (existsSync(a) && existsSync(b)) {
    const sa = statSync(a);
    const sb = statSync(b);
    return sa.dev === sb.dev && sa.ino === sb.ino;
  }
  return false;
}

/**
 * The real files the demo must never read or write: the default `apps/api/data/levexp.json` and, when the
 * shell that starts the demo has one, its `DATA_FILE` (resolved like the API resolves it, from apps/api).
 */
export function realDataFiles(env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  const files = [REAL_DEFAULT_DATA_FILE];
  const fromEnv = env.DATA_FILE?.trim();
  if (fromEnv) files.push(path.resolve(API_DIR, fromEnv));
  const extra = env.LEVEX_REAL_DATA_FILE?.trim();
  if (extra) files.push(path.resolve(API_DIR, extra));
  return files;
}

/**
 * Throws {@link DemoGuardError} — the demo refuses to start — when `demoFile` is (or links to) a real data file,
 * is a folder, or is an existing file that is not a demo file (no {@link DEMO_PLAYER_ID}): such a file is
 * never overwritten. Returns the absolute demo path.
 */
export function assertSafeDemoFile(demoFile: string, realFiles: readonly string[] = realDataFiles()): string {
  const absolute = path.resolve(API_DIR, demoFile);
  for (const real of realFiles) {
    if (sameFile(absolute, real)) {
      throw new DemoGuardError(`Демо не запущено: путь ${absolute} совпадает с настоящим файлом игрока ${real}. Укажите другой DEMO_DATA_FILE.`);
    }
  }
  if (existsSync(absolute)) {
    if (statSync(absolute).isDirectory()) throw new DemoGuardError(`Демо не запущено: ${absolute} — это папка.`);
    let id: unknown;
    try {
      id = (JSON.parse(readFileSync(absolute, "utf8")) as { player?: { id?: unknown } }).player?.id;
    } catch {
      id = undefined;
    }
    if (id !== DEMO_PLAYER_ID) {
      throw new DemoGuardError(`Демо не запущено: ${absolute} уже есть и это не демо-файл. Он не будет перезаписан.`);
    }
  }
  return absolute;
}

/** Demo ports: own defaults, never one of {@link RESERVED_PORTS}. */
export function demoPorts(env: Readonly<Record<string, string | undefined>> = process.env): { api: number; web: number } {
  const api = env.DEMO_API_PORT?.trim() ? Number(env.DEMO_API_PORT) : DEMO_API_PORT;
  const web = env.DEMO_WEB_PORT?.trim() ? Number(env.DEMO_WEB_PORT) : DEMO_WEB_PORT;
  for (const port of [api, web]) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new DemoGuardError(`Демо не запущено: неверный порт ${port}.`);
    if (RESERVED_PORTS.includes(port)) throw new DemoGuardError(`Демо не запущено: порт ${port} закреплён за другими запусками (${RESERVED_PORTS.join(", ")}).`);
  }
  if (api === web) throw new DemoGuardError("Демо не запущено: у API и веба должны быть разные порты.");
  return { api, web };
}

/**
 * The API side of the guard (store.ts boot, demo mode only): `DATA_FILE` must not be the default real file
 * nor `LEVEX_REAL_DATA_FILE` (the real `DATA_FILE` of the shell that started the demo). Paths are resolved
 * from the API's working directory, as the store resolves them.
 */
export function assertDemoNotReal(file: string, env: Readonly<Record<string, string | undefined>> = process.env, cwd = process.cwd()): void {
  const absolute = path.resolve(cwd, file);
  const real = [REAL_DEFAULT_DATA_FILE, path.resolve(cwd, "data", "levexp.json")];
  const extra = env.LEVEX_REAL_DATA_FILE?.trim();
  if (extra) real.push(path.resolve(cwd, extra));
  for (const candidate of real) {
    if (sameFile(absolute, candidate)) {
      throw new DemoGuardError(`Демо-режим: DATA_FILE ${absolute} — это настоящий файл игрока (${candidate}). API не запущен.`);
    }
  }
}
