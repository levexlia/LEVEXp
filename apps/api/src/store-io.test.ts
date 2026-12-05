// The player JSON is read when the store opens and written once per mutation.
// A GET must not read it again and must not write it. A repeated completion writes nothing.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { getPlayer, openStore, resetStore, setStoreWriterForTests } from "./store.js";

describe("player JSON reads and writes per request", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "levexp-io-"));
    file = path.join(dir, "levexp.json");
    openStore(null);
    resetStore(false);
    openStore(file);
    resetStore(false);
  });

  afterEach(() => {
    setStoreWriterForTests(null);
    openStore(null);
    resetStore(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves GET from memory and writes once for a new mission and once for its first completion", async () => {
    const id = getPlayer().id;
    writeFileSync(file, "{broken");
    const app = buildApp({ logger: false });
    for (const url of ["/player", "/goals", "/room", "/progress", "/avatar"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(200);
    }
    // The broken bytes are still there: no GET re-read them, and no GET rewrote the file.
    expect(readFileSync(file, "utf8")).toBe("{broken");
    expect((await app.inject({ method: "GET", url: "/player" })).json().id).toBe(id);

    let writes = 0;
    setStoreWriterForTests(() => {
      writes += 1;
    });
    const created = await app.inject({
      method: "POST",
      url: "/goals",
      payload: { title: "Прогулка", sphere: "health" },
    });
    expect(created.statusCode).toBe(201);
    expect(writes).toBe(1);
    const goalId = created.json().id as string;
    const done = await app.inject({ method: "POST", url: `/goals/${goalId}/complete` });
    expect(done.statusCode).toBe(200);
    expect(writes).toBe(2);
    const again = await app.inject({ method: "POST", url: `/goals/${goalId}/complete` });
    expect(again.statusCode).toBe(200);
    expect(again.json().awarded).toBe(false);
    expect(writes).toBe(2);
    for (const url of ["/player", "/goals", "/room", "/progress"]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(200);
    }
    expect(writes).toBe(2);
  });
});
