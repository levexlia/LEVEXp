import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import {
  LENGTH_LIMIT_TEXT,
  ROUTE_TEXT,
  ARTIFACT_IMAGE_URL_MAX_LENGTH,
  ARTIFACT_KINDS,
  ARTIFACT_TITLE_MAX_LENGTH,
  ACCESSORIES,
  AVATAR_URL_MAX_LENGTH,
  EXPRESSIONS,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFITS,
  SKIN_TONES,
  getLifeSphere,
  LIFE_SPHERE_IDS,
  listLifeSpheres,
  GOAL_TITLE_MAX,
  PROJECT_ID_MAX,
  NICKNAME_MAX_LENGTH,
  REFLECTION_FEELINGS,
  REFLECTION_NOTE_MAX,
  TITLE_MAX_LENGTH,
  FOCUS_MINUTES_MAX,
  FOCUS_MINUTES_MIN,
  isFocusMinutes,
} from "@levex/domain";
import {
  ArtifactAlreadyLinked,
  ArtifactNotFound,
  completeGoal,
  createArtifact,
  createGoal,
  getPlayer,
  getProgress,
  getRoom,
  InvalidArtifact,
  InvalidAvatarConfig,
  InvalidGoalUpdate,
  InvalidPlayerUpdate,
  listArtifacts,
  listGoals,
  deleteGoal,
  GoalLimitReached,
  GoalNotOpen,
  GoalNotDone,
  UndoPastDay,
  undoGoal,
  pinGoal,
  unpinGoal,
  PinLimit,
  NotPinnable,
  NotYetAvailable,
  PlaceLocked,
  ProjectRejected,
  saveReflection,
  setAvatarConfig,
  updatePlayer,
  type ArtifactInput,
} from "./store.js";
import {
  defaultUploadsDir,
  InvalidUpload,
  resolveUpload,
  saveImageUpload,
  UPLOAD_MAX_BYTES,
} from "./uploads.js";
import { playerView } from "./playerView.js";
import { photosEnabled, refusePhotosWhenOff } from "./photos.js";
import { registerAvatarRoutes } from "./avatar/routes.js";
import type { AvatarGenerator } from "./avatar/generator.js";
import { registerAssistantRoutes, type AssistantOptions } from "./assistant/routes.js";
import { apiLoggerOptions, type LogStream } from "./logger.js";
import { registerProjectRoutes } from "./projectRoutes.js";
import { fastifyClientError, normalize4xx } from "./clientError.js";
import { lengthLimitFromValidation } from "./lengthLimits.js";

