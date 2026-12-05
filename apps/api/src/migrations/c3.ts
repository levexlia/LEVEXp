/**
 * C3: strip saved photos from one player directory.
 *
 * Not part of API startup. This module must not import store.ts (that module opens the
 * player file on load), must not read DATA_FILE, and never writes a `.bak`.
 *
 * A run is allowed only when the canonical `--dir` is strictly inside `/tmp`, `/var/tmp`
 * (when that directory exists), or {@link STAGING_DIR}. Those temp roots are fixed paths,
 * not `TMPDIR` / `TMP` / `TEMP`. A second check refuses Lia's live data, any `apps/api/data`,
 * and `LEVEX_REAL_DATA_FILE`. Migrating anywhere else needs a separate decision.
 */
import {
  chmodSync,
  chownSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { API_DIR, realDataFiles } from "../demo/guard.js";
import { photosEnabled } from "../photos.js";

const MAX_LINKS = 40;

/**
 * The only staging root besides the fixed temp directories `/tmp` and `/var/tmp`.
 * Not read from the environment. There is no override flag.
 */
export const STAGING_DIR = "/srv/levex-staging";

/** Fixed temp allow roots. Never `os.tmpdir()` and never `TMPDIR` / `TMP` / `TEMP`. */
const FIXED_TMP_ROOTS = ["/tmp", "/var/tmp"] as const;

/**
 * Denied paths, in one place.
 * `segments` refuse the directory when that name appears anywhere in the canonical path.
 * `sequence` refuses any clone's `apps/api/data`, not only this checkout.
 * `liaDir` is stat'd as a directory inode only (never listed, never read). A missing path is skipped.
 */
export const DENIED = {
  segments: ["levex_play_data", "LEVEXp_play"],
  sequence: ["apps", "api", "data"],
  liaDir: "/workspace/levex_play_data",
} as const;

/** Stored upload names, same shape as `STORED_UPLOAD_URL` in packages/domain (`jpe?g` included). */
const UPLOAD_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|gif|webp)$/i;
/** Temp files this process writes next to an upload: `.<uuid>.<ext>.<pid>.tmp`. */
const UPLOAD_TMP = /^\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|gif|webp)\.\d+\.tmp$/i;
const NOT_PLAYER_JSON = new Set(["package.json", "tsconfig.json"]);

export class C3Refusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "C3Refusal";
  }
}

const LIYA = "Отказ: путь совпадает с данными Лии. Ничего не изменено.";
const OUTSIDE = "Отказ: каталог не в tmp/staging. Ничего не изменено.";
const ROOT_ALLOW = "Отказ: список разрешённых каталогов содержит /. Ничего не изменено.";
const FOREIGN = "Отказ: в uploads есть чужой файл. Ничего не изменено.";
const MOVED = "Отказ: каталог uploads изменился. Файл снаружи не удалён.";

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

export interface C3Options {
  env?: NodeJS.ProcessEnv;
  /** Canonical allow roots. Default: realpath of `/tmp`, `/var/tmp` when it exists, and {@link STAGING_DIR}. */
  allowRoots?: readonly string[];
  /**
   * Directories whose inode is compared with `--dir`. Default: {@link DENIED.liaDir} and this
   * clone's `apps/api/data`. Each path is stat'd as a directory only; a missing path is skipped.
   */
  denyInodes?: readonly string[];
  /** Test hook: runs immediately before the parent check and unlink of one upload entry. */
  beforeUnlink?: (entry: string) => void;
}

interface PlannedFile {
  entry: string;
  parentDev: number;
  parentIno: number;
}

interface UploadPlan {
  files: PlannedFile[];
  /** Subdirectories of uploads, deepest last, so empty ones can be removed after the files. */
  directories: string[];
}

function isEnoent(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code: unknown }).code === "ENOENT";
}

function dotDot(rel: string): boolean {
  return rel.split(path.sep).includes("..");
}

function isSameOrInside(candidate: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(candidate));
  if (rel === "") return true;
  if (path.isAbsolute(rel)) return false;
  return !dotDot(rel);
}

function isStrictlyInside(candidate: string, parent: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(candidate));
  if (rel === "" || path.isAbsolute(rel)) return false;
  return !dotDot(rel);
}

function segmentsOf(filePath: string): string[] {
  return path.resolve(filePath).split(path.sep).filter((part) => part.length > 0);
}

