import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { proxyPaths } from "../proxyPaths";

const here = path.dirname(fileURLToPath(import.meta.url));

/** First segment of every API path the web client asks for. */
function clientPrefixes(source: string): string[] {
  const found = new Set<string>();
  for (const match of source.matchAll(/["'`](\/[a-z][a-z0-9-]*)/g)) {
    const prefix = match[1];
    if (prefix) found.add(prefix);
  }
  return [...found];
}

describe("dev proxy", () => {
  it("forwards every API prefix the page calls, including /projects", () => {
    const api = readFileSync(path.join(here, "api.ts"), "utf8");
    const prefixes = clientPrefixes(api);
    expect(prefixes).toContain("/projects");
    const missing = prefixes.filter((prefix) => !proxyPaths.includes(prefix as (typeof proxyPaths)[number]));
    expect(missing).toEqual([]);
  });

  it("the demo starts this Vite config and does not keep a second proxy list", () => {
    const root = path.resolve(here, "../../..");
    const demo = readFileSync(path.join(root, "apps/api/src/demo/run.ts"), "utf8");
    expect(demo).toContain("vite");
    expect(demo).not.toMatch(/proxyPaths\s*=/);
  });
});
