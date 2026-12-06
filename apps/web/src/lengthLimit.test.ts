import { afterEach, describe, expect, it, vi } from "vitest";
import { LENGTH_LIMIT_TEXT, lengthLimitText } from "@levex/domain";
import { ApiError, createGoal, createProject, finishProject } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("length limit replies", () => {
  it("shows the calm Russian text for a 400 code and ignores the English Ajv line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: "title_too_long",
      message: "body/title must NOT have more than 60 characters",
    }), { status: 400, headers: { "content-type": "application/json" } })));
    const err = await createProject({ title: "Фонарь", sphere: "creativity", steps: [{ title: "Сложить" }] }).catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("title_too_long");
    expect((err as ApiError).message).toBe(LENGTH_LIMIT_TEXT.title_too_long);
    expect((err as ApiError).message).not.toMatch(/must NOT|Bad Request/);
  });

  it("shows the calm line for an empty result and drops the English Ajv text", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: "result_empty",
      message: "body/resultNote must NOT have fewer than 1 characters",
    }), { status: 400, headers: { "content-type": "application/json" } })));
    const err = await finishProject("p1", "").catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("result_empty");
    expect((err as ApiError).message).toBe(lengthLimitText("result_empty"));
    expect((err as ApiError).message).not.toMatch(/must NOT|fewer than|characters/);
  });

  it("never shows a raw error code", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: "sphere_not_found",
      message: "Такой сферы нет.",
    }), { status: 404, headers: { "content-type": "application/json" } })));
    const err = await createGoal("Прогулка").catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe("Такой сферы нет.");
    expect((err as ApiError).message).not.toBe("sphere_not_found");
    expect((err as ApiError).code).toBe("sphere_not_found");
  });
});
