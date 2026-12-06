import { beforeEach, describe, expect, it } from "vitest";
import { ROUTE_TEXT, lengthLimitText } from "@levex/domain";
import { buildApp } from "./app.js";
import { lengthLimitFromValidation } from "./lengthLimits.js";
import { resetStore } from "./store.js";

const PHRASE = "не-хочу-жить";

function app() {
  return buildApp({ logger: false });
}

describe("calm validation and no path echo", () => {
  beforeEach(() => resetStore(false));

  it("an empty resultNote is 400 with our code and without the English Ajv line", async () => {
    const empty = await app().inject({
      method: "POST",
      url: "/projects/missing/finish",
      payload: { resultNote: "" },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toEqual({ error: "result_empty", message: lengthLimitText("result_empty") });
    expect(empty.body).not.toMatch(/must NOT|fewer than|characters|Bad Request/i);
    expect(empty.body).not.toContain(PHRASE);

    const missing = await app().inject({
      method: "POST",
      url: "/projects/missing/finish",
      payload: {},
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toBe("result_required");
    expect(missing.body).not.toMatch(/must have required|must NOT/i);

    const typed = await app().inject({
      method: "POST",
      url: "/projects/missing/finish",
      payload: { resultNote: { note: PHRASE } },
    });
    expect(typed.statusCode).toBe(400);
    expect(typed.json().error).toBe("result_wrong_type");
    expect(typed.body).not.toContain(PHRASE);
    expect(typed.body).not.toMatch(/must be/i);

    const steps = await app().inject({
      method: "POST",
      url: "/projects",
      payload: { title: "Фонарь", steps: [] },
    });
    expect(steps.statusCode).toBe(400);
    expect(steps.json().error).toBe("steps_empty");
    expect(steps.body).not.toMatch(/must NOT have fewer/i);
  });

  it("a pattern or type failure does not echo the entered text", () => {
    const pattern = lengthLimitFromValidation({
      validation: [{ instancePath: "/title", keyword: "pattern", params: { limit: 1 }, message: PHRASE }],
    });
    expect(pattern?.error).toBe("title_invalid");
    expect(JSON.stringify(pattern)).not.toContain(PHRASE);

    const typed = lengthLimitFromValidation({
      validation: [{
        instancePath: "/resultNote",
        keyword: "type",
        params: { type: "string" },
        data: PHRASE,
      }],
    });
    expect(typed?.error).toBe("result_wrong_type");
    expect(JSON.stringify(typed)).not.toContain(PHRASE);
  });

  it("a crisis phrase in the path is not copied into 404 or 414", async () => {
    const missingProject = await app().inject({ method: "GET", url: `/projects/${PHRASE}` });
    expect(missingProject.statusCode).toBe(404);
    expect(missingProject.json()).toEqual({ error: "not_found", message: ROUTE_TEXT.not_found });
    expect(missingProject.body).not.toContain(PHRASE);
    expect(missingProject.body).not.toContain(encodeURIComponent(PHRASE));

    const unknown = await app().inject({ method: "GET", url: `/no-such/${PHRASE}` });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.body).not.toContain(PHRASE);
    expect(unknown.body).not.toContain(encodeURIComponent(PHRASE));

    const marker = `${PHRASE}${"а".repeat(120)}`;
    for (const url of [`/uploads/${marker}`, `/spheres/${marker}`]) {
      const res = await app().inject({ method: "GET", url });
      expect(res.statusCode).toBe(414);
      expect(res.json()).toEqual({ error: "uri_too_long", message: ROUTE_TEXT.uri_too_long });
      expect(res.body).not.toContain(PHRASE);
      expect(res.body).not.toContain(encodeURIComponent(PHRASE));
      expect(res.body).not.toContain(marker);
    }
  });

  it("a broken encoding is 400 and does not repeat the path", async () => {
    const res = await app().inject({ method: "GET", url: "/spheres/%world" });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "bad_url", message: ROUTE_TEXT.bad_url });
    expect(res.body).not.toContain("%world");
    expect(res.body).not.toContain("/spheres/");
  });
});
