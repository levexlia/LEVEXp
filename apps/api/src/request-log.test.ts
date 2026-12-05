import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import type { LogStream } from "./logger.js";

const REMOTE = "203.0.113.50";
const FORWARDED = "198.51.100.23";
const REAL_IP = "192.0.2.44";
/** Address sitting in a query string. It must not be written. */
const QUERY_IP = "192.0.2.77";
const KEY = "sk-or-v1-test-secret-key-0000";

function capture(): { lines: string[]; stream: LogStream } {
  const lines: string[] = [];
  return {
    lines,
    stream: {
      write(msg: string) {
        lines.push(msg);
      },
    },
  };
}

describe("request logs", () => {
  it("does not write the socket address or X-Forwarded-For", async () => {
    const { lines, stream } = capture();
    const app = buildApp({ logger: { stream } });
    const res = await app.inject({
      method: "GET",
      url: "/health",
      remoteAddress: REMOTE,
      headers: {
        "x-forwarded-for": FORWARDED,
        "x-real-ip": REAL_IP,
      },
    });
    expect(res.statusCode).toBe(200);
    const dumped = lines.join("");
    expect(dumped).toContain("incoming request");
    expect(dumped).toContain("request completed");
    expect(dumped).toContain("/health");
    expect(dumped).not.toContain(REMOTE);
    expect(dumped).not.toContain(FORWARDED);
    expect(dumped).not.toContain(REAL_IP);
  });

  it("redacts ip, remoteAddress and forwarding headers when they are logged as fields", () => {
    const { lines, stream } = capture();
    const app = buildApp({ logger: { stream } });
    app.log.info({
      ip: REMOTE,
      remoteAddress: REMOTE,
      headers: {
        "x-forwarded-for": FORWARDED,
        "x-real-ip": REAL_IP,
      },
    }, "explicit address");
    const dumped = lines.join("");
    expect(dumped).toContain("explicit address");
    expect(dumped).toContain("[redacted]");
    expect(dumped).not.toContain(REMOTE);
    expect(dumped).not.toContain(FORWARDED);
    expect(dumped).not.toContain(REAL_IP);
  });

  it("logs the path only, so an address in the query string is absent", async () => {
    const { lines, stream } = capture();
    const app = buildApp({ logger: { stream } });
    const res = await app.inject({
      method: "GET",
      url: `/health?via=${QUERY_IP}`,
      remoteAddress: REMOTE,
      headers: { "x-forwarded-for": FORWARDED },
    });
    expect(res.statusCode).toBe(200);
    const dumped = lines.join("");
    expect(dumped).toContain("/health");
    expect(dumped).toContain("\"method\":\"GET\"");
    expect(dumped).not.toContain("?");
    expect(dumped).not.toContain(QUERY_IP);
    expect(dumped).not.toContain(REMOTE);
    expect(dumped).not.toContain(FORWARDED);
  });

  it.each([502, 504] as const)("logs method, path and status on %i without address, query or API key", async (status) => {
    const { lines, stream } = capture();
    const fetchImpl = status === 504
      ? vi.fn((_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }))
      : vi.fn(async () => new Response(JSON.stringify({ error: { message: `Invalid key ${KEY} from ${FORWARDED}` } }), { status: 401 }));
    const app = buildApp({
      logger: { stream },
      assistant: {
        env: { OPENROUTER_API_KEY: KEY, ...(status === 504 ? { ASSISTANT_TIMEOUT_MS: "30" } : {}) },
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    });
    const res = await app.inject({
      method: "POST",
      url: `/assistant/chat?via=${QUERY_IP}`,
      remoteAddress: REMOTE,
      headers: { "x-forwarded-for": FORWARDED },
      payload: { message: "Привет" },
    });
    expect(res.statusCode).toBe(status);
    const dumped = lines.join("");
    expect(dumped).toContain("\"method\":\"POST\"");
    expect(dumped).toContain("/assistant/chat");
    expect(dumped).toContain(`"statusCode":${status}`);
    expect(dumped).not.toContain("?");
    expect(dumped).not.toContain(QUERY_IP);
    expect(dumped).not.toContain(REMOTE);
    expect(dumped).not.toContain(FORWARDED);
    expect(dumped).not.toContain("remoteAddress");
    expect(dumped).not.toContain(KEY);
  });
});
