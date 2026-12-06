/**
 * Draft project frames. NOT part of the teen build.
 * `projects.ts` does not import this file. The web app does not import it.
 * Hebrew list is empty until a native speaker writes it (core-v1 R10, §8.8).
 * Russian frames wait for a safety review and are not shown: the bench offers only «Своя идея».
 */
import type { Locale } from "./locale.js";
import type { LifeSphereId } from "./index.js";

export interface ProjectFrame {
  id: string;
  /** Language of this frame. The frame texts themselves stay as written. */
  lang: Locale;
  title: string;
  sphere: LifeSphereId;
  /** One line: what the thing will be. */
  outcome: string;
  /** 4–8 steps, each a short sitting. */
  steps: readonly string[];
  /** At most 3 signs of "done". The player checks them; nothing else changes. */
  readyWhen: readonly string[];
  oneEvening: boolean;
}

const comic: ProjectFrame = {
  id: "ru-comic-4",
  lang: "ru",
  title: "Комикс из 4 кадров",
  sphere: "creativity",
  outcome: "Четыре кадра на одном листе бумаги",
  steps: [
    "Придумать, кто в кадре",
    "Наметить 4 кадра карандашом",
    "Нарисовать контур",
    "Подписать короткие реплики",
    "Сложить лист и отложить его",
  ],
  readyWhen: ["Понятно без объяснения", "Есть начало и конец", "Сделано своими руками"],
  oneEvening: true,
};

const page: ProjectFrame = {
  id: "ru-one-page",
  lang: "ru",
  title: "Рассказ на одну страницу",
  sphere: "creativity",
  outcome: "Одна страница со своим текстом",
  steps: [
    "Выбрать одну тему",
    "Написать черновик",
    "Прочитать текст вслух",
    "Поправить фразы",
    "Переписать начисто на одну страницу",
  ],
  readyWhen: ["Умещается на страницу", "Есть конец", "Можно прочитать другому"],
  oneEvening: false,
};

const diagram: ProjectFrame = {
  id: "ru-simple-diagram",
  lang: "ru",
  title: "Схема простой вещи",
  sphere: "mind",
  outcome: "Схема вещи, которая уже есть рядом",
  steps: [
    "Выбрать одну простую вещь рядом",
    "Назвать четыре части",
    "Нарисовать стрелки между частями",
    "Подписать своими словами",
    "Сверить схему с вещью",
    "Убрать лишние слова",
  ],
  readyWhen: ["Части на своих местах", "Слова свои", "Схема читается с листа"],
  oneEvening: true,
};

const bookmark: ProjectFrame = {
  id: "ru-bookmark",
  lang: "ru",
  title: "Бумажная закладка",
  sphere: "creativity",
  outcome: "Закладка из полоски бумаги",
  steps: [
    "Выбрать полоску бумаги",
    "Сложить её пополам",
    "Нарисовать простой узор",
    "Подписать одно слово",
  ],
  readyWhen: ["Держит страницу", "Узор виден", "Слово читается"],
  oneEvening: true,
};

const quiet: ProjectFrame = {
  id: "ru-quiet-evening",
  lang: "ru",
  title: "Тихий вечер на бумаге",
  sphere: "health",
  outcome: "Короткий лист: как устроить спокойный вечер",
  steps: [
    "Выписать три спокойных дела",
    "Выбрать одно на сегодня",
    "Убрать с листа то, что шумит",
    "Положить лист на видное место",
  ],
  readyWhen: ["Три дела на листе", "Одно отмечено", "Лист лежит на месте"],
  oneEvening: true,
};

const card: ProjectFrame = {
  id: "ru-paper-card",
  lang: "ru",
  title: "Открытка своими руками",
  sphere: "community",
  outcome: "Бумажная открытка без адреса и без чужих имён",
  steps: [
    "Сложить лист пополам",
    "Нарисовать простую картинку",
    "Написать одно доброе предложение",
    "Проверить, что на открытке нет адреса",
    "Положить открытку в конверт",
  ],
  readyWhen: ["Картинка на месте", "Есть одно предложение", "Нет адреса"],
  oneEvening: true,
};

/** Six Russian drafts. Not shown until a safety review. */
export const DRAFT_RU_FRAMES: readonly ProjectFrame[] = [comic, page, diagram, bookmark, quiet, card];

/** Hebrew catalog is off until a native speaker writes it from scratch. */
export const DRAFT_HE_FRAMES: readonly ProjectFrame[] = [];
