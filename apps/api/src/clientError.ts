import { PROJECT_ERRORS, ROUTE_TEXT, WORK_TEXT, lengthLimitText } from "@levex/domain";

export interface ClientError {
  error: string;
  message: string;
  availableFrom?: string;
  limit?: number;
  used?: number;
}

const CODE = /^[a-z][a-z0-9_]*$/;

/** Domain sentences that routes still throw, wrapped into the one 4xx shape. */
const SENTENCE_CODE: Record<string, string> = {
  [PROJECT_ERRORS.title]: "project_title",
  [PROJECT_ERRORS.idea]: "project_idea",
  [PROJECT_ERRORS.result]: "project_result",
  [PROJECT_ERRORS.resultLong]: "project_result_long",
  [PROJECT_ERRORS.steps]: "project_steps",
  [PROJECT_ERRORS.stepTitle]: "project_step_title",
  [PROJECT_ERRORS.noSlot]: "no_slot",
  [WORK_TEXT.steps_left]: "steps_left",
  [WORK_TEXT.need_two_steps]: "need_two_steps",
  [WORK_TEXT.project_parked]: "project_parked",
  [WORK_TEXT.undo_not_last]: "undo_not_last",
  [WORK_TEXT.undo_next_started]: "undo_next_started",
  [WORK_TEXT.undo_project_done]: "undo_project_done",
  [PROJECT_ERRORS.alreadyDoing]: "step_already_doing",
  [PROJECT_ERRORS.stepNotTodo]: "step_not_todo",
  [PROJECT_ERRORS.lastStep]: "last_step",
  [PROJECT_ERRORS.doneFrozen]: "project_done",
  [PROJECT_ERRORS.noDoneStep]: "no_done_step",
  [PROJECT_ERRORS.notFound]: "project_not_found",
  [PROJECT_ERRORS.stepNotFound]: "step_not_found",
  [PROJECT_ERRORS.tooMany]: "too_many_projects",
  [PROJECT_ERRORS.sphere]: "sphere_unknown",
  [PROJECT_ERRORS.frame]: "frame_unknown",
  [PROJECT_ERRORS.readyWhen]: "ready_when",
  "sphere not found": "sphere_not_found",
  "goal not found": "goal_not_found",
  "artifact not found": "artifact_not_found",
  "upload not found": "upload_not_found",
  "candidate not found": "candidate_not_found",
  "not found": "not_found",
  "message is empty": "message_empty",
  "file is required": "file_required",
  "file is empty": "file_empty",
  "file is too large": "file_too_large",
  "file must be a png, jpeg, gif, or webp image": "file_type",
  "file must be a png, jpeg, or webp image": "file_type",
  "expected multipart file": "multipart_expected",
  "invalid upload name": "upload_name",
  "xpReward is set by the server": "xp_reward_fixed",
  "photos are disabled": "photos_disabled",
  "avatarUrl is not accepted": "avatar_url_rejected",
  "only an open mission can be pinned": "pin_not_open",
  "this mission is for a later day": "pin_later_day",
  "this mission's place is locked": "pin_place_locked",
  "only an open mission can be deleted": "delete_not_open",
  "only a done mission can be undone": "undo_not_done",
  "only today's record can be undone": "undo_past_day",
  "goal must be a creativity goal": "photo_not_creativity",
  "imageUrl must be an http(s) URL or an /uploads file": "image_url",
  "consent is required": "consent_required",
  "nickname must be 1-32 characters": "nickname_length",
};

const SENTENCE_MESSAGE: Record<string, string> = {
  "sphere not found": "Такой сферы нет.",
  "goal not found": "Такая миссия не найдена.",
  "artifact not found": "Такое фото не найдено.",
  "upload not found": "Такой файл не найден.",
  "candidate not found": "Этот вариант уже недоступен.",
  "not found": ROUTE_TEXT.not_found,
  "message is empty": lengthLimitText("message_empty") ?? "Сообщение пустое. Можно написать его.",
  "file is required": "Можно выбрать файл.",
  "file is empty": "Файл пустой. Можно выбрать другой.",
  "file is too large": "Файл больше 5 МБ. Можно выбрать файл поменьше.",
  "file must be a png, jpeg, gif, or webp image": "Нужна картинка PNG, JPEG, GIF или WebP.",
  "file must be a png, jpeg, or webp image": "Нужна картинка PNG, JPEG или WebP.",
  "expected multipart file": "Сервер ждал файл.",
  "invalid upload name": "Имя файла в этом виде не подходит.",
  "xpReward is set by the server": "Награду ставит сервер.",
  "photos are disabled": "Фото сейчас выключены.",
  "avatarUrl is not accepted": "Адрес картинки в этом виде не принимается.",
  "only an open mission can be pinned": "«Главное» можно отметить только у открытой миссии.",
  "this mission is for a later day": "Эту миссию можно отметить в её день.",
  "this mission's place is locked": "Это место пока закрыто.",
  "only an open mission can be deleted": "Выполненную миссию удалить нельзя: она уже в истории.",
  "only a done mission can be undone": "Отменить можно выполненную запись.",
  "only today's record can be undone": "Отменить можно запись этого дня.",
  "goal must be a creativity goal": "Фото можно привязать только к цели творчества.",
  "imageUrl must be an http(s) URL or an /uploads file": "Нужна ссылка http(s) или адрес загруженного файла.",
  "consent is required": "Нужно согласие: на фото должен быть реальный человек.",
  "nickname must be 1-32 characters": "Ник: от 1 до 32 знаков.",
};