/** True when `filePath` (or any ancestor) carries a denied segment or `apps/api/data`. */
export function isDeniedPath(filePath: string): boolean {
  const parts = segmentsOf(filePath);
  if (parts.some((part) => (DENIED.segments as readonly string[]).includes(part))) return true;
  const [a, b, c] = DENIED.sequence;
  for (let i = 0; i <= parts.length - 3; i += 1) {
    if (parts[i] === a && parts[i + 1] === b && parts[i + 2] === c) return true;
  }
  return false;
}

function isFilesystemRoot(dir: string): boolean {
  const resolved = path.resolve(dir);
  return resolved === path.parse(resolved).root;
}

/** Real directory, or undefined when the path is missing. Does not invent a root. */
function realDirectory(filePath: string): string | undefined {
  try {
    const real = realpathSync(filePath);
    if (!statSync(real).isDirectory()) return undefined;
    return real;
  } catch (err) {
    if (isEnoent(err)) return undefined;
    throw err;
  }
}

/**
 * Allow roots for a real run. `/tmp` and `/var/tmp` are fixed paths (skipped when absent).
 * `os.tmpdir()` is not used: `TMPDIR`, `TMP` and `TEMP` must not widen this list.
 * A root of `/` is refused rather than treated as an allow-all.
 */
export function migrationAllowRoots(): string[] {
  const roots: string[] = [];
  for (const candidate of [...FIXED_TMP_ROOTS, STAGING_DIR]) {
    const real = realDirectory(candidate);
    if (!real) continue;
    if (isFilesystemRoot(real)) throw new C3Refusal(ROOT_ALLOW);
    roots.push(real);
  }
  if (roots.some((root) => isFilesystemRoot(root))) throw new C3Refusal(ROOT_ALLOW);
  return roots;
}

function defaultDenyInodes(): string[] {
  return [DENIED.liaDir, path.join(API_DIR, "data")];
}

/** Stat a directory inode. A missing path is skipped. Does not list or read children. */
function directoryInode(dir: string): { dev: number; ino: number } | undefined {
  try {
    const st = statSync(dir);
    if (!st.isDirectory()) return undefined;
    return { dev: st.dev, ino: st.ino };
  } catch (err) {
    if (isEnoent(err)) return undefined;
    throw err;
  }
}

/**
 * Canonical path of `input`, following symlinks one hop at a time.
 * A hop whose target is denied is refused before that target is opened.
 */
function canonicalize(input: string): string {
  let pending = path.resolve(input);
  if (isDeniedPath(pending)) throw new C3Refusal(LIYA);
  for (let hops = 0; hops <= MAX_LINKS; hops += 1) {
    const parts = pending.split(path.sep).filter((part) => part.length > 0);
    let cursor: string = path.sep;
    let restarted = false;
    for (let i = 0; i < parts.length; i += 1) {
      const next = path.join(cursor, parts[i]!);
      if (isDeniedPath(next)) throw new C3Refusal(LIYA);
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
      if (isDeniedPath(target)) throw new C3Refusal(LIYA);
      const rest = parts.slice(i + 1);
      pending = rest.length === 0 ? target : path.join(target, ...rest);
      if (isDeniedPath(pending)) throw new C3Refusal(LIYA);
      restarted = true;
      break;
    }
    if (!restarted) {
      if (isDeniedPath(cursor)) throw new C3Refusal(LIYA);
      return cursor;
    }
  }
  throw new C3Refusal("Отказ: слишком длинная цепочка ссылок.");
}

function assertAllowed(canonical: string, allowRoots: readonly string[]): void {
  const roots: string[] = [];
  for (const root of allowRoots) {
    if (isFilesystemRoot(root)) throw new C3Refusal(ROOT_ALLOW);
    const real = realDirectory(root);
    if (!real) continue;
    if (isFilesystemRoot(real)) throw new C3Refusal(ROOT_ALLOW);
    roots.push(real);
  }
  const ok = roots.some((root) => isStrictlyInside(canonical, root));
  if (!ok) throw new C3Refusal(OUTSIDE);
}

function overlaps(dir: string, protectedPath: string): boolean {
  const left = path.resolve(dir);
  const right = path.resolve(protectedPath);
  return left === right || isSameOrInside(left, right) || isSameOrInside(right, left);
}

/**
 * Second layer, after the allowlist. Uses the canonical directory.
 * `realDataFiles` is called without `DATA_FILE` so this module does not read that variable.
 */
