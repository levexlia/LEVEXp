/**
 * Russian workshop copy kept for tests. Screens read the same words from the catalog
 * (`useWorkshop`), so Hebrew uses the twin strings.
 */
import { fill } from "../i18n/format";
import type { Locale } from "../i18n/locale";
import type { Catalog } from "../i18n/ru";
import { useI18n } from "../i18n/useI18n";

function bind(w: Catalog["workshop"], locale: Locale) {
  return {
    ...w,
    moreSteps: (n: number) => fill(w.moreSteps, { n }, locale),
    stepOf: (n: number, total: number) => fill(w.stepOf, { n, total }, locale),
    onShelf: (title: string) => fill(w.onShelf, { title }, locale),
    shelfPlaces: (n: number) => fill(w.shelfPlaces, { n }, locale),
    minutes: (n: number) => fill(w.minutes, { n }, locale),
    stepsCount: (n: number) => fill(w.stepsCount, { n }, locale),
    doneOf: (done: number, total: number) => fill(w.doneOf, { done, total }, locale),
  };
}

export function useWorkshop() {
  const { locale, t } = useI18n();
  return bind(t.workshop, locale);
}

export const WS = {
  back: "Назад",
  emptyTitle: "Что хочешь сделать?",
  ownIdea: "Своя идея",
  stepKicker: "Шаг на столе",
  start: "Начать",
  done: "Готово — отметить",
  moreSteps: (n: number) => `ещё ${n}`,
  stepOf: (n: number, total: number) => `шаг ${n} из ${total}`,
  shelf: "Полка",
  quick: "Быстрый результат без проекта",
  more: "Ещё действия",
  addStep: "Добавить шаг",
  edit: "Изменить",
  park: "Отложить",
  finish: "Закончить проект",
  removeStep: "Убрать шаг",
  confirmStep: "Убрать этот шаг из плана?",
  yesRemove: "Да, убрать",
  newTitle: "Новый проект",
  grow: "Здесь это будет расти",
  firstOnBench: "Первый шаг сразу на стол",
  name: "Название",
  idea: "Что хочу получить",
  ideaHint: "Необязательно",
  steps: "Шаги",
  stepHint: "Один шаг — на один присест, 5–25 минут",
  sphere: "Сфера",
  begin: "Начать проект",
  addOne: "Добавить шаг",
  resultTitle: "Что получилось?",
  resultHint: "Отметки только для тебя. Закончить можно и без них.",
  resultPlain: "Можно записать, что получилось.",
  allDone: "Все шаги сделаны.",
  stepsLeft: "Осталось сделать или убрать шаги, которые не нужны.",
  needTwo: "Чтобы положить на полку, нужны два сделанных шага.",
  shelfEmpty: "На полке пока пусто. Сюда попадает вещь, когда все её шаги сделаны.",
  toShelf: "Положить на полку",
  ready: "Готово!",
  onShelf: (title: string) => `${title} — на полке`,
  tapCloses: "Касание в любом месте закрывает",
  close: "Закрыть",
  shelfPlaces: (n: number) => `Полка: ${n} из 6 мест`,
  show: "Показать вживую",
  showNote: "Ничего не отправляется и не сохраняется",
  take: "Забрать мои вещи",
  fileKind: "JSON + читаемый текст",
  download: "Скачать",
  exportHas: "В файле: проекты, шаги, «что хочу получить» (idea), результат, даты и минуты.",
  exportLacks: "В файле нет ника, номера игрока, заметок «Как прошло?» и чата с помощником.",
  return: "Вернуть на верстак",
  remove: "Удалить",
  noSlot: "Вернуть можно, когда освободится место",
  aside: "В стороне",
  xp: "+10 XP",
  noXp: "без XP",
  confirm: "Удалить вещь? Она исчезнет сразу, вместе с шагами. XP останется.",
  keep: "Оставить",
  yesDelete: "Да, удалить",
  minutes: (n: number) => `${n} мин`,
  stepsCount: (n: number) => `шагов ${n}`,
  save: "Сохранить",
  cancel: "Отмена",
} as const;
