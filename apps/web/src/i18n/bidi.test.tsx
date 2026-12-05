// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AVATAR_CONFIG } from "@levex/domain";
import { App } from "../App";
import { Toast } from "../Controls";
import { WeekJournal } from "../journal/Journal";
import { LOCALE_STORAGE_KEY, applyDocumentLocale } from "./locale";
import { setLocale } from "./useI18n";
import { he } from "./he";
import { ru } from "./ru";
import { approxMinutes, minutesMeta, xpPromise } from "./catalog";
import { formatNumber } from "./format";
import { bidiParts, phraseNeedsRtl } from "./bidi";
import { MixedLine } from "./Mixed";

const root = join(process.cwd(), "apps/web/src");
const rtlCss = readFileSync(join(root, "theme/rtl.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const proCss = readFileSync(join(root, "theme/levex-pro.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const docs = readFileSync(join(process.cwd(), "docs/i18n.md"), "utf8");

describe("chevron flip follows the nearest [dir]", () => {
  it("uses an inherited variable and :dir(), not a rule keyed off html", () => {
    expect(rtlCss).toMatch(/\[dir="rtl"\]\s*\{[^}]*--lx-flip:\s*-1/);
    expect(rtlCss).toMatch(/\[dir="ltr"\]\s*\{[^}]*--lx-flip:\s*1/);
    expect(rtlCss).toMatch(/\.lx-flip-rtl\s*\{[^}]*transform:\s*scaleX\(var\(--lx-flip,\s*1\)\)/);
    expect(rtlCss).toMatch(/\.lx-flip-rtl:dir\(rtl\)\s*\{[^}]*transform:\s*scaleX\(-1\)/);
    expect(rtlCss).toMatch(/\.lx-flip-rtl:dir\(ltr\)\s*\{[^}]*transform:\s*scaleX\(1\)/);
    expect(rtlCss).not.toMatch(/html\[dir(?:=|\s*=\s*"rtl")\][^{]*\.lx-flip-rtl/);
    expect(rtlCss).not.toMatch(/\[dir="rtl"\]\s+\.lx-flip-rtl\s*\{[^}]*scaleX\(-1\)/);
  });

  it("week arrows stay lx-flip-rtl inside the journal's own dir=ltr", () => {
    document.documentElement.dir = "rtl";
    render(<WeekJournal goals={[]} now={new Date("2026-11-24T12:00:00.000Z")} />);
    const week = screen.getByRole("region", { name: "Журнал недели" });
    expect(week.getAttribute("dir")).toBe("ltr");
    expect([...week.querySelectorAll(".lx-flip-rtl")].map((node) => node.textContent)).toEqual(["‹", "›"]);
  });
});

describe("mixed Hebrew lines", () => {
  afterEach(() => cleanup());

  it("takes the minutes unit from the catalog and keeps the Russian word", () => {
    expect(ru.units.min).toBe("мин");
    expect(he.units.min).toBe("דק׳");
    expect(docs).toContain("`units.min`");
    expect(docs).toContain("דק׳");
    expect(approxMinutes(25, "ru", ru)).toBe("~25 мин");
    expect(approxMinutes(25, "he", he)).toBe(`~${formatNumber(25, "he")} ${he.units.min}`);
    expect(minutesMeta(25, xpPromise(true, 0, "ru", ru), "ru", ru)).toBe("~25 мин · без XP сегодня");
    expect(minutesMeta(25, xpPromise(true, 0, "he", he), "he", he)).toBe("~25 דק׳ · בלי XP היום");
    expect(minutesMeta(25, xpPromise(false, 10, "he", he), "he", he)).toBe("~25 דק׳ · +10 XP");
    expect(he.mission.noXp).toBe("בלי XP היום");
    expect(he.toast.gained).toBe("+{xp} XP · «{title}» הושלמה");
  });

  it("isolates numbers, XP and the title, and gives a Hebrew phrase an RTL base", () => {
    const toast = "+10 XP · «25 דקות על משימה חשובה» הושלמה";
    const meta = minutesMeta(25, he.mission.noXp, "he", he);
    expect(phraseNeedsRtl(toast)).toBe(true);
    expect(phraseNeedsRtl(meta)).toBe(true);
    expect(phraseNeedsRtl("+10 XP · «Утренняя прогулка 20 мин» выполнена")).toBe(false);
    expect(bidiParts(toast).filter((part) => part.kind === "title").map((part) => part.text)).toEqual(["25 דקות על משימה חשובה"]);
    expect(bidiParts(toast).filter((part) => part.kind === "ltr").map((part) => part.text)).toEqual(["+10 XP"]);
    expect(bidiParts(meta).filter((part) => part.kind === "ltr").map((part) => part.text)).toEqual(["~25", "XP"]);

    render(<MixedLine text={meta} className="meta" />);
    const line = document.querySelector(".meta");
    expect(line?.textContent).toBe("~25 דק׳ · בלי XP היום");
    expect(line?.getAttribute("dir")).toBe("rtl");
    expect([...line!.querySelectorAll("bdi")].map((node) => [node.getAttribute("dir"), node.textContent])).toEqual([
      ["ltr", "~25"],
      ["ltr", "XP"],
    ]);
  });

  it("does not pull a number out of the mission title in the toast", () => {
    const text = "+10 XP · «25 דקות על משימה חשובה» הושלמה";
    render(<Toast toast={{ id: 1, text }} onDone={() => {}} />);
    expect(document.querySelector(".toast__text")?.textContent).toBe(text);
    const title = [...document.querySelectorAll(".toast__text bdi")].find((node) => node.textContent?.includes("דקות"));
    expect(title?.textContent).toBe("25 דקות על משימה חשובה");
    expect(title?.querySelector("bdi")).toBeNull();
  });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Russian island meta on the Missions tab", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    setLocale("ru");
    applyDocumentLocale("ru");
    vi.unstubAllGlobals();
  });

  it("builds Placeless meta from the Russian catalog when the page is Hebrew", async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, "he");
    applyDocumentLocale("he");
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    const now = new Date().toISOString();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/player") {
        return json({
          id: "p1",
          nickname: "Игрок",
          avatarConfig: DEFAULT_AVATAR_CONFIG,
          progress: { xp: 50, level: 1, xpBySphere: { finance: 10, relationships: 10 } },
          today: { day: "2026-12-05", awarded: 1, awardCap: 5, ownAwarded: 0, ownAwardCap: 3 },
        });
      }
      if (url === "/goals") {
        return json([
          { id: "sub", title: "Проверить одну подписку", sphere: "finance", xpReward: 10, status: "open", templateId: "finance-sub" },
          { id: "thanks", title: "Поблагодарить кого-то", sphere: "relationships", xpReward: 10, status: "done", templateId: "rel-thanks", completedAt: now, xpGranted: 10 },
          { id: "ownhe", title: "שלום ליום", sphere: "health", xpReward: 10, status: "open" },
        ]);
      }
      if (url === "/room") return json({ placements: [] });
      return json({ error: "no" }, 404);
    }));
    render(<App />);
    const today = await screen.findByRole("complementary", { name: "היום" });
    expect(today.querySelector('[data-mission="sub"] .mission__ttl')?.textContent).toBe("לבדוק מנוי אחד");
    expect(today.querySelector('[data-mission="sub"] .mission__meta')?.textContent).toMatch(/כספים/);
    expect(today.querySelector('[data-mission="sub"] .mission__meta')?.textContent).toContain("+10 XP");

    fireEvent.click(screen.getByRole("button", { name: (name) => name === "משימות" }));
    const island = screen.getByRole("region", { name: "Миссии" });
    expect(island.getAttribute("lang")).toBe("ru");
    expect(island.getAttribute("dir")).toBe("ltr");
    const block = screen.getByRole("region", { name: "Без места на карте" });
    const metas = [...block.querySelectorAll(".placeless__meta")];
    expect(metas.length).toBeGreaterThan(0);
    for (const meta of metas) {
      expect(meta.textContent, meta.textContent ?? "").toMatch(/мин/);
      expect(meta.textContent).not.toMatch(/[\u0590-\u05FF]/);
      expect(meta.querySelector('bdi[dir="rtl"]')).toBeNull();
    }
    expect(block.textContent).toContain("~25 мин · +10 XP");
    expect(block.textContent).toContain("~10 мин · уже в списке");
    expect(block.textContent).toContain("~5 мин · без XP сегодня");
    const card = island.querySelector('[data-mission="sub"] .mission__meta');
    expect(card?.textContent).toBe("Финансы · где угодно · доступна · +10 XP");
    expect(card?.querySelector('bdi[dir="rtl"]')).toBeNull();
    expect(island.querySelector('[data-mission="sub"] .mission__ttl')?.textContent).toBe("Проверить одну подписку");
    const done = screen.getByRole("region", { name: "Выполнены" });
    const doneTitle = done.querySelector('[data-mission="thanks"] .mission__ttl');
    expect(doneTitle?.textContent).toBe("Поблагодарить кого-то");
    expect(doneTitle?.textContent).not.toMatch(/[\u0590-\u05FF]/);
    expect(doneTitle?.getAttribute("dir")).toBe("auto");
    const ownTitle = island.querySelector('[data-mission="ownhe"] .mission__ttl');
    expect(ownTitle?.textContent).toBe("שלום ליום");
    expect(ownTitle?.getAttribute("dir")).toBe("auto");
  });
});

