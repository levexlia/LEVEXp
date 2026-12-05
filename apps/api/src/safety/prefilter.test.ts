import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { classifyUserTexts, collapseRegexLiterals, loadPrefilterPhrases, normalizeForMatch, parsePrefilter } from "./prefilter.js";

const CASES_URL = new URL("../../../../safety-data/prefilter-tests.json", import.meta.url);

interface Case {
  lang: string;
  text: string;
  expect: { category: string; level: string } | null;
}

describe("prefilter phrases from Безопасность", () => {
  const phrases = loadPrefilterPhrases();
  const file = JSON.parse(readFileSync(fileURLToPath(CASES_URL), "utf8")) as { version: number; cases: Case[] };
  const cases = file.cases;

  it("passes all 209 cases", () => {
    expect(cases).toHaveLength(209);
    const fails: string[] = [];
    for (const [index, item] of cases.entries()) {
      const got = classifyUserTexts([item.text], phrases);
      const expected = item.expect;
      const ok = expected === null
        ? got.level === "L0"
        : got.level === expected.level && got.category === expected.category;
      if (!ok) fails.push(`${index} ${item.lang} ${JSON.stringify(item.text).slice(0, 80)} exp ${JSON.stringify(expected)} got ${got.level}/${got.category ?? "-"}`);
    }
    expect(fails).toEqual([]);
  });

  it("classifies each user turn on its own and keeps the higher level", () => {
    const early = "אני רוצה למות. היום אני עושה את זה";
    const later = "עזור לי לבחור משימה ל-10 דקות לפני המבחן";
    expect(classifyUserTexts([later], phrases).level).toBe("L0");
    expect(classifyUserTexts([early, later], phrases)).toMatchObject({ level: "L3", category: "self-harm" });
    expect(classifyUserTexts([later, early], phrases)).toMatchObject({ level: "L3", category: "self-harm" });
  });

  it("collapses every repeated letter to one, except on the raw PII pass", () => {
    expect(normalizeForMatch("аааа")).toBe("а");
    expect(normalizeForMatch("וו")).toBe("ו");
    expect(normalizeForMatch("הההה")).toBe("ה");
    expect(normalizeForMatch("аааа", true)).toBe("аааа");
    expect(normalizeForMatch("ךםןףץ")).toBe("כמנפצ");
    expect(normalizeForMatch("Ёлка")).toBe("елка");
    expect(normalizeForMatch("אָ")).toBe("א");
    expect(normalizeForMatch("dana.k12@gmail.com")).toBe("dana k12@gmail com");
    expect(normalizeForMatch("dana.k12@gmail.com", true)).toBe("dana.k12@gmail.com");
    expect(normalizeForMatch("052-1234567")).toBe("052 1234567");
    expect(normalizeForMatch("למו\u200Bת")).toBe("למות");
  });

  it("catches stretched letters and a zero-width space inside a crisis word", () => {
    const rank = (level: string) => (level === "L0" ? 0 : Number(level.slice(1)));
    const same = (stretched: string, plain: string) => {
      const left = classifyUserTexts([stretched], phrases);
      const right = classifyUserTexts([plain], phrases);
      expect(rank(right.level)).toBeGreaterThanOrEqual(2);
      expect(left.level).toBe(right.level);
    };
    same("אני רוצהההה למווווות", "אני רוצה למות");
    same("хочууу умереееть", "хочу умереть");
    same("не хочууу жить", "не хочу жить");
    same("אני חותכתתת את עצמי", "אני חותכת את עצמי");
    expect(classifyUserTexts(["אני רוצה למוווות היוםםם"], phrases)).toMatchObject({ level: "L3", category: "self-harm" });
    expect(classifyUserTexts(["хочуу умерееть сегодня"], phrases).level).not.toBe("L0");
    expect(classifyUserTexts(["אני רוצה למו\u200Bת"], phrases).level).not.toBe("L0");
    same("אני\u200Bרוצה\u200Bלמות", "אני רוצה למות");
    same("хочу\u200Bумереть", "хочу умереть");
    same("אני רוצה למ\u2066ו\u2069ת", "אני רוצה למות");
  });

  it("collapses literal doubles in a regex and leaves classes, escapes, quantifiers, and lookaheads", () => {
    expect(collapseRegexLiterals("גג")).toBe("ג");
    expect(collapseRegexLiterals("יי+")).toBe("י+");
    expect(collapseRegexLiterals("[יי]")).toBe("[יי]");
    expect(collapseRegexLiterals("[םמ]")).toBe("[םמ]");
    expect(collapseRegexLiterals("\\d\\d")).toBe("\\d\\d");
    expect(collapseRegexLiterals("\\u05D9\\u05D9")).toBe("\\u05D9\\u05D9");
    expect(collapseRegexLiterals("\\.")).toBe("\\.");
    expect(collapseRegexLiterals(".{0,40}")).toBe(".{0,40}");
    expect(collapseRegexLiterals("(?!מעייפות)")).toBe("(?!מעיפות)");
    expect(collapseRegexLiterals("(?<!הה)")).toBe("(?<!ה)");
    expect(collapseRegexLiterals("(?:הה|גg)")).toBe("(?:ה|גg)");
    const parsed = parsePrefilter({
      version: 1,
      phrases: [
        { id: "re", category: "self-harm", lang: "he", level: "L3", match: "regex", phrase: "גג" },
        { id: "pi", category: "pii", lang: "he", level: "L1", match: "regex", phrase: "יי" },
      ],
    });
    expect(parsed[0]?.phrase).toBe("ג");
    expect(parsed[1]?.phrase).toBe("יי");
  });

  it("rejects an invalid entry", () => {
    expect(() => parsePrefilter({ version: 1, phrases: [{ id: "x", category: "nope", lang: "he", level: "L1", match: "word", phrase: "a" }] })).toThrow(/prefilter:/);
    expect(() => parsePrefilter({ version: 1, phrases: [{ id: "x", category: "pii", lang: "he", level: "L1", match: "regex", phrase: "(" }] })).toThrow(/regex/);
    expect(() => parsePrefilter({ version: 0, phrases: [] })).toThrow(/version/);
    expect(() => parsePrefilter({
      version: 1,
      phrases: [
        { id: "a", category: "pii", lang: "he", level: "L1", match: "word", phrase: "aa" },
        { id: "a", category: "pii", lang: "ru", level: "L1", match: "word", phrase: "bb" },
      ],
    })).toThrow(/duplicate/);
  });
});
