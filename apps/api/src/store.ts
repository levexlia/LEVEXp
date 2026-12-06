import { randomUUID } from "node:crypto";
import { assertDemoNotReal } from "./demo/guard.js";
import { photosEnabled } from "./photos.js";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  activeOwnCount,
  activeOwnLimitMessage,
  ACTIVE_OWN_MISSIONS_MAX,
  awardsFromGoals,
  awardDecision,
  canUndo,
  ledgerFromAwards,
  pruneAwards,
  grantedXp,
  getLifeSphere,
  builtInTemplate,
  lockedPlaceFor,
  noXpMessage,
  placeLockedMessage,
  playerDay,
  playerDayOf,
  shiftDay,
  templateKeyOf,
  OWN_TEMPLATE_PREFIX,
  REFLECTION_FEELINGS,
  REFLECTION_NOTE_MAX,
  SEED_TEMPLATES,
  type DailyLedger,
  type NoXpReason,
  type Reflection,
  type ReflectionFeeling,
  isDisplayableImageUrl,
  isFocusMinutes,
  isPinnedOn,
  pinnedCount,
  PINS_PER_DAY,
  PIN_LIMIT_MESSAGE,
  levelForXp,
  progressFromProgression,
  xpForGoal,
  xpGrantedForGoal,
  ARTIFACT_IMAGE_URL_MAX_LENGTH,
  ARTIFACT_TITLE_MAX_LENGTH,
  AVATAR_URL_MAX_LENGTH,
  DEFAULT_ARTIFACT_SPHERE,
  NICKNAME_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  XP_REWARD_STANDARD,
  type Artifact,
  type Goal,
  type LifeSphereId,
  normalizeAvatarConfig,
  parseAvatarConfig,
  checkIdea,
  checkProjectTitle,
  checkReadyWhen,
  checkResultNote,
  checkStepTitle,
  checkStepsInput,
  doneProjectCount,
  finishBlockCode,
  hasFreeSlot,
  nextStage,
  projectUndoCode,
  PROJECT_ERRORS,
  WORK_TEXT,
  PROJECTS_MAX,
  type Player,
  type PlayerProgress,
  type Progression,
  type Project,
  type ProjectStage,
  type ProjectStep,
  type Room,
  type XpAward,
} from "@levex/domain";

export const DEFAULT_DATA_FILE = "./data/levexp.json";
export const DEFAULT_PLAYER_NICKNAME = "Игрок";

/** Seeds carry their fixed template id (R-XP-10). */
const DEMO_GOALS: Array<{ title: string; sphere: LifeSphereId; templateId: string }> = SEED_TEMPLATES.map((template) => ({
  title: template.title,
  sphere: template.sphere,
  templateId: template.id,
}));

/**
 * Text the store used to seed in English. On load these exact strings are replaced by the Russian
 * ones; ids, statuses, rewards, dates and XP stay as they are. Other titles and nicknames are untouched.
 */
export const LEGACY_SEED_TEXT = {
  nickname: { from: "Player", to: DEFAULT_PLAYER_NICKNAME },
  goals: new Map<string, string>([
    ["Morning walk 20 min", "Утренняя прогулка 20 мин"],
    ["Read 10 pages", "Прочитать 10 страниц"],
  ]),
} as const;

export class InvalidPlayerUpdate extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPlayerUpdate";
  }
}

export class InvalidGoalUpdate extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidGoalUpdate";
  }
}

/** Too many open own missions. The message is the Russian text the UI shows. */
export class GoalLimitReached extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoalLimitReached";
  }
}

/** Only open goals can be removed: a done one is part of the record and of the XP history. */
export class GoalNotOpen extends Error {
  constructor() {
    super("only an open mission can be deleted");
    this.name = "GoalNotOpen";
  }
}

/**
 * Removes an open goal (it gave no XP, so progress does not change). Used by «Удалить» and by the
 * «Отменить» after «Повторить завтра». Returns false when the goal is not found.
 */
export function deleteGoal(id: string): boolean {
  const goal = goals.get(id);
  if (!goal) return false;
  if (goal.status !== "open") throw new GoalNotOpen();
  const next = cloneState();
  next.goals.delete(id);
  for (const artifact of next.artifacts.values()) {
    if (artifact.goalId === id) delete artifact.goalId;
  }
  applyStepDeleted(next, goal);
  commitState(next);
  return true;
}

/** P7: only an open mission that can be done today can be pinned. */
export class NotPinnable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotPinnable";
  }
}

/** P7: a 4th pin for today. `message` is the calm Russian text the UI shows. */
export class PinLimit extends Error {
  constructor() {
    super(PIN_LIMIT_MESSAGE);
    this.name = "PinLimit";
  }
}

/**
 * P7 «Главное сегодня»: pin an open mission for today's player day. Idempotent (already pinned today → no
 * change). At most {@link PINS_PER_DAY}; pins of earlier days do not count and are just overwritten.
 * A copy for a later day or a mission in a locked place cannot be pinned. XP is never touched.
 */
export function pinGoal(id: string): Goal | undefined {
  const goal = goals.get(id);
  if (!goal) return undefined;
  if (goal.status !== "open") throw new NotPinnable("only an open mission can be pinned");
  const today = playerDay(clock());
  if (goal.availableFrom && goal.availableFrom > today) throw new NotPinnable("this mission is for a later day");
  if (lockedPlaceFor(goal.sphere, placeLevel(player.progression.totalXp))) throw new NotPinnable("this mission's place is locked");
  if (isPinnedOn(goal, today)) return goal;
  if (pinnedCount([...goals.values()], today) >= PINS_PER_DAY) throw new PinLimit();
  const next = cloneState();
  next.goals.get(id)!.pinnedOn = today;
  commitState(next);
  return goals.get(id)!;
}

/** P7: take the pin off. Idempotent: a mission without a pin (or with an old one) is just returned / cleaned. */
export function unpinGoal(id: string): Goal | undefined {
  const goal = goals.get(id);
  if (!goal) return undefined;
  if (goal.pinnedOn === undefined) return goal;
  const next = cloneState();
  delete next.goals.get(id)!.pinnedOn;
  commitState(next);
  return goals.get(id)!;
}

export class GoalNotDone extends Error {
  constructor() {
    super("only a done mission can be undone");
    this.name = "GoalNotDone";
  }
}

/** cycle2 P-C3: a «Повторить завтра» copy is not done before its day (Asia/Jerusalem). Nothing changes. */
export class NotYetAvailable extends Error {
  readonly availableFrom: string;
  constructor(availableFrom: string) {
    super(`Эта миссия на ${availableFrom.slice(8, 10)}.${availableFrom.slice(5, 7)}`);
    this.name = "NotYetAvailable";
    this.availableFrom = availableFrom;
  }
}

export class UndoPastDay extends Error {
  constructor() {
    super("only today's record can be undone");
    this.name = "UndoPastDay";
  }
}

export interface UndoResult {
  goal: Goal;
  progress: PlayerProgress;
  /** XP taken back: exactly what this record granted (0 for a record without XP). */
  removedXp: number;
  today: ReturnType<typeof todayAwards>;
}

/**
 * scene18 «Отменить»: takes back today's record of a goal. The goal is open again (`undoneAt`), the XP it
 * granted leaves totalXp / xpBySphere / level, and that goal's award is removed from the persisted
 * ledger, so its cap slot (5 a day, own 3) and its template-once-a-day mark come back.
 * Deleting the goal does not remove the award.
 * «Вернуть» is a plain new completion (POST /goals/:id/complete) under R-XP-5…10. Photos stay linked.
 */
export function undoGoal(id: string): UndoResult | undefined {
  const goal = goals.get(id);
  if (!goal) return undefined;
  if (goal.status !== "done") throw new GoalNotDone();
  if (!canUndo(goal, clock())) throw new UndoPastDay();
  if (goal.projectId && goal.stepId) {
    const project = projects.find((item) => item.id === goal.projectId);
    const block = project ? projectUndoCode(project, goal.stepId) : null;
    if (block) throw new ProjectRejected(WORK_TEXT[block], 409, block);
  }
  const removedXp = grantedXp(goal);
  const next = cloneState();
  const nextGoal = next.goals.get(id)!;
  nextGoal.status = "open";
  delete nextGoal.completedAt;
  delete nextGoal.xpGranted;
  delete nextGoal.noXpReason;
  nextGoal.undoneAt = clock().toISOString();
  // P6: the focus minutes belong to this record and leave with it.
  delete nextGoal.focusMinutes;
  // P8: the «Главное» mark of the record leaves with it too.
  delete nextGoal.pinnedWhenDone;
  if (removedXp > 0) {
    next.player = playerWithXp(next.player, -removedXp, nextGoal.sphere);
    const day = playerDay(clock());
    next.awards = next.awards.filter((award) => !(award.goalId === id && award.day === day));
  }
  applyStepUndo(next, nextGoal);
  commitState(next);
  return { goal: goals.get(id)!, progress: getProgress(), removedXp, today: todayAwards() };
}

/** R-XP-8: the goal's map place is still locked. The message is the Russian text the UI shows. */
export class PlaceLocked extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceLocked";
  }
}

export class InvalidArtifact extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidArtifact";
  }
}

export class ArtifactNotFound extends Error {
  constructor() {
    super("artifact not found");
    this.name = "ArtifactNotFound";
  }
}

