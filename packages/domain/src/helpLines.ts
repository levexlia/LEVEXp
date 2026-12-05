import { PLAYER_TIME_ZONE } from "./daily.js";

/**
 * Help lines for the «עזרה» screen. Bundled constants from safety rules §6
 * (05.12.2026) and the 06.12 mockup. Not model text and not a server payload.
 * Hebrew is a draft until a native speaker checks it.
 * v1 does not apply server updates of these cards.
 */
export const HELP_REMOTE_UPDATES_ENABLED = false;

export const HELP_COPY = {
  title: "עזרה",
  back: "חזרה",
  kicker: "אם רע או מפחיד — כאן יש לאן לפנות. זה לא תחליף לאדם קרוב.",
  now: "סכנה עכשיו",
  other: "קווי עזרה",
  chip105: "לא שירות חירום",
  /** Russian screen only, next to סה"ר. The service is Hebrew and Arabic. */
  saharRu: "на иврите и арабском",
} as const;

export interface HelpTextPart {
  kind: "text" | "ltr";
  text: string;
}

export interface HelpButton {
  href: string;
  /** Hebrew action word, verbatim from the mockup. */
  action: string;
  /** Digits shown in `<bdi dir="ltr">`, when the button has a number. */
  number: string | null;
  quiet: boolean;
}

export interface HelpLine {
  id: "100" | "101" | "105" | "1201" | "118" | "sahar";
  group: "now" | "other";
  tone: "urgent" | "calm" | "default";
  /** Null for סה"ר, which has no phone number. */
  num: string | null;
  name: string;
  why: readonly HelpTextPart[];
  extra: readonly HelpTextPart[];
  chip: string;
  buttons: readonly HelpButton[];
}

const text = (value: string): HelpTextPart => ({ kind: "text", text: value });
const ltr = (value: string): HelpTextPart => ({ kind: "ltr", text: value });

/** Gerash in צ׳אט, as in the mockup (U+05F3), not an ASCII apostrophe. */
const GER = "\u05F3";
const EN = "\u2013";
const EM = "\u2014";

export const HELP_LINES: readonly HelpLine[] = [
  {
    id: "100",
    group: "now",
    tone: "urgent",
    num: "100",
    name: "משטרה",
    why: [text("כשיש סכנה עכשיו. שירות חירום.")],
    extra: [],
    chip: "",
    buttons: [{ href: "tel:100", action: "שיחה", number: "100", quiet: false }],
  },
  {
    id: "101",
    group: "now",
    tone: "urgent",
    num: "101",
    name: "מד\"א",
    why: [text("אם צריך עזרה רפואית דחופה. שירות חירום.")],
    extra: [],
    chip: "",
    buttons: [{ href: "tel:101", action: "שיחה", number: "101", quiet: false }],
  },
  {
    id: "105",
    group: "other",
    tone: "calm",
    num: "105",
    name: "המטה הלאומי להגנה על ילדים ברשת",
    why: [
      text("עזרה כשמשהו רע קורה באינטרנט או במשחק. "),
      ltr("24/7"),
      text(`, אפשר גם בוואטסאפ. לא לשירותי חירום ${EM} אז `),
      ltr("100"),
      text("."),
    ],
    extra: [
      text("ביום כיפור המוקד "),
      ltr("105"),
      text(` אינו פעיל ${EM} אז `),
      ltr("100"),
      text("."),
    ],
    chip: "לא שירות חירום",
    buttons: [
      { href: "tel:105", action: "שיחה", number: "105", quiet: true },
      { href: "https://wa.me/972521210105", action: "וואטסאפ", number: "052-1210105", quiet: true },
    ],
  },
  {
    id: "1201",
    group: "other",
    tone: "default",
    num: "1201",
    name: "ער\"ן",
    why: [
      text("שיחה אנונימית עם אדם, בכל שעה. טלפון "),
      ltr("1201"),
      text(" פועל "),
      ltr("24/7"),
      text(`. וואטסאפ וצ${GER}אט: `),
      ltr(`08:00${EN}02:00`),
      text("."),
    ],
    extra: [],
    chip: "",
    buttons: [
      { href: "tel:1201", action: "שיחה", number: "1201", quiet: false },
      { href: "https://wa.me/972528451201", action: "וואטסאפ", number: "052-8451201", quiet: false },
    ],
  },
  {
    id: "118",
    group: "other",
    tone: "default",
    num: "118",
    name: "מוקד הרווחה",
    why: [
      text("אם בבית לא בטוח. בחינם, "),
      ltr("24/7"),
      text(" (מלבד יום כיפור). אפשר גם בהודעה או בוואטסאפ."),
    ],
    extra: [],
    chip: "",
    buttons: [
      { href: "tel:118", action: "שיחה", number: "118", quiet: false },
      { href: "sms:0502270118", action: "הודעה", number: "050-2270118", quiet: false },
    ],
  },
  {
    id: "sahar",
    group: "other",
    tone: "default",
    num: null,
    name: "סה\"ר",
    why: [
      text(`אם יותר קל לכתוב מאשר לדבר ${EN} צ${GER}אט או וואטסאפ, `),
      ltr("24/7"),
      text(", בלי להירשם. לא מחליף טיפול."),
    ],
    extra: [],
    chip: "",
    buttons: [
      {
        href: "https://sahar.org.il/help/",
        action: `צ${GER}אט / וואטסאפ סה"ר`,
        number: null,
        quiet: false,
      },
    ],
  },
];