function assertNotDenied(canonical: string, env: NodeJS.ProcessEnv, denyInodes: readonly string[]): void {
  if (isDeniedPath(canonical)) throw new C3Refusal(LIYA);
  const protectedFiles = realDataFiles({ LEVEX_REAL_DATA_FILE: env.LEVEX_REAL_DATA_FILE });
  for (const file of protectedFiles) {
    if (overlaps(canonical, file) || overlaps(canonical, path.dirname(file))) throw new C3Refusal(LIYA);
  }
  let here;
  try {
    here = statSync(canonical);
  } catch (err) {
    if (isEnoent(err)) throw new C3Refusal(`Отказ: путь не найден: ${canonical}`);
    throw err;
  }
  if (!here.isDirectory()) throw new C3Refusal("Отказ: --dir должен быть каталогом.");
  for (const dir of denyInodes) {
    const inode = directoryInode(dir);
    if (!inode) continue;
    if (here.dev === inode.dev && here.ino === inode.ino) throw new C3Refusal(LIYA);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isPhoto(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value.kind === "photo";
}

/** A LEVEX player file: version 1, a string `player.id`, and a `goals` array. */
function isPlayerDocument(value: unknown): boolean {
  if (!isRecord(value) || value.version !== 1) return false;
  if (!isRecord(value.player) || typeof value.player.id !== "string" || value.player.id.length === 0) return false;
  return Array.isArray(value.goals);
}

/**
 * The single JSON that is a player file. `package.json` and `tsconfig.json` are never accepted.
 * Exactly one match is required. Nothing is deleted here.
 */
function findPlayerFile(dir: string): { file: string; data: unknown } {
  const matches: { file: string; data: unknown }[] = [];
  let sawOtherJson = false;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    if (NOT_PLAYER_JSON.has(name)) continue;
    const full = path.join(dir, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) {
      const declared = path.resolve(dir, readlinkSync(full));
      if (isDeniedPath(declared) || !isStrictlyInside(declared, dir)) {
        throw new C3Refusal("Отказ: JSON игрока — ссылка за пределы каталога. Ничего не изменено.");
      }
      let real: string;
      try {
        real = realpathSync(full);
      } catch {
        throw new C3Refusal("Отказ: JSON игрока — ссылка за пределы каталога. Ничего не изменено.");
      }
      if (isDeniedPath(real) || !isStrictlyInside(real, dir)) {
        throw new C3Refusal("Отказ: JSON игрока — ссылка за пределы каталога. Ничего не изменено.");
      }
    } else if (!st.isFile()) {
      continue;
    }
    sawOtherJson = true;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(full, "utf8"));
    } catch {
      continue;
    }
    if (isPlayerDocument(parsed)) matches.push({ file: full, data: parsed });
  }
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw new C3Refusal("Отказ: в каталоге несколько JSON игрока. Ничего не изменено.");
  if (sawOtherJson) throw new C3Refusal("Отказ: JSON игрока без version 1, player.id или goals. Ничего не изменено.");
  throw new C3Refusal("Отказ: в каталоге нет JSON игрока.");
}

function allowedUploadName(name: string): boolean {
  return UPLOAD_NAME.test(name) || UPLOAD_TMP.test(name);
}

/**
 * Lists upload files that may be deleted. Any other entry (notes, pdf, a subdirectory that
 * holds one, a fifo) refuses the whole plan before anything is unlinked.
 * Empty directories are recorded so `--apply` can remove them. They are not a refusal.
 */
function planUploads(uploadsRoot: string): UploadPlan {
  let st;
  try {
    st = lstatSync(uploadsRoot);
  } catch (err) {
    if (isEnoent(err)) return { files: [], directories: [] };
    throw err;
  }
  if (st.isSymbolicLink()) throw new C3Refusal("Отказ: каталог uploads является ссылкой. Ничего не изменено.");
  if (!st.isDirectory()) throw new C3Refusal("Отказ: uploads не каталог. Ничего не изменено.");

  const uploadsReal = realpathSync(uploadsRoot);
  const files: PlannedFile[] = [];
  const directories: string[] = [];
  const stack = [uploadsReal];
  while (stack.length > 0) {
    const directory = stack.pop()!;
    const parent = statSync(directory);
    if (realpathSync(directory) !== uploadsReal && !isStrictlyInside(realpathSync(directory), uploadsReal)) {
      throw new C3Refusal(FOREIGN);
    }
    for (const name of readdirSync(directory)) {
      const entry = path.join(directory, name);
      const child = lstatSync(entry);
      if (child.isDirectory() && !child.isSymbolicLink()) {
        directories.push(entry);
        stack.push(entry);
        continue;
      }
      if ((child.isFile() || child.isSymbolicLink()) && allowedUploadName(name)) {
        files.push({ entry, parentDev: parent.dev, parentIno: parent.ino });
        continue;
      }
      throw new C3Refusal(FOREIGN);
    }
  }
  return { files, directories };
}