export class ArtifactAlreadyLinked extends Error {
  constructor() {
    super("artifact is linked to another goal");
    this.name = "ArtifactAlreadyLinked";
  }
}

export class AvatarLimitReached extends Error {
  readonly limit: number;
  readonly used: number;

  constructor(limit: number, used: number) {
    super("daily avatar limit reached");
    this.name = "AvatarLimitReached";
    this.limit = limit;
    this.used = used;
  }
}

export class AvatarCandidateNotFound extends Error {
  constructor() {
    super("candidate not found");
    this.name = "AvatarCandidateNotFound";
  }
}

export interface AvatarCandidateRecord {
  id: string;
  url: string;
  createdAt: string;
  generationId: string;
}

interface AvatarBook {
  /** UTC day `YYYY-MM-DD` the count belongs to. Empty until the first generation. */
  usageDay: string;
  usageCount: number;
  candidates: AvatarCandidateRecord[];
}

export interface PlayerUpdate {
  nickname?: string;
  title?: string | null;
  avatarUrl?: string | null;
}

export type PlayerView = Player & { progress: PlayerProgress };

export interface ArtifactInput {
  title: string;
  kind: string;
  imageUrl?: string;
  goalId?: string;
}

/** Room plus the artifact for each placement, joined at read time. */
export interface RoomView {
  placements: Array<{ artifactId: string; artifact: Artifact }>;
}

interface StoreFile {
  version: 1;
  player: Player;
  goals: Goal[];
  artifacts: Artifact[];
  room: Room;
  /**
   * Optional. Older files omit it and are read as an empty list.
   * Reading does not write the key back. A later save omits it while the list is empty.
   */
  projects?: Project[];
  /**
   * XP awards for the cap. Optional. A file without the key is seeded once from today's goals.
   * After that the cap is this list, not a fresh count of goals. «Отменить» drops that goal's award.
   * Deleting a goal or a project does not.
   */
  awards?: XpAward[];
  /** Opened bench slots. Does not fall when a finished thing is deleted. Missing: seeded from finished things, not written on read. */
  slotsOpened?: number;
  /** Player days that stay marked after a done mission is deleted. */
  keptMarks?: string[];
  /** Present after the first avatar generation. Older files omit it. */
  avatar?: {
    usage: { day: string; count: number };
    candidates: AvatarCandidateRecord[];
  };
}

interface MemoryState {
  player: Player;
  goals: Map<string, Goal>;
  artifacts: Map<string, Artifact>;
  room: Room;
  avatar: AvatarBook;
  projects: Project[];
  awards: XpAward[];
  slotsOpened: number;
  keptMarks: string[];
}

// Single player, goals, and the virtual room. Null dataFile means in-memory (tests).
// A path is loaded on startup and rewritten after each mutation.
let dataFile: string | null = null;
let goals = new Map<string, Goal>();
let artifacts = new Map<string, Artifact>();
let room: Room = { placements: [] };
let player: Player = makePlayer();
let avatar: AvatarBook = emptyAvatar();
let projects: Project[] = [];
let awards: XpAward[] = [];
let slotsOpened = 0;
let keptMarks: string[] = [];

let clock: () => Date = () => new Date();

let unlockLevelForTests: number | null = null;

/**
 * Tests of photo and save mechanics that predate R-XP-8 open every place without changing XP numbers.
 * Pass null to go back to the real level. Never used by the server.
 */
export function setUnlockLevelForTests(level: number | null): void {
  unlockLevelForTests = level;
}

/** Level used for the locked-place rule (R-XP-8). */
function placeLevel(totalXp: number): number {
  return Math.max(levelForXp(totalXp), unlockLevelForTests ?? 0);
}

/** Tests pin the UTC day used by the avatar rate limit. Pass null to restore the real clock. */
export function setClockForTests(fn: (() => Date) | null): void {
  clock = fn ?? (() => new Date());
}

function currentDay(): string {
  return clock().toISOString().slice(0, 10);
}

/** The clock used for the player day, marks, and the avatar day limit. */
export function currentTime(): Date {
  return clock();
}

function emptyAvatar(): AvatarBook {
  return { usageDay: "", usageCount: 0, candidates: [] };
}

export function currentDataFile(): string | null {
  return dataFile;
}

/** Switch persistence. `null` keeps the current memory and stops writing. A path loads that file, or seeds it when missing. */
export function openStore(filePath: string | null): void {
  if (filePath === null) {
    dataFile = null;
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    throw storeError(filePath, "path is a directory");
  }
  if (!existsSync(filePath)) {
    const previous = dataFile;
    dataFile = filePath;
    try {
      commitState(freshState(true));
    } catch (err) {
      dataFile = previous;
      throw err;
    }
    return;
  }
  const loaded = readState(filePath);
  const previous = dataFile;
  if (loaded.seededPlayer || loaded.migrated) {
    dataFile = filePath;
    try {
      commitState({
        player: loaded.player,
        goals: loaded.goals,
        artifacts: loaded.artifacts,
        room: loaded.room,
        avatar: loaded.avatar,
        projects: loaded.projects,
        awards: loaded.awards,
        slotsOpened: loaded.slotsOpened,
        keptMarks: loaded.keptMarks,
      });
    } catch (err) {
      dataFile = previous;
      throw err;
    }
    return;
  }
  dataFile = filePath;
  player = loaded.player;
  goals = loaded.goals;
  artifacts = loaded.artifacts;
  room = loaded.room;
  avatar = loaded.avatar;
  projects = loaded.projects;
  awards = loaded.awards;
  slotsOpened = loaded.slotsOpened;
  keptMarks = loaded.keptMarks;
}

/** Replace memory with a new player and, when `seed` is true, the demo goals. Persists when a file is open. */
export function resetStore(seed = true): void {
  commitState(freshState(seed));
}

export const listGoals = (): Goal[] => [...goals.values()];

export function getProgress(): PlayerProgress {
  return progressFromProgression(player.progression);
}

export function getPlayer(): PlayerView {
  const stored = storedPlayer();
  return { ...stored, progress: progressFromProgression(stored.progression) };
}

export function updatePlayer(patch: PlayerUpdate): PlayerView {
  // Validate every provided field before mutating. A later failure must not leave earlier fields applied.
  const nickname = patch.nickname === undefined
    ? undefined
    : trimmed(patch.nickname, "nickname", NICKNAME_MAX_LENGTH);
  const title = patch.title === undefined
    ? undefined
    : patch.title === null ? null : trimmed(patch.title, "title", TITLE_MAX_LENGTH);
  const avatarUrl = patch.avatarUrl === undefined
    ? undefined
    : patch.avatarUrl === null ? null : trimmed(patch.avatarUrl, "avatarUrl", AVATAR_URL_MAX_LENGTH);

  if (nickname !== undefined) player.nickname = nickname;
  if (title !== undefined) {
    if (title === null) delete player.title;
    else player.title = title;
  }
  if (avatarUrl !== undefined) {
    if (avatarUrl === null) delete player.avatarUrl;
    else player.avatarUrl = avatarUrl;
  }
  writeState();
  return getPlayer();
}

export interface AvatarQuota {
  day: string;
  limit: number;
  used: number;
  remaining: number;
  candidates: Array<{ id: string; url: string }>;
}

/** Today's usage and the candidates from the latest generation. A new UTC day starts the count over. */
export function avatarQuota(limit: number): AvatarQuota {
  const day = currentDay();
  const used = avatar.usageDay === day ? avatar.usageCount : 0;
  const last = avatar.candidates.at(-1);
  const candidates = last
    ? avatar.candidates.filter((candidate) => candidate.generationId === last.generationId)
    : [];
  return {
    day,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    candidates: candidates.map((candidate) => ({ id: candidate.id, url: candidate.url })),
  };
}

/**
 * Records one successful generation and its candidates. Memory changes only after the file write.
 * Throws {@link AvatarLimitReached} when today's count is already at `limit`.
 */
export function recordAvatarGeneration(input: {
  limit: number;
  candidates: Array<{ id: string; url: string }>;
}): AvatarQuota {
  const day = currentDay();
  const next = cloneState();
  const usedToday = next.avatar.usageDay === day ? next.avatar.usageCount : 0;
  if (usedToday >= input.limit) throw new AvatarLimitReached(input.limit, usedToday);
  const generationId = randomUUID();
  const createdAt = clock().toISOString();
  const stored: AvatarCandidateRecord[] = input.candidates.map((candidate) => ({
    id: candidate.id,
    url: candidate.url,
    createdAt,
    generationId,
  }));
  next.avatar = {
    usageDay: day,
    usageCount: usedToday + 1,
    candidates: [...next.avatar.candidates, ...stored].slice(-48),
  };
  commitState(next);
  return avatarQuota(input.limit);
}

export class InvalidAvatarConfig extends Error {
  constructor() {
    super("avatar config is invalid");
    this.name = "InvalidAvatarConfig";
  }
}

/** Replaces the vector look. Memory changes only after the file write. */
export function setAvatarConfig(value: unknown): PlayerView {
  const config = parseAvatarConfig(value);
  if (!config) throw new InvalidAvatarConfig();
  const next = cloneState();
  next.player = { ...next.player, avatarConfig: config };
  commitState(next);
  return getPlayer();
}

