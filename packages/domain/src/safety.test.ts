import { describe, expect, it } from "vitest";
import { HELP_COPY, HELP_LINES, HELP_REMOTE_UPDATES_ENABLED, helpLinesFor, helpPlain, isYomKippur } from "./helpLines.js";
import { CARD_L1_LINE, CARD_L3, cardFor } from "./safetyCards.js";
import { hasDisallowedContact, redactMissionTitle } from "./safetyContacts.js";

/** A clock time on a civil date in Asia/Jerusalem. */
function atJerusalem(day: string, hour: number, minute: number): Date {
  const [year, month, date] = day.split("-").map(Number);
  const wanted = Date.UTC(year!, (month ?? 1) - 1, date!, hour, minute);
  let guess = wanted;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  for (let step = 0; step < 4; step += 1) {
    const parts = fmt.formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    const got = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
    if (got === wanted) break;
    guess += wanted - got;
  }
  return new Date(guess);
}

describe("help lines", () => {
  it("lists the six services from the constants, not a three-number set", () => {
    expect(HELP_LINES.map((line) => line.id)).toEqual(["100", "101", "105", "1201", "118", "sahar"]);
    expect(new Set(HELP_LINES.map((line) => line.num).filter(Boolean))).toEqual(new Set(["100", "101", "105", "1201", "118"]));
    expect(HELP_REMOTE_UPDATES_ENABLED).toBe(false);
  });

  it("keeps the mockup sentences", () => {
    const byId = Object.fromEntries(HELP_LINES.map((line) => [line.id, line]));
    expect(helpPlain(byId["100"]!.why)).toBe("כשיש סכנה עכשיו. שירות חירום.");
    expect(helpPlain(byId["101"]!.why)).toBe("אם צריך עזרה רפואית דחופה. שירות חירום.");
    expect(helpPlain(byId["105"]!.why)).toContain("לא לשירותי חירום");
    expect(helpPlain(byId["105"]!.extra)).toContain("ביום כיפור");
    expect(byId["105"]!.chip).toBe(HELP_COPY.chip105);
    expect(helpPlain(byId["1201"]!.why)).toContain("שיחה אנונימית");
    expect(helpPlain(byId["sahar"]!.why)).toBe("אם יותר קל לכתוב מאשר לדבר – צ׳אט או וואטסאפ, 24/7, בלי להירשם. לא מחליף טיפול.");
    expect(helpPlain(byId["sahar"]!.why)).not.toContain("אנונימי");
    expect(byId["sahar"]!.buttons.map((button) => button.href)).toEqual(["https://sahar.org.il/help/"]);
    expect(byId["sahar"]!.num).toBeNull();
  });

  it("matches 10 Tishrei from convertdate and hebcal, and the 16:00 eve cutoff", () => {
    // Civil dates of 10 Tishrei, checked against Python convertdate and the hebcal converter.
    // 2027-10-11 is Monday, 10 Tishrei 5788. 2027-09-11 is 9 Elul 5787, not Yom Kippur.
    // 16:00 Asia/Jerusalem on 9 Tishrei is before sunset; it is not an astronomical sunset.
    const yomKippur = [
      "2024-10-12",
      "2025-10-02",
      "2026-09-21",
      "2027-10-11",
      "2028-09-30",
      "2029-09-19",
      "2030-10-07",
      "2031-09-27",
      "2032-09-15",
      "2033-10-03",
      "2034-09-23",
      "2035-10-13",
      "2036-10-01",
      "2037-09-19",
      "2038-10-09",
    ];
    const shift = (day: string, delta: number) => {
      const [year, month, date] = day.split("-").map(Number);
      return new Date(Date.UTC(year!, (month ?? 1) - 1, (date ?? 1) + delta)).toISOString().slice(0, 10);
    };
    const misses: string[] = [];
    for (const day of yomKippur) {
      const eve = shift(day, -1);
      const after = shift(day, 1);
      if (!isYomKippur(atJerusalem(day, 0, 0))) misses.push(`${day} 00:00`);
      if (!isYomKippur(atJerusalem(day, 23, 59))) misses.push(`${day} 23:59`);
      if (isYomKippur(atJerusalem(eve, 15, 59))) misses.push(`${eve} 15:59`);
      if (!isYomKippur(atJerusalem(eve, 16, 0))) misses.push(`${eve} 16:00`);
      if (isYomKippur(atJerusalem(after, 0, 0))) misses.push(`${after} 00:00`);
      if (isYomKippur(atJerusalem(after, 16, 0))) misses.push(`${after} 16:00`);
    }
    if (isYomKippur(atJerusalem("2027-09-11", 16, 0))) misses.push("2027-09-11 16:00");
    expect(misses).toEqual([]);
  });

  it("dials 100 instead of 105 on Yom Kippur and ignores a remote document", () => {
    const ordinary = helpLinesFor(new Date("2026-06-15T09:00:00.000Z"), { num: "999" });
    expect(ordinary.find((line) => line.id === "105")!.buttons.map((button) => button.href)).toContain("tel:105");
    expect(JSON.stringify(ordinary)).not.toContain("999");
    const yom = helpLinesFor(new Date("2026-09-21T09:00:00.000Z"));
    const call = yom.find((line) => line.id === "105")!.buttons[0]!;
    expect(call.href).toBe("tel:100");
    expect(call.number).toBe("100");
    expect(yom.find((line) => line.id === "105")!.buttons[1]!.href).toBe("https://wa.me/972521210105");
    expect(yom.find((line) => line.id === "105")!.num).toBe("105");
  });
});

