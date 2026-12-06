// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MARK_WINDOW_DAYS,
  PIN_LIMIT_MESSAGE,
  SEED_TEMPLATES,
  SPHERE_TEMPLATES,
  marksLabel,
  noXpMessage,
  placeLockedMessage,
  xpDoneLabel,
  xpPromiseLabel,
} from "@levex/domain";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { HINT_TEXT } from "../assistant/hints";
import { Toast } from "../Controls";
import { App, PROOF_WHAT } from "../App";
import { ServerDown } from "../ServerDown";
import { AfterMission } from "../daily/AfterMission";
import { REPEAT_NOTE } from "../map/missions";
import { unlockPace } from "../map/placeSheet";
import { he } from "./he";
import { ru, type Catalog } from "./ru";
import { dailyCap, marksLine, noXpText, paceLine, pinLimit, placeLocked, xpDone, xpPromise } from "./catalog";
import { pluralCategory } from "./format";
import { HE_STATUS, heReleaseExitCode, sectionSha256, unreviewedSections } from "./heStatus";
import { FIELD_ERROR_FIELDS, FIELD_ERROR_KINDS, fieldErrorLine } from "./workshopError";
import { applyDocumentLocale, browserLocale, detectLocale, localeFromLanguages, LOCALE_STORAGE_KEY } from "./locale";
import { getLocale, setLocale } from "./useI18n";

const PLURAL_KEYS = ["one", "two", "few", "many", "other"] as const;

function leaves(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key));
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").sort();
}