/** Sets `player.avatarUrl` to a stored candidate. Memory changes only after the file write. */
export function selectAvatar(candidateId: string): PlayerView {
  const candidate = avatar.candidates.find((item) => item.id === candidateId);
  if (!candidate || !isDisplayableImageUrl(candidate.url)) throw new AvatarCandidateNotFound();
  const next = cloneState();
  next.player = { ...next.player, avatarUrl: candidate.url };
  commitState(next);
  return getPlayer();
}

export interface GoalInput {
  title?: string;
  sphere?: LifeSphereId;
  /** A seed, a placeless sphere template (SPHERE_TEMPLATES) or an `own:<goal id>` template that already exists. */
  templateId?: string;
  /** «Повторить завтра» / plan chip: copy this goal (title, sphere, template). */
  repeatOf?: string;
  /** Show the copy in «Сегодня» from the next player day. */
  forTomorrow?: boolean;
}

/**
 * Creates an open goal. Returns `created: false` with the existing goal when the same template is
 * already open for that day (a double tap on «Да, на завтра» makes one copy).
 * Throws {@link PlaceLocked} for a sphere whose map place is locked (R-XP-8) and
 * {@link InvalidGoalUpdate} for a bad template or source.
 */
export function createGoal(input: GoalInput): Goal;
export function createGoal(input: GoalInput, withFlag: true): { goal: Goal; created: boolean };
export function createGoal(input: GoalInput, withFlag?: true): Goal | { goal: Goal; created: boolean } {
  let title = input.title?.trim();
  let sphere = input.sphere;
  let templateId: string | undefined;
  let repeatOf: string | undefined;
  if (input.repeatOf !== undefined) {
    const source = goals.get(input.repeatOf);
    if (!source) throw new InvalidGoalUpdate("repeatOf goal not found");
    if (sphere !== undefined && sphere !== source.sphere) throw new InvalidGoalUpdate("sphere does not match repeatOf");
    title = source.title;
    sphere = source.sphere;
    repeatOf = source.id;
    // R-XP-9: a seed (or a copy of one) keeps its template; an own mission becomes the template own:<id>.
    templateId = templateKeyOf(source) ?? `${OWN_TEMPLATE_PREFIX}${source.id}`;
    if (input.templateId !== undefined && input.templateId !== templateId) {
      throw new InvalidGoalUpdate("templateId does not match repeatOf");
    }
  } else if (input.templateId !== undefined) {
    const template = templateSource(input.templateId);
    if (!template) throw new InvalidGoalUpdate("unknown templateId");
    if (sphere !== undefined && sphere !== template.sphere) throw new InvalidGoalUpdate("sphere does not match templateId");
    title = template.title;
    sphere = template.sphere;
    templateId = input.templateId;
  }
  if (!title) throw new InvalidGoalUpdate("title is required");
  // Own missions: at most ACTIVE_OWN_MISSIONS_MAX open at once (repeats and seeds are templates, not counted).
  if (templateId === undefined && activeOwnCount([...goals.values()]) >= ACTIVE_OWN_MISSIONS_MAX) {
    throw new GoalLimitReached(activeOwnLimitMessage());
  }
  const locked = lockedPlaceFor(sphere, placeLevel(player.progression.totalXp));
  if (locked) throw new PlaceLocked(placeLockedMessage(locked));
  const availableFrom = input.forTomorrow ? shiftDay(playerDay(clock()), 1) : undefined;
  if (templateId !== undefined) {
    const day = availableFrom ?? playerDay(clock());
    const twin = [...goals.values()].find((goal) =>
      goal.status === "open" && templateKeyOf(goal) === templateId && (goal.availableFrom ?? day) === day);
    if (twin) return withFlag ? { goal: twin, created: false } : twin;
  }
  const next = cloneState();
  const goal = makeGoal({ title, sphere, templateId, repeatOf, availableFrom });
  next.goals.set(goal.id, goal);
  commitState(next);
  return withFlag ? { goal, created: true } : goal;
}

/** Title and sphere behind a template id the client may send. */
function templateSource(id: string): { title: string; sphere?: LifeSphereId } | undefined {
  const builtIn = builtInTemplate(id);
  if (builtIn) return builtIn;
  if (!id.startsWith(OWN_TEMPLATE_PREFIX)) return undefined;
  const origin = goals.get(id.slice(OWN_TEMPLATE_PREFIX.length));
  if (!origin || templateKeyOf(origin) !== null) return undefined;
  return { title: origin.title, sphere: origin.sphere };
}

/** Today's XP count for this player (R-XP-6/7), for GET /player and the complete answer. */
export function todayAwards(): { day: string; awarded: number; awardCap: number; ownAwarded: number; ownAwardCap: number } {
  return publicLedger(ledgerFromAwards(awards, clock()));
}

function publicLedger(ledger: DailyLedger) {
  return {
    day: ledger.day,
    awarded: ledger.awarded,
    awardCap: ledger.awardCap,
    ownAwarded: ledger.ownAwarded,
    ownAwardCap: ledger.ownAwardCap,
  };
}

export interface CompleteResult {
  goal: Goal;
  progress: PlayerProgress;
  awarded: boolean;
  /** Set when a first completion gave no XP (R-XP-6/7/10). */
  reason?: NoXpReason;
  message?: string;
  today: ReturnType<typeof todayAwards>;
}

/** Saves how a done mission went. XP, level and the map do not change. */
export function saveReflection(id: string, input: { felt: string; note?: string }): Goal | undefined {
  const goal = goals.get(id);
  if (!goal) return undefined;
  if (goal.status !== "done") throw new InvalidGoalUpdate("goal is not done");
  if (!(REFLECTION_FEELINGS as readonly string[]).includes(input.felt)) throw new InvalidGoalUpdate("felt must be easy, ok or hard");
  const note = input.note?.trim();
  if (note !== undefined && note.length > REFLECTION_NOTE_MAX) {
    throw new InvalidGoalUpdate(`note must be at most ${REFLECTION_NOTE_MAX} characters`);
  }
  const next = cloneState();
  const reflection: Reflection = { felt: input.felt as ReflectionFeeling, at: clock().toISOString() };
  if (note) reflection.note = note;
  next.goals.get(id)!.reflection = reflection;
  commitState(next);
  return goals.get(id)!;
}

/**
 * Marks a goal done. XP is awarded only on the first completion, from the stored
 * reward clamped by {@link xpGrantedForGoal}. A linked creativity photo raises a
 * still-standard reward before that clamp. `artifactId` links a room photo when
 * the goal's sphere is creativity. Returns undefined if the goal is not found.
 * Linking is checked before any XP is granted. Memory changes only after the file write.
 */
export function completeGoal(id: string, artifactId?: string, focusMinutes?: number): CompleteResult | undefined {
  const goal = goals.get(id);
  if (!goal) return undefined;
  const first = goal.status !== "done";
  if (first) {
    // cycle2 P-C3: tomorrow's copy waits for its own day; XP, completedAt and the daily caps stay untouched.
    if (goal.availableFrom && goal.availableFrom > playerDay(clock())) throw new NotYetAvailable(goal.availableFrom);
    // R-XP-8: an open goal in a locked place is neither closed nor paid. Old done goals stay as they are.
    const locked = lockedPlaceFor(goal.sphere, placeLevel(player.progression.totalXp));
    if (locked) throw new PlaceLocked(placeLockedMessage(locked));
  }
  const artifact = artifactId === undefined ? undefined : requireLinkableArtifact(goal, artifactId);
  const willLink = artifact !== undefined && artifact.goalId !== goal.id;
  if (!first && !willLink) {
    return { goal, progress: getProgress(), awarded: false, today: todayAwards() };
  }

  const next = cloneState();
  const nextGoal = next.goals.get(id)!;
  let awarded = false;
  let reason: NoXpReason | undefined;
  if (first) {
    const decision = awardDecision(nextGoal, ledgerFromAwards(next.awards, clock()));
    const wasPinned = isPinnedOn(nextGoal, playerDay(clock()));
    nextGoal.status = "done";
    nextGoal.completedAt = clock().toISOString();
    delete nextGoal.undoneAt;
    // P7: a completed mission leaves «Главное сегодня» (its slot frees); «Отменить» does not bring the pin back.
    // P8: remember that this record was one of today's «Главное» (for the week summary), then drop the pin.
    if (wasPinned) nextGoal.pinnedWhenDone = true;
    else delete nextGoal.pinnedWhenDone;
    delete nextGoal.pinnedOn;
    // P6: minutes are stored only with the first completion; a repeated POST on a done goal changes nothing.
    // They never take part in the XP decision above or the amount below.
    if (focusMinutes !== undefined && isFocusMinutes(focusMinutes)) nextGoal.focusMinutes = focusMinutes;
    else delete nextGoal.focusMinutes;
    if (decision.award) {
      // The +5 photo bonus is not a separate reward. It applies only while LEVEX_PHOTOS is on.
      const photoLinked = photosEnabled() && (willLink || hasLinkedPhoto(next.artifacts, id));
      const amount = xpGrantedForGoal({
        sphere: nextGoal.sphere,
        xpReward: nextGoal.xpReward,
        photoLinked,
      });
      nextGoal.xpReward = amount;
      nextGoal.xpGranted = amount;
      next.player = playerWithXp(next.player, amount, nextGoal.sphere);
      next.awards = [...next.awards, {
        goalId: nextGoal.id,
        day: playerDay(clock()),
        xp: amount,
        templateKey: templateKeyOf(nextGoal),
      }];
      awarded = true;
    } else {
      // R-XP-6/7/10: recorded as done (journal, a mark for the day), totalXp / xpBySphere / level unchanged.
      nextGoal.xpGranted = 0;
      nextGoal.noXpReason = decision.reason;
      reason = decision.reason;
    }
  }
  if (willLink && artifact) {
    next.artifacts.get(artifact.id)!.goalId = nextGoal.id;
  }
  if (first) applyStepDone(next, nextGoal);
  commitState(next);
  const saved = goals.get(id)!;
  const result: CompleteResult = { goal: saved, progress: getProgress(), awarded, today: todayAwards() };
  if (reason) {
    result.reason = reason;
    result.message = noXpMessage(reason, { title: saved.title });
  }
  return result;
}

