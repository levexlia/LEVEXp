import { describe, expect, it } from "vitest";
import { HELP_COPY, HELP_LINES, HELP_REMOTE_UPDATES_ENABLED, helpLinesFor, helpPlain, isYomKippur } from "./helpLines.js";
import { CARD_L1_LINE, CARD_L3, cardFor } from "./safetyCards.js";
import { hasDisallowedContact, redactMissionTitle } from "./safetyContacts.js";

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

  it("dials 100 instead of 105 on Yom Kippur and ignores a remote document", () => {
    expect(isYomKippur(new Date("2026-09-21T09:00:00.000Z"))).toBe(true);
    expect(isYomKippur(new Date("2026-06-15T09:00:00.000Z"))).toBe(false);
    expect(isYomKippur(new Date("2024-10-12T09:00:00.000Z"))).toBe(true);
    expect(isYomKippur(new Date("2028-09-30T09:00:00.000Z"))).toBe(true);
    const ordinary = helpLinesFor(new Date("2026-06-15T09:00:00.000Z"), { num: "999" });
    expect(ordinary.find((line) => line.id === "105")!.buttons.map((button) => button.href)).toContain("tel:105");
    expect(JSON.stringify(ordinary)).not.toContain("999");
    const yom = helpLinesFor(new Date("2026-09-21T09:00:00.000Z"));
    const call = yom.find((line) => line.id === "105")!.buttons[0]!;
    expect(call.href).toBe("tel:100");
    expect(call.number).toBe("100");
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
