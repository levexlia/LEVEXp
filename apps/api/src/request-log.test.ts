import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { LogStream } from "./logger.js";

const REMOTE = "203.0.113.50";
const FORWARDED = "198.51.100.23";
const REAL_IP = "192.0.2.44";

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
});