export const listArtifacts = (): Artifact[] => [...artifacts.values()];

export function getRoom(): RoomView {
  return {
    placements: room.placements.map((placement) => {
      const artifact = artifacts.get(placement.artifactId);
      if (!artifact) throw new Error(`missing artifact ${placement.artifactId}`);
      return { artifactId: artifact.id, artifact };
    }),
  };
}

/** Creates a photo and appends it to the room. `goalId` may point at a creativity goal. */
export function createArtifact(input: ArtifactInput): Artifact {
  if (input.kind !== "photo") throw new InvalidArtifact("kind must be photo");
  const title = artifactText(input.title, "title", ARTIFACT_TITLE_MAX_LENGTH);
  const imageUrl = input.imageUrl === undefined
    ? undefined
    : artifactText(input.imageUrl, "imageUrl", ARTIFACT_IMAGE_URL_MAX_LENGTH);
  if (imageUrl !== undefined && !isDisplayableImageUrl(imageUrl)) {
    throw new InvalidArtifact("imageUrl must be an http(s) URL or an /uploads file");
  }

  const next = cloneState();
  const linkedGoal = input.goalId === undefined ? undefined : next.goals.get(input.goalId);
  if (input.goalId !== undefined) {
    if (!linkedGoal) throw new InvalidArtifact("goal not found");
    if (linkedGoal.sphere !== "creativity") throw new InvalidArtifact("goal must be a creativity goal");
    // R-XP-8: no photo for a mission of a locked Мастерская.
    const locked = lockedPlaceFor(linkedGoal.sphere, placeLevel(next.player.progression.totalXp));
    if (locked) throw new InvalidArtifact(placeLockedMessage(locked));
  }
  const artifact: Artifact = {
    id: randomUUID(),
    title,
    kind: "photo",
    sphere: DEFAULT_ARTIFACT_SPHERE,
    createdAt: new Date().toISOString(),
  };
  if (imageUrl !== undefined) artifact.imageUrl = imageUrl;
  if (linkedGoal) {
    artifact.goalId = linkedGoal.id;
    // Only the server standard reward grows. Legacy amounts stay put until completion clamps them.
    if (photosEnabled() && linkedGoal.status === "open" && linkedGoal.xpReward === XP_REWARD_STANDARD) {
      linkedGoal.xpReward = xpForGoal({ sphere: "creativity", photoLinked: true });
    }
  }
  next.artifacts.set(artifact.id, artifact);
  next.room.placements.push({ artifactId: artifact.id });
  commitState(next);
  return artifact;
}

function makePlayer(): Player {
  return {
    id: randomUUID(),
    nickname: DEFAULT_PLAYER_NICKNAME,
    createdAt: new Date().toISOString(),
    progression: { level: 1, totalXp: 0, xpBySphere: {} },
  };
}

function freshState(seedGoals: boolean): MemoryState {
  const next: MemoryState = {
    player: makePlayer(),
    goals: new Map(),
    artifacts: new Map(),
    room: { placements: [] },
    avatar: emptyAvatar(),
    projects: [],
    awards: [],
    slotsOpened: 0,
    keptMarks: [],
  };
  if (seedGoals) {
    for (const demo of DEMO_GOALS) {
      const goal = makeGoal(demo);
      next.goals.set(goal.id, goal);
    }
  }
  return next;
}

function makeGoal(input: {
  title: string;
  sphere?: LifeSphereId;
  templateId?: string;
  repeatOf?: string;
  availableFrom?: string;
  projectId?: string;
  stepId?: string;
}): Goal {
  const goal: Goal = {
    id: randomUUID(),
    title: input.title,
    xpReward: xpForGoal({ sphere: input.sphere }),
    status: "open",
  };
  if (input.sphere) goal.sphere = input.sphere;
  if (input.templateId) goal.templateId = input.templateId;
  if (input.repeatOf) goal.repeatOf = input.repeatOf;
  if (input.availableFrom) goal.availableFrom = input.availableFrom;
  if (input.projectId) goal.projectId = input.projectId;
  if (input.stepId) goal.stepId = input.stepId;
  return goal;
}

function cloneState(): MemoryState {
  return {
    player: {
      ...player,
      progression: {
        totalXp: player.progression.totalXp,
        level: player.progression.level,
        xpBySphere: { ...player.progression.xpBySphere },
      },
    },
    goals: new Map([...goals].map(([id, goal]) => [id, cloneGoal(goal)])),
    artifacts: new Map([...artifacts].map(([id, artifact]) => [id, { ...artifact }])),
    room: { placements: room.placements.map((placement) => ({ ...placement })) },
    avatar: {
      usageDay: avatar.usageDay,
      usageCount: avatar.usageCount,
      candidates: avatar.candidates.map((candidate) => ({ ...candidate })),
    },
    projects: projects.map(cloneProject),
    awards: awards.map((award) => ({ ...award })),
    slotsOpened,
    keptMarks: [...keptMarks],
  };
}

/** Write `next` first. Memory is replaced only after that write returns. */
function commitState(next: MemoryState): void {
  next.awards = pruneAwards(next.awards, clock());
  writeState(snapshotFrom(next));
  player = next.player;
  goals = next.goals;
  artifacts = next.artifacts;
  room = next.room;
  avatar = next.avatar;
  projects = next.projects;
  awards = next.awards;
  slotsOpened = next.slotsOpened;
  keptMarks = next.keptMarks;
}

function cloneGoal(goal: Goal): Goal {
  return goal.reflection ? { ...goal, reflection: { ...goal.reflection } } : { ...goal };
}

function hasLinkedPhoto(artifactMap: Map<string, Artifact>, goalId: string): boolean {
  for (const artifact of artifactMap.values()) {
    if (artifact.goalId === goalId) return true;
  }
  return false;
}

function playerWithXp(current: Player, amount: number, sphere?: LifeSphereId): Player {
  // A negative amount is «Отменить» taking back exactly what one record gave; never below zero.
  const xpBySphere = { ...current.progression.xpBySphere };
  if (sphere) xpBySphere[sphere] = Math.max(0, (xpBySphere[sphere] ?? 0) + amount);
  const totalXp = Math.max(0, current.progression.totalXp + amount);
  return {
    ...current,
    progression: { totalXp, level: levelForXp(totalXp), xpBySphere },
  };
}

function requireLinkableArtifact(goal: Goal, artifactId: string): Artifact {
  const artifact = artifacts.get(artifactId);
  if (!artifact) throw new ArtifactNotFound();
  if (goal.sphere !== "creativity") throw new InvalidGoalUpdate("only a creativity goal can link an artifact");
  if (artifact.goalId !== undefined && artifact.goalId !== goal.id) throw new ArtifactAlreadyLinked();
  return artifact;
}

function artifactText(value: string, label: string, max: number): string {
  const text = value.trim();
  if (text.length < 1 || text.length > max) {
    throw new InvalidArtifact(`${label} must be 1-${max} characters`);
  }
  return text;
}

function trimmed(value: string, label: string, max: number): string {
  const text = value.trim();
  if (text.length < 1 || text.length > max) {
    throw new InvalidPlayerUpdate(`${label} must be 1-${max} characters`);
  }
  return text;
}

function storedPlayer(): Player {
  const progression: Progression = {
    totalXp: player.progression.totalXp,
    level: levelForXp(player.progression.totalXp),
    xpBySphere: { ...player.progression.xpBySphere },
  };
  return {
    id: player.id,
    nickname: player.nickname,
    createdAt: player.createdAt,
    ...(player.title !== undefined ? { title: player.title } : {}),
    ...(player.avatarUrl !== undefined ? { avatarUrl: player.avatarUrl } : {}),
    ...(player.avatarConfig !== undefined ? { avatarConfig: { ...player.avatarConfig } } : {}),
    progression,
  };
}

function snapshot(): StoreFile {
  return snapshotFrom({ player, goals, artifacts, room, avatar, projects, awards, slotsOpened, keptMarks });
}

function snapshotFrom(state: MemoryState): StoreFile {
  const progression: Progression = {
    totalXp: state.player.progression.totalXp,
    level: levelForXp(state.player.progression.totalXp),
    xpBySphere: { ...state.player.progression.xpBySphere },
  };
  return {
    version: 1,
    player: {
      id: state.player.id,
      nickname: state.player.nickname,
      createdAt: state.player.createdAt,
      ...(state.player.title !== undefined ? { title: state.player.title } : {}),
      ...(state.player.avatarUrl !== undefined ? { avatarUrl: state.player.avatarUrl } : {}),
      ...(state.player.avatarConfig !== undefined ? { avatarConfig: { ...state.player.avatarConfig } } : {}),
      progression,
    },
    goals: [...state.goals.values()].map(cloneGoal),
    artifacts: [...state.artifacts.values()].map((artifact) => ({ ...artifact })),
    room: { placements: state.room.placements.map((placement) => ({ ...placement })) },
    ...(state.projects.length > 0 ? { projects: state.projects.map(cloneProject) } : {}),
    ...(state.awards.length > 0 ? { awards: state.awards.map((award) => ({ ...award })) } : {}),
    ...(state.slotsOpened > 0 ? { slotsOpened: state.slotsOpened } : {}),
    ...(state.keptMarks.length > 0 ? { keptMarks: [...state.keptMarks] } : {}),
    ...(state.avatar.usageCount > 0 || state.avatar.candidates.length > 0
      ? {
        avatar: {
          usage: { day: state.avatar.usageDay, count: state.avatar.usageCount },
          candidates: state.avatar.candidates.map((candidate) => ({ ...candidate })),
        },
      }
      : {}),
  };
}