export function buildApp(opts: {
  /** `false` silences logs. An object supplies a stream (tests). Otherwise the API logger, which omits client IP. */
  logger?: boolean | { stream?: LogStream };
  uploadsDir?: string;
  maxUploadBytes?: number;
  /** Fastify body limit. Tests pass a small value to reach 413. */
  bodyLimit?: number;
  avatarGenerator?: AvatarGenerator;
  avatarDailyLimit?: number;
  avatarCandidateCount?: number;
  assistant?: AssistantOptions;
} = {}) {
  const app = Fastify({
    logger: opts.logger === false ? false : apiLoggerOptions(typeof opts.logger === "object" ? opts.logger.stream : undefined),
    // Default Ajv removes unknown fields. Reject them so additionalProperties: false means 400.
    ajv: { customOptions: { removeAdditional: false } },
    // find-my-way has one maxParamLength for the whole router (the default, 100).
    // A per-route 2048 is not available, so the cap stays here. Over-long ids on
    // /projects and /goals are 400. Every other long param is 414. Neither body repeats the path.
    routerOptions: {
      onMaxParamLength: longIdOr414,
      onBadUrl: badUrl,
    },
    ...(opts.bodyLimit ? { bodyLimit: opts.bodyLimit } : {}),
  });
  const maxUploadBytes = opts.maxUploadBytes ?? UPLOAD_MAX_BYTES;
  // fastify-plugin: the multipart parser is visible to the routes on this instance.
  app.register(multipart, {
    limits: { fileSize: maxUploadBytes, files: 1 },
  });

  const uploadsDir = (): string => opts.uploadsDir ?? defaultUploadsDir();

  registerAvatarRoutes(app, {
    uploadsDir,
    maxUploadBytes,
    generator: opts.avatarGenerator,
    dailyLimit: opts.avatarDailyLimit,
    candidateCount: opts.avatarCandidateCount,
  });

  registerAssistantRoutes(app, opts.assistant);
  registerProjectRoutes(app);

  app.addHook("preValidation", async (req) => {
    trimKnownText(req.body);
  });

  app.setErrorHandler((error, _req, reply) => {
    const limit = lengthLimitFromValidation(error);
    if (limit) return reply.code(400).send(limit);
    const mapped = fastifyClientError(error);
    if (mapped) return reply.code(mapped.status).send(mapped.body);
    return reply.send(error);
  });

  app.addHook("onSend", async (_req, reply, payload) => {
    const status = reply.statusCode;
    if (status < 400 || status >= 500 || typeof payload !== "string" || !payload.startsWith("{")) return payload;
    try {
      const next = normalize4xx(status, JSON.parse(payload) as unknown);
      if (!next) return payload;
      const body = JSON.stringify(next);
      reply.header("content-length", Buffer.byteLength(body));
      return body;
    } catch {
      return payload;
    }
  });

  // The default 404 copies method and URL into `message`. A phrase in the path must not come back.
  app.setNotFoundHandler((_req, reply) => {
    return reply.code(404).send({ error: "not_found", message: ROUTE_TEXT.not_found });
  });

  app.get("/health", async () => ({ status: "ok", service: "levex-api" }));

  app.post("/uploads", { onRequest: refusePhotosWhenOff }, async (req, reply) => {
    try {
      const part = await req.file();
      if (!part) return reply.code(400).send({ error: "file is required" });
      const bytes = await part.toBuffer();
      if (part.file.truncated || bytes.length > maxUploadBytes) {
        return reply.code(400).send({ error: "file is too large" });
      }
      const saved = saveImageUpload(uploadsDir(), bytes);
      return reply.code(201).send({ url: saved.url });
    } catch (err) {
      const message = uploadError(err);
      if (message) return reply.code(400).send({ error: message });
      throw err;
    }
  });

  app.get<{ Params: { name: string } }>("/uploads/:name", { onRequest: refusePhotosWhenOff }, async (req, reply) => {
    if (!photosEnabled()) return reply.code(404).send({ error: "not found" });
    const found = resolveUpload(uploadsDir(), req.params.name);
    if (found === "bad-name") return reply.code(400).send({ error: "invalid upload name" });
    if (found === "missing") return reply.code(404).send({ error: "upload not found" });
    return reply
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "public, max-age=31536000, immutable")
      .type(found.mediaType)
      .send(createReadStream(found.filePath));
  });

  app.get("/spheres", async () => listLifeSpheres());

  app.get<{ Params: { id: string } }>("/spheres/:id", async (req, reply) => {
    const sphere = getLifeSphere(req.params.id);
    if (!sphere) return reply.code(404).send({ error: "sphere not found" });
    return sphere;
  });

  app.get("/goals", async () => listGoals());

  app.post("/goals", {
    preValidation: async (req, reply) => {
      if (bodyHasXpReward(req.body)) {
        return reply.code(400).send({ error: "xpReward is set by the server" });
      }
    },
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        // A new mission needs a title; a repeat or a template copy takes it from its source.
        anyOf: [{ required: ["title"] }, { required: ["repeatOf"] }, { required: ["templateId"] }],
        properties: {
          title: { type: "string", minLength: 1, maxLength: GOAL_TITLE_MAX },
          sphere: { type: "string", enum: [...LIFE_SPHERE_IDS] },
          templateId: { type: "string", minLength: 1, maxLength: PROJECT_ID_MAX },
          repeatOf: { type: "string", minLength: 1, maxLength: PROJECT_ID_MAX },
          forTomorrow: { type: "boolean" },
        },
      },
    },
  }, async (req, reply) => {
    try {
      const { goal, created } = createGoal(req.body as Parameters<typeof createGoal>[0], true);
      return reply.code(created ? 201 : 200).send(goal);
    } catch (err) {
      if (err instanceof InvalidGoalUpdate || err instanceof PlaceLocked) return reply.code(400).send({ error: err.message });
      if (err instanceof GoalLimitReached) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  // Open missions only; a done one stays in the record (409). XP never changes here.
  app.delete<{ Params: { id: string } }>("/goals/:id", async (req, reply) => {
    try {
      if (!deleteGoal(req.params.id)) return reply.code(404).send({ error: "goal not found" });
      return reply.code(204).send();
    } catch (err) {
      if (err instanceof GoalNotOpen) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  // P7 «Главное сегодня»: pin / unpin an open mission for today's player day. Idempotent; 4th pin → 409 pin_limit.
  app.post<{ Params: { id: string } }>("/goals/:id/pin", async (req, reply) => {
    try {
      const goal = pinGoal(req.params.id);
      if (!goal) return reply.code(404).send({ error: "goal not found" });
      return goal;
    } catch (err) {
      if (err instanceof PinLimit) return reply.code(409).send({ error: "pin_limit", message: err.message });
      if (err instanceof NotPinnable) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/goals/:id/unpin", async (req, reply) => {
    const goal = unpinGoal(req.params.id);
    if (!goal) return reply.code(404).send({ error: "goal not found" });
    return goal;
  });

  app.post<{ Params: { id: string } }>("/goals/:id/reflection", {
    schema: {
      body: {
        type: "object",
        required: ["felt"],
        additionalProperties: false,
        properties: {
          felt: { type: "string", enum: [...REFLECTION_FEELINGS] },
          note: { type: "string", maxLength: REFLECTION_NOTE_MAX },
        },
      },
    },
  }, async (req, reply) => {
    try {
      const goal = saveReflection(req.params.id, req.body as { felt: string; note?: string });
      if (!goal) return reply.code(404).send({ error: "goal not found" });
      return goal;
    } catch (err) {
      if (err instanceof InvalidGoalUpdate) return reply.code(400).send({ error: err.message });
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>("/goals/:id/complete", async (req, reply) => {
    try {
      const body = readCompleteBody(req.body);
      const result = completeGoal(req.params.id, body.artifactId, body.focusMinutes);
      if (!result) return reply.code(404).send({ error: "goal not found" });
      // 200 also when the daily rules recorded the goal without XP: awarded false plus reason and message.
      return {
        goal: result.goal,
        progress: result.progress,
        awarded: result.awarded,
        ...(result.reason ? { reason: result.reason, message: result.message } : {}),
        awardedToday: result.today.awarded,
        awardCap: result.today.awardCap,
        ownAwardedToday: result.today.ownAwarded,
        ownAwardCap: result.today.ownAwardCap,
      };
    } catch (err) {
      if (err instanceof ProjectRejected) {
        return reply.code(err.statusCode).send({ error: err.code ?? "rejected", message: err.message });
      }
      if (err instanceof NotYetAvailable) {
        return reply.code(409).send({ error: "not_yet", message: err.message, availableFrom: err.availableFrom });
      }
      if (err instanceof PlaceLocked) return reply.code(400).send({ error: err.message });
      if (err instanceof ArtifactNotFound) return reply.code(400).send({ error: err.message });
      if (err instanceof ArtifactAlreadyLinked) return reply.code(409).send({ error: err.message });
      if (err instanceof InvalidGoalUpdate) return reply.code(400).send({ error: err.message });
      throw err;
    }
  });

  // scene18 «Отменить»: today's record only (409 for an open goal or a past day). «Вернуть» is /complete.
  app.post<{ Params: { id: string } }>("/goals/:id/undo", async (req, reply) => {
    try {
      const result = undoGoal(req.params.id);
      if (!result) return reply.code(404).send({ error: "goal not found" });
      return {
        goal: result.goal,
        progress: result.progress,
        removedXp: result.removedXp,
        awardedToday: result.today.awarded,
        awardCap: result.today.awardCap,
        ownAwardedToday: result.today.ownAwarded,
        ownAwardCap: result.today.ownAwardCap,
      };
    } catch (err) {
      if (err instanceof ProjectRejected) {
        return reply.code(err.statusCode).send({ error: err.code ?? "rejected", message: err.message });
      }
      if (err instanceof GoalNotDone || err instanceof UndoPastDay) return reply.code(409).send({ error: err.message });
      throw err;
    }
  });

  app.get("/artifacts", async () => listArtifacts());

  app.post("/artifacts", {
    schema: {
      body: {
        type: "object",
        required: ["title", "kind"],
        additionalProperties: false,
        properties: {
          title: { type: "string", minLength: 1, maxLength: ARTIFACT_TITLE_MAX_LENGTH },
          kind: { type: "string", enum: [...ARTIFACT_KINDS] },
          imageUrl: { type: "string", minLength: 1, maxLength: ARTIFACT_IMAGE_URL_MAX_LENGTH },
          goalId: { type: "string", minLength: 1 },
        },
      },
    },
  }, async (req, reply) => {
    if (!photosEnabled()) {
      const body = req.body as { kind?: unknown; imageUrl?: unknown };
      // A photo record, with or without an address, would land in the room JSON.
      if (body?.kind === "photo" || body?.imageUrl !== undefined) {
        return reply.code(400).send({ error: "photos are disabled" });
      }
    }
    try {
      const artifact = createArtifact(req.body as ArtifactInput);
      return reply.code(201).send(artifact);
    } catch (err) {
      if (err instanceof InvalidArtifact) return reply.code(400).send({ error: err.message });
      throw err;
    }
  });

  app.get("/room", async () => getRoom());

  app.get("/progress", async () => getProgress());

  app.get("/player", async () => playerView(getPlayer()));

  app.put("/player/avatar", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["hairStyle", "hairColor", "skinTone", "outfit", "expression", "accessory"],
        properties: {
          hairStyle: { type: "string", enum: [...HAIR_STYLES] },
          hairColor: { type: "string", enum: [...HAIR_COLORS] },
          skinTone: { type: "string", enum: [...SKIN_TONES] },
          outfit: { type: "string", enum: [...OUTFITS] },
          expression: { type: "string", enum: [...EXPRESSIONS] },
          accessory: { type: "string", enum: [...ACCESSORIES] },
        },
      },
    },
  }, async (req, reply) => {
    try {
      return playerView(setAvatarConfig(req.body));
    } catch (err) {
      if (err instanceof InvalidAvatarConfig) return reply.code(400).send({ error: err.message });
      throw err;
    }
  });

  app.patch("/player", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        properties: {
          nickname: { type: "string", minLength: 1, maxLength: NICKNAME_MAX_LENGTH },
          title: {
            anyOf: [
              { type: "string", minLength: 1, maxLength: TITLE_MAX_LENGTH },
              { type: "null" },
            ],
          },
          avatarUrl: {
            anyOf: [
              { type: "string", minLength: 1, maxLength: AVATAR_URL_MAX_LENGTH },
              { type: "null" },
            ],
          },
        },
      },
    },
  }, async (req, reply) => {
    const body = req.body as { avatarUrl?: unknown };
    // Manual looks go through PUT /player/avatar. avatarUrl is a picture address.
    if (!photosEnabled() && body && Object.prototype.hasOwnProperty.call(body, "avatarUrl")) {
      return reply.code(400).send({ error: "avatarUrl is not accepted" });
    }
    try {
      return playerView(updatePlayer(req.body as Parameters<typeof updatePlayer>[0]));
    } catch (err) {
      if (err instanceof InvalidPlayerUpdate) return reply.code(400).send({ error: err.message });
      throw err;
    }
  });

  return app;
}

function uploadError(err: unknown): string | null {
  if (err instanceof InvalidUpload) return err.message;
  if (!err || typeof err !== "object" || !("code" in err)) return null;
  const code = String((err as { code: unknown }).code);
  if (code === "FST_REQ_FILE_TOO_LARGE") return "file is too large";
  if (code === "FST_INVALID_MULTIPART_CONTENT_TYPE" || code === "FST_INVALID_MULTIPART_CONTENT_LENGTH") {
    return "expected multipart file";
  }
  return null;
}

/** Over-long ids on goal and project routes are a 400. Every other route keeps the 414. The path is not repeated. */
function longIdOr414(path: string, _req: IncomingMessage, res: ServerResponse): void {
  const url = path.split("?")[0] ?? path;
  if (url.startsWith("/projects/") || url.startsWith("/goals/")) {
    sendBare(res, 400, { error: "id_too_long", message: LENGTH_LIMIT_TEXT.id_too_long });
    return;
  }
  sendBare(res, 414, { error: "uri_too_long", message: ROUTE_TEXT.uri_too_long });
}

/** A broken percent-encoding is a 400. The raw path is not repeated. */
function badUrl(_path: string, _req: IncomingMessage, res: ServerResponse): void {
  sendBare(res, 400, { error: "bad_url", message: ROUTE_TEXT.bad_url });
}

/**
 * Spaces do not count toward a length limit. Ids and links are left as sent.
 * The walk stops past depth 6. Text the schema accepts sits at depth 0–2
 * (a step or a chat turn). Deeper input is left as sent and rejected by validation,
 * instead of growing the call stack.
 */
function trimKnownText(value: unknown, depth = 0): void {
  if (depth > 6) return;
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) trimKnownText(item, depth + 1);
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of ["title", "idea", "resultNote", "nickname", "note", "message", "content"]) {
    if (typeof record[key] !== "string") continue;
    const trimmed = record[key].trim();
    // A blank string stays blank so a nullable field is not turned into null by Ajv.
    if (trimmed.length > 0) record[key] = trimmed;
  }
  for (const key of Object.keys(record)) {
    if (record[key] && typeof record[key] === "object") trimKnownText(record[key], depth + 1);
  }
}

