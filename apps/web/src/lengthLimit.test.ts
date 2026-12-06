import { afterEach, describe, expect, it, vi } from "vitest";
import { LENGTH_LIMIT_TEXT } from "@levex/domain";
import { ApiError, createProject } from "./api";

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
});