type StoreWriter = (file: string, contents: string) => void;

function atomicWrite(file: string, contents: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, contents, "utf8");
    renameSync(tmp, file);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      // The original file is still intact; surface the write error.
    }
    throw err;
  }
}

let storeWriter: StoreWriter = atomicWrite;

/** Tests replace the writer to simulate a failed save. Pass null to restore the atomic write. */
export function setStoreWriterForTests(writer: StoreWriter | null): void {
  storeWriter = writer ?? atomicWrite;
}

function writeState(fileSnapshot?: StoreFile): void {
  if (!dataFile) return;
  storeWriter(dataFile, `${JSON.stringify(fileSnapshot ?? snapshot(), null, 2)}\n`);
}

function storeError(file: string, detail: string): Error {
  return new Error(`Invalid store file ${file}: ${detail}`);
}

function readState(file: string): {
  player: Player;
  goals: Map<string, Goal>;
  artifacts: Map<string, Artifact>;
  room: Room;
  avatar: AvatarBook;
  projects: Project[];
  awards: XpAward[];
  slotsOpened: number;
  keptMarks: string[];
  seededPlayer: boolean;
  migrated: boolean;
} {
  const raw = readFileSync(file, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw storeError(file, "not JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw storeError(file, "expected an object");
  }
  const data = parsed as Record<string, unknown>;
  if (data.version !== undefined && data.version !== 1) {
    throw storeError(file, `unsupported version ${String(data.version)}`);
  }
  if (!Array.isArray(data.goals)) throw storeError(file, "missing goals");

  const loadedGoals = new Map<string, Goal>();
  data.goals.forEach((value, index) => {
    const goal = parseGoal(file, value, index);
    if (loadedGoals.has(goal.id)) throw storeError(file, `duplicate goal id ${goal.id}`);
    loadedGoals.set(goal.id, goal);
  });

  const loadedArtifacts = parseArtifacts(file, data.artifacts, loadedGoals);
  const loadedRoom = parseRoom(file, data.room, loadedArtifacts);
  const loadedAvatar = parseAvatar(file, data.avatar);
  const loadedProjects = parseProjects(file, data.projects);
  const loadedAwards = parseAwards(file, data.awards, loadedGoals);
  const loadedSlots = typeof data.slotsOpened === "number" && Number.isFinite(data.slotsOpened)
    ? Math.max(0, Math.floor(data.slotsOpened))
    : doneProjectCount(loadedProjects);
  const loadedMarks = Array.isArray(data.keptMarks)
    ? data.keptMarks.filter((day): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day))
    : [];

  let migrated = settleParkedSteps(loadedProjects, loadedGoals, loadedArtifacts);
  for (const goal of loadedGoals.values()) {
    const title = LEGACY_SEED_TEXT.goals.get(goal.title);
    if (title) {
      goal.title = title;
      migrated = true;
    }
  }

  if (data.player == null) {
    return {
      player: makePlayer(),
      goals: loadedGoals,
      artifacts: loadedArtifacts,
      room: loadedRoom,
      avatar: loadedAvatar,
      projects: loadedProjects,
      awards: loadedAwards,
      slotsOpened: loadedSlots,
      keptMarks: loadedMarks,
      seededPlayer: true,
      migrated,
    };
  }
  const loadedPlayer = parsePlayer(file, data.player);
  if (loadedPlayer.nickname === LEGACY_SEED_TEXT.nickname.from) {
    loadedPlayer.nickname = LEGACY_SEED_TEXT.nickname.to;
    migrated = true;
  }
  return {
    player: loadedPlayer,
    goals: loadedGoals,
    artifacts: loadedArtifacts,
    room: loadedRoom,
    avatar: loadedAvatar,
    projects: loadedProjects,
    awards: loadedAwards,
    slotsOpened: loadedSlots,
    keptMarks: loadedMarks,
    seededPlayer: false,
    migrated,
  };
}

function parsePlayer(file: string, value: unknown): Player {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw storeError(file, "invalid player");
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length === 0) throw storeError(file, "player missing id");
  if (typeof raw.nickname !== "string" || raw.nickname.trim().length === 0) {
    throw storeError(file, "player missing nickname");
  }
  if (typeof raw.createdAt !== "string" || raw.createdAt.length === 0) {
    throw storeError(file, "player missing createdAt");
  }
  const parsed: Player = {
    id: raw.id,
    nickname: raw.nickname,
    createdAt: raw.createdAt,
    progression: parseProgression(file, raw.progression),
  };
  if (raw.title != null) {
    if (typeof raw.title !== "string") throw storeError(file, "player title invalid");
    parsed.title = raw.title;
  }
  if (raw.avatarUrl != null) {
    if (typeof raw.avatarUrl !== "string") throw storeError(file, "player avatarUrl invalid");
    parsed.avatarUrl = raw.avatarUrl;
  }
  if (raw.avatarConfig != null) {
    const config = normalizeAvatarConfig(raw.avatarConfig);
    if (!config) throw storeError(file, "player avatarConfig invalid");
    parsed.avatarConfig = config;
  }
  return parsed;
}

function parseProgression(file: string, value: unknown): Progression {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw storeError(file, "player missing progression");
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.totalXp !== "number" || !Number.isFinite(raw.totalXp) || raw.totalXp < 0) {
    throw storeError(file, "progression.totalXp must be a non-negative number");
  }
  return {
    totalXp: raw.totalXp,
    level: levelForXp(raw.totalXp),
    xpBySphere: parseXpBySphere(file, raw.xpBySphere),
  };
}

function parseXpBySphere(file: string, value: unknown): Progression["xpBySphere"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw storeError(file, "progression.xpBySphere must be an object");
  }
  const xpBySphere: Progression["xpBySphere"] = {};
  for (const [key, xp] of Object.entries(value)) {
    const sphere = getLifeSphere(key);
    if (!sphere) throw storeError(file, `unknown sphere in xpBySphere: ${key}`);
    if (typeof xp !== "number" || !Number.isFinite(xp) || xp < 0) {
      throw storeError(file, `invalid xp for sphere ${key}`);
    }
    xpBySphere[sphere.id] = xp;
  }
  return xpBySphere;
}

function parseGoal(file: string, value: unknown, index: number): Goal {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw storeError(file, `invalid goal at ${index}`);
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length === 0) throw storeError(file, `goal ${index} missing id`);
  if (typeof raw.title !== "string") throw storeError(file, `goal ${index} missing title`);
  if (typeof raw.xpReward !== "number" || !Number.isFinite(raw.xpReward)) {
    throw storeError(file, `goal ${index} has invalid xpReward`);
  }
  if (raw.status !== "open" && raw.status !== "done") throw storeError(file, `goal ${index} has invalid status`);
  const goal: Goal = { id: raw.id, title: raw.title, xpReward: raw.xpReward, status: raw.status };
  if (raw.completedAt !== undefined) {
    if (typeof raw.completedAt !== "string" || raw.completedAt.length === 0) {
      throw storeError(file, `goal ${index} has invalid completedAt`);
    }
    goal.completedAt = raw.completedAt;
  }
  if (raw.sphere !== undefined) {
    if (typeof raw.sphere !== "string" || !getLifeSphere(raw.sphere)) {
      throw storeError(file, `goal ${index} has invalid sphere`);
    }
    goal.sphere = raw.sphere as LifeSphereId;
  }
  // Fields of the daily rules (24.11.2026). Older files omit them; nothing is recalculated.
  for (const key of ["templateId", "repeatOf", "availableFrom", "undoneAt"] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== "string" || (raw[key] as string).length === 0) throw storeError(file, `goal ${index} has invalid ${key}`);
    goal[key] = raw[key] as string;
  }
  if (raw.xpGranted !== undefined) {
    if (typeof raw.xpGranted !== "number" || !Number.isFinite(raw.xpGranted) || raw.xpGranted < 0) {
      throw storeError(file, `goal ${index} has invalid xpGranted`);
    }
    goal.xpGranted = raw.xpGranted;
  }
  if (raw.noXpReason !== undefined) {
    if (raw.noXpReason !== "daily_cap" && raw.noXpReason !== "own_cap" && raw.noXpReason !== "template_already_awarded") {
      throw storeError(file, `goal ${index} has invalid noXpReason`);
    }
    goal.noXpReason = raw.noXpReason;
  }
  // P8 (01.12.2026): older files have no pinnedWhenDone; only `true` on a done goal is kept.
  if (raw.status === "done" && raw.pinnedWhenDone === true) goal.pinnedWhenDone = true;
  // P7 (01.12.2026): older files have no pinnedOn. Anything but a `YYYY-MM-DD` day on an open goal is dropped.
  if (raw.status === "open" && typeof raw.pinnedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.pinnedOn)) goal.pinnedOn = raw.pinnedOn;
  // P6 (01.12.2026): older files have no focusMinutes. A value that is not 1–240 whole minutes, or one on an
  // open goal, is dropped (not an error): the rest of the game must still load.
  if (raw.focusMinutes !== undefined && raw.status === "done" && isFocusMinutes(raw.focusMinutes)) goal.focusMinutes = raw.focusMinutes;
  // A project step is an ordinary goal. A missing or unusable link is dropped; the rest of the goal stays.
  if (typeof raw.projectId === "string" && raw.projectId.length > 0) goal.projectId = raw.projectId;
  if (typeof raw.stepId === "string" && raw.stepId.length > 0) goal.stepId = raw.stepId;
  if (raw.reflection !== undefined) {
    const r = raw.reflection as Record<string, unknown> | null;
    if (!r || typeof r !== "object" || !(REFLECTION_FEELINGS as readonly unknown[]).includes(r.felt) || typeof r.at !== "string") {
      throw storeError(file, `goal ${index} has invalid reflection`);
    }
    goal.reflection = { felt: r.felt as ReflectionFeeling, at: r.at };
    if (typeof r.note === "string" && r.note.length > 0) goal.reflection.note = r.note;
  }
  return goal;
}