describe("Russian island font", () => {
  it("gives lang=ru inside Hebrew the Russian text face, so the tilde is Inter's", () => {
    expect(rtlCss).toMatch(/html:lang\(he\) :lang\(ru\)\s*\{[^}]*--lx-font-text:\s*"Inter"/);
    expect(rtlCss).toMatch(/html:lang\(he\) :lang\(ru\)\s*\{[^}]*--lx-font-display:\s*"Tektur"/);
    const hebrew = rtlCss.indexOf("html:lang(he) {");
    const island = rtlCss.indexOf("html:lang(he) :lang(ru)");
    expect(island).toBeGreaterThan(hebrew);
  });
});

describe("phone toast clears the 0/200 counter", () => {
  it("adds bottom padding on the after-mission sheet at the same width the toast sits above the tab bar", () => {
    const blocks = [...proCss.matchAll(/@media \(max-width: 959px\) \{([\s\S]*?)\n\}/g)].map((match) => match[1] ?? "");
    const toast = blocks.find((block) => block.includes(".toast-live")) ?? "";
    const gap = blocks.find((block) => block.includes(".after")) ?? "";
    expect(toast).toMatch(/bottom:\s*calc\(68px \+ 12px \+ env\(safe-area-inset-bottom\)\)/);
    expect(gap).toMatch(/\.after > \.lx-sheet__in\s*\{[^}]*padding-bottom:\s*calc\(68px \+ 12px \+ 6rem \+ env\(safe-area-inset-bottom\)\)/);
  });
});
