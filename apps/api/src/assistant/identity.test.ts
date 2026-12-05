import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { readPlayerContext } from "./context.js";
import { OPENROUTER_URL } from "./llm.js";
import { systemPrompt } from "./prompt.js";
import { createGoal, getPlayer, openStore, resetStore, setClockForTests, setStoreWriterForTests, updatePlayer } from "../store.js";

const KEY = "sk-or-v1-test-secret-key-0000";
/** Distinctive on purpose: it must not appear in any part of the outgoing model request. */
const NICK = "QxNick7f3a9c2e";
/** Quotes, an emoji, and RTL Hebrew. Still within the 32-character nickname limit. */
const NICK_SPECIAL = "Qx\"שלום\"😀9f3";
const AVATAR = "https://cdn.example/qx-avatar-7f3a9c2e.png";
const TITLE = "QxTitle7f3a9c2e";
const MISSION = "Прочитать главу вечером";

function okFetch() {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
    model: "openai/gpt-6-luna",
    provider: "Azure",
    choices: [{ message: { role: "assistant", content: "Можно начать с одной страницы." } }],
  }), { status: 200, headers: { "content-type": "application/json" } }));
}

/** URL, headers, and body exactly as chatCompletion hands them to fetch. */
function serializedRequest(url: unknown, init: RequestInit | undefined): string {
  const headers = init?.headers;
  const headerDump = headers instanceof Headers ? Object.fromEntries(headers.entries()) : headers ?? {};
  return JSON.stringify({
    url: String(url),
    method: init?.method ?? "POST",
    headers: headerDump,
    body: JSON.parse(String(init?.body ?? "null")),
  });
}

describe("assistant request omits player identity", () => {
  beforeEach(() => {
    setStoreWriterForTests(null);
    setClockForTests(() => new Date("2026-11-19T12:00:00.000Z"));
    openStore(null);
    resetStore(true);
  });

  afterEach(() => {
    setStoreWriterForTests(null);
    setClockForTests(null);
    openStore(null);
  });

  it("builds the full OpenRouter request without the nickname, avatar URL, title, or player id", async () => {
    updatePlayer({ nickname: NICK, title: TITLE, avatarUrl: AVATAR });
    createGoal({ title: MISSION, sphere: "mind" });
    const player = getPlayer();
    expect(player.nickname).toBe(NICK);
    expect(player.avatarUrl).toBe(AVATAR);
    expect(player.title).toBe(TITLE);

    const ctx = readPlayerContext();
    expect(JSON.stringify(ctx)).not.toContain(NICK);
    expect(JSON.stringify(ctx)).not.toContain(AVATAR);
    expect(JSON.stringify(ctx)).not.toContain(TITLE);
    expect(JSON.stringify(ctx)).not.toContain(player.id);
    expect(systemPrompt(ctx)).not.toContain(NICK);
    expect(systemPrompt(ctx)).toContain("Уровень:");
    expect(systemPrompt(ctx)).toContain(`"${MISSION}"`);

    const fetchMock = okFetch();
    const res = await buildApp({
      logger: false,
      assistant: { env: { OPENROUTER_API_KEY: KEY }, fetchImpl: fetchMock },
    }).inject({
      method: "POST",
      url: "/assistant/chat",
      payload: {
        message: "Что дальше?",
        history: [
          { role: "user", content: "Привет" },
          { role: "assistant", content: "Привет! Чем помочь?" },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(OPENROUTER_URL);

    const wire = serializedRequest(url, init);
    const folded = wire.toLowerCase();
    // Progress is in the system prompt; identity is not, in any casing.
    expect(wire).toContain(MISSION);
    expect(wire).toContain("Уровень:");
    expect(wire).toContain("Что дальше?");
    for (const secret of [NICK, AVATAR, TITLE, player.id]) {
      expect(wire).not.toContain(secret);
      expect(folded).not.toContain(secret.toLowerCase());
    }

    const parsed = JSON.parse(String(init!.body)) as {
      messages: Array<{ role: string; content: string }>;
      user?: unknown;
      metadata?: unknown;
    };
    expect(parsed.messages[0]).toEqual({ role: "system", content: systemPrompt(ctx) });
    expect(parsed.user).toBeUndefined();
    expect(parsed.metadata).toBeUndefined();
    const headerText = JSON.stringify(init!.headers);
    expect(headerText).not.toContain(NICK);
    expect(headerText).not.toContain(AVATAR);
    expect(headerText).not.toContain(player.id);
  });

  it("omits a nickname that contains quotes, an emoji, and Hebrew", async () => {
    expect(NICK_SPECIAL.length).toBeLessThanOrEqual(32);
    updatePlayer({ nickname: NICK_SPECIAL, title: TITLE, avatarUrl: AVATAR });
    createGoal({ title: MISSION, sphere: "mind" });
    const player = getPlayer();
    expect(player.nickname).toBe(NICK_SPECIAL);

    const fetchMock = okFetch();
    const res = await buildApp({
      logger: false,
      assistant: { env: { OPENROUTER_API_KEY: KEY }, fetchImpl: fetchMock },
    }).inject({
      method: "POST",
      url: "/assistant/chat",
      payload: { message: "Что дальше?" },
    });
    expect(res.statusCode).toBe(200);
    const [url, init] = fetchMock.mock.calls[0]!;
    const rawBody = String(init!.body ?? "");
    const headers = init!.headers;
    const headerDump = headers instanceof Headers ? Object.fromEntries(headers.entries()) : headers ?? {};
    const parsed = JSON.parse(rawBody) as { messages: Array<{ role: string; content: string }> };
    expect(parsed.messages[0]!.role).toBe("system");
    expect(parsed.messages[0]!.content).toContain("Уровень:");
    expect(parsed.messages[0]!.content).toContain(MISSION);
    // Decoded strings, so a JSON-escaped quote cannot hide the nickname.
    for (const text of [String(url), rawBody, ...stringValues(headerDump), ...stringValues(parsed)]) {
      expect(text).not.toContain(NICK_SPECIAL);
      expect(text).not.toContain("שלום");
      expect(text).not.toContain("😀");
    }
  });
});

function stringValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringValues);
  if (value && typeof value === "object") return Object.values(value).flatMap(stringValues);
  return [];
}