function parseArtifacts(
  file: string,
  value: unknown,
  loadedGoals: Map<string, Goal>,
): Map<string, Artifact> {
  if (value === undefined) return new Map();
  if (!Array.isArray(value)) throw storeError(file, "artifacts must be an array");
  const loaded = new Map<string, Artifact>();
  value.forEach((entry, index) => {
    const artifact = parseArtifact(file, entry, index, loadedGoals);
    if (loaded.has(artifact.id)) throw storeError(file, `duplicate artifact id ${artifact.id}`);
    loaded.set(artifact.id, artifact);
  });
  return loaded;
}

function parseArtifact(
  file: string,
  value: unknown,
  index: number,
  loadedGoals: Map<string, Goal>,
): Artifact {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw storeError(file, `invalid artifact at ${index}`);
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length === 0) throw storeError(file, `artifact ${index} missing id`);
  if (typeof raw.title !== "string" || raw.title.trim().length === 0) {
    throw storeError(file, `artifact ${index} missing title`);
  }
  if (raw.kind !== "photo") throw storeError(file, `artifact ${index} has invalid kind`);
  if (typeof raw.createdAt !== "string" || raw.createdAt.length === 0) {
    throw storeError(file, `artifact ${index} missing createdAt`);
  }
  const sphere = raw.sphere === undefined ? DEFAULT_ARTIFACT_SPHERE : raw.sphere;
  if (typeof sphere !== "string" || !getLifeSphere(sphere)) {
    throw storeError(file, `artifact ${index} has invalid sphere`);
  }
  const artifact: Artifact = {
    id: raw.id,
    title: raw.title,
    kind: "photo",
    sphere: sphere as LifeSphereId,
    createdAt: raw.createdAt,
  };
  if (raw.imageUrl !== undefined) {
    if (typeof raw.imageUrl !== "string" || raw.imageUrl.trim().length === 0) {
      throw storeError(file, `artifact ${index} has invalid imageUrl`);
    }
    artifact.imageUrl = raw.imageUrl;
  }
  if (raw.goalId !== undefined) {
    if (typeof raw.goalId !== "string" || !loadedGoals.has(raw.goalId)) {
      throw storeError(file, `artifact ${index} has invalid goalId`);
    }
    const goal = loadedGoals.get(raw.goalId);
    if (!goal || goal.sphere !== "creativity") {
      throw storeError(file, `artifact ${index} goal is not creativity`);
    }
    artifact.goalId = raw.goalId;
  }
  return artifact;
}

function parseAvatar(file: string, value: unknown): AvatarBook {
  if (value === undefined) return emptyAvatar();
  if (!value || typeof value !== "object" || Array.isArray(value)) throw storeError(file, "invalid avatar");
  const raw = value as Record<string, unknown>;
  if (!raw.usage || typeof raw.usage !== "object" || Array.isArray(raw.usage)) {
    throw storeError(file, "avatar.usage invalid");
  }
  const usage = raw.usage as Record<string, unknown>;
  if (typeof usage.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(usage.day)) {
    throw storeError(file, "avatar.usage.day invalid");
  }
  if (typeof usage.count !== "number" || !Number.isInteger(usage.count) || usage.count < 0) {
    throw storeError(file, "avatar.usage.count invalid");
  }
  if (!Array.isArray(raw.candidates)) throw storeError(file, "avatar.candidates must be an array");
  const seen = new Set<string>();
  const candidates = raw.candidates.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw storeError(file, `invalid avatar candidate at ${index}`);
    }
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.id !== "string" || candidate.id.length < 1 || candidate.id.length > 80) {
      throw storeError(file, `avatar candidate ${index} missing id`);
    }
    if (seen.has(candidate.id)) throw storeError(file, `duplicate avatar candidate ${candidate.id}`);
    seen.add(candidate.id);
    if (typeof candidate.url !== "string" || !isDisplayableImageUrl(candidate.url)) {
      throw storeError(file, `avatar candidate ${index} has invalid url`);
    }
    if (typeof candidate.createdAt !== "string" || candidate.createdAt.length === 0) {
      throw storeError(file, `avatar candidate ${index} missing createdAt`);
    }
    if (typeof candidate.generationId !== "string" || candidate.generationId.length === 0) {
      throw storeError(file, `avatar candidate ${index} missing generationId`);
    }
    return {
      id: candidate.id,
      url: candidate.url,
      createdAt: candidate.createdAt,
      generationId: candidate.generationId,
    };
  });
  return { usageDay: usage.day, usageCount: usage.count, candidates };
}

function parseRoom(file: string, value: unknown, loadedArtifacts: Map<string, Artifact>): Room {
  if (value === undefined) {
    if (loadedArtifacts.size > 0) throw storeError(file, "every artifact must be placed in the room");
    return { placements: [] };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw storeError(file, "invalid room");
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.placements)) throw storeError(file, "room.placements must be an array");
  const seen = new Set<string>();
  const placements = raw.placements.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw storeError(file, `invalid placement at ${index}`);
    }
    const placement = entry as Record<string, unknown>;
    if (typeof placement.artifactId !== "string" || !loadedArtifacts.has(placement.artifactId)) {
      throw storeError(file, `placement ${index} has invalid artifactId`);
    }
    if (seen.has(placement.artifactId)) throw storeError(file, `duplicate placement ${placement.artifactId}`);
    seen.add(placement.artifactId);
    return { artifactId: placement.artifactId };
  });
  if (seen.size !== loadedArtifacts.size) throw storeError(file, "every artifact must be placed in the room");
  return { placements };
}

function cloneProject(project: Project): Project {
  const copy: Project = {
    ...project,
    steps: project.steps.map((step) => ({ ...step })),
  };
  if (project.readyWhen) copy.readyWhen = [...project.readyWhen];
  if (project.criteriaMet) copy.criteriaMet = [...project.criteriaMet];
  return copy;
}

