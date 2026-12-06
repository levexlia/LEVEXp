// Доменные типы + чистые функции прогрессии.

import type { AvatarConfig } from "./avatarConfig.js";
import type { NoXpReason, Reflection } from "./daily.js";

export type LifeSphereId =
  | "health" | "mind" | "career" | "finance" | "relationships"
  | "creativity" | "spirit" | "community";

export interface LifeSphere {
  id: LifeSphereId;
  name: string;
  description?: string;
}

/** Static v1 catalog. Array order is the public list order of GET /spheres. */
export const LIFE_SPHERES: readonly LifeSphere[] = [
  { id: "health", name: "Здоровье", description: "Тело, сон, движение и восстановление." },
  { id: "mind", name: "Разум", description: "Учёба, внимание и ясность мышления." },
  { id: "career", name: "Карьера", description: "Работа, мастерство и профессиональный рост." },
  { id: "finance", name: "Финансы", description: "Доходы, расходы и финансовая устойчивость." },
  { id: "relationships", name: "Отношения", description: "Близкие люди, дружба и общение." },
  { id: "creativity", name: "Творчество", description: "Самовыражение, проекты и игра." },
  { id: "spirit", name: "Дух", description: "Смысл, ценности и внутренняя опора." },
  { id: "community", name: "Сообщество", description: "Помощь другим и вклад в общее дело." },
];

export const LIFE_SPHERE_IDS: readonly LifeSphereId[] = LIFE_SPHERES.map((sphere) => sphere.id);

const sphereById = new Map<LifeSphereId, LifeSphere>(LIFE_SPHERES.map((sphere) => [sphere.id, sphere]));

export function listLifeSpheres(): LifeSphere[] {
  return LIFE_SPHERES.map((sphere) => ({ ...sphere }));
}

export function getLifeSphere(id: string): LifeSphere | undefined {
  const sphere = sphereById.get(id as LifeSphereId);
  return sphere ? { ...sphere } : undefined;
}

export const NICKNAME_MAX_LENGTH = 32;
export const TITLE_MAX_LENGTH = 64;
export const AVATAR_URL_MAX_LENGTH = 2048;

/**
 * Activity XP pays the player for doing something. It is encouragement, not proof of mastery.
 * Future skills are a separate track: they are not derived from `xpReward` or {@link xpForGoal},
 * and this slice does not implement them.
 * The server assigns each new goal's reward. A player's total can grow past
 * {@link XP_REWARD_MAX} by completing more goals.
 */
export const XP_REWARD_MAX = 50;
/** Activity XP for a goal with no completion bonus. */
export const XP_REWARD_STANDARD = 10;
/** Same value as {@link XP_REWARD_STANDARD}. */
export const XP_REWARD_DEFAULT = XP_REWARD_STANDARD;
/**
 * Extra activity XP when a creativity goal has a linked photo.
 * Applied by {@link xpForGoal}; not a skill and not a client input.
 */
export const XP_CREATIVITY_PHOTO_BONUS = 5;

export interface GoalXpInput {
  sphere?: LifeSphereId;
  /** True when a photo artifact is linked to the goal. */
  photoLinked?: boolean;
}

/**
 * Server rule table for activity XP on a newly assigned reward. Pure.
 *
 * - standard goal (any sphere, or none): {@link XP_REWARD_STANDARD}
 * - creativity goal with a linked photo: standard + {@link XP_CREATIVITY_PHOTO_BONUS}
 *
 * The result is always an integer from 1 to {@link XP_REWARD_MAX}.
 * Skills and mastery are not part of this table.
 */
export function xpForGoal(input: GoalXpInput = {}): number {
  let xp = XP_REWARD_STANDARD;
  if (input.sphere === "creativity" && input.photoLinked) {
    xp += XP_CREATIVITY_PHOTO_BONUS;
  }
  if (xp < 1) return 1;
  if (xp > XP_REWARD_MAX) return XP_REWARD_MAX;
  return xp;
}

/**
 * Activity XP granted the first time a stored goal is completed.
 * Legacy rows are not recomputed with {@link xpForGoal}: a stored reward is granted
 * as saved, except a value above {@link XP_REWARD_MAX} is clamped to that maximum.
 * A creativity goal that still has the standard reward and a linked photo is the
 * one case that moves up to the photo-bonus row before the clamp.
 */
export function xpGrantedForGoal(input: GoalXpInput & { xpReward: number }): number {
  let xp = input.xpReward;
  if (input.photoLinked && input.sphere === "creativity" && xp === XP_REWARD_STANDARD) {
    xp = xpForGoal({ sphere: "creativity", photoLinked: true });
  }
  if (!Number.isFinite(xp)) return 0;
  if (xp > XP_REWARD_MAX) return XP_REWARD_MAX;
  return xp;
}

