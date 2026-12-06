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

const CODES = new Set<string>(Object.keys(LENGTH_LIMIT_TEXT));

export function isLengthLimitCode(code: string): code is LengthLimitCode {
  return CODES.has(code);
}

export function lengthLimitText(code: string): string | null {
  return isLengthLimitCode(code) ? LENGTH_LIMIT_TEXT[code] : null;
}

export function isLengthLimitMessage(text: string): boolean {
  return (Object.values(LENGTH_LIMIT_TEXT) as string[]).includes(text);
}
