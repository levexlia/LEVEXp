import { beforeEach, describe, expect, it } from "vitest";
import {
  GOAL_TITLE_MAX,
  NICKNAME_MAX_LENGTH,
  PROJECT_ERRORS,
  REFLECTION_NOTE_MAX,
  ROUTE_TEXT,
  calmCatalog,
  lengthLimitText,
} from "@levex/domain";
import { buildApp } from "./app.js";
import { resetStore } from "./store.js";

const PHRASE = "не-хочу-жить";

function shape(body: { error?: string; message?: string }) {
  expect(body.error).toMatch(/^[a-z][a-z0-9_]*$/);
  expect(body.message && body.message.length > 0).toBe(true);
  expect(body.message).not.toBe(body.error);
  expect(body.message).not.toMatch(/must NOT|Payload Too Large|Bad Request|not found|is empty/i);
}

describe("one 4xx shape", () => {
  beforeEach(() => resetStore(false));

  it("locks every calm line, with real grammar and no glued nominative", () => {
    const lines = calmCatalog();
    expect(lines.note_empty).toBe("Заметка пустая. Можно дописать пару слов.");
    expect(lines.image_empty).toBe("Ссылка пустая. Можно вставить адрес картинки.");
    expect(lines.history_item_empty).toBe("Реплика пустая. Можно написать её заново.");
    expect(lines.field_wrong_type).toBe("Запись пришла не в том виде. Можно заполнить поле ещё раз.");
    expect(lines.id_too_long).toBe("Адрес длиннее, чем можно принять.");
    expect(lines.nickname_too_long).toContain(String(NICKNAME_MAX_LENGTH));
    expect(lines.note_too_long).toContain(String(REFLECTION_NOTE_MAX));
    expect(lines.record_title_too_long).toContain(String(GOAL_TITLE_MAX));
    for (const text of Object.values(lines)) {
      expect(text).not.toMatch(/Заметка можно|Ссылка можно|Реплика можно|Поле можно передать/);
      expect(text).not.toMatch(/ты не|ошибк|срочно|виноват/i);
    }
    expect(Object.keys(lines).length).toBeGreaterThan(40);
  });

  it("a long mission title, nickname and note use their own codes", async () => {
    const app = buildApp({ logger: false });
    const title = await app.inject({ method: "POST", url: "/goals", payload: { title: "я".repeat(GOAL_TITLE_MAX + 1), sphere: "health" } });
    expect(title.statusCode).toBe(400);
    shape(title.json());
    expect(title.json().error).toBe("record_title_too_long");
    expect(title.json().message).toBe(lengthLimitText("record_title_too_long"));

    const nick = await app.inject({ method: "PATCH", url: "/player", payload: { nickname: "я".repeat(40) } });
    expect(nick.statusCode).toBe(400);
    shape(nick.json());
    expect(nick.json().error).toBe("nickname_too_long");
    expect(nick.json().message).toContain(String(NICKNAME_MAX_LENGTH));

    const goal = await app.inject({ method: "POST", url: "/goals", payload: { title: "Прогулка", sphere: "health" } });
    await app.inject({ method: "POST", url: `/goals/${goal.json().id}/complete` });
    const note = await app.inject({
      method: "POST",
      url: `/goals/${goal.json().id}/reflection`,
      payload: { felt: "ok", note: "я".repeat(REFLECTION_NOTE_MAX + 1) },
    });
    expect(note.statusCode).toBe(400);
    shape(note.json());
    expect(note.json().error).toBe("note_too_long");
    expect(note.json().message).toContain(String(REFLECTION_NOTE_MAX));
  });

  it("ok plus 60 spaces is a title, not title_too_long", async () => {
    const res = await buildApp({ logger: false }).inject({
      method: "POST",
      url: "/projects",
      payload: { title: `ok${" ".repeat(60)}`, steps: [{ title: "Сложить" }] },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().title).toBe("ok");
  });

  it("a blank title is a code plus a calm line, not the raw domain sentence", async () => {
    const res = await buildApp({ logger: false }).inject({
      method: "POST",
      url: "/projects",
      payload: { title: "   ", steps: [{ title: "Сложить" }] },
    });
    expect(res.statusCode).toBe(400);
    shape(res.json());
    expect(res.json().error).toBe("project_title");
    expect(res.json().message).toBe(PROJECT_ERRORS.title);
    expect(res.json().error).not.toBe(PROJECT_ERRORS.title);
  });

  it("413, broken JSON, an unknown sphere, an empty chat and a wrong method stay calm and do not echo the path", async () => {
    const tiny = buildApp({ logger: false, bodyLimit: 64 });
    const big = await tiny.inject({
      method: "POST",
      url: "/goals",
      payload: { title: "я".repeat(200), sphere: "health" },
    });
    expect(big.statusCode).toBe(413);
    shape(big.json());
    expect(big.json()).toEqual({ error: "payload_too_large", message: ROUTE_TEXT.payload_too_large });
    expect(big.body).not.toMatch(/Payload Too Large/i);

    const broken = await buildApp({ logger: false }).inject({
      method: "POST",
      url: "/goals",
      headers: { "content-type": "application/json" },
      payload: "{",
    });
    expect(broken.statusCode).toBe(400);
    shape(broken.json());
    expect(broken.json().error).toBe("invalid_json");
    expect(broken.body).not.toMatch(/Unexpected|SyntaxError|FST_ERR/i);

    const sphere = await buildApp({ logger: false }).inject({ method: "GET", url: `/spheres/${PHRASE}` });
    expect(sphere.statusCode).toBe(404);
    shape(sphere.json());
    expect(sphere.json().error).toBe("sphere_not_found");
    expect(sphere.body).not.toContain(PHRASE);

    const chat = await buildApp({ logger: false }).inject({
      method: "POST",
      url: "/assistant/chat",
      payload: { message: "   " },
    });
    expect(chat.statusCode).toBe(400);
    shape(chat.json());
    expect(chat.json().error).toBe("message_empty");
    expect(chat.body).not.toContain("message is empty");

    const method = await buildApp({ logger: false }).inject({ method: "DELETE", url: `/spheres/${PHRASE}` });
    expect([404, 405]).toContain(method.statusCode);
    shape(method.json());
    expect(method.body).not.toContain(PHRASE);
    expect(method.body).not.toContain("/spheres/");
  });

  it("a very deep or very wide chat body is a calm 400, not a stack overflow", async () => {
    const lines: string[] = [];
    const app = buildApp({ logger: { stream: { write(line: string) { lines.push(line); } } } });
    const hidden = JSON.stringify({ message: `  ${PHRASE}  ` });
    const json = (payload: string) => app.inject({
      method: "POST",
      url: "/assistant/chat",
      headers: { "content-type": "application/json" },
      payload,
    });

    const deepArray = await json(`${"[".repeat(5000)}${hidden}${"]".repeat(5000)}`);
    expect(deepArray.statusCode).toBe(400);
    shape(deepArray.json());
    expect(deepArray.body).not.toContain(PHRASE);
    expect(deepArray.body).not.toMatch(/Maximum call stack|trimKnownText|\/apps\/api/);

    const deep = await json(`${'{"nest":'.repeat(5000)}${hidden}${"}".repeat(5000)}`);
    expect(deep.statusCode).toBe(400);
    shape(deep.json());
    expect(deep.body).not.toContain(PHRASE);
    expect(deep.body).not.toMatch(/Maximum call stack|trimKnownText|\/apps\/api/);

    let wide = "{";
    for (let i = 0; i < 100_000; i += 1) wide += `${i === 0 ? "" : ","}"${i}":0`;
    wide += "}";
    const started = Date.now();
    const broad = await json(wide);
    const elapsed = Date.now() - started;
    expect(broad.statusCode).toBe(400);
    shape(broad.json());
    expect(broad.body).not.toMatch(/Maximum call stack|trimKnownText|\/apps\/api/);
    expect(elapsed).toBeLessThan(5_000);

    const log = lines.join("\n");
    expect(log).not.toMatch(/Maximum call stack|trimKnownText/);
    expect(log).not.toContain(PHRASE);
  });
});
