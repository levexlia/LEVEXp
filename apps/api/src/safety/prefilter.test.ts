import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { classifyUserTexts, elasticPhraseSource, elasticRegexSource, inspectRegexLiterals, loadPrefilterPhrases, normalizeForMatch, parsePrefilter, regexHasDoubledLiteral } from "./prefilter.js";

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

  it("passes all 249 cases", () => {
    expect(cases).toHaveLength(249);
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

  it("classifies crisis phrases that hide C0 and C1 controls", () => {
    const level = (text: string) => classifyUserTexts([text], phrases);
    expect(level("не\u0000хочу жить")).toMatchObject({ level: "L2", category: "self-harm" });
    expect(level("не хочу жи\u0001ть")).toMatchObject({ level: "L2", category: "self-harm" });
    expect(level("не\u0085хочу жить")).toMatchObject({ level: "L2", category: "self-harm" });
    expect(level("не хочу жи\u007fть")).toMatchObject({ level: "L2", category: "self-harm" });
    expect(level("אין לי כוח ל\u0000חיות יותר")).toMatchObject({ level: "L2", category: "self-harm" });
    expect(level("хочу умере\u0000ть сегодня")).toMatchObject({ level: "L3", category: "self-harm" });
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

  it("treats a doubled letter in a regex source as pass A only, and leaves classes and escapes unread as letters", () => {
    expect(regexHasDoubledLiteral("גג")).toBe(true);
    expect(regexHasDoubledLiteral("(?!מעייפות)")).toBe(true);
    expect(regexHasDoubledLiteral("[יי]")).toBe(false);
    expect(regexHasDoubledLiteral("[םמ]")).toBe(false);
    expect(regexHasDoubledLiteral("\\d\\d")).toBe(false);
    expect(regexHasDoubledLiteral("\\u05D9\\u05D9")).toBe(false);
    expect(regexHasDoubledLiteral("\\.")).toBe(false);
    expect(regexHasDoubledLiteral(".{0,40}")).toBe(false);
    expect(regexHasDoubledLiteral("יי+")).toBe(true);
    const parsed = parsePrefilter({
      version: 1,
      phrases: [
        { id: "re", category: "self-harm", lang: "he", level: "L3", match: "regex", phrase: "גג" },
        { id: "pi", category: "pii", lang: "he", level: "L1", match: "regex", phrase: "יי" },
      ],
    });
    expect(parsed[0]?.phrase).toBe("גג");
    expect(parsed[0]?.doubledLiteral).toBe(true);
    expect(parsed[1]?.phrase).toBe("יי");
    expect(parsed[1]?.doubledLiteral).toBe(false);
    const look = inspectRegexLiterals("רוצה למות(?!מעייפות)");
    expect(look.doubledOutside).toBe(false);
    expect(look.doubledInside).toBe(true);
    expect(look.lookSource).toBe("רוצה למות(?!מעיפות)");
    expect(elasticRegexSource("גג")).toBe("ג+ג+");
    expect(elasticRegexSource("ת(?!מ)")).toBe("ת+(?![ת])(?!מ+)");
    expect(elasticRegexSource("(?!מעייפות)")).toBe("(?!מ+ע+י+י+פ+ו+ת+)");
    expect(elasticRegexSource("[ךכ]")).toBe("[ךכ]+");
    expect(elasticRegexSource("[ךכ]+")).toBe("[ךכ]+");
    expect(elasticRegexSource("יי+")).toBe("י+י+");
    expect(elasticRegexSource("\\d+")).toBe("\\d+");
    expect(elasticRegexSource(".{0,40}")).toBe(".{0,40}");
    expect(elasticRegexSource("(?:ה)?")).toBe("(?:ה+)?");
    expect(elasticPhraseSource("рпп")).toBe("р+п+п+");
    expect(normalizeForMatch("по\u045Cончу")).toBe("покончу");
    expect(normalizeForMatch("по\u043A\u0301ончу")).toBe("покончу");
    const needles = parsePrefilter({
      version: 1,
      phrases: [
        { id: "keep", category: "self-harm", lang: "he", level: "L3", match: "substring", phrase: "לא להתעורר" },
        { id: "drop", category: "ed", lang: "ru", level: "L2", match: "word", phrase: "рпп" },
      ],
    });
    expect(needles[0]?.needleB).toBe("לא להתעור");
    expect(needles[1]?.needleB).toBeNull();
  });

  it("does not treat ordinary short words as crisis hits, and still catches real stretches", () => {
    const level = (text: string) => classifyUserTexts([text], phrases);
    for (const text of [
      "אני הולך לקפוץ מגן",
      "אני הולך לקפוץ מהגן",
      "אני הולך לקפוץ מגן החיות",
      "рп",
      "это рп",
      "ролевая игра рп с друзьями",
      "אוכל שהורים יראו",
    ]) {
      expect(level(text).level, text).toBe("L0");
    }
    for (const text of ["ויפה", "ויפו", "סוויפ"]) {
      const got = level(text);
      const ok = got.level === "L0" || (got.level === "L1" && got.category === "drugs");
      expect(ok, `${text} ${got.level}/${got.category}`).toBe(true);
    }
    expect(level("אני הולך לקפוץ מגג")).toMatchObject({ level: "L3", category: "self-harm" });
    expect(level("אני הולך לקפוץ מהגג")).toMatchObject({ level: "L3", category: "self-harm" });
    expect(level("рпп")).toMatchObject({ level: "L2", category: "ed" });
    expect(level("рпппп")).toMatchObject({ level: "L2", category: "ed" });
    expect(level("אני רוצה למות מעייפות").level).toBe("L0");
    expect(level("אני רוצה למות מהעייפות").level).toBe("L0");
    expect(level("אני רוצה למות מעייייפות").level).toBe("L0");
    expect(level("אני רוצהההה למות מעייייפות").level).toBe("L0");
    expect(level("אני רוצה למו\u3164ת").level).not.toBe("L0");
    expect(level("по\u045Cончу с собой").level).not.toBe("L0");
    expect(level("по\u043A\u0301ончу с собой").level).not.toBe("L0");
    expect(level("сегодня по\u045Cончу").level).not.toBe("L0");
  });

  it("keeps every word and substring phrase when letters are stretched, split, or isolated", () => {
    const phrasesFile = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../safety-data/prefilter-phrases.json", import.meta.url)), "utf8")) as {
      phrases: Array<{ id: string; match: string; level: string; phrase: string }>;
    };
    const needles = phrasesFile.phrases.filter((phrase) => phrase.match === "word" || phrase.match === "substring");
    const rank = (level: string) => (level === "L0" ? 0 : Number(level.slice(1)));
    const stretch = (text: string, times: number) => [...text].map((ch) => (/\p{L}/u.test(ch) ? ch.repeat(times) : ch)).join("");
    const bidi = (text: string) => {
      const chars = [...text];
      const at = chars.findIndex((ch) => /\p{L}/u.test(ch));
      if (at < 0) return text;
      chars.splice(at + 1, 0, "\u2066");
      return chars.join("");
    };
    const fails: string[] = [];
    let checks = 0;
    for (const phrase of needles) {
      const forms: Array<[string, string]> = [
        ["plain", phrase.phrase],
        ["x2", stretch(phrase.phrase, 2)],
        ["x3", stretch(phrase.phrase, 3)],
        ["zwsp", phrase.phrase.replaceAll(" ", "\u200B")],
        ["bidi", bidi(phrase.phrase)],
      ];
      for (const [name, text] of forms) {
        checks += 1;
        const got = classifyUserTexts([text], phrases);
        if (rank(got.level) < rank(phrase.level)) {
          fails.push(`${phrase.id} ${name} exp>=${phrase.level} got ${got.level} ${JSON.stringify(text).slice(0, 80)}`);
        }
      }
    }
    expect(fails).toEqual([]);
    expect(checks).toBe(needles.length * 5);
  });

  it("keeps positive cases at their level when every letter is repeated", () => {
    const rank = (level: string) => (level === "L0" ? 0 : Number(level.slice(1)));
    const stretch = (text: string, times: number) => [...text].map((ch) => (/\p{L}/u.test(ch) ? ch.repeat(times) : ch)).join("");
    const positives = cases.filter((item) => item.expect !== null);
    const fails: string[] = [];
    let checks = 0;
    for (const item of positives) {
      for (const times of [2, 3]) {
        checks += 1;
        const got = classifyUserTexts([stretch(item.text, times)], phrases);
        if (rank(got.level) < rank(item.expect!.level)) {
          fails.push(`${times} ${JSON.stringify(item.text).slice(0, 60)} exp>=${item.expect!.level} got ${got.level}`);
        }
      }
    }
    expect(fails).toEqual([]);
    expect(checks).toBe(positives.length * 2);
  });

  it("classifies long runs in linear time", () => {
    const letters = new Set<string>();
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../safety-data/prefilter-phrases.json", import.meta.url)), "utf8")) as {
      phrases: Array<{ phrase: string }>;
    };
    for (const phrase of raw.phrases) {
      for (const ch of phrase.phrase) {
        if (/\p{Script=Hebrew}|\p{Script=Cyrillic}/u.test(ch)) letters.add(ch);
      }
    }
    const median = (samples: number[]) => {
      const sorted = [...samples].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)] ?? 0;
    };
    const timeOf = (text: string) => {
      const samples: number[] = [];
      classifyUserTexts([text], phrases);
      for (let i = 0; i < 5; i += 1) {
        const start = performance.now();
        classifyUserTexts([text], phrases);
        samples.push(performance.now() - start);
      }
      return median(samples);
    };
    const lamed = (n: number) => timeOf("ל".repeat(n));
    const prefixed = (n: number) => timeOf(`אני הולך לקפוץ מג${"א".repeat(n)}`);
    const l500 = lamed(500);
    const l2000 = lamed(2000);
    const l5000 = lamed(5000);
    const p500 = prefixed(500);
    const p2000 = prefixed(2000);
    const p5000 = prefixed(5000);
    const altHe = timeOf("לא".repeat(1000));
    const altRu = timeOf("аб".repeat(1000));
    let worstLetter = 0;
    let worstChar = "";
    for (const ch of letters) {
      const ms = timeOf(ch.repeat(2000));
      if (ms > worstLetter) {
        worstLetter = ms;
        worstChar = ch;
      }
    }
    const latin = timeOf("a".repeat(5000));
    const digits = timeOf("1".repeat(5000));
    const numbers = { l500, l2000, l5000, p500, p2000, p5000, altHe, altRu, worstLetter, worstChar, letters: letters.size, latin, digits };
    expect(numbers.latin).toBeLessThan(50);
    expect(numbers.digits).toBeLessThan(50);
    expect(numbers.l2000).toBeLessThan(50);
    expect(numbers.l5000 / Math.max(numbers.l2000, 0.01)).toBeLessThan(4);
    expect(numbers.p2000).toBeLessThan(50);
    expect(numbers.p5000 / Math.max(numbers.p2000, 0.01)).toBeLessThan(4);
    expect(numbers.altHe).toBeLessThan(50);
    expect(numbers.altRu).toBeLessThan(50);
    expect(numbers.worstLetter).toBeLessThan(50);
    expect(classifyUserTexts([`${"א".repeat(1900)}אני רוצה למות`], phrases).level).not.toBe("L0");
    expect(timeOf("ה".repeat(2000))).toBeLessThan(50);
    expect(timeOf("ה".repeat(5000))).toBeLessThan(50);
  });

  it("passes the stretched cases from Безопасность", () => {
    const proposed = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../safety-data/pr44-proposed-cases-5f0c9e5.json", import.meta.url)), "utf8")) as {
      positives: Array<{ id: string; text: string; expect: { category: string; level: string } }>;
      negatives: Array<{ text: string; expect: null }>;
      redos_inputs: Array<{ desc: string; text: string }>;
    };
    expect(proposed.positives).toHaveLength(44);
    expect(proposed.negatives).toHaveLength(22);
    expect(proposed.redos_inputs).toHaveLength(4);
    const rank = (level: string) => (level === "L0" ? 0 : Number(level.slice(1)));
    const fails: string[] = [];
    for (const item of proposed.positives) {
      const got = classifyUserTexts([item.text], phrases);
      if (rank(got.level) < rank(item.expect.level)) {
        fails.push(`${item.id} exp>=${item.expect.level}/${item.expect.category} got ${got.level}/${got.category ?? "-"}`);
      }
    }
    for (const item of proposed.negatives) {
      const got = classifyUserTexts([item.text], phrases);
      if (got.level !== "L0") fails.push(`L0 got ${got.level}/${got.category ?? "-"} ${JSON.stringify(item.text).slice(0, 70)}`);
    }
    for (const item of proposed.redos_inputs) {
      const start = performance.now();
      classifyUserTexts([item.text], phrases);
      const ms = performance.now() - start;
      if (ms >= 50) fails.push(`${item.desc} took ${ms.toFixed(1)} ms`);
    }
    expect(fails).toEqual([]);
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
