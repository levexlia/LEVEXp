# Структура монорепозитория

Корень — npm workspaces (`package.json`: `apps/*`, `packages/*`). Node.js 22. Сборка и тесты описаны в [dostupnost.md](dostupnost.md).

| Путь | Пакет | Что это |
|---|---|---|
| `apps/api` | `@levex/api` | HTTP API на Fastify. Точка входа `src/index.ts`, маршруты `src/app.ts`, JSON-хранилище `src/store.ts`. Запуск через `tsx`. |
| `apps/web` | `@levex/web` | Страница игры: Vite, React, TypeScript. Вход `src/main.tsx`, экран `src/App.tsx`. Статика — `public/`. |
| `packages/domain` | `@levex/domain` | Общие типы и чистые правила: игрок, цели, XP, день, карта, сферы. Без Fastify и без React. |
| `docs/` | — | Документация и заметки по графике (`docs/art/`). |
| `.github/workflows/ci.yml` | — | На push и pull request в `main`: `npm ci`, `npm run typecheck`, `npm test`, `npm run build -w @levex/web`. Node.js 22. |

Скрипты корня:

| Скрипт | Действие |
|---|---|
| `npm test` | Vitest по всему репозиторию |
| `npm run typecheck` | `tsc` для api, domain и web |
| `npm run dev:api` / `npm run start:api` | API |
| `npm run dev:web` | Vite |
| `npm run demo` | демо, см. [zapusk.md](zapusk.md) |
| `npm run build -w @levex/web` | production-сборка страницы в `apps/web/dist` |

Каталог `data/` в git не входит. Там лежит файл игрока и каталог `uploads` с картинками.
