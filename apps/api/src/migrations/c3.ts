/**
 * C3: strip saved photos from one player directory.
 *
 * Pure over the on-disk player file (store.ts `StoreFile`) plus deletes that stay
 * inside `<dir>/uploads`. This module must not import store.ts: loading that module
 * opens the player file immediately, and this migration is not part of API startup.
 * It does not read the player-file environment variable and it never writes a `.bak`.
 */
import {
  lstatSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { API_DIR, REAL_DEFAULT_DATA_FILE } from "../demo/guard.js";
import { photosEnabled } from "../photos.js";

const MAX_LINKS = 40;

export class C3Refusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "C3Refusal";
  }
}

const LIYA = "Отказ: путь совпадает с данными Лии. Ничего не изменено.";
const ESCAPE = "Отказ: ссылка внутри uploads указывает наружу. Ничего не изменено.";

export interface C3Counts {
  photoArtifacts: number;
  placements: number;
  candidates: number;
  /** 1 when `player.avatarUrl` was present, otherwise 0. */
  avatarUrl: number;
  uploadFiles: number;
}

export interface C3Report {
  directory: string;
  counts: C3Counts;
  /** True when `--apply` rewrote the player JSON. A no-op apply leaves the file untouched. */
  wrote: boolean;
}

function isEnoent(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: unknown }).code === "ENOENT";
}

function dotDot(rel: string): boolean {
  return rel.split(path.sep).includes("..");
}

/** `candidate` is `parent` or a path inside it. Both sides are resolved as strings, not by opening them. */
function isSameOrInside(candidate: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(candidate));
  if (rel === "") return true;
  if (path.isAbsolute(rel)) return false;
  return !dotDot(rel);
}

/** `candidate` is strictly inside `parent` (the parent itself does not count). */
function isStrictlyInside(candidate: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(candidate));
  if (rel === "" || path.isAbsolute(rel)) return false;
  return !dotDot(rel);
}

let cachedLiyaDirs: readonly string[] | undefined;

/**
 * Лия's data directory, as a string. `realpath` is taken of `apps/api` only, never of
 * `apps/api/data`, so computing the protected path does not open her files.
 */
function liyaDataDirs(): readonly string[] {
  if (cachedLiyaDirs) return cachedLiyaDirs;
  const dirs = new Set<string>();
  dirs.add(path.resolve(path.dirname(REAL_DEFAULT_DATA_FILE)));
  try {
    dirs.add(path.resolve(path.join(realpathSync(API_DIR), "data")));
  } catch {
    // apps/api itself is missing; the logical directory above still applies.
  }
  cachedLiyaDirs = [...dirs];
  return cachedLiyaDirs;
}

function isLiyaPath(candidate: string): boolean {
  const resolved = path.resolve(candidate);
  return liyaDataDirs().some((dir) => isSameOrInside(resolved, dir));
}

/**
 * Canonical path of `input`, following symlinks one hop at a time.
 * A hop whose target is Лия's directory is refused before that target is opened.
 */
export function canonicalize(input: string): string {
  let pending = path.resolve(input);
  if (isLiyaPath(pending)) throw new C3Refusal(LIYA);
  for (let hops = 0; hops <= MAX_LINKS; hops += 1) {
    const parts = pending.split(path.sep).filter((part) => part.length > 0);
    let cursor: string = path.sep;
    let restarted = false;
    for (let i = 0; i < parts.length; i += 1) {
      const next = path.join(cursor, parts[i]!);
      if (isLiyaPath(next)) throw new C3Refusal(LIYA);
      let st;
      try {
        st = lstatSync(next);
      } catch (err) {
        if (isEnoent(err)) throw new C3Refusal(`Отказ: путь не найден: ${pending}`);
        throw err;
      }
      if (!st.isSymbolicLink()) {
        cursor = next;
        continue;
      }
      const target = path.resolve(cursor, readlinkSync(next));
      if (isLiyaPath(target)) throw new C3Refusal(LIYA);
      const rest = parts.slice(i + 1);
      pending = rest.length === 0 ? target : path.join(target, ...rest);
      if (isLiyaPath(pending)) throw new C3Refusal(LIYA);
      restarted = true;
      break;
    }
    if (!restarted) {
      if (isLiyaPath(cursor)) throw new C3Refusal(LIYA);
      return cursor;
    }
  }
  throw new C3Refusal("Отказ: слишком длинная цепочка ссылок.");
}

