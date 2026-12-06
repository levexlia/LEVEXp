import { lengthLimitText, type AssistantReply, type AssistantTurn, type AvatarConfig, type LifeSphereId, type NoXpReason, type Project, type Reflection, type ReflectionFeeling } from "@levex/domain";

export type { Project };

export type { AssistantReply, AssistantTurn, AvatarConfig };

export interface Player {
  id: string;
  nickname: string;
  title?: string;
  avatarUrl?: string;
  avatarConfig?: AvatarConfig;
  /** Today's XP count by the daily rules (player day in Asia/Jerusalem). */
  today?: TodayAwards;
  /** Player days that stay marked after a done mission is deleted. */
  keptMarks?: string[];
  /** Bench slots already opened. Does not fall when a finished thing is deleted. */
  slotsOpened?: number;
  progress: {
    xp: number;
    level: number;
    xpBySphere: Partial<Record<string, number>>;
  };
  /**
   * From GET /player. True only when the API has LEVEX_PHOTOS on.
   * Missing or false: hide selfie and photo upload. The manual avatar stays.
   */
  photos?: boolean;
}

export interface Goal {
  id: string;
  title: string;
  sphere?: string;
  xpReward: number;
  status: "open" | "done";
  completedAt?: string;
  /** XP really granted at completion; 0 = recorded without XP (daily rules). Missing on old goals. */
  xpGranted?: number;
  noXpReason?: NoXpReason;
  templateId?: string;
  repeatOf?: string;
  /** Player day from which «Сегодня» shows it (a «Повторить завтра» copy). */
  availableFrom?: string;
  reflection?: Reflection;
  /** «Отменить» (scene18): today's record was taken back at this time; the goal is open again. */
  undoneAt?: string;
  /** P6: minutes of a timer / stopwatch from «Начать» (1–240), only on a done goal. Never changes XP. */
  focusMinutes?: number;
  /** P7 «Главное сегодня»: player day of the pin; counts only when it is today and the goal is open. */
  pinnedOn?: string;
  /** P8: this record was one of that day's «Главное» (set at completion, removed by «Отменить»). No XP effect. */
  pinnedWhenDone?: true;
  /** Set when the mission is a project step. */
  projectId?: string;
  stepId?: string;
  /** Filled in the client for «Сегодня»: «Верстак: <название>». */
  benchLabel?: string;
}

export interface UndoAnswer {
  goal: Goal;
  progress: Player["progress"];
  /** XP taken back: exactly what the record granted (0 for a record without XP). */
  removedXp: number;
  awardedToday: number;
  awardCap: number;
}

export interface TodayAwards {
  day: string;
  awarded: number;
  awardCap: number;
  ownAwarded: number;
  ownAwardCap: number;
}

export interface CompleteAnswer {
  goal: Goal;
  progress: Player["progress"];
  awarded: boolean;
  reason?: NoXpReason;
  /** Calm Russian text when the completion was recorded without XP. */
  message?: string;
  awardedToday: number;
  awardCap: number;
}

export interface Artifact {
  id: string;
  title: string;
  kind: "photo";
  imageUrl?: string;
  goalId?: string;
  sphere: string;
}

export interface Placement {
  artifactId: string;
  artifact: Artifact;
}

export interface RoomData {
  player: Player;
  goals: Goal[];
  placements: Placement[];
  projects: Project[];
  /** Set when /projects could not be read. The map still loads. */
  projectsNote?: string;
}

export interface AvatarCandidate {
  id: string;
  url: string;
}

export interface AvatarStatus {
  provider: "mock" | "openai" | "xai";
  limit: number;
  used: number;
  remaining: number;
  candidates: AvatarCandidate[];
  looks?: AvatarConfig[];
  sourceUrl?: string;
}

export class ApiError extends Error {
  readonly status: number;
  /** No answer from the game server itself: a network failure, or a 5xx without the server's own error (proxy). */
  readonly unreachable: boolean;
  /** Stable code when the server rejected a length (`message_too_long`, `title_too_long`, …). */
  readonly code?: string;

  constructor(message: string, status: number, unreachable = false, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.unreachable = unreachable;
    this.code = code;
  }
}

const KNOWN: Record<string, string> = {
  "only an open mission can be pinned": "«Главное» можно отметить только у открытой миссии",
  "this mission is for a later day": "Эту миссию можно отметить в её день",
  "this mission's place is locked": "Это место пока закрыто",
  "file is required": "Выберите файл",
  "file is empty": "Файл пустой",
  "file is too large": "Файл больше 5 МБ",
  "file must be a png, jpeg, gif, or webp image": "Нужна картинка PNG, JPEG, GIF или WebP",
  "file must be a png, jpeg, or webp image": "Нужна картинка PNG, JPEG или WebP",
  "expected multipart file": "Сервер ждал файл",
  "goal not found": "Цель не найдена",
  "artifact not found": "Фото не найдено",
  "goal must be a creativity goal": "Фото можно привязать только к цели творчества",
  "imageUrl must be an http(s) URL or an /uploads file": "Нужна ссылка http(s) или адрес загруженного файла",
  "consent is required": "Нужно согласие: на фото должен быть реальный человек",
  "daily avatar limit reached": "Лимит генераций на сегодня исчерпан",
  "avatar provider failed": "Не удалось нарисовать персонажа. Попробуйте ещё раз",
  "candidate not found": "Этот вариант уже недоступен",
  "could not save avatar": "Не удалось сохранить персонажа. Попробуйте ещё раз",
  "nickname must be 1-32 characters": "Ник: от 1 до 32 символов",
  "only an open mission can be deleted": "Выполненную миссию удалить нельзя: она уже в истории",
};