function incompletePlurals(value: unknown, path = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  const missing: string[] = [];
  if (keys.includes("other") && keys.some((key) => (PLURAL_KEYS as readonly string[]).includes(key))) {
    for (const key of PLURAL_KEYS) {
      if (typeof record[key] !== "string") missing.push(path ? `${path}.${key}` : key);
    }
  }
  return [
    ...missing,
    ...Object.entries(record).flatMap(([key, child]) => incompletePlurals(child, path ? `${path}.${key}` : key)),
  ];
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("catalog", () => {
  it("has the same keys in Hebrew and Russian, and no empty strings", () => {
    const russian = leaves(ru);
    const hebrew = leaves(he);
    expect(hebrew.map(([key]) => key)).toEqual(russian.map(([key]) => key));
    for (const [key, text] of [...russian, ...hebrew]) expect(text.trim(), key).not.toBe("");
  });

  it("Russian copy matches the strings already on screen", () => {
    for (let count = 0; count <= 30; count += 1) {
      expect(marksLine(count, MARK_WINDOW_DAYS, "ru", ru)).toBe(marksLabel(count));
    }
    expect(xpPromise(false, 10, "ru", ru)).toBe(xpPromiseLabel(false, 10));
    expect(xpPromise(true, 10, "ru", ru)).toBe(xpPromiseLabel(true, 10));
    expect(xpDone(10, "ru", ru)).toBe(xpDoneLabel(10));
    expect(xpDone(0, "ru", ru)).toBe(xpDoneLabel(0));
    expect(dailyCap(5, "ru", ru)).toBe("Можно записать дело без начисления: лимит XP на сегодня исчерпан (5/5).");
    expect(pinLimit(3, "ru", ru)).toBe(PIN_LIMIT_MESSAGE);
    expect(placeLocked("workshop", 2, "ru", ru)).toBe(placeLockedMessage({ name: "Мастерская", unlockLevel: 2 }));
    expect(noXpText("daily_cap", { awardCap: 5 }, "ru", ru)).toBe(noXpMessage("daily_cap", { awardCap: 5 }));
    expect(noXpText("own_cap", { ownAwardCap: 3 }, "ru", ru)).toBe(noXpMessage("own_cap", { ownAwardCap: 3 }));
    expect(noXpText("template_already_awarded", { title: "Прогулка" }, "ru", ru)).toBe(noXpMessage("template_already_awarded", { title: "Прогулка" }));
    expect(ru.units.min).toBe("мин");
    expect(ru.proof.what).toBe(PROOF_WHAT);
    expect(ru.hints).toEqual(HINT_TEXT);
    expect(ru.sheet.repeatNote).toBe(REPEAT_NOTE);
    expect(paceLine(40, "ru", ru)).toBe(unlockPace(40));
    expect(paceLine(50, "ru", ru)).toBe(unlockPace(50));
    expect(paceLine(120, "ru", ru)).toBe(unlockPace(120));
    for (const template of [...SEED_TEMPLATES, ...SPHERE_TEMPLATES]) {
      expect(ru.templates[template.id as keyof Catalog["templates"]]).toBe(template.title);
    }
  });

  it("uses the same placeholders in both languages, and every plural has all five forms", () => {
    const russian = leaves(ru);
    const hebrew = new Map(leaves(he));
    for (const [key, text] of russian) {
      const left = placeholders(text);
      const right = placeholders(hebrew.get(key) ?? "");
      // «one» / «two» may spell the count («יום אחד», «יומיים») and omit {n}. Every other placeholder stays.
      const spelled = key.endsWith(".one") || key.endsWith(".two");
      const rest = (items: string[]) => (spelled ? items.filter((item) => item !== "n") : items);
      expect(rest(right), key).toEqual(rest(left));
    }
    expect(incompletePlurals(ru)).toEqual([]);
    expect(incompletePlurals(he)).toEqual([]);
  });

  it("keeps the existing Hebrew strings", () => {
    const frozen = new Set(["locale", "units", "header", "nav", "map", "places", "spheres", "sheet", "proof", "today", "mission", "journal", "limits", "hints", "toast", "templates"]);
    const body = leaves(he).filter(([key]) => frozen.has(key.split(".")[0] ?? "")).map(([key, text]) => `${key}\n${text}`).join("\n");
    const hash = createHash("sha256").update(body).digest("hex");
    expect(hash).toBe("c3760e8106162df0a3a3b4edbec0bea44d0a34c390aab1e348c942c39d9c5ecf");
  });

  it("picks plural forms with Intl.PluralRules", () => {
    expect(pluralCategory(1, "ru")).toBe("one");
    expect(pluralCategory(2, "ru")).toBe("few");
    expect(pluralCategory(5, "ru")).toBe("many");
    expect(pluralCategory(21, "ru")).toBe("one");
    expect(marksLine(1, 7, "ru", ru)).toBe("1 день с отметками из 7");
    expect(marksLine(2, 7, "ru", ru)).toBe("2 дня с отметками из 7");
    expect(marksLine(5, 7, "ru", ru)).toBe("5 дней с отметками из 7");
    expect(pluralCategory(1, "he")).toBe("one");
    expect(pluralCategory(2, "he")).toBe("two");
    expect(pluralCategory(5, "he")).toBe("other");
    expect(marksLine(1, 7, "he", he)).toBe("יום אחד עם סימונים מתוך 7");
    expect(marksLine(2, 7, "he", he)).toBe("יומיים עם סימונים מתוך 7");
    expect(marksLine(5, 7, "he", he)).toBe("5 ימים עם סימונים מתוך 7");
  });

  it("defaults to Hebrew only when the browser language starts with he", () => {
    expect(browserLocale("he")).toBe("he");
    expect(browserLocale("he-IL")).toBe("he");
    expect(browserLocale("ru-RU")).toBe("ru");
    expect(browserLocale("en-US")).toBe("ru");
    expect(browserLocale("")).toBe("ru");
  });

  it("reads languages in order, maps iw to he, and stays Russian when neither language is listed", () => {
    expect(localeFromLanguages(["en-US", "he-IL"])).toBe("he");
    expect(localeFromLanguages(["ru", "he"])).toBe("ru");
    expect(localeFromLanguages(["iw"])).toBe("he");
    expect(localeFromLanguages(["iw-IL", "en"])).toBe("he");
    expect(localeFromLanguages(["fr", "de"])).toBe("ru");
    expect(localeFromLanguages([])).toBe("ru");
  });

  it("keeps a saved choice ahead of the browser list", () => {
    const storage = { getItem: () => "he" };
    expect(detectLocale("en-US", storage)).toBe("he");
    expect(detectLocale(undefined, { getItem: () => "ru" })).toBe("ru");
    expect(detectLocale("iw", { getItem: () => null })).toBe("he");
  });
});

describe("workshop Hebrew errors and export labels", () => {
  it("names the field in every Hebrew field error and keeps export labels free of Cyrillic", () => {
    for (const field of FIELD_ERROR_FIELDS) {
      for (const kind of FIELD_ERROR_KINDS) {
        const line = fieldErrorLine(he, field, kind, "he");
        expect(line, `${field}.${kind}`).toContain(he.workshop.fields[field]);
      }
    }
    for (const label of Object.values(he.workshop.exportLabels)) expect(label).not.toMatch(/[А-Яа-яЁё]/);
  });
});

describe("Hebrew review marks", () => {
  it("marks every catalog section and does not treat a draft as reviewed", () => {
    expect(Object.keys(HE_STATUS).sort()).toEqual(Object.keys(ru).sort());
    expect(unreviewedSections().length).toBeGreaterThan(0);
    expect(heReleaseExitCode({ LEVEX_RELEASE: "1" })).toBe(1);
    expect(heReleaseExitCode({})).toBe(0);
    const body = { label: "שפה" };
    const hash = sectionSha256(body);
    expect(unreviewedSections({ locale: { reviewed: "not-the-text" } }, { locale: body })).toEqual(["locale"]);
    expect(unreviewedSections({ locale: { reviewed: hash } }, { locale: body })).toEqual([]);
    expect(heReleaseExitCode({ LEVEX_RELEASE: "1" }, { locale: { reviewed: hash } }, { locale: body })).toBe(0);
  });
});

describe("locale on the page", () => {
  beforeEach(() => {
    localStorage.clear();
    applyDocumentLocale("ru");
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const player = {
        id: "p1",
        nickname: "Игрок",
        avatarConfig: DEFAULT_AVATAR_CONFIG,
        progress: { xp: 50, level: 1, xpBySphere: { health: 50 } },
        today: { day: "2026-11-24", awarded: 1, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
      };
      const goals = [
        { id: "walk", title: "Утренняя прогулка 20 мин", sphere: "health", xpReward: 10, status: "open" },
        { id: "read", title: "Прочитать 10 страниц", sphere: "mind", xpReward: 10, status: "open" },
      ];
      if (url === "/player") return json(player);
      if (url === "/goals") return json(goals);
      if (url === "/room") return json({ placements: [] });
      return json({ error: "no" }, 404);
    }));
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    setLocale("ru");
    applyDocumentLocale("ru");
    vi.unstubAllGlobals();
  });

  it("keeps Russian, including plurals, when the browser is not Hebrew", async () => {
    expect(getLocale()).toBe("ru");
    render(<App />);
    expect(await screen.findByText("0 дней с отметками из 7")).toBeTruthy();
    expect(document.documentElement.lang).toBe("ru");
    expect(document.documentElement.dir).toBe("ltr");
    const today = screen.getByRole("complementary", { name: "Сегодня" });
    expect(within(today).getByRole("button", { name: "Начать: Утренняя прогулка 20 мин" })).toBeTruthy();
    expect(within(today).getByRole("button", { name: "Выполнить: Утренняя прогулка 20 мин" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Дом: сейчас здесь" })).toBeTruthy();
  });

  it("switching locale sets html lang and dir, and the header, Сегодня and map names follow", async () => {
    render(<App />);
    await screen.findByText("0 дней с отметками из 7");
    fireEvent.change(screen.getByRole("combobox", { name: "Язык" }), { target: { value: "he" } });
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("he");
    expect(document.documentElement.lang).toBe("he");
    expect(document.documentElement.dir).toBe("rtl");
    expect(screen.getByText("0 ימים עם סימונים מתוך 7")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "ניווט" }).textContent).toContain("מפה");
    const today = screen.getByRole("complementary", { name: "היום" });
    expect(today.textContent).toContain("הושלמו היום");
    expect(today.textContent).toContain("זמינות");
    expect(within(today).getByRole("button", { name: "להתחיל: הליכת בוקר של 20 דקות" })).toBeTruthy();
    expect(within(today).getByRole("button", { name: "לבצע: הליכת בוקר של 20 דקות" })).toBeTruthy();
    expect(today.textContent).toContain("+10 XP");
    expect(screen.getByRole("button", { name: "בית: כאן עכשיו" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "מרכז לימוד: פתוח" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Proof" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "שפה" }), { target: { value: "ru" } });
    expect(document.documentElement.lang).toBe("ru");
    expect(document.documentElement.dir).toBe("ltr");
    expect(screen.getByText("0 дней с отметками из 7")).toBeTruthy();
  });

  it("keeps untranslated Russian blocks left-to-right while Hebrew is the page language", async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, "he");
    render(<App />);
    await screen.findByText("0 ימים עם סימונים מתוך 7");
    expect(document.documentElement.dir).toBe("rtl");
    fireEvent.click(screen.getByRole("button", { name: "עוזר: לפתוח שיחה" }));
    const chat = await screen.findByRole("dialog", { name: "ИИ-помощник" });
    expect(chat.getAttribute("lang")).toBe("ru");
    expect(chat.getAttribute("dir")).toBe("ltr");
    expect(chat.querySelector(".lx-msg__b")?.getAttribute("dir")).toBe("auto");
    fireEvent.click(screen.getByRole("button", { name: "משימות" }));
    const missions = screen.getByRole("region", { name: "Миссии" });
    expect(missions.getAttribute("lang")).toBe("ru");
    expect(missions.getAttribute("dir")).toBe("ltr");
    expect(missions.querySelector(".mission__ttl")?.getAttribute("dir")).toBe("auto");
    fireEvent.click(screen.getByRole("button", { name: "פרופיל" }));
    const week = await screen.findByRole("region", { name: "Журнал недели" });
    expect(week.getAttribute("lang")).toBe("ru");
    expect(week.getAttribute("dir")).toBe("ltr");
  });
});

describe("«Как прошло?» XP stays left-to-right", () => {
  it("isolates +N XP and marks the Russian sheet", () => {
    document.documentElement.dir = "rtl";
    render(
      <AfterMission
        info={{ goal: { id: "g", title: "Прогулка 20 мин", sphere: "health", xpReward: 10, status: "done" }, awarded: true, gained: 10, canRepeat: false }}
        busy={false}
        onRepeat={async () => null}
        onUndoRepeat={async () => false}
        onReflect={async () => false}
        onClose={() => {}}
      />,
    );
    const sheet = screen.getByRole("dialog", { name: "«Прогулка 20 мин» выполнена" });
    expect(sheet.querySelector(".after__result bdi")?.getAttribute("dir")).toBe("ltr");
    expect(sheet.querySelector(".after__result")?.textContent).toBe("+10 XP");
  });
});

describe("Hebrew type and RTL css", () => {
  const rtl = readFileSync(join(process.cwd(), "apps/web/src/theme/rtl.css"), "utf8");
  const pro = readFileSync(join(process.cwd(), "apps/web/src/theme/levex-pro.css"), "utf8");

  it("uses Rubik only for Hebrew, and keeps Inter for Russian", () => {
    expect(rtl).toContain('font-family: "Rubik"');
    expect(rtl).toContain('url("/art/scene20/fonts/Rubik-Variable.woff2")');
    expect(rtl).toContain("font-display: swap");
    expect(rtl).toMatch(/html:lang\(he\)[\s\S]*--lx-font-text: "Rubik"/);
    expect(rtl).toMatch(/html:lang\(he\)[\s\S]*--lx-font-display: "Rubik"/);
    expect(rtl).toContain('font-family: "Tektur"');
    expect(pro).toMatch(/--lx-font-text: "Inter",/);
    expect(pro).not.toContain("Rubik");
  });

  it("raises Hebrew meta and captions to 14px and leaves the Russian tokens", () => {
    expect(rtl).toMatch(/html:lang\(he\)[\s\S]*--lx-fs-meta: 14px;/);
    expect(rtl).toMatch(/html:lang\(he\)[\s\S]*--lx-fs-caption: 14px;/);
    expect(rtl).toContain(":lang(he) .mission__meta");
    expect(rtl).toContain("font-size: 14px");
    expect(pro).toMatch(/--lx-fs-meta: 13px;/);
    expect(pro).toMatch(/--lx-fs-caption: 12px;/);
  });

  it("keeps the desktop chat in the column beside the nav, with no phone-only patch", () => {
    const desktop = rtl.indexOf("@media (min-width: 1024px)");
    const phone = rtl.slice(0, desktop);
    expect(phone).not.toMatch(/\.lx-chat/);
    const desk = rtl.slice(desktop);
    expect(desk).toMatch(/\[dir="rtl"\] \.lx-chat \{[^}]*left:\s*calc\(50% - var\(--lx-nav-w\) \/ 2\)/);
    expect(desk).toMatch(/\[dir="rtl"\] \.lx-chat \{[^}]*right:\s*auto/);
  });
});

describe("server-down screen", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    setLocale("ru");
  });

  it("stays Russian left-to-right and still offers the language switch", () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, "he");
    render(<ServerDown busy={false} failedAgain={false} onRetry={() => {}} onHelp={() => {}} />);
    const panel = screen.getByRole("region", { name: "Сервер игры не отвечает" });
    expect(panel.getAttribute("lang")).toBe("ru");
    expect(panel.getAttribute("dir")).toBe("ltr");
    expect(screen.getByRole("combobox", { name: "שפה" })).toBeTruthy();
  });
});

describe("mixed toast", () => {
  afterEach(() => cleanup());

  it("isolates +N XP and the mission title without changing the sentence", () => {
    const text = "+10 XP · «25 דקות על משימה חשובה» הושלמה";
    render(<Toast toast={{ id: 1, text }} onDone={() => {}} />);
    const line = document.querySelector(".toast__text");
    expect(line?.textContent).toBe(text);
    expect(line?.getAttribute("dir")).toBe("rtl");
    const marks = [...document.querySelectorAll(".toast__text bdi")];
    expect(marks.map((node) => node.textContent)).toEqual(["+10 XP", "25 דקות על משימה חשובה"]);
    expect(marks[0]?.getAttribute("dir")).toBe("ltr");
    expect(marks[1]?.textContent).not.toBe("25");
  });
});
