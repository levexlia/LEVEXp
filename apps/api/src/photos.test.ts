import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { buildApp } from "./app.js";
import { MockAvatarGenerator } from "./avatar/generator.js";
import { photosEnabled } from "./photos.js";
import { openStore, resetStore, setUnlockLevelForTests } from "./store.js";
import { defaultUploadsDir, saveImageUpload } from "./uploads.js";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("LEVEX_PHOTOS values", () => {
  function env(value: string | undefined): NodeJS.ProcessEnv {
    const next = {} as NodeJS.ProcessEnv;
    if (value !== undefined) next.LEVEX_PHOTOS = value;
    return next;
  }

  it("is off unless the value is an explicit on-switch", () => {
    expect(photosEnabled(env(undefined))).toBe(false);
    for (const value of ["", " ", "0", "false", "no", "off", "FALSE", "nope"]) {
      expect(photosEnabled(env(value))).toBe(false);
    }
    for (const value of ["1", "true", "yes", "on", "TRUE", " Yes ", "ON"]) {
      expect(photosEnabled(env(value))).toBe(true);
    }
  });
});

describe("photos off (teen default)", () => {
  const temps: string[] = [];
  const savedEnv = {
    LEVEX_PHOTOS: process.env.LEVEX_PHOTOS,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    XAI_API_KEY: process.env.XAI_API_KEY,
    AVATAR_PROVIDER: process.env.AVATAR_PROVIDER,
  };

  beforeEach(() => {
    delete process.env.LEVEX_PHOTOS;
    delete process.env.OPENAI_API_KEY;
    delete process.env.XAI_API_KEY;
    delete process.env.AVATAR_PROVIDER;
    setUnlockLevelForTests(99);
    openStore(null);
    resetStore(false);
  });

  afterEach(() => {
    restoreEnv(savedEnv);
    setUnlockLevelForTests(null);
    openStore(null);
    vi.unstubAllGlobals();
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempFile(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-photos-"));
    temps.push(dir);
    return path.join(dir, "levexp.json");
  }

  it("rejects avatar generate and uploads before reading the body, with no file and no provider call", async () => {
    const file = tempFile();
    openStore(file);
    const generate = vi.fn(async () => {
      throw new Error("generator must not run");
    });
    const look = vi.fn(async () => {
      throw new Error("look must not run");
    });
    const outbound = vi.fn(async () => {
      throw new Error("outbound http");
    });
    vi.stubGlobal("fetch", outbound);
    process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
    process.env.XAI_API_KEY = "xai-test-not-a-real-key";

    const app = buildApp({
      logger: false,
      avatarGenerator: { id: "openai", generate, look },
    });

    // No consent: a parsed form would answer 400 "consent is required". 404 means the body was not read.
    const generateRes = await app.inject({
      method: "POST",
      url: "/avatar/generate",
      ...multipart({ keepOriginal: "true" }, { name: "selfie.png", type: "image/png", content: PNG_1X1 }),
    });
    expect(generateRes.statusCode).toBe(404);
    expect(generateRes.json()).toEqual({ error: "not found" });

    const uploadRes = await app.inject({
      method: "POST",
      url: "/uploads",
      ...multipart({}, { name: "photo.png", type: "image/png", content: PNG_1X1 }),
    });
    expect(uploadRes.statusCode).toBe(404);
    expect(uploadRes.json()).toEqual({ error: "not found" });

    const jsonBody = await app.inject({
      method: "POST",
      url: "/avatar/generate",
      payload: { consent: true },
      headers: { "content-type": "application/json" },
    });
    expect(jsonBody.statusCode).toBe(404);

    expect(generate).not.toHaveBeenCalled();
    expect(look).not.toHaveBeenCalled();
    expect(outbound).not.toHaveBeenCalled();
    expect(storedUploads()).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/player" })).json().photos).toBe(false);
  });

  it("does not call OpenAI or xAI when the route would otherwise pick them", async () => {
    openStore(tempFile());
    const outbound = vi.fn(async (input: unknown) => {
      throw new Error(`outbound ${String(input)}`);
    });
    vi.stubGlobal("fetch", outbound);
    process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
    process.env.XAI_API_KEY = "xai-test-not-a-real-key";
    const app = buildApp({ logger: false });
    const res = await app.inject({
      method: "POST",
      url: "/avatar/generate",
      ...multipart({ consent: "true", keepOriginal: "true" }, { name: "selfie.png", type: "image/png", content: PNG_1X1 }),
    });
    expect(res.statusCode).toBe(404);
    expect(outbound).not.toHaveBeenCalled();
    expect(storedUploads()).toEqual([]);
  });

  it("does not serve an already stored file and does not mark it public", async () => {
    openStore(tempFile());
    const saved = saveImageUpload(defaultUploadsDir(), PNG_1X1);
    const app = buildApp({ logger: false });
    const hidden = await app.inject({ method: "GET", url: saved.url });
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual({ error: "not found" });
    expect(String(hidden.headers["cache-control"] ?? "")).not.toMatch(/public/i);
    expect(existsSync(path.join(defaultUploadsDir(), saved.filename))).toBe(true);
  });

  it("does not grant the creativity photo bonus from an artifact or a linked completion", async () => {
    const app = buildApp({ logger: false });
    const goal = (await app.inject({
      method: "POST",
      url: "/goals",
      payload: { title: "Скетч", sphere: "creativity" },
    })).json();
    expect(goal.xpReward).toBe(10);

    const created = await app.inject({
      method: "POST",
      url: "/artifacts",
      payload: { title: "Свет", kind: "photo", imageUrl: "https://example.com/a.png", goalId: goal.id },
    });
    expect(created.statusCode).toBe(201);
    const linked = (await app.inject({ method: "GET", url: "/goals" })).json()
      .find((item: { id: string }) => item.id === goal.id);
    expect(linked.xpReward).toBe(10);

    const done = await app.inject({ method: "POST", url: `/goals/${goal.id}/complete` });
    expect(done.statusCode).toBe(200);
    expect(done.json().goal.xpGranted).toBe(10);
    expect(done.json().progress).toEqual({ xp: 10, level: 1, xpBySphere: { creativity: 10 } });

    const other = (await app.inject({
      method: "POST",
      url: "/goals",
      payload: { title: "Ещё скетч", sphere: "creativity" },
    })).json();
    const photo = (await app.inject({
      method: "POST",
      url: "/artifacts",
      payload: { title: "Холст", kind: "photo" },
    })).json();
    const withId = await app.inject({
      method: "POST",
      url: `/goals/${other.id}/complete`,
      payload: { artifactId: photo.id },
    });
    expect(withId.json().goal.xpGranted).toBe(10);
    expect(withId.json().progress.xp).toBe(20);

    const walk = (await app.inject({
      method: "POST",
      url: "/goals",
      payload: { title: "Прогулка", sphere: "health" },
    })).json();
    const health = await app.inject({ method: "POST", url: `/goals/${walk.id}/complete` });
    expect(health.json().goal.xpGranted).toBe(10);
    expect(health.json().progress.xp).toBe(30);
  });

  it("still saves a manual avatarConfig", async () => {
    const app = buildApp({ logger: false });
    const res = await app.inject({
      method: "PUT",
      url: "/player/avatar",
      payload: { ...DEFAULT_AVATAR_CONFIG, hairStyle: "hair_bob", expression: "proud" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().avatarConfig).toMatchObject({ hairStyle: "hair_bob", expression: "proud" });
    expect(res.json().photos).toBe(false);
  });
});

describe("photos on (adult/dev)", () => {
  const temps: string[] = [];

  beforeEach(() => {
    process.env.LEVEX_PHOTOS = "1";
    setUnlockLevelForTests(99);
    openStore(null);
    resetStore(false);
  });

  afterEach(() => {
    delete process.env.LEVEX_PHOTOS;
    setUnlockLevelForTests(null);
    openStore(null);
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function tempFile(): string {
    const dir = mkdtempSync(path.join(tmpdir(), "levexp-photos-on-"));
    temps.push(dir);
    return path.join(dir, "levexp.json");
  }

  it("stores and serves an upload with a public cache, and pays the photo bonus", async () => {
    openStore(tempFile());
    const app = buildApp({ logger: false, avatarGenerator: new MockAvatarGenerator(), avatarCandidateCount: 2 });
    expect((await app.inject({ method: "GET", url: "/player" })).json().photos).toBe(true);

    const posted = await app.inject({
      method: "POST",
      url: "/uploads",
      ...multipart({}, { name: "photo.png", type: "image/png", content: PNG_1X1 }),
    });
    expect(posted.statusCode).toBe(201);
    const url = posted.json().url as string;
    const served = await app.inject({ method: "GET", url });
    expect(served.statusCode).toBe(200);
    expect(served.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(served.rawPayload.equals(PNG_1X1)).toBe(true);

    const generated = await app.inject({
      method: "POST",
      url: "/avatar/generate",
      ...multipart({ consent: "true" }, { name: "selfie.png", type: "image/png", content: PNG_1X1 }),
    });
    expect(generated.statusCode).toBe(201);
    expect(generated.json().provider).toBe("mock");

    const goal = (await app.inject({
      method: "POST",
      url: "/goals",
      payload: { title: "Скетч", sphere: "creativity" },
    })).json();
    const artifact = await app.inject({
      method: "POST",
      url: "/artifacts",
      payload: { title: "Свет", kind: "photo", imageUrl: url, goalId: goal.id },
    });
    expect(artifact.statusCode).toBe(201);
    const done = await app.inject({ method: "POST", url: `/goals/${goal.id}/complete` });
    expect(done.json().goal.xpGranted).toBe(15);
    expect(done.json().progress.xpBySphere).toEqual({ creativity: 15 });
  });
});

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function storedUploads(): string[] {
  const dir = defaultUploadsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => !name.startsWith("."));
}

function multipart(
  fields: Record<string, string>,
  file?: { name: string; type: string; content: Buffer },
): { payload: Buffer; headers: { "content-type": string } } {
  const boundary = "----levexpboundary";
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
    ));
  }
  if (file) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ));
    parts.push(file.content);
    parts.push(Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}