function findStore(dir: string): string {
  const names = readdirSync(dir).filter((name) => name.endsWith(".json"));
  const usable = names.filter((name) => {
    const st = lstatSync(path.join(dir, name));
    return st.isFile() || st.isSymbolicLink();
  });
  let name: string | undefined;
  if (usable.includes("levexp.json")) name = "levexp.json";
  else if (usable.length === 1) name = usable[0];
  else if (usable.length === 0) throw new C3Refusal("Отказ: в каталоге нет JSON-файла игрока.");
  else throw new C3Refusal("Отказ: несколько JSON-файлов, и нет levexp.json.");
  const full = path.join(dir, name!);
  const st = lstatSync(full);
  if (!st.isSymbolicLink()) {
    if (!isStrictlyInside(full, dir)) throw new C3Refusal("Отказ: JSON игрока вне каталога.");
    return full;
  }
  const declared = path.resolve(dir, readlinkSync(full));
  if (isLiyaPath(declared) || !isStrictlyInside(declared, dir)) {
    throw new C3Refusal("Отказ: JSON игрока — ссылка за пределы каталога. Ничего не изменено.");
  }
  const real = canonicalize(declared);
  if (isLiyaPath(real) || !isStrictlyInside(real, dir)) {
    throw new C3Refusal("Отказ: JSON игрока — ссылка за пределы каталога. Ничего не изменено.");
  }
  return real;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isPhoto(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value.kind === "photo";
}

/**
 * Returns a new player file with photo artifacts, their placements, `avatar.candidates`,
 * and `player.avatarUrl` removed. Goals, XP, `xpGranted`, level and `xpBySphere` are copied
 * through and not recalculated. The input object is not mutated.
 */
export function migrateStoreFile(data: unknown): {
  next: Record<string, unknown>;
  counts: Omit<C3Counts, "uploadFiles">;
  changed: boolean;
} {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new C3Refusal("Отказ: файл игрока должен быть объектом. Он не изменён.");
  }
  const next = structuredClone(data) as Record<string, unknown>;
  let changed = false;
  let photoArtifacts = 0;
  let placements = 0;
  let candidates = 0;
  let avatarUrl = 0;

  if ("player" in next && next.player !== undefined) {
    const player = next.player;
    if (!isRecord(player)) throw new C3Refusal("Отказ: player повреждён. Файл не изменён.");
    if ("avatarUrl" in player) {
      avatarUrl = 1;
      delete player.avatarUrl;
      changed = true;
    }
  }

  if ("avatar" in next && next.avatar !== undefined) {
    const avatar = next.avatar;
    if (!isRecord(avatar)) throw new C3Refusal("Отказ: avatar повреждён. Файл не изменён.");
    if ("candidates" in avatar) {
      const list = avatar.candidates;
      if (!Array.isArray(list)) {
        avatar.candidates = [];
        changed = true;
      } else if (list.length > 0) {
        candidates = list.length;
        avatar.candidates = [];
        changed = true;
      }
    }
  }

  const removedIds = new Set<string>();
  if ("artifacts" in next && next.artifacts !== undefined) {
    if (!Array.isArray(next.artifacts)) {
      throw new C3Refusal("Отказ: artifacts не массив. Файл не изменён.");
    }
    const kept: unknown[] = [];
    for (const item of next.artifacts) {
      if (!isPhoto(item)) {
        kept.push(item);
        continue;
      }
      if (typeof item.id !== "string" || item.id.length === 0) {
        throw new C3Refusal("Отказ: фото без id. Файл не изменён.");
      }
      removedIds.add(item.id);
      photoArtifacts += 1;
    }
    if (photoArtifacts > 0) {
      next.artifacts = kept;
      changed = true;
    }
  }

  if (removedIds.size > 0) {
    const room = next.room;
    if (!isRecord(room) || !Array.isArray(room.placements)) {
      throw new C3Refusal("Отказ: у фото нет списка мест в комнате. Файл не изменён.");
    }
    const keptPlacements: unknown[] = [];
    for (const placement of room.placements) {
      const id = isRecord(placement) ? placement.artifactId : undefined;
      if (typeof id === "string" && removedIds.has(id)) placements += 1;
      else keptPlacements.push(placement);
    }
    room.placements = keptPlacements;
  }

  return {
    next,
    changed,
    counts: { photoArtifacts, placements, candidates, avatarUrl },
  };
}

/**
 * Follow a symlink chain the way `realpath` would, but stop before opening a target
 * that is outside `uploadsRoot` or in Лия's directory. Returns the final path, which
 * the caller must still check.
 */
function followLink(entry: string, uploadsRoot: string): string {
  let current = entry;
  const seen = new Set<string>();
  for (let hop = 0; hop <= MAX_LINKS; hop += 1) {
    if (seen.has(current)) throw new C3Refusal(ESCAPE);
    seen.add(current);
    if (isLiyaPath(current)) throw new C3Refusal(LIYA);
    let st;
    try {
      st = lstatSync(current);
    } catch (err) {
      // A later hop inside uploads is already gone (this run unlinked it, or the link was dangling).
      // The directory entry we would remove is still the symlink inside uploads.
      if (isEnoent(err) && current !== entry && isStrictlyInside(current, uploadsRoot)) return current;
      throw err;
    }
    if (!st.isSymbolicLink()) return current;
    const declared = path.resolve(path.dirname(current), readlinkSync(current));
    if (isLiyaPath(declared)) throw new C3Refusal(LIYA);
    if (!isStrictlyInside(declared, uploadsRoot)) throw new C3Refusal(ESCAPE);
    current = declared;
  }
  throw new C3Refusal(ESCAPE);
}