/** An action failed because the server could not be reached (network or a 5xx from the proxy). */
export const NO_CONNECTION = "Не удалось связаться с сервером. Изменения не сохранены — попробуй ещё раз.";

/**
 * The very first load failed because the server is down (network or any 5xx): the app shows the
 * «Сервер игры не отвечает» screen instead of a header with zero XP and a fresh map.
 */
export function isServerDown(err: unknown): boolean {
  return err instanceof ApiError && (err.unreachable || err.status >= 500);
}

/** The server answered, but not with game data (broken JSON, an empty body, another shape). */
export const BAD_ANSWER = "Сервер ответил не так, как ожидалось.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function loadProjectsQuiet(): Promise<{ projects: Project[]; note?: string }> {
  try {
    const data = await getJson<Project[]>("/projects");
    if (!Array.isArray(data)) return { projects: [], note: "Верстак сейчас не открывается. Остальное на месте." };
    return { projects: data };
  } catch (err) {
    // A missing route (older mocks) is an empty bench. Any other failure stays off the map.
    if (err instanceof ApiError && err.status === 404) return { projects: [] };
    return { projects: [], note: "Верстак сейчас не открывается. Остальное на месте." };
  }
}

export async function loadRoom(): Promise<RoomData> {
  const [player, goals, room, loadedProjects] = await Promise.all([
    getJson<Player>("/player"),
    getJson<Goal[]>("/goals"),
    getJson<{ placements: Placement[] }>("/room"),
    loadProjectsQuiet(),
  ]);
  // Invalid JSON arrives here as null: never let it become «no player yet» (endless placeholders).
  if (!isRecord(player) || !isRecord(player.progress) || !Array.isArray(goals) || !isRecord(room) || !Array.isArray(room.placements)) {
    throw new ApiError(BAD_ANSWER, 200);
  }
  return {
    player,
    goals,
    placements: room.placements,
    projects: loadedProjects.projects,
    ...(loadedProjects.note ? { projectsNote: loadedProjects.note } : {}),
  };
}

export function createProject(input: {
  title: string;
  idea?: string;
  sphere?: LifeSphereId;
  steps: Array<{ title: string }>;
  readyWhen?: string[];
}): Promise<Project> {
  return sendJson<Project>("/projects", input);
}

