# Запуск игры и демо

Нужен Node.js 22 или новее (`engines` в корневом `package.json`). Команды ниже — из корня репозитория.

```bash
npm install
npm run dev:api
npm run dev:web
```

API и страница — два процесса. `npm run dev:api` перезапускает API при правках, `npm run start:api` запускает его один раз. Страница в режиме разработки: `http://127.0.0.1:5173`. Проверка API: `curl 127.0.0.1:3000/health`.

Файл `.env` процесс не читает. Переменные задаются в окружении процесса (например `PORT=3100 npm run start:api`). Шаблон имён — `.env.example`. Ключи `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY` остаются только у процесса API. Модель помощника окружением не задаётся: в коде это `openai/gpt-6-luna` с запасной `anthropic/claude-haiku-5.5`, только Azure и Amazon Bedrock. Gemini и провайдеры Google не используются.

| Что | По умолчанию | Переменная |
|---|---|---|
| API | `127.0.0.1:3000` | `PORT`, `HOST` |
| Страница Vite | `127.0.0.1:5173` | порт задаётся аргументом Vite |
| Куда Vite проксирует API | `http://127.0.0.1:3000` | `LEVEX_API` |
| Фото и селфи → аватар | выключено | `LEVEX_PHOTOS=1` включает (взрослый/dev). См. [photos.md](photos.md) |

`HOST` по умолчанию `127.0.0.1`. Значение `0.0.0.0` открывает API в сеть. Авторизации нет.

## Журнал запросов

Процесс API не пишет IP клиента. В журнале нет `req.ip`, адреса сокета (`remoteAddress`) и заголовков, в которых бывает адрес (`X-Forwarded-For` и похожие). У запроса остаются метод и путь. Ключи `OPENROUTER_API_KEY`, `OPENAI_API_KEY` и `XAI_API_KEY` в журнал не попадают.

Файл игрока: `DATA_FILE`, иначе `./data/levexp.json` относительно рабочей директории API. Через npm это `apps/api/data/levexp.json`.

## Демо (`npm run demo`)

Демо поднимает отдельный файл и свои порты. Настоящий файл игрока оно не открывает. Код: `apps/api/src/demo/run.ts`, `apps/api/src/demo/guard.ts`, `apps/api/src/demo/prepare.ts`.

```bash
npm run demo
npm run demo -- --keep
npm run demo -- --prepare-only
```

- Без флагов файл демо создаётся заново, затем стартуют API и Vite.
- `--keep` — не пересоздавать уже существующий демо-файл.
- `--prepare-only` — только записать файл и выйти, серверы не запускаются.
- Остановка — Ctrl+C в том же терминале: останавливаются и API, и Vite.

Страница: `http://127.0.0.1:5290/`. API: `127.0.0.1:3190`.

### Переменные, которые есть в коде

Их можно задать в окружении перед `npm run demo`.

| Переменная | Где читается | Значение |
|---|---|---|
| `DEMO_DATA_FILE` | `prepareDemoFile` в `run.ts` | Путь демо-файла. Пусто — `apps/api/data/demo/demo.json` (`DEFAULT_DEMO_DATA_FILE`). Относительный путь считается от `apps/api`. |
| `DEMO_API_PORT` | `demoPorts` в `guard.ts` | Порт API. Пусто — `3190` (`DEMO_API_PORT`). |
| `DEMO_WEB_PORT` | `demoPorts` в `guard.ts` | Порт страницы. Пусто — `5290` (`DEMO_WEB_PORT`). |

Других имён `DEMO_*` в коде нет.

Порт должен быть целым от 1024 до 65535, API и страница — на разных портах. Эти порты демо отклоняет (`RESERVED_PORTS`): 3000, 3100, 3110, 3130, 5173, 5190, 5200, 5273.

Скрипт выставляет окружение дочерних процессов (`run.ts`):

| Процесс | Что ставится |
|---|---|
| API | `DATA_FILE` — путь демо-файла; `PORT` — порт API демо; `HOST=127.0.0.1`; `LEVEX_DEMO=1`. Если в оболочке, из которой запущен скрипт, был `DATA_FILE`, он передаётся как `LEVEX_REAL_DATA_FILE` (настоящий файл, его демо не открывает). `OPENROUTER_API_KEY`, `OPENAI_API_KEY` и `XAI_API_KEY` ставятся в пустую строку. |
| Vite | `LEVEX_API=http://127.0.0.1:<порт API демо>`; `VITE_LEVEX_DEMO=1`. |

`LEVEX_DEMO=1` читает и API (`bootDataFile` в `apps/api/src/store.ts`): при этом значении `DATA_FILE` не может быть настоящим файлом игрока. Страница показывает значок «Демо-данные», только если `VITE_LEVEX_DEMO` равен `1` (`isDemoMode` в `apps/web/src/App.tsx`).

Демо-файл перезаписывается только если у игрока в нём id `levex-demo-player` (`DEMO_PLAYER_ID`), либо если файла ещё нет. Папка, чужой файл или путь, совпадающий с настоящим файлом, демо не запускают.