export function helpPlain(parts: readonly HelpTextPart[]): string {
  return parts.map((part) => part.text).join("");
}

function gregorianToRD(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const yy = year + 4800 - a;
  const mm = month + 12 * a - 3;
  return day + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

function isHebrewLeap(year: number): boolean {
  return (7 * year + 1) % 19 < 7;
}

/** Rata Die of 10 Tishrei. Local molad arithmetic; no network. */
function yomKippurRD(hebrewYear: number): number {
  const months = Math.floor((235 * hebrewYear - 234) / 19);
  const partsElapsed = 12084 + 13753 * months;
  let day = months * 29 + Math.floor(partsElapsed / 25920);
  const parts = partsElapsed % 25920;
  if (
    parts >= 19440
    || (day % 7 === 1 && parts >= 9924 && !isHebrewLeap(hebrewYear))
    || (day % 7 === 0 && parts >= 16789 && isHebrewLeap(hebrewYear - 1))
  ) {
    day += 1;
  }
  const dow = day % 7;
  // Sunday, Wednesday, Friday (this molad's weekday numbering).
  if (dow === 6 || dow === 2 || dow === 4) day += 1;
  return day + 347998 + 9;
}

/**
 * Minutes from midnight, Asia/Jerusalem, on 9 Tishrei, when 105 starts dialing 100.
 * 16:00 is before the earliest sunset on the reference dates. Not an astronomical sunset.
 */
export const YOM_KIPPUR_EVE_CUTOFF_MINUTES = 16 * 60;

/**
 * True on 10 Tishrei, and from {@link YOM_KIPPUR_EVE_CUTOFF_MINUTES} on 9 Tishrei.
 * Reference dates (convertdate and hebcal): packages/domain/src/safety.test.ts.
 * 2027-10-11 is 10 Tishrei 5788; 2027-09-11 is not.
 */
function jerusalemClock(date: Date): { year: number; month: number; day: number; minutes: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: PLAYER_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), minutes: (get("hour") % 24) * 60 + get("minute") };
}

function shiftCivil(year: number, month: number, day: number, delta: number): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day + delta));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function isTenTishrei(year: number, month: number, day: number): boolean {
  const rd = gregorianToRD(year, month, day);
  return yomKippurRD(year + 3760) === rd || yomKippurRD(year + 3761) === rd;
}

export function isYomKippur(date: Date): boolean {
  const clock = jerusalemClock(date);
  if (isTenTishrei(clock.year, clock.month, clock.day)) return true;
  const next = shiftCivil(clock.year, clock.month, clock.day, 1);
  return isTenTishrei(next.year, next.month, next.day) && clock.minutes >= YOM_KIPPUR_EVE_CUTOFF_MINUTES;
}

/**
 * Lines to render. On Yom Kippur the 105 call button dials 100.
 * `remote` is ignored: server card updates are off in v1, and numbers never
 * come from a document.
 */
export function helpLinesFor(now: Date, remote?: unknown): HelpLine[] {
  void remote;
  const yom = isYomKippur(now);
  return HELP_LINES.map((line) => {
    if (!yom || line.id !== "105") return { ...line, buttons: line.buttons.map((button) => ({ ...button })) };
    return {
      ...line,
      buttons: line.buttons.map((button) => (
        button.href === "tel:105" ? { ...button, href: "tel:100", number: "100" } : { ...button }
      )),
    };
  });
}
