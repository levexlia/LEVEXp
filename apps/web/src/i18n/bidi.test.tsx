// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Toast } from "../Controls";
import { WeekJournal } from "../journal/Journal";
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

describe("phone toast clears the 0/200 counter", () => {
  it("adds bottom padding on the after-mission sheet at the same width the toast sits above the tab bar", () => {
    const blocks = [...proCss.matchAll(/@media \(max-width: 959px\) \{([\s\S]*?)\n\}/g)].map((match) => match[1] ?? "");
    const toast = blocks.find((block) => block.includes(".toast-live")) ?? "";
    const gap = blocks.find((block) => block.includes(".after")) ?? "";
    expect(toast).toMatch(/bottom:\s*calc\(68px \+ 12px \+ env\(safe-area-inset-bottom\)\)/);
    expect(gap).toMatch(/\.after > \.lx-sheet__in\s*\{[^}]*padding-bottom:\s*calc\(68px \+ 12px \+ 6rem \+ env\(safe-area-inset-bottom\)\)/);
  });
});
