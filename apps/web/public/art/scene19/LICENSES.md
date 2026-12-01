# LEVEX · art/scene19 («Строгий вид») — лицензии

## Шрифты — SIL Open Font License 1.1
| Файл | Шрифт | Копирайт | Лицензия |
|---|---|---|---|
| `fonts/Inter-Variable.woff2` | Inter 4.001 (variable: opsz, wght), подмножество: латиница, кириллица, знаки | Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter) | `fonts/OFL-Inter.txt` |

- Источник: `/workspace/levex_design/scene19_pro/fonts/` (Художник, scene19). Лицензия сверена по `LICENSE.txt`
  репозитория rsms/inter и по таблице `name` шрифта (ID 13: «licensed under the SIL Open Font License, Version 1.1»).
- Подмножество сделано pyftsubset; OFL это разрешает, имя шрифта не менялось (Reserved Font Name у Inter не объявлен).
- Шрифт раздаётся с нашего сервера (self-hosted), запросов к Google Fonts нет.
- Tektur и JetBrains Mono — по-прежнему в `art/scene14/fonts/` со своими текстами OFL (см. `art/scene14/LICENSES.md`).

## Звезда «Главное сегодня» (P7/P8) — собственная работа LEVEX
| Файл | Что | Права |
|---|---|---|
| `star/star_off.svg`, `star/star_on.svg` | значок 24×24 (выкл / вкл) | проект LEVEX |
| `star/star_plate_off_32.svg`, `star/star_plate_on_32.svg` | плашка 32 со звездой (для документации и статики) | проект LEVEX |

- Источник: `/workspace/levex_design/scene19_pro/star/` (Художник, scene19_pro; `LICENSES.md` там же): форма нарисована
  кодом (`work/build_star.py`), Lucide и другие сторонние иконки не использовались. Файлы скопированы без изменений,
  без внешних ссылок, 0.6–0.9 КБ каждый.
- В интерфейсе звезда рисуется встроенным SVG в `Missions.tsx` (тот же путь `path.lx-star__shape` + `path.lx-star__facet`),
  стили — `theme/levex-pro.css` (из `star.css`).
