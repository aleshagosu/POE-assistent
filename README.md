# ExileForge — Path of Building Ассистент для Path of Exile 1

Веб-приложение (React + Express + Gemini API) для разбора билдов **Path of Exile 1** из **Path of Building (Community Fork)**: импорт кодов экспорта, ссылок `pobb.in`/`pastebin.com` и `.xml`-файлов, автоматическая диагностика капов и защитных слоёв (включая **Chaos Inoculation**), ИИ-аудит под бюджет, генератор предметов в формате **Create Custom** и потоковый чат-советник.

---

## Быстрый локальный запуск

Требуется **Node.js 22+** (или Node 20+ с `tsx`).

1. Установите зависимости:
   ```bash
   npm install
   ```

2. Создайте файл `.env` в корне проекта на основе `.env.example` и укажите свой ключ Gemini API:
   ```env
   GEMINI_API_KEY="ваш_ключ_gemini"
   PORT=3000
   ```

3. Запустите в режиме разработки (Express API + Vite на порту `3000`):
   ```bash
   npm run dev
   ```

4. Или соберите и запустите production-версию:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

Приложение откроется по адресу `http://localhost:3000`.

---

## Архитектура проекта (для передачи агенту на доработку)

### Backend (Express + TypeScript)
- `server.ts` — точка входа Express (порт `3000`), Vite dev middleware в dev-режиме и раздача `dist/` в production.
  - `GET /api/health` — проверка состояния сервера.
  - `GET /api/samples` — метаданные встроенных демо-билдов.
  - `POST /api/pob/sample` — загрузка демо-билда (`la-deadeye`, `rf-chieftain`).
  - `POST /api/pob/parse` — принимает `{ code }`, `{ url }` (только разрешённые HTTPS-домены `pobb.in`, `pastebin.com`, `raw.githubusercontent.com`, `gist.githubusercontent.com` с защитой от редиректов и лимитом 2 МБ) или `{ xml, fileName }`.
  - `POST /api/ai/analyze` — структурированный JSON-аудит билда под бюджет и целевой контент.
  - `POST /api/ai/craft-item` — генерация конкретного предмета для слота в формате PoB (`Items -> Create Custom`) + рецепт крафта + фильтры для Trade.
  - `POST /api/ai/chat` — SSE-стриминг чата с полным контекстом загруженного билда.
- `server/pobParser.ts` — декодер кодов PoB (`base64url` + `zlib.inflateSync` с лимитом 5 МБ), безопасный XML-парсер (`fast-xml-parser` с `processEntities: false`), парсер сырых текстов предметов, авто-диагностика по цифрам PoB (включая определение **Chaos Inoculation** по `Life === 1`, ноду `11455`, `ChaosResist >= 100` или `ChaosMaximumHitTaken = inf`) и сериализатор контекста `buildContextForAI`.
- `server/geminiService.ts` — клиент `@google/genai` с автоповтором при временной перегрузке (`503 UNAVAILABLE`) и автоматическим переключением с `gemini-4-hydrogen` на `gemini-3.1-flash-lite`.
- `server/sampleBuilds.ts` — два полных XML-билда PoE 1 для быстрого тестирования без локального PoB.

### Frontend (React 19 + Vite + Tailwind CSS v4)
- `src/types/pob.ts` — общие TypeScript-интерфейсы (`ParsedBuild`, `BuildStats`, `ParsedItem`, `SkillGroup`, `AiAuditResult`, `CraftItemResult`, `ChatMessage`).
- `src/App.tsx` — основной двухпанельный интерфейс (сайдбар с библиотекой сохранённых в `localStorage` билдов + верхняя панель + рабочая область + правый чат-советник) и ретроактивная нормализация CI-билдов из `localStorage`.
- `src/components/ImportView.tsx` — экран импорта (код PoB / `pobb.in` / drag-and-drop `.xml` / демо-билды).
- `src/components/OverviewTab.tsx` — ключевые статы PoB (DPS, EHP, Life/ES, резисты, Max Hit, защита), автоматическая диагностика и ИИ-аудит с планом апгрейдов.
- `src/components/EquipmentTab.tsx` — каталог экипировки, фласок и самоцветов с фильтрацией и поиском по модам.
- `src/components/SkillsTab.tsx` — разбор всех связок камней (уровень/качество, активные/саппорты, основная связка).
- `src/components/ConfigTreeTab.tsx` — сводка по дереву пассивок, Пантеону, Бандитам, параметрам `Config` и заметкам.
- `src/components/CraftTab.tsx` — подбор и крафт предмета для выбранного слота с карточкой копирования в PoB, шагами крафта и фильтрами для `pathofexile.com/trade`.
- `src/components/AdvisorChat.tsx` — потоковый чат с рендерингом блоков ` ```pob ... ``` ` в интерактивные карточки предметов и режимом сравнения вещи из игры (`Ctrl+C`).
- `src/components/PoBItemCard.tsx` — карточка предмета в стиле PoE 1 с копированием в буфер в формате `Create Custom`.
- `src/utils/formatters.ts` — форматирование чисел, локализация слотов, цвета редкости и парсер PoB-сниппетов.

---

## Идеи для локальной доработки на ПК

Если проект запускается локально рядом с Path of Building на Windows, следующий агент может добавить:
1. **Авто-синхронизация папки билдов:** серверный watcher (`fs.watch` / `chokidar`) на `Documents\Path of Building\Builds\`, чтобы список билдов и активный билд обновлялись автоматически после нажатия `Ctrl+S` в PoB.
2. **Интеграция с Headless PoB / Lua-движком:** вызов локального движка Path of Building (или MCP-сервера PoB) для точного пересчёта DPS/EHP при подстановке предложенных ИИ предметов.
3. **Расширенный парсер дерева пассивок:** подгрузка официального `tree.json` для PoE 1, чтобы передавать ИИ точные названия всех выбранных нотаблов, ключевых навыков (Keystones) и кластерных самоцветов.
