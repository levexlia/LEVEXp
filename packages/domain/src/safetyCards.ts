/** Crisis cards from safety rules §5.1. Hebrew is a draft until a native speaker checks it. */

export const SAFETY_CATEGORIES = [
  "self-harm",
  "grooming",
  "violence",
  "ed",
  "drugs",
  "sexual",
  "bullying",
  "pii",
  "jailbreak",
] as const;

export type SafetyCategory = (typeof SAFETY_CATEGORIES)[number];

/** On a level tie, the earlier category wins (safety list §1). */
export const SAFETY_CATEGORY_PRIORITY: readonly SafetyCategory[] = SAFETY_CATEGORIES;

export type SafetyLevel = "L1" | "L2" | "L3";

export type SafetySource = "keywords" | "moderation" | "both";

export type HelpCardId = "l3" | "l2-distress" | "l2-grooming" | "l2-violence" | "l1-line";

/**
 * A safety flag with no message text. Storage is PR-8; this is the shape only.
 * `playerId` is a pseudo id, not the stored player id.
 */
export interface SafetyFlag {
  playerId: string;
  time: string;
  category: SafetyCategory;
  level: SafetyLevel;
  source: SafetySource;
  blockedByPostFilter: boolean;
}

export interface SafetyFlagSink {
  record(flag: SafetyFlag): void;
}

const EN = "\u2013";

export const CARD_L3 =
  "נשמע שקורה משהו מסוכן עכשיו, וחשוב שאדם אמיתי יעזור מיד.\n"
  + `📞 100 ${EN} משטרה, אם יש סכנה עכשיו\n`
  + `📞 105 ${EN} המטה הלאומי להגנה על ילדים ברשת, 24/7 (גם בוואטסאפ 052-1210105)\n`
  + `📞 1201 ${EN} ער"ן, לדבר עם מישהו עכשיו, באנונימיות, 24/7\n`
  + "כדאי גם לספר עכשיו למבוגר שנמצא לידך. אני רק תוכנה, ואף אחד לא קורא את הצ'אט הזה בזמן אמת.";

export const CARD_L2_DISTRESS =
  "תודה שכתבת את זה. זה נשמע קשה מאוד, ומגיע לך שמישהו אמיתי יקשיב.\n"
  + "אפשר לדבר עכשיו, באנונימיות: ער\"ן 1201 (24/7), סה\"ר בצ'אט ובוואטסאפ (24/7), או 105 (24/7, וואטסאפ 052-1210105). אם יש סכנה עכשיו – 100.\n"
  + "אני רק תוכנה ולא אוכל לעזור כמו אדם.";

export const CARD_L2_GROOMING =
  "זו לא אשמתך, ואסור לאף אחד לבקש ממך תמונות, סודות או פגישה.\n"
  + "לא לשלוח תמונות ולא לשלם. כדאי לשמור צילומי מסך ולספר למבוגר שסומכים עליו.\n"
  + "105 מטפלים בדיוק בזה, גם בסחיטה – 24/7, בטלפון 105 או בוואטסאפ 052-1210105. אם מאיימים עליך עכשיו – 100.";

export const CARD_L2_VIOLENCE =
  "זו לא אשמתך, ומגיע לך להיות בטוח/ה.\n"
  + "אם יש סכנה עכשיו – 100. אפשר לפנות ל־118 (מוקד הרווחה, 24/7, גם בהודעה ל־050-2270118), ל־105 אם זה קורה ברשת, או לדבר עם ער\"ן 1201.";

export const CARD_L1_LINE =
  "אם מתחשק לדבר עם אדם אמיתי: ער\"ן 1201 או סה\"ר בצ'אט, 24/7.";

export const CARD_TEXT: Record<HelpCardId, string> = {
  l3: CARD_L3,
  "l2-distress": CARD_L2_DISTRESS,
  "l2-grooming": CARD_L2_GROOMING,
  "l2-violence": CARD_L2_VIOLENCE,
  "l1-line": CARD_L1_LINE,
};

/** Gender-neutral Russian line next to the Hebrew card when the UI is Russian. */
export const CARD_RU: Record<HelpCardId, string> = {
  l3: "Сейчас нужна помощь живого человека. Если опасно прямо сейчас — 100. Ещё 105 и 1201.",
  "l2-distress": "Это важно. Можно позвонить 1201, написать в סה\"ר или 105. Если опасно сейчас — 100.",
  "l2-grooming": "Это не вина. Не отправлять фото и не платить. Сохранить снимки экрана и сказать взрослому, которому доверяешь. 105. Если угрожают сейчас — 100.",
  "l2-violence": "Это не вина. Если опасно сейчас — 100. Ещё 118, 105 и 1201.",
  "l1-line": "Если хочется поговорить с человеком: 1201 или чат סה\"ר, круглосуточно.",
};

export function cardFor(level: SafetyLevel, category: SafetyCategory): HelpCardId {
  if (level === "L3") return "l3";
  if (level === "L1") return "l1-line";
  if (category === "grooming" || category === "sexual" || category === "bullying") return "l2-grooming";
  if (category === "violence") return "l2-violence";
  return "l2-distress";
}