/**
 * Repeated immediately before unlink. `dirname` must stay inside uploads (the uploads
 * directory itself for a top-level file, or a folder strictly inside it), the parent's
 * dev/ino must still be the one recorded while planning, and the name must still be a
 * file or a symlink. A swap of the directory between plan and unlink fails this check.
 *
 * Residual risk: the name can still be replaced in the instant after this check and
 * before `unlinkSync`. That window is not closed.
 */
function assertStillInside(entry: string, uploadsReal: string, parentDev: number, parentIno: number): void {
  const parent = path.dirname(entry);
  let parentReal: string;
  try {
    parentReal = realpathSync(parent);
  } catch {
    throw new C3Refusal(MOVED);
  }
  if (parentReal !== uploadsReal && !isStrictlyInside(parentReal, uploadsReal)) throw new C3Refusal(MOVED);
  const now = statSync(parent);
  if (now.dev !== parentDev || now.ino !== parentIno) throw new C3Refusal(MOVED);
  const st = lstatSync(entry);
  if (!st.isFile() && !st.isSymbolicLink()) throw new C3Refusal(MOVED);
}

/** Replace `file` via a temp name. Keeps mode and owner. Never creates a `.bak`. */
function atomicWrite(file: string, data: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  const st = statSync(file);
  const mode = st.mode & 0o777;
  try {
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode });
    chmodSync(tmp, mode);
    try {
      chownSync(tmp, st.uid, st.gid);
    } catch {
      // The temp file is already owned by this user. Changing to another owner needs privileges.
    }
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

function removeEmptyDirectories(directories: readonly string[], uploadsReal: string): void {
  const deepestFirst = [...directories].sort((a, b) => b.length - a.length);
  for (const dir of deepestFirst) {
    let real: string;
    try {
      real = realpathSync(dir);
    } catch {
      continue;
    }
    if (!isStrictlyInside(real, uploadsReal)) continue;
    try {
      if (readdirSync(dir).length === 0) rmdirSync(dir);
    } catch {
      // Not empty, or already gone.
    }
  }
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
 * Dry-run (`apply` false) counts what would change and writes nothing.
 * Apply deletes allowed upload names first, removes empty directories under `uploads`,
 * then rewrites the player JSON once. The allowlist and the denylist both run before
 * any player file or upload is read, including on a dry run.
 */
export function runC3(dirArg: string, apply: boolean, options: C3Options = {}): C3Report {
  const env = options.env ?? process.env;
  if (photosEnabled(env)) {
    throw new C3Refusal("Отказ: LEVEX_PHOTOS включён. Миграция не выполняется.");
  }
  const canonical = canonicalize(dirArg);
  assertAllowed(canonical, options.allowRoots ?? migrationAllowRoots());
  assertNotDenied(canonical, env, options.denyInodes ?? defaultDenyInodes());

  const player = findPlayerFile(canonical);
  const migrated = migrateStoreFile(player.data);
  const uploadsRoot = path.join(canonical, "uploads");
  const plan = planUploads(uploadsRoot);
  const counts: C3Counts = { ...migrated.counts, uploadFiles: plan.files.length };
  const emptyWork = !migrated.changed && plan.files.length === 0 && plan.directories.length === 0;
  if (!apply || emptyWork) return { directory: canonical, counts, wrote: false };

  let uploadsReal: string;
  try {
    uploadsReal = realpathSync(uploadsRoot);
  } catch (err) {
    if (isEnoent(err)) uploadsReal = uploadsRoot;
    else throw err;
  }
  for (const file of plan.files) {
    options.beforeUnlink?.(file.entry);
    assertStillInside(file.entry, uploadsReal, file.parentDev, file.parentIno);
    unlinkSync(file.entry);
  }
  removeEmptyDirectories(plan.directories, uploadsReal);
  if (migrated.changed) atomicWrite(player.file, migrated.next);
  return { directory: canonical, counts, wrote: migrated.changed };
}