function sendBare(res: ServerResponse, status: number, payload: { error: string; message: string }): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function bodyHasXpReward(body: unknown): boolean {
  return !!body && typeof body === "object" && !Array.isArray(body)
    && Object.prototype.hasOwnProperty.call(body, "xpReward");
}

/** Completion body is optional. A missing body awards XP only; `{ artifactId }` also links a photo. */
/**
 * Body of POST /goals/:id/complete: empty, or `{ artifactId?, focusMinutes? }`.
 * P6: `focusMinutes` is optional; when present it must be a whole number of minutes from
 * FOCUS_MINUTES_MIN to FOCUS_MINUTES_MAX (1–240), otherwise 400 and nothing is recorded (no clamping:
 * the client already rounds down and caps). It is stored only on the first completion and never changes XP.
 */
function readCompleteBody(body: unknown): { artifactId?: string; focusMinutes?: number } {
  if (body == null || body === "") return {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new InvalidGoalUpdate("body must be an object");
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "artifactId" && key !== "focusMinutes") throw new InvalidGoalUpdate("unknown field");
  }
  const out: { artifactId?: string; focusMinutes?: number } = {};
  if (record.artifactId !== undefined) {
    if (typeof record.artifactId !== "string" || record.artifactId.trim().length < 1) {
      throw new InvalidGoalUpdate("artifactId must be a non-empty string");
    }
    out.artifactId = record.artifactId;
  }
  if (record.focusMinutes !== undefined) {
    if (!isFocusMinutes(record.focusMinutes)) {
      throw new InvalidGoalUpdate(`focusMinutes must be a whole number from ${FOCUS_MINUTES_MIN} to ${FOCUS_MINUTES_MAX}`);
    }
    out.focusMinutes = record.focusMinutes;
  }
  return out;
}
