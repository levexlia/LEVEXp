/**
 * Calm Russian for a 400 that rejects a text because it is too long.
 * The server still rejects the whole request. Nothing is cut down to fit.
 * Gender-neutral: no blame, no urgency. Hebrew drafts stay out of this file.
 */
export const LENGTH_LIMIT_TEXT = {
  message_too_long: "Сообщение можно записать до 500 знаков.",
  history_item_too_long: "Одну реплику можно записать до 2000 знаков.",
  history_too_long: "Историю можно передать до 6000 знаков.",
  title_too_long: "Название можно записать до 60 знаков.",
  idea_too_long: "«Что хочу получить» можно записать до 200 знаков.",
  result_too_long: "Результат можно записать до 140 знаков.",
  step_too_long: "Шаг можно записать до 80 знаков.",
  too_many_steps: "Шагов в одном проекте можно добавить до 12.",
  id_too_long: "Номер можно записать до 80 знаков.",
} as const;

export type LengthLimitCode = keyof typeof LENGTH_LIMIT_TEXT;

/**
 * Empty, short, missing, or wrong-shaped fields. The noun agrees with itself.
 * The player is not addressed. Hebrew drafts stay out of this file.
 */
const FIELD_LABEL = {
  result: "Результат",
  title: "Название",
  message: "Сообщение",
  step: "Шаг",
  steps: "Шаги",
  id: "Номер",
  nickname: "Ник",
  idea: "«Что хочу получить»",
  note: "Заметка",
  image: "Ссылка",
  history_item: "Реплика",
  field: "Поле",
} as const;

type FieldSlug = keyof typeof FIELD_LABEL;
type ShortKind = "empty" | "too_short" | "too_few" | "required" | "wrong_type" | "invalid";

function shortLine(slug: FieldSlug, kind: ShortKind): string {
  const label = FIELD_LABEL[slug];
  switch (kind) {
    case "empty":
      return slug === "steps" ? "Можно добавить хотя бы один шаг." : `${label} можно заполнить.`;
    case "too_short":
      return `${label} можно записать длиннее.`;
    case "too_few":
      return slug === "steps" ? "Шагов можно добавить больше." : `${label} можно добавить.`;
    case "required":
      return `${label} нужно указать.`;
    case "wrong_type":
      return `${label} можно передать в ожидаемом виде.`;
    case "invalid":
      return `${label} можно записать в обычном виде.`;
  }
}

const SHORT_KINDS: readonly ShortKind[] = ["empty", "too_short", "too_few", "required", "wrong_type", "invalid"];

export const SHORT_FIELD_TEXT: Record<string, string> = Object.fromEntries(
  (Object.keys(FIELD_LABEL) as FieldSlug[]).flatMap((slug) =>
    SHORT_KINDS.map((kind) => [`${slug}_${kind}`, shortLine(slug, kind)] as const),
  ),
);

/** 404 and 414. The address itself is never repeated. */
export const ROUTE_TEXT = {
  not_found: "Такого адреса нет.",
  uri_too_long: "Адрес длиннее, чем можно принять.",
  bad_url: "Адрес не читается.",
} as const;

const CALM_TEXT: Record<string, string> = {
  ...LENGTH_LIMIT_TEXT,
  ...SHORT_FIELD_TEXT,
  ...ROUTE_TEXT,
};

export function isLengthLimitCode(code: string): code is LengthLimitCode {
  return Object.prototype.hasOwnProperty.call(LENGTH_LIMIT_TEXT, code);
}

export function lengthLimitText(code: string): string | null {
  return Object.prototype.hasOwnProperty.call(CALM_TEXT, code) ? CALM_TEXT[code]! : null;
}

export function isLengthLimitMessage(text: string): boolean {
  return Object.values(CALM_TEXT).includes(text);
}