export function updateProject(id: string, patch: { title?: string; idea?: string; status?: "active" | "parked" }): Promise<Project> {
  return request<Project>(`/projects/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export function addProjectStep(id: string, title: string): Promise<Project> {
  return sendJson<Project>(`/projects/${id}/steps`, { title });
}

export function deleteProjectStep(id: string, stepId: string): Promise<Project> {
  return request<Project>(`/projects/${id}/steps/${stepId}`, { method: "DELETE" });
}

export function startProjectStep(id: string, stepId: string): Promise<{ project: Project; goal: Goal }> {
  return sendJson(`/projects/${id}/steps/${stepId}/start`);
}

export function finishProject(id: string, resultNote: string, criteriaMet?: boolean[]): Promise<Project> {
  return sendJson(`/projects/${id}/finish`, criteriaMet ? { resultNote, criteriaMet } : { resultNote });
}

export async function deleteProject(id: string): Promise<void> {
  await request<null>(`/projects/${id}`, { method: "DELETE" });
}

export function createGoal(title: string, sphere = "creativity"): Promise<Goal> {
  return sendJson<Goal>("/goals", { title: title.trim(), sphere });
}

/** «Повторить завтра» (forTomorrow) or a plan chip for today: a copy of a goal. */
export function repeatGoal(goalId: string, forTomorrow: boolean): Promise<Goal> {
  return sendJson<Goal>("/goals", { repeatOf: goalId, forTomorrow });
}

/** Remove an open mission (also the «Отменить» after «Повторить завтра»). XP does not change. */
export async function deleteGoal(goalId: string): Promise<void> {
  await request<null>(`/goals/${goalId}`, { method: "DELETE" });
}

/** P7 «Главное сегодня»: pin an open mission for today (max 3; a 4th → ApiError with the calm message). */
export function pinGoal(goalId: string): Promise<Goal> {
  return sendJson<Goal>(`/goals/${goalId}/pin`);
}

/** P7: take the «Главное» mark off. Idempotent. */
export function unpinGoal(goalId: string): Promise<Goal> {
  return sendJson<Goal>(`/goals/${goalId}/unpin`);
}

/** Plan chip for a template that has no goal yet (a seed). */
export function goalFromTemplate(templateId: string): Promise<Goal> {
  return sendJson<Goal>("/goals", { templateId });
}

/** Micro-reflection after a mission. Does not change XP. */
export function saveReflection(goalId: string, felt: ReflectionFeeling, note: string): Promise<Goal> {
  const body: { felt: ReflectionFeeling; note?: string } = { felt };
  if (note.trim()) body.note = note.trim();
  return sendJson<Goal>(`/goals/${goalId}/reflection`, body);
}

export function saveAvatar(config: AvatarConfig): Promise<Player> {
  return request<Player>("/player/avatar", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(config),
  });
}

/** PATCH /player with a new nickname (1–32 characters after trimming, checked by the server too). */
export function updateNickname(nickname: string): Promise<Player> {
  return request<Player>("/player", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname: nickname.trim() }),
  });
}

/**
 * Take a player the server sent back after a change. Today's XP count stays if the answer omits it.
 * Days with marks are counted from goals, not from this object.
 */
export function mergePlayer(previous: Player | null, next: Player): Player {
  return {
    ...next,
    today: next.today ?? previous?.today,
  };
}

export function createArtifact(input: { title: string; imageUrl: string; goalId: string }): Promise<Artifact> {
  return sendJson<Artifact>("/artifacts", { title: input.title, kind: "photo", imageUrl: input.imageUrl, goalId: input.goalId });
}

/** P6: `focusMinutes` only after a timer / stopwatch ran at least a minute in «Начать»; otherwise no body field. */
export function completeGoal(id: string, focusMinutes?: number): Promise<CompleteAnswer> {
  return sendJson(`/goals/${id}/complete`, focusMinutes === undefined ? undefined : { focusMinutes });
}

/** scene18 «Отменить»: takes back today's record (its XP, cap slot and template mark). */
export function undoGoal(id: string): Promise<UndoAnswer> {
  return sendJson(`/goals/${id}/undo`);
}

export function loadAvatar(): Promise<AvatarStatus> {
  return getJson<AvatarStatus>("/avatar");
}

export function generateAvatar(file: File, consent: boolean, keepOriginal: boolean): Promise<AvatarStatus> {
  const body = new FormData();
  body.append("file", file);
  body.append("consent", consent ? "true" : "false");
  if (keepOriginal) body.append("keepOriginal", "true");
  return request<AvatarStatus>("/avatar/generate", { method: "POST", body });
}

export function selectAvatar(candidateId: string): Promise<Player> {
  return sendJson<Player>("/avatar/select", { candidateId });
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "Что-то пошло не так";
}

export async function uploadImage(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  const saved = await request<{ url: string }>("/uploads", { method: "POST", body });
  return saved.url;
}

async function getJson<T>(path: string): Promise<T> {
  return request<T>(path, { method: "GET" });
}

async function sendJson<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, cache: "no-store" });
  } catch {
    throw new ApiError(NO_CONNECTION, 0, true);
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const own = readError(payload);
    // A 5xx without the server's own error is the dev proxy (or a gateway) saying the API is not there.
    if (!own && response.status >= 500) throw new ApiError(NO_CONNECTION, response.status, true);
    throw new ApiError(translate(own?.text ?? "Запрос не выполнен"), response.status, false, own?.code);
  }
  return payload as T;
}

const STABLE_CODE = /^[a-z][a-z0-9_]*$/;

function readError(payload: unknown): { text: string; code?: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const code = typeof record.error === "string" && STABLE_CODE.test(record.error) ? record.error : undefined;
  // The line the player reads is `message`. A stable code is never shown as the text.
  if (typeof record.message === "string" && record.message.trim() && (code || record.error === "Bad Request" || record.error === "Payload Too Large" || record.error === "Not Found" || record.error === "Method Not Allowed")) {
    const catalog = code ? lengthLimitText(code) : null;
    return { text: catalog ?? record.message, code };
  }
  if (typeof record.error === "string" && record.error !== "Bad Request") {
    const calm = lengthLimitText(record.error);
    if (calm) return { text: calm, code: record.error };
    if (STABLE_CODE.test(record.error)) return { text: "Запрос не выполнен", code: record.error };
    return { text: record.error };
  }
  if (typeof record.message === "string") return { text: record.message };
  return null;
}

function translate(message: string): string {
  const known = KNOWN[message];
  if (known) return known;
  if (message.includes("must be") || message.startsWith("body")) return "Проверьте поля формы";
  return message;
}

/** Ask the AI assistant. The client sends only the chat. The server adds progress, not the nickname or avatar. */
export function askAssistant(message: string, history: AssistantTurn[], signal?: AbortSignal): Promise<AssistantReply> {
  return request<AssistantReply>("/assistant/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message, history }),
    signal,
  });
}
