import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { DEFAULT_HOST, listenOptions } from "./listen.js";

describe("P1 S-5: the API listens only on this computer by default", () => {
  it("no HOST → 127.0.0.1; HOST=0.0.0.0 → 0.0.0.0; empty HOST → 127.0.0.1; PORT as before (3000 by default)", () => {
    expect(listenOptions({})).toEqual({ host: DEFAULT_HOST, port: 3000 });
    expect(DEFAULT_HOST).toBe("127.0.0.1");
    expect(listenOptions({ HOST: "0.0.0.0", PORT: "3100" })).toEqual({ host: "0.0.0.0", port: 3100 });
    expect(listenOptions({ HOST: "  " })).toEqual({ host: "127.0.0.1", port: 3000 });
  });

  it("a real listen with the default options binds 127.0.0.1", async () => {
    const app = buildApp({ logger: false });
    try {
      await app.listen({ ...listenOptions({}), port: 0 });
      const address = app.server.address();
      expect(typeof address === "object" && address ? address.address : address).toBe("127.0.0.1");
    } finally {
      await app.close();
    }
  });

  it("index.ts (the real entry) listens on 127.0.0.1 without HOST and on 0.0.0.0 with HOST=0.0.0.0", async () => {
    const entry = fileURLToPath(new URL("./index.ts", import.meta.url));
    const tsx = fileURLToPath(new URL("../../../node_modules/.bin/tsx", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "levex-listen-"));
    /** IPv4 address the socket on `port` listens on, read from /proc/net/tcp (Linux, as in CI). */
    function listening(port: number): string | null {
      for (const line of readFileSync("/proc/net/tcp", "utf8").split("\n").slice(1)) {
        const [, local, , state] = line.trim().split(/\s+/);
        if (!local || state !== "0A") continue;
        const [hexIp, hexPort] = local.split(":");
        if (parseInt(hexPort!, 16) !== port) continue;
        return hexIp!.match(/../g)!.reverse().map((byte) => parseInt(byte, 16)).join(".");
      }
      return null;
    }
    async function boundHost(host: string | undefined): Promise<string | null> {
      const env: NodeJS.ProcessEnv = { ...process.env, PORT: "0", DATA_FILE: join(dir, "levexp.json"), OPENROUTER_API_KEY: "", OPENAI_API_KEY: "", XAI_API_KEY: "" };
      delete env.HOST;
      if (host) env.HOST = host;
      const child = spawn(tsx, [entry], { env, stdio: ["ignore", "pipe", "pipe"] });
      try {
        const port = await new Promise<number>((resolve, reject) => {
          let out = "";
          const timer = setTimeout(() => reject(new Error(`no listen line: ${out}`)), 20000);
          const read = (chunk: Buffer) => {
            out += chunk.toString();
            const match = out.match(/Server listening at http:\/\/[^\s"]+:(\d+)/);
            if (match) {
              clearTimeout(timer);
              resolve(Number(match[1]));
            }
          };
          child.stdout.on("data", read);
          child.stderr.on("data", read);
          child.on("exit", (code) => reject(new Error(`exited ${code}: ${out}`)));
        });
        return listening(port);
      } finally {
        child.kill();
      }
    }
    try {
      expect(await boundHost(undefined)).toBe("127.0.0.1");
      expect(await boundHost("0.0.0.0")).toBe("0.0.0.0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 45000);
});
