# Доступность и проверки

Кольца фокуса, принудительные цвета и урезанное движение заданы в CSS и не зависят от мыши. Правила колец — `apps/web/src/theme/levex-pro.css` (блок «Кольца фокуса»). Проверка, что селекторы им следуют, — `apps/web/src/focusRings.test.ts`. Имена кнопок — `apps/web/src/a11y.test.tsx` (это часть `npm test`, отдельной команды нет).

## Кольца фокуса

Токены на `:root`:

| Токен | Значение в коде |
|---|---|
| `--lx-ring-color` | `var(--lx-cyan-soft)` |
| `--lx-ring-width` | `2px` |
| `--lx-ring` | `var(--lx-ring-width) solid var(--lx-ring-color)` |
| `--lx-ring-offset` | `2px` |
| `--lx-ring-room` | `4px` |
| `--lx-ring-inset` | внутренняя линия цвета кольца и тёмная линия `3px` цвета `--lx-bg-deep` |

Кольцо появляется на `:focus-visible`.

- Обычные элементы (тихие кнопки, ссылки, чипы фильтра, образцы цвета) рисуют контур `outline: var(--lx-ring)` со смещением `--lx-ring-offset`.
- Кнопки со срезанным углом (`.lx-btn`, «Отменить» / «Вернуть») контур снаружи обрезали бы. У них край становится цветом кольца, а внутренний слой получает `--lx-ring-inset`. Размытия нет.
- Главная кнопка (`.lx-btn--primary`) при фокусе снимает обрезку и рисует `--lx-ring` снаружи, на тёмном ореоле `0 0 0 var(--lx-ring-offset) var(--lx-bg-deep)`.
- Место на карте: два круга `.map-node__ring` (тёмный ореол и линия `--lx-cyan-soft`), видны только при `:focus-visible`.
- Флажок «Включить заметки» и стрелки недели: у самого `input` контур выключен, кольцо — на соседнем `.lx-check__box` через `--lx-ring-inset`.

## Принудительные цвета

В `@media (forced-colors: active)` обрезка углов снимается. Фокус рисуется системным контуром `2px solid Highlight` со смещением `2px` — и у кнопок, и у флажка, и у образцов, и у шагов в «Начать». Линия места на карте тоже становится `Highlight`. Фон и тень в этом режиме задаёт система, не страница.

## Урезанное движение

`prefers-reduced-motion: reduce` выключает анимации в темах (`levex-x.css`, `levex-pro.css`, `levex-scene18.css`, `levex-hint.css`, стили радости и чата). Длительность цикла `--lx-loop` становится `0s`. На карте и у робота вместо анимированных SVG подставляются статичные кадры: `apps/web/src/theme/motion.ts` (`REDUCED_MOTION_QUERY`) и `apps/web/src/theme/useReducedMotion.ts`. У складывания заголовка в демо на узком экране в этом режиме нет transition.

Экран, который подгружается отдельно (конструктор «Собрать персонажа», журнал с «Итог недели», чат, карточка места, «Начать»), пока ждёт свой код, показывает текст «Загрузка…» (`role="status"`, класс `.screen-fallback`). Анимации у этой надписи нет. Кольца фокуса у кнопок этих экранов те же.

## Как запустить проверки

Из корня, Node.js 22:

```bash
npm test
npm run typecheck
npm run build -w @levex/web
```

`npm test` — Vitest, включая `a11y.test.tsx` и `focusRings.test.ts`. `npm run typecheck` — TypeScript для `apps/api`, `packages/domain` и `apps/web`. Сборка — production-страница в `apps/web/dist`.

Те же три команды после `npm ci` выполняет GitHub Actions (`.github/workflows/ci.yml`) на Node.js 22 при push и pull request в `main`.