export const ARTIFACT_TITLE_MAX_LENGTH = 200;
/** Goal title on POST /goals. Same ceiling as an artifact title, separate name so the schema and the error mapper share it. */
export const GOAL_TITLE_MAX = 200;
export const ARTIFACT_IMAGE_URL_MAX_LENGTH = 2048;

/**
 * Names produced by `POST /uploads`. Other paths are not treated as images:
 * a stored file name is a uuid plus png, jpg, gif, or webp.
 */
const STORED_UPLOAD_URL = /^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|gif|webp)$/i;

/**
 * Whether a photo address may be stored and used as an image source.
 * Allows http(s) URLs without embedded credentials, and `/uploads/<uuid>.<ext>`.
 * Rejects `javascript:`, `data:`, protocol-relative URLs, and other schemes.
 */
export function isDisplayableImageUrl(value: string): boolean {
  const text = value.trim();
  if (STORED_UPLOAD_URL.test(text)) return true;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  if (url.username !== "" || url.password !== "") return false;
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return url.hostname !== "";
}

/** Kinds a room can hold in v0. Only photos for now. */
export const ARTIFACT_KINDS = ["photo"] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
/** Artifacts created by the API land in this sphere unless a later version says otherwise. */
export const DEFAULT_ARTIFACT_SPHERE: LifeSphereId = "creativity";

export interface Player {
  id: string;
  nickname: string;
  createdAt: string; // ISO
  /** Optional display title. Omitted when unset. */
  title?: string;
  /** Optional avatar URL. Omitted when unset. */
  avatarUrl?: string;
  /** Vector avatar parts. Omitted until the player saves a look. */
  avatarConfig?: AvatarConfig;
  /** Stored progress. `totalXp` is the `xp` returned by the progress API. */
  progression: Progression;
}

export type GoalStatus = "open" | "done";

/** P6 focus minutes per completion: whole minutes from 1 to 240 (4 hours). */
export const FOCUS_MINUTES_MIN = 1;
export const FOCUS_MINUTES_MAX = 240;

/** A value the server accepts as `focusMinutes`: an integer from {@link FOCUS_MINUTES_MIN} to {@link FOCUS_MINUTES_MAX}. */
export function isFocusMinutes(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= FOCUS_MINUTES_MIN && value <= FOCUS_MINUTES_MAX;
}

/**
 * Whole minutes of a run for `focusMinutes` (rounded down, at most {@link FOCUS_MINUTES_MAX}), or undefined
 * when less than one minute ran: then nothing is sent.
 */
export function focusMinutesFromSeconds(seconds: number): number | undefined {
  if (!Number.isFinite(seconds)) return undefined;
  const minutes = Math.min(FOCUS_MINUTES_MAX, Math.floor(seconds / 60));
  return minutes >= FOCUS_MINUTES_MIN ? minutes : undefined;
}

export interface Goal {
  id: string;
  title: string;
  sphere?: LifeSphereId;
  /** ISO time of the first completion. Omitted for goals finished before completion times were stored. */
  completedAt?: string;
  /**
   * Activity XP granted once on the first completion. The server sets it
   * ({@link xpForGoal}); the client does not. Not a mastery score.
   * A legacy value above {@link XP_REWARD_MAX} is clamped by {@link xpGrantedForGoal}.
   */
  xpReward: number;
  status: GoalStatus;
  /**
   * XP actually granted at completion: `xpReward`, or 0 when the daily rules (R-XP-6/7/10)
   * recorded the goal without XP. Missing on goals finished before those rules.
   */
  xpGranted?: number;
  /** Why a completion gave no XP. Only with `xpGranted: 0`. */
  noXpReason?: NoXpReason;
  /** Template of a repeated mission: `seed-walk`, `seed-read` or `own:<goal id>` (R-XP-9/10). */
  templateId?: string;
  /** The goal «Повторить завтра» copied. */
  repeatOf?: string;
  /** Player day (`YYYY-MM-DD`, Asia/Jerusalem) from which «Сегодня» shows the goal. */
  availableFrom?: string;
  /** Micro-reflection after completion. Never changes XP. */
  reflection?: Reflection;
  /**
   * ISO time of «Отменить» (scene18): today's record was taken back, the goal is open again and its XP
   * removed. Cleared by the next completion («Вернуть»), which follows the usual daily rules.
   */
  undoneAt?: string;
  /**
   * P6: minutes of a timer / stopwatch run in «Начать» before «Готово — отметить» (whole minutes,
   * {@link FOCUS_MINUTES_MIN}–{@link FOCUS_MINUTES_MAX}). Only on done goals; «Отменить» removes it.
   * A browser self-report: it never changes XP (no duration bonus, P-01).
   */
  focusMinutes?: number;
  /**
   * P7 «Главное сегодня»: the player day (`YYYY-MM-DD`, Asia/Jerusalem) the player pinned this open mission
   * for. Only today's value counts ({@link isPinnedOn}); an older one is simply ignored — pins reset quietly
   * with the day. Completing the mission clears it; it never changes XP.
   */
  pinnedOn?: string;
  /**
   * P8 «Итог недели»: `true` when this record was made while the mission was pinned for that day («Главное»).
   * Set by the first completion only (the pin itself is cleared then); «Отменить» removes it with the record.
   * Only read by the week summary; it never changes XP.
   */
  pinnedWhenDone?: true;
  /**
   * Set when this mission is a project step (core-v1). Ordinary own mission: XP rules are unchanged.
   * Omitted on every other goal.
   */
  projectId?: string;
  /** The step inside `projectId` this mission carries out. */
  stepId?: string;
  // future: playerId, description, parentGoalId, deadline, skills
}

