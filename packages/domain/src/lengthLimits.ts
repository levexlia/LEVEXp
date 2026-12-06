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
  id_too_long: "Адрес длиннее, чем можно принять.",
  nickname_too_long: "Ник можно записать до 32 знаков.",
  note_too_long: "Заметку можно записать до 200 знаков.",
  record_title_too_long: "Название можно записать до 200 знаков.",
} as const;

export type LengthLimitCode = keyof typeof LENGTH_LIMIT_TEXT;

/**
 * One ready line per code. No noun glued to «можно»: that put the name in the nominative
 * («Заметка можно заполнить»). Hebrew drafts stay out of this file.
 */
export const SHORT_FIELD_TEXT = {
  result_empty: "Результат пустой. Можно записать, что получилось.",
  result_too_short: "Результат короткий. Можно дописать.",
  result_too_few: "Результатов мало. Можно добавить ещё.",
  result_required: "Без результата запрос не принимается. Можно записать, что получилось.",
  result_wrong_type: "Результат пришёл не текстом. Можно записать его словами.",
  result_invalid: "Результат в этом виде не подходит. Можно записать его заново.",
  title_empty: "Название пустое. Можно вписать его.",
  title_too_short: "Название короткое. Можно дописать.",
  title_too_few: "Названий мало. Можно добавить ещё.",
  title_required: "Без названия запрос не принимается. Можно вписать его.",
  title_wrong_type: "Название пришло не текстом. Можно вписать его словами.",
  title_invalid: "Название в этом виде не подходит. Можно вписать его заново.",
  message_empty: "Сообщение пустое. Можно написать его.",
  message_too_short: "Сообщение короткое. Можно дописать.",
  message_too_few: "Сообщений мало. Можно добавить ещё.",
  message_required: "Без сообщения запрос не принимается. Можно написать его.",
  message_wrong_type: "Сообщение пришло не текстом. Можно написать его словами.",
  message_invalid: "Сообщение в этом виде не подходит. Можно написать его заново.",
  step_empty: "Шаг пустой. Можно вписать его.",
  step_too_short: "Шаг короткий. Можно дописать.",
  step_too_few: "Шагов мало. Можно добавить ещё.",
  step_required: "Без шага запрос не принимается. Можно вписать его.",
  step_wrong_type: "Шаг пришёл не текстом. Можно вписать его словами.",
  step_invalid: "Шаг в этом виде не подходит. Можно вписать его заново.",
  steps_empty: "Можно добавить хотя бы один шаг.",
  steps_too_short: "Список шагов короткий. Можно дописать.",
  steps_too_few: "Шагов мало. Можно добавить ещё.",
  steps_required: "Без шагов запрос не принимается. Можно добавить хотя бы один.",
  steps_wrong_type: "Шаги пришли не списком. Можно передать их списком.",
  steps_invalid: "Шаги в этом виде не подходят. Можно передать их списком.",
  id_empty: "Адрес пустой.",
  id_too_short: "Адрес короткий.",
  id_too_few: "Адресов мало.",
  id_required: "Без адреса запрос не принимается.",
  id_wrong_type: "Адрес пришёл не текстом.",
  id_invalid: "Адрес в этом виде не подходит.",
  nickname_empty: "Ник пустой. Можно вписать его.",
  nickname_too_short: "Ник короткий. Можно дописать.",
  nickname_too_few: "Ников мало.",
  nickname_required: "Без ника запрос не принимается. Можно вписать его.",
  nickname_wrong_type: "Ник пришёл не текстом. Можно вписать его словами.",
  nickname_invalid: "Ник в этом виде не подходит. Можно вписать его заново.",
  idea_empty: "Поле «что хочу получить» пустое.",
  idea_too_short: "Поле «что хочу получить» короткое. Можно дописать.",
  idea_too_few: "Таких полей мало.",
  idea_required: "Без поля «что хочу получить» запрос не принимается.",
  idea_wrong_type: "Поле «что хочу получить» пришло не текстом. Можно записать его словами.",
  idea_invalid: "Поле «что хочу получить» в этом виде не подходит. Можно записать его заново.",
  note_empty: "Заметка пустая. Можно дописать пару слов.",
  note_too_short: "Заметка короткая. Можно дописать.",
  note_too_few: "Заметок мало.",
  note_required: "Без заметки запрос не принимается.",
  note_wrong_type: "Заметка пришла не текстом. Можно записать её словами.",
  note_invalid: "Заметка в этом виде не подходит. Можно записать её заново.",
  image_empty: "Ссылка пустая. Можно вставить адрес картинки.",
  image_too_short: "Ссылка короткая. Можно дописать.",
  image_too_few: "Ссылок мало.",
  image_required: "Без ссылки запрос не принимается. Можно вставить адрес картинки.",
  image_wrong_type: "Ссылка пришла не текстом. Можно вставить адрес словами.",
  image_invalid: "Ссылка в этом виде не подходит. Можно вставить адрес ещё раз.",
  history_item_empty: "Реплика пустая. Можно написать её заново.",
  history_item_too_short: "Реплика короткая. Можно дописать.",
  history_item_too_few: "Реплик мало.",
  history_item_required: "Без реплики запрос не принимается. Можно написать её.",
  history_item_wrong_type: "Реплика пришла не текстом. Можно написать её словами.",
  history_item_invalid: "Реплика в этом виде не подходит. Можно написать её заново.",
  field_empty: "Поле пустое. Можно заполнить его.",
  field_too_short: "Поле короткое. Можно дописать.",
  field_too_few: "Полей мало. Можно добавить ещё.",
  field_required: "Без этого поля запрос не принимается. Можно заполнить его.",
  field_wrong_type: "Запись пришла не в том виде. Можно заполнить поле ещё раз.",
  field_invalid: "Запись в этом виде не подходит. Можно заполнить поле ещё раз.",
} as const;

/** 404, 414, a body that is too large, and JSON that does not parse. The address is never repeated. */
export const ROUTE_TEXT = {
  not_found: "Такого адреса нет.",
  uri_too_long: "Адрес длиннее, чем можно принять.",
  bad_url: "Адрес не читается.",
  payload_too_large: "Запрос больше, чем можно принять.",
  invalid_json: "Запрос не похож на JSON. Можно отправить его ещё раз.",
  method_not_allowed: "Этот адрес не принимает такой запрос.",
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

/** Every calm line, for a test that locks the wording. */
export function calmCatalog(): Readonly<Record<string, string>> {
  return { ...CALM_TEXT };
}