/**
 * Every 4xx body the player can see: `{ error: code, message: russian }`.
 * A sentence already stored in `error` moves into `message`. The path is not added.
 */
export function normalize4xx(status: number, payload: unknown): ClientError | null {
  if (status === 413) {
    return { error: "payload_too_large", message: ROUTE_TEXT.payload_too_large };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    if (status === 405) return { error: "method_not_allowed", message: ROUTE_TEXT.method_not_allowed };
    if (status === 404) return { error: "not_found", message: ROUTE_TEXT.not_found };
    return { error: "rejected", message: "Запрос не выполнен." };
  }
  const record = payload as Record<string, unknown>;
  const error = typeof record.error === "string" ? record.error : "";
  const message = typeof record.message === "string" ? record.message : "";
  if (CODE.test(error) && message.trim()) {
    const out: ClientError = { error, message };
    if (typeof record.availableFrom === "string") out.availableFrom = record.availableFrom;
    if (typeof record.limit === "number") out.limit = record.limit;
    if (typeof record.used === "number") out.used = record.used;
    return out;
  }
  if (error === "Payload Too Large" || (status === 413 && /too large/i.test(message))) {
    return { error: "payload_too_large", message: ROUTE_TEXT.payload_too_large };
  }
  if (/JSON/i.test(message) || /JSON/i.test(error)) {
    return { error: "invalid_json", message: ROUTE_TEXT.invalid_json };
  }
  if (error === "Method Not Allowed" || status === 405) {
    return { error: "method_not_allowed", message: ROUTE_TEXT.method_not_allowed };
  }
  if (error === "Bad Request" || error === "Not Found") {
    return status === 404
      ? { error: "not_found", message: ROUTE_TEXT.not_found }
      : { error: "field_invalid", message: lengthLimitText("field_invalid") ?? "Запись в этом виде не подходит. Можно заполнить поле ещё раз." };
  }
  const bounded = error.match(/^([A-Za-z]+) must be 1-(\d+) characters$/);
  if (bounded) {
    return { error: `${bounded[1].toLowerCase()}_length`, message: `Можно записать от 1 до ${bounded[2]} знаков.` };
  }
  if (error.startsWith("focusMinutes must be a whole number")) {
    return { error: "focus_minutes", message: "Минуты можно записать целым числом от 1 до 240." };
  }
  if (error === "artifact is linked to another goal") {
    return { error: "artifact_linked", message: "Это фото уже привязано к другой цели." };
  }
  if (error === "daily avatar limit reached") {
    const out: ClientError = { error: "avatar_limit", message: "Лимит генераций на сегодня исчерпан." };
    if (typeof record.limit === "number") out.limit = record.limit;
    if (typeof record.used === "number") out.used = record.used;
    return out;
  }
  if (error) {
    const code = SENTENCE_CODE[error] ?? "rejected";
    const line = SENTENCE_MESSAGE[error] ?? (lengthLimitText(code) || error);
    const out: ClientError = { error: code, message: line };
    if (typeof record.availableFrom === "string") out.availableFrom = record.availableFrom;
    if (typeof record.limit === "number") out.limit = record.limit;
    if (typeof record.used === "number") out.used = record.used;
    return out;
  }
  return { error: "rejected", message: "Запрос не выполнен." };
}

export function fastifyClientError(error: unknown): { status: number; body: ClientError } | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { statusCode?: number; code?: string; message?: string };
  const status = record.statusCode ?? 500;
  if (status === 413 || record.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
    return { status: 413, body: { error: "payload_too_large", message: ROUTE_TEXT.payload_too_large } };
  }
  if (record.code === "FST_ERR_CTP_INVALID_JSON" || record.code === "FST_ERR_CTP_INVALID_JSON_BODY") {
    return { status: 400, body: { error: "invalid_json", message: ROUTE_TEXT.invalid_json } };
  }
  if (status >= 400 && status < 500 && record.code === "FST_ERR_VALIDATION") return null;
  return null;
}