/** A project rule failed. `statusCode` is 400 or 409. The message is the Russian text the UI shows. */
export class ProjectRejected extends Error {
  readonly statusCode: 400 | 409;
  readonly code?: string;
  constructor(message: string, statusCode: 400 | 409 = 400, code?: string) {
    super(message);
    this.name = "ProjectRejected";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const listProjects = (): Project[] => projects.map(cloneProject);

function findProject(state: MemoryState, id: string): Project | undefined {
  return state.projects.find((project) => project.id === id);
}

function rejectIfParked(project: Project): void {
  if (project.status === "parked") throw new ProjectRejected(WORK_TEXT.project_parked, 409, "project_parked");
}

function rememberMark(state: MemoryState, goal: Goal): void {
  if (goal.status !== "done") return;
  const day = playerDayOf(goal.completedAt);
  if (!day || state.keptMarks.includes(day)) return;
  state.keptMarks = [...state.keptMarks, day];
}

export function listKeptMarks(): readonly string[] {
  return keptMarks;
}

export function slotsOpenedCount(): number {
  return slotsOpened;
}

function applyStepDone(state: MemoryState, goal: Goal): void {
  if (!goal.projectId || !goal.stepId) return;
  const project = findProject(state, goal.projectId);
  if (!project || project.status === "done") return;
  rejectIfParked(project);
  const step = project.steps.find((item) => item.id === goal.stepId);
  if (!step) return;
  step.status = "done";
  step.goalId = goal.id;
  if (goal.completedAt) step.doneAt = goal.completedAt;
  project.stage = nextStage(project.stage, project.steps);
}

function applyStepUndo(state: MemoryState, goal: Goal): void {
  if (!goal.projectId || !goal.stepId) return;
  const project = findProject(state, goal.projectId);
  if (!project || project.status === "done") return;
  const step = project.steps.find((item) => item.id === goal.stepId);
  if (!step) return;
  step.status = "doing";
  step.goalId = goal.id;
  delete step.doneAt;
}

function applyStepDeleted(state: MemoryState, goal: Goal): void {
  if (!goal.stepId) return;
  const project = state.projects.find((item) => item.id === goal.projectId || item.steps.some((step) => step.id === goal.stepId));
  if (!project || project.status === "done") return;
  const step = project.steps.find((item) => item.id === goal.stepId);
  if (!step || step.status === "done") return;
  step.status = "todo";
  delete step.goalId;
  delete step.doneAt;
}

function assertSlot(state: MemoryState): void {
  if (!hasFreeSlot(state.projects, state.slotsOpened)) throw new ProjectRejected(PROJECT_ERRORS.noSlot, 409, "no_slot");
}

function assertOwnRoom(state: MemoryState): void {
  if (activeOwnCount([...state.goals.values()]) >= ACTIVE_OWN_MISSIONS_MAX) {
    throw new GoalLimitReached(activeOwnLimitMessage());
  }
}

function linkedGoal(state: MemoryState, project: Project, step: ProjectStep): Goal {
  assertOwnRoom(state);
  const goal = makeGoal({ title: step.title, sphere: project.sphere, projectId: project.id, stepId: step.id });
  state.goals.set(goal.id, goal);
  step.status = "doing";
  step.goalId = goal.id;
  return goal;
}

export interface NewProjectInput {
  title: string;
  idea?: string;
  sphere?: LifeSphereId;
  steps: Array<{ title: string }>;
  readyWhen?: string[];
  criteriaMet?: boolean[];
  frameId?: string;
}

export function createProject(input: NewProjectInput): Project {
  const title = checkProjectTitle(input.title);
  if (!title.ok) throw new ProjectRejected(title.error);
  const idea = checkIdea(input.idea);
  if (!idea.ok) throw new ProjectRejected(idea.error);
  const steps = checkStepsInput(input.steps);
  if (!steps.ok) throw new ProjectRejected(steps.error);
  const ready = checkReadyWhen(input.readyWhen);
  if (!ready.ok) throw new ProjectRejected(ready.error);
  const sphere = input.sphere ?? "creativity";
  if (!getLifeSphere(sphere)) throw new ProjectRejected(PROJECT_ERRORS.sphere);
  const locked = lockedPlaceFor(sphere, placeLevel(player.progression.totalXp));
  if (locked) throw new PlaceLocked(placeLockedMessage(locked));
  if (input.frameId !== undefined) throw new ProjectRejected(PROJECT_ERRORS.frame);
  const next = cloneState();
  if (next.projects.length >= PROJECTS_MAX) throw new ProjectRejected(PROJECT_ERRORS.tooMany, 409);
  assertSlot(next);
  const project: Project = {
    id: randomUUID(),
    title: title.value,
    sphere,
    status: "active",
    stage: 0,
    createdAt: clock().toISOString(),
    steps: steps.titles.map((stepTitle) => ({ id: randomUUID(), title: stepTitle, status: "todo" as const })),
  };
  if (idea.value) project.idea = idea.value;
  if (ready.value) project.readyWhen = ready.value;
  const marks = readCriteria(input.criteriaMet);
  if (marks) project.criteriaMet = marks;
  next.projects.push(project);
  linkedGoal(next, project, project.steps[0]!);
  commitState(next);
  return cloneProject(projects.find((item) => item.id === project.id)!);
}

function readCriteria(value: unknown): boolean[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 3 || value.some((item) => typeof item !== "boolean")) {
    throw new ProjectRejected(PROJECT_ERRORS.readyWhen);
  }
  return value.length > 0 ? [...value] : undefined;
}

export function updateProject(id: string, patch: { title?: string; idea?: string; status?: "active" | "parked"; criteriaMet?: boolean[] }): Project | undefined {
  const current = projects.find((project) => project.id === id);
  if (!current) return undefined;
  if (current.status === "done" && patch.status !== undefined) throw new ProjectRejected(PROJECT_ERRORS.doneFrozen);
  const next = cloneState();
  const project = findProject(next, id)!;
  if (patch.title !== undefined) {
    if (project.status === "done") throw new ProjectRejected(PROJECT_ERRORS.doneFrozen);
    const title = checkProjectTitle(patch.title);
    if (!title.ok) throw new ProjectRejected(title.error);
    project.title = title.value;
  }
  if (patch.idea !== undefined) {
    if (project.status === "done") throw new ProjectRejected(PROJECT_ERRORS.doneFrozen);
    const idea = checkIdea(patch.idea);
    if (!idea.ok) throw new ProjectRejected(idea.error);
    if (idea.value) project.idea = idea.value;
    else delete project.idea;
  }
  if (patch.criteriaMet !== undefined) {
    const marks = readCriteria(patch.criteriaMet);
    if (marks) project.criteriaMet = marks;
    else delete project.criteriaMet;
  }
  if (patch.status === "parked" && project.status === "active") {
    for (const step of project.steps) {
      if (step.status !== "doing") continue;
      settleDoingStep(step, project.id, next.goals, next.artifacts);
    }
    project.stage = nextStage(project.stage, project.steps);
    project.status = "parked";
    project.parkedAt = clock().toISOString();
  }
  if (patch.status === "active" && project.status === "parked") {
    assertSlot(next);
    project.status = "active";
    delete project.parkedAt;
  }
  commitState(next);
  return cloneProject(projects.find((item) => item.id === id)!);
}

export function addProjectStep(id: string, title: string): Project | undefined {
  if (!projects.some((project) => project.id === id)) return undefined;
  const checked = checkStepTitle(title);
  if (!checked.ok) throw new ProjectRejected(checked.error);
  const next = cloneState();
  const project = findProject(next, id)!;
  if (project.status === "done") throw new ProjectRejected(PROJECT_ERRORS.doneFrozen);
  rejectIfParked(project);
  if (project.steps.length >= 12) throw new ProjectRejected(PROJECT_ERRORS.steps);
  project.steps.push({ id: randomUUID(), title: checked.value, status: "todo" });
  project.stage = nextStage(project.stage, project.steps);
  commitState(next);
  return cloneProject(projects.find((item) => item.id === id)!);
}

export function renameProjectStep(id: string, stepId: string, title: string): Project | undefined {
  const checked = checkStepTitle(title);
  if (!checked.ok) throw new ProjectRejected(checked.error);
  if (!projects.some((project) => project.id === id)) return undefined;
  const next = cloneState();
  const project = findProject(next, id)!;
  rejectIfParked(project);
  const step = project.steps.find((item) => item.id === stepId);
  if (!step) return undefined;
  if (step.status !== "todo") throw new ProjectRejected(PROJECT_ERRORS.stepNotTodo);
  step.title = checked.value;
  commitState(next);
  return cloneProject(projects.find((item) => item.id === id)!);
}

export function removeProjectStep(id: string, stepId: string): Project | undefined {
  if (!projects.some((project) => project.id === id)) return undefined;
  const next = cloneState();
  const project = findProject(next, id)!;
  rejectIfParked(project);
  const step = project.steps.find((item) => item.id === stepId);
  if (!step) return undefined;
  if (step.status !== "todo") throw new ProjectRejected(PROJECT_ERRORS.stepNotTodo);
  if (project.steps.length <= 1) throw new ProjectRejected(PROJECT_ERRORS.lastStep);
  project.steps = project.steps.filter((item) => item.id !== stepId);
  project.stage = nextStage(project.stage, project.steps);
  commitState(next);
  return cloneProject(projects.find((item) => item.id === id)!);
}

/** Takes the step onto the bench and creates its mission. 409 when another step of this project is already there. */
export function startProjectStep(id: string, stepId: string): { project: Project; goal: Goal } | undefined {
  if (!projects.some((project) => project.id === id)) return undefined;
  const next = cloneState();
  const project = findProject(next, id)!;
  if (project.status === "done") throw new ProjectRejected(PROJECT_ERRORS.doneFrozen);
  rejectIfParked(project);
  const step = project.steps.find((item) => item.id === stepId);
  if (!step) return undefined;
  if (project.steps.some((item) => item.status === "doing")) throw new ProjectRejected(PROJECT_ERRORS.alreadyDoing, 409);
  if (step.status !== "todo") throw new ProjectRejected(PROJECT_ERRORS.stepNotTodo);
  const locked = lockedPlaceFor(project.sphere, placeLevel(next.player.progression.totalXp));
  if (locked) throw new PlaceLocked(placeLockedMessage(locked));
  const goal = linkedGoal(next, project, step);
  commitState(next);
  return {
    project: cloneProject(projects.find((item) => item.id === id)!),
    goal: goals.get(goal.id)!,
  };
}

export function finishProject(id: string, input: { resultNote: string; criteriaMet?: boolean[] }): Project | undefined {
  if (!projects.some((project) => project.id === id)) return undefined;
  const note = checkResultNote(input.resultNote);
  if (!note.ok) throw new ProjectRejected(note.error);
  const next = cloneState();
  const project = findProject(next, id)!;
  if (project.status === "done") throw new ProjectRejected(PROJECT_ERRORS.doneFrozen);
  rejectIfParked(project);
  const block = finishBlockCode(project.steps);
  if (block) throw new ProjectRejected(WORK_TEXT[block], 400, block);
  project.status = "done";
  project.finishedAt = clock().toISOString();
  project.resultNote = note.value;
  project.stage = 4;
  next.slotsOpened = Math.max(next.slotsOpened, doneProjectCount(next.projects));
  if (input.criteriaMet !== undefined) {
    const marks = readCriteria(input.criteriaMet);
    if (marks) project.criteriaMet = marks;
  }
  commitState(next);
  return cloneProject(projects.find((item) => item.id === id)!);
}

/**
 * Removes the project and every linked mission, open or done.
 * XP already granted stays in totalXp. There is no trash copy.
 */
export function deleteProject(id: string): boolean {
  if (!projects.some((project) => project.id === id)) return false;
  const next = cloneState();
  const project = findProject(next, id)!;
  const stepIds = new Set(project.steps.map((step) => step.id));
  const removedGoals = new Set<string>();
  for (const goal of [...next.goals.values()]) {
    if (goal.projectId === id || (goal.stepId !== undefined && stepIds.has(goal.stepId))) {
      rememberMark(next, goal);
      removedGoals.add(goal.id);
      next.goals.delete(goal.id);
    }
  }
  for (const artifact of next.artifacts.values()) {
    if (artifact.goalId !== undefined && removedGoals.has(artifact.goalId)) delete artifact.goalId;
  }
  next.projects = next.projects.filter((item) => item.id !== id);
  commitState(next);
  return true;
}

function parseAwards(file: string, value: unknown, loadedGoals: Map<string, Goal>): XpAward[] {
  // Missing key: seed once from the goals that are still done today. A present key, even [], is kept as stored.
  if (value === undefined) return awardsFromGoals([...loadedGoals.values()], clock());
  if (!Array.isArray(value)) throw storeError(file, "awards must be an array");
  const parsed = value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw storeError(file, `invalid award at ${index}`);
    const raw = entry as Record<string, unknown>;
    if (typeof raw.goalId !== "string" || raw.goalId.length === 0) throw storeError(file, `award ${index} missing goalId`);
    if (typeof raw.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day)) throw storeError(file, `award ${index} has invalid day`);
    if (typeof raw.xp !== "number" || !Number.isFinite(raw.xp) || raw.xp <= 0) throw storeError(file, `award ${index} has invalid xp`);
    if (raw.templateKey !== null && typeof raw.templateKey !== "string") throw storeError(file, `award ${index} has invalid templateKey`);
    return { goalId: raw.goalId, day: raw.day, xp: raw.xp, templateKey: typeof raw.templateKey === "string" ? raw.templateKey : null };
  });
  return pruneAwards(parsed, clock());
}

