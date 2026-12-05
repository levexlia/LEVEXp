import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Adult/dev switch for selfie→avatar and photo uploads.
 * Off unless the value is exactly `1`, `true`, `yes`, or `on` (any letter case, surrounding spaces ignored).
 * Unset, empty, `0`, `false`, `no`, and `off` all stay off: that is the teen default.
 */
const PHOTO_ON = new Set(["1", "true", "yes", "on"]);

export function photosEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.LEVEX_PHOTOS;
  if (typeof raw !== "string") return false;
  return PHOTO_ON.has(raw.trim().toLowerCase());
}

/**
 * Answers 404 before Fastify parses the body. `onRequest` runs ahead of the multipart parser,
 * so a rejected upload is never read, written, or sent to an image provider.
 * Returning the reply stops the rest of the route.
 */
export async function refusePhotosWhenOff(
  _req: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  if (photosEnabled()) return;
  return reply.code(404).send({ error: "not found" });
}