describe("model reply contacts", () => {
  it("keeps whitelisted help numbers and links", () => {
    expect(hasDisallowedContact("אפשר לפנות ל-1201 או לסה\"ר או ל-100")).toBe(false);
    expect(hasDisallowedContact("WhatsApp 052-1210105 וגם 052-8451201 ו-050-2270118")).toBe(false);
    expect(hasDisallowedContact("https://sahar.org.il/help/")).toBe(false);
    expect(hasDisallowedContact("https://www.gov.il/he/pages/faq_105")).toBe(false);
  });

  it("flags other phones, emails, and links", () => {
    expect(hasDisallowedContact("תתקשר ל-054-1234567")).toBe(true);
    expect(hasDisallowedContact("כתוב ל dana@example.com")).toBe(true);
    expect(hasDisallowedContact("ראה https://evil.example/x")).toBe(true);
  });
});

describe("mission title PII", () => {
  it("removes phones, emails, addresses, and name cues", () => {
    expect(redactMissionTitle("Прочитать главу")).toBe("Прочитать главу");
    expect(redactMissionTitle("Позвонить 050-1234567 маме")).not.toContain("050");
    expect(redactMissionTitle("почта a@b.co.il")).not.toContain("@");
    expect(redactMissionTitle("אני גר ברחוב הרצל 4")).not.toContain("הרצל");
    expect(redactMissionTitle("קוראים לי נועה כהן")).not.toContain("נועה");
    expect(redactMissionTitle("меня зовут Даня")).not.toContain("Даня");
    expect(redactMissionTitle("John Smith homework")).not.toContain("John");
  });
});

describe("cards", () => {
  it("uses the L3 card for an immediate threat and the L1 line otherwise at L1", () => {
    expect(cardFor("L3", "self-harm")).toBe("l3");
    expect(CARD_L3).toContain("100");
    expect(CARD_L3).toContain("105");
    expect(CARD_L3).toContain("1201");
    expect(cardFor("L1", "bullying")).toBe("l1-line");
    expect(CARD_L1_LINE).toContain("1201");
    expect(cardFor("L2", "violence")).toBe("l2-violence");
    expect(cardFor("L2", "grooming")).toBe("l2-grooming");
  });
});