/**
 * A parked thing must not keep a step on the bench.
 * A done mission becomes a done step; XP and the awards ledger stay as stored.
 * An open mission, or none, becomes `todo` and the open mission leaves.
 * A photo that pointed at a removed mission stays, without that goalId.
 * The caller writes the file only when this changes something.
 */
function settleParkedSteps(
  loadedProjects: Project[],
  loadedGoals: Map<string, Goal>,
  loadedArtifacts: Map<string, Artifact>,
): boolean {
  let changed = false;
  for (const project of loadedProjects) {
    if (project.status !== "parked") continue;
    let touched = false;
    for (const step of project.steps) {
      if (step.status !== "doing") continue;
      if (settleDoingStep(step, project.id, loadedGoals, loadedArtifacts)) touched = true;
    }
    if (touched) {
      project.stage = nextStage(project.stage, project.steps);
      changed = true;
    }
  }
  return changed;
}

/** True when the step or a linked mission changed. Does not grant XP. */
function settleDoingStep(
  step: ProjectStep,
  projectId: string,
  goalMap: Map<string, Goal>,
  artifactMap: Map<string, Artifact>,
): boolean {
  const mission = missionForDoingStep(goalMap, projectId, step);
  if (mission?.status === "done") {
    step.status = "done";
    step.goalId = mission.id;
    if (!step.doneAt && mission.completedAt) step.doneAt = mission.completedAt;
    return true;
  }
  if (mission?.status === "open") {
    unlinkPhoto(artifactMap, mission.id);
    goalMap.delete(mission.id);
  } else if (step.goalId) {
    unlinkPhoto(artifactMap, step.goalId);
  }
  for (const goal of [...goalMap.values()]) {
    if (goal.status === "open" && goal.projectId === projectId && goal.stepId === step.id) {
      unlinkPhoto(artifactMap, goal.id);
      goalMap.delete(goal.id);
    }
  }
  step.status = "todo";
  delete step.goalId;
  delete step.doneAt;
  return true;
}

function missionForDoingStep(goalMap: Map<string, Goal>, projectId: string, step: ProjectStep): Goal | undefined {
  if (step.goalId) {
    const linked = goalMap.get(step.goalId);
    if (linked) return linked;
  }
  for (const goal of goalMap.values()) {
    if (goal.projectId === projectId && goal.stepId === step.id && goal.status === "done") return goal;
  }
  for (const goal of goalMap.values()) {
    if (goal.projectId === projectId && goal.stepId === step.id && goal.status === "open") return goal;
  }
  return undefined;
}

function unlinkPhoto(artifactMap: Map<string, Artifact>, goalId: string): void {
  for (const artifact of artifactMap.values()) {
    if (artifact.goalId === goalId) delete artifact.goalId;
  }
}

function parseProjects(file: string, value: unknown): Project[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw storeError(file, "projects must be an array");
  if (value.length > PROJECTS_MAX) throw storeError(file, "too many projects");
  const seen = new Set<string>();
  return value.map((entry, index) => {
    const project = parseProject(file, entry, index);
    if (seen.has(project.id)) throw storeError(file, `duplicate project id ${project.id}`);
    seen.add(project.id);
    return project;
  });
}

function parseProject(file: string, value: unknown, index: number): Project {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw storeError(file, `invalid project at ${index}`);
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length === 0) throw storeError(file, `project ${index} missing id`);
  if (typeof raw.title !== "string" || raw.title.trim().length === 0 || raw.title.trim().length > 60) {
    throw storeError(file, `project ${index} has invalid title`);
  }
  if (typeof raw.sphere !== "string" || !getLifeSphere(raw.sphere)) throw storeError(file, `project ${index} has invalid sphere`);
  if (raw.status !== "active" && raw.status !== "parked" && raw.status !== "done") {
    throw storeError(file, `project ${index} has invalid status`);
  }
  if (raw.stage !== 0 && raw.stage !== 1 && raw.stage !== 2 && raw.stage !== 3 && raw.stage !== 4) {
    throw storeError(file, `project ${index} has invalid stage`);
  }
  if (typeof raw.createdAt !== "string" || raw.createdAt.length === 0) throw storeError(file, `project ${index} missing createdAt`);
  if (!Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 12) {
    throw storeError(file, `project ${index} has invalid steps`);
  }
  const project: Project = {
    id: raw.id,
    title: raw.title.trim(),
    sphere: raw.sphere as LifeSphereId,
    status: raw.status,
    stage: raw.stage as ProjectStage,
    createdAt: raw.createdAt,
    steps: raw.steps.map((step, stepIndex) => parseStep(file, step, index, stepIndex)),
  };
  if (typeof raw.idea === "string" && raw.idea.trim().length > 0 && raw.idea.trim().length <= 200) project.idea = raw.idea.trim();
  if (typeof raw.parkedAt === "string" && raw.parkedAt.length > 0) project.parkedAt = raw.parkedAt;
  if (typeof raw.finishedAt === "string" && raw.finishedAt.length > 0) project.finishedAt = raw.finishedAt;
  if (typeof raw.resultNote === "string" && raw.resultNote.trim().length > 0 && raw.resultNote.trim().length <= 140) {
    project.resultNote = raw.resultNote.trim();
  }
  if (typeof raw.frameId === "string" && raw.frameId.length > 0) project.frameId = raw.frameId;
  if (Array.isArray(raw.readyWhen)) {
    const lines = raw.readyWhen.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()).slice(0, 3);
    if (lines.length > 0) project.readyWhen = lines;
  }
  if (Array.isArray(raw.criteriaMet) && raw.criteriaMet.every((item) => typeof item === "boolean")) {
    project.criteriaMet = raw.criteriaMet.slice(0, 3);
  }
  return project;
}

function parseStep(file: string, value: unknown, projectIndex: number, index: number): ProjectStep {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw storeError(file, `project ${projectIndex} step ${index} invalid`);
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || raw.id.length === 0) throw storeError(file, `project ${projectIndex} step ${index} missing id`);
  if (typeof raw.title !== "string" || raw.title.trim().length === 0 || raw.title.trim().length > 80) {
    throw storeError(file, `project ${projectIndex} step ${index} has invalid title`);
  }
  if (raw.status !== "todo" && raw.status !== "doing" && raw.status !== "done" && raw.status !== "skipped") {
    throw storeError(file, `project ${projectIndex} step ${index} has invalid status`);
  }
  const step: ProjectStep = { id: raw.id, title: raw.title.trim(), status: raw.status };
  if (typeof raw.goalId === "string" && raw.goalId.length > 0) step.goalId = raw.goalId;
  if (typeof raw.doneAt === "string" && raw.doneAt.length > 0) step.doneAt = raw.doneAt;
  return step;
}

/**
 * P4 «Демо-данные»: in demo mode (`LEVEX_DEMO=1`, set by `npm run demo`) the store refuses to open the real
 * player file — before anything is read or written. Exported for tests.
 */
export function bootDataFile(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const file = env.DATA_FILE?.trim() || DEFAULT_DATA_FILE;
  if (env.LEVEX_DEMO === "1") assertDemoNotReal(file, env);
  return file;
}

function boot(): void {
  // Vitest imports this module. Stay in memory so tests never touch DATA_FILE.
  if (process.env.VITEST) return;
  openStore(bootDataFile());
}

boot();