/** A photo (or, later, another kind) the player keeps in the virtual room. */
export interface Artifact {
  id: string;
  title: string;
  kind: ArtifactKind;
  /** Optional address of the image. Omitted when unset. */
  imageUrl?: string;
  sphere: LifeSphereId;
  createdAt: string; // ISO
  /** Creativity goal this photo is attached to. Omitted when unset. */
  goalId?: string;
}

/** One artifact standing in the room. Order in `Room.placements` is placement order. */
export interface Placement {
  artifactId: string;
}

/** The single player's virtual room. */
export interface Room {
  placements: Placement[];
}

/** Progress view of the single v1 player. `xp` mirrors `Progression.totalXp`. */
export interface PlayerProgress {
  xp: number;
  level: number;
  /** XP from completed goals that belong to a sphere. Goals without a sphere are not listed. */
  xpBySphere: Partial<Record<LifeSphereId, number>>;
}

export const XP_PER_LEVEL = 100;

/** Level formula v1: level = floor(xp / 100) + 1  (0–99 XP → 1, 100–199 → 2, ...). */
export function levelForXp(xp: number): number {
  return Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1;
}

export interface Progression {
  level: number;
  totalXp: number;
  xpBySphere: Partial<Record<LifeSphereId, number>>;
}

/** Map stored progression to the public progress shape. Level always follows `levelForXp`. */
export function progressFromProgression(progression: Progression): PlayerProgress {
  return {
    xp: progression.totalXp,
    level: levelForXp(progression.totalXp),
    xpBySphere: { ...progression.xpBySphere },
  };
}

export {
  AVATAR_CANDIDATE_COUNT,
  AVATAR_CANDIDATE_MAX,
  AVATAR_CANDIDATE_MIN,
  AVATAR_DAILY_LIMIT_DEFAULT,
  AVATAR_STYLE_PROMPT,
  clampAvatarCount,
} from "./avatar.js";

export {
  ACCESSORIES,
  DEFAULT_AVATAR_CONFIG,
  EXPRESSIONS,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFITS,
  SKIN_TONES,
  lookFromPhoto,
  looksFromPhoto,
  normalizeAvatarConfig,
  parseAvatarConfig,
} from "./avatarConfig.js";
export type {
  Accessory,
  AvatarConfig,
  Expression,
  HairColor,
  HairStyle,
  Outfit,
  SkinTone,
} from "./avatarConfig.js";

export type { ByLocale, Locale } from "./locale.js";
export { MARK_WINDOW_DAYS, dayWord, markWindow, marksLabel } from "./marks.js";
export type { MarkWindow } from "./marks.js";
export { MAP_NODES, mapNodeStates } from "./map.js";
export type { MapNode, MapNodeId, MapNodeState } from "./map.js";
export {
  PROJECTS_MAX,
  PROJECT_ID_MAX,
  PROJECT_IDEA_MAX,
  PROJECT_RESULT_MAX,
  PROJECT_STEP_TITLE_MAX,
  PROJECT_STEPS_MAX,
  PROJECT_TITLE_MAX,
  READY_WHEN_MAX,
  SHELF_SLOTS,
  PROJECT_ERRORS,
  WORK_TEXT,
  activeProjectCount,
  checkIdea,
  checkProjectTitle,
  checkReadyWhen,
  checkResultNote,
  checkStepTitle,
  checkStepsInput,
  criteriaAffectNothing,
  displayStage,
  doneProjectCount,
  THINGS_FILENAME,
  exportThings,
  finishBlockCode,
  formatThingsFile,
  hasFreeSlot,
  projectUndoCode,
  nextStage,
  publishedFrames,
  shelfBoards,
  shelfHeading,
  slotLimit,
  stageFromCounts,
} from "./projects.js";
export type {
  ExportGoal,
  ExportedProject,
  ExportedStep,
  Project,
  ProjectStage,
  ProjectStatus,
  ProjectStep,
  StepStatus,
  ThingsExport,
  WorkCode,
} from "./projects.js";
export * from "./assistant.js";
export * from "./daily.js";
export * from "./lengthLimits.js";
export * from "./helpLines.js";
export * from "./safetyCards.js";
export * from "./safetyContacts.js";