function assertInsideUploads(entry: string, uploadsRoot: string): void {
  const st = lstatSync(entry);
  if (st.isSymbolicLink()) {
    const final = followLink(entry, uploadsRoot);
    if (isLiyaPath(final) || !isStrictlyInside(final, uploadsRoot)) throw new C3Refusal(ESCAPE);
    return;
  }
  if (!st.isFile() && !st.isDirectory()) {
    throw new C3Refusal("Отказ: в uploads есть не-файл. Ничего не изменено.");
  }
  const real = realpathSync(entry);
  if (isLiyaPath(real) || !isStrictlyInside(real, uploadsRoot)) throw new C3Refusal(ESCAPE);
}

/**
 * Files (and symlinks whose final target stays inside `uploadsRoot`) that an apply may unlink.
 * The uploads directory itself is never included. A symlink that leaves the directory refuses
 * the whole plan: nothing is deleted here.
 */
function collectUploadDeletes(uploadsRoot: string): string[] {
  let st;
  try {
    st = lstatSync(uploadsRoot);
  } catch (err) {
    if (isEnoent(err)) return [];
    throw err;
  }
  if (st.isSymbolicLink()) {
    const declared = path.resolve(path.dirname(uploadsRoot), readlinkSync(uploadsRoot));
    if (isLiyaPath(declared)) throw new C3Refusal(LIYA);
    throw new C3Refusal("Отказ: каталог uploads является ссылкой. Ничего не изменено.");
  }
  if (!st.isDirectory()) throw new C3Refusal("Отказ: uploads не каталог. Ничего не изменено.");

  const doomed: string[] = [];
  const stack = [uploadsRoot];
  while (stack.length > 0) {
    const directory = stack.pop()!;
    for (const name of readdirSync(directory)) {
      const entry = path.join(directory, name);
      const child = lstatSync(entry);
      if (child.isDirectory() && !child.isSymbolicLink()) {
        assertInsideUploads(entry, uploadsRoot);
        stack.push(entry);
        continue;
      }
      assertInsideUploads(entry, uploadsRoot);
      doomed.push(entry);
    }
  }
  return doomed;
}

/** Replace `file` via a temp name in the same directory. Never creates a `.bak`. */
function atomicWrite(file: string, data: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    renameSync(tmp, file);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      // The original file is still intact.
    }
    throw err;
  }
}

/**
 * Dry-run (`apply` false) counts photo artifacts, placements, candidates, avatarUrl and
 * upload files, then returns without writing. Apply deletes upload files first, then
 * rewrites the player JSON once. A second apply finds nothing to do and does not write.
 */
export function runC3(dirArg: string, apply: boolean, env: NodeJS.ProcessEnv = process.env): C3Report {
  if (photosEnabled(env)) {
    throw new C3Refusal("Отказ: LEVEX_PHOTOS включён. Миграция не выполняется.");
  }
  const dir = canonicalize(dirArg);
  if (isLiyaPath(dir)) throw new C3Refusal(LIYA);
  const dirStat = lstatSync(dir);
  if (!dirStat.isDirectory()) throw new C3Refusal("Отказ: --dir должен быть каталогом.");

  const storePath = findStore(dir);
  const uploadsRoot = path.join(dir, "uploads");
  const uploadEntries = collectUploadDeletes(uploadsRoot);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(storePath, "utf8"));
  } catch (err) {
    if (err instanceof C3Refusal) throw err;
    throw new C3Refusal("Отказ: файл игрока не JSON. Он не изменён.");
  }
  const migrated = migrateStoreFile(parsed);
  const counts: C3Counts = { ...migrated.counts, uploadFiles: uploadEntries.length };
  if (!apply || (!migrated.changed && uploadEntries.length === 0)) {
    return { directory: dir, counts, wrote: false };
  }
  // Symlinks first, so a link to another upload is checked while its target still exists.
  const links: string[] = [];
  const files: string[] = [];
  for (const entry of uploadEntries) {
    try {
      if (lstatSync(entry).isSymbolicLink()) links.push(entry);
      else files.push(entry);
    } catch (err) {
      if (isEnoent(err)) continue;
      throw err;
    }
  }
  for (const entry of [...links, ...files]) {
    try {
      assertInsideUploads(entry, uploadsRoot);
      unlinkSync(entry);
    } catch (err) {
      if (isEnoent(err)) continue;
      throw err;
    }
  }
  if (migrated.changed) atomicWrite(storePath, migrated.next);
  return { directory: dir, counts, wrote: migrated.changed };
}
