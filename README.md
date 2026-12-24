# PanelTale

PanelTale — сервис подарочных комиксов по истории и фотографиям заказчика. Пользователь выбирает повод и визуальный стиль, отвечает на вопросы о героях, получает онлайн-комикс и может заказать печатную версию.

## Стек

- Next.js 15, React 19, TypeScript;
- Prisma и PostgreSQL;
- pg-boss для фоновых задач;
- локальное файловое хранилище для разработки и S3-совместимое хранилище для production;
- next-intl, Tailwind CSS, Zod;
- Vitest для тестов.

## Структура `src/`

- `src/app/` — страницы, маршруты и глобальные стили Next.js.
- `src/styles/` — визуальные стили комиксов. Каждый стиль описан в отдельном файле; общие типы находятся в `src/styles/types.ts`, список доступных стилей — в `src/styles/registry.ts`, общие раскладки — в `src/styles/layouts.ts`.
- `src/occasions/` — поводы для комикса, вопросы покупателю и шаблоны сюжетов. Реестр находится в `src/occasions/index.ts`.
- `src/config/print-spec.ts` — спецификация печатного PDF и параметры обложки.
- `src/lib/` — общая серверная логика; переменные окружения и их валидация собраны в `src/lib/env.ts`.

Схема базы данных находится в `prisma/schema.prisma`.

## Как добавить новый стиль

1. Создайте отдельный файл `src/styles/<название>.ts` и экспортируйте из него конфигурацию типа `StyleConfig`. Полный список полей и допустимые значения описаны в [`src/styles/types.ts`](src/styles/types.ts); за образец можно взять существующий файл стиля.
2. Задайте уникальный `id`, локализованные `name` и `tagline` для русского, английского и китайского языков.
3. Заполните промпты `promptPreset`, `negative` и `sheetPreset`, направление чтения `readingDirection` и режим страниц `pageMode`.
4. Определите раскладки `layouts`, соотношение сторон обложки `coverAspect`, оформление реплик `bubbles`, шрифты `fonts` и параметры страницы: `gutter`, `panelBorder`, `pageBackground`, `accent`. Координаты и размеры ячеек раскладки задаются в долях страницы от `0` до `1`.
5. Импортируйте конфигурацию в [`src/styles/registry.ts`](src/styles/registry.ts) и добавьте её в массив `STYLES`. Другие реестры менять не требуется.

## Настройка спецификации печати

Печатные параметры задаются объектом `PRINT_SPEC` в [`src/config/print-spec.ts`](src/config/print-spec.ts). Их нужно согласовать с типографией:

- `trimWidthMm`, `trimHeightMm` — обрезной формат страницы;
- `bleedMm` и `safeMarginMm` — вылеты и безопасные поля;
- `dpi`, `colorSpace`, `pdfStandard` — разрешение, цветовое пространство и стандарт PDF;
- `totalPages`, `pageMultiple` — итоговое число полос и их кратность;
- `frontMatter`, `backMatter` — порядок служебных страниц;
- `cover` — тип обложки, загиб, толщина корешка и выгрузка отдельным файлом;
- `fileNames` — шаблоны имён PDF для блока и обложки.

Текущие значения описывают A5, твёрдую обложку, вылеты 3 мм, 300 dpi и блок из 16 полос с кратностью 4. Толщина корешка зависит от бумаги и числа полос, поэтому её необходимо уточнять у типографии. Функция `pagePixels` рассчитывает размер страницы с вылетами в пикселях.

## Локальный запуск

```bash
npm install
cp .env.example .env
```

Запустите PostgreSQL, примените миграции и поднимите API в отдельных терминалах:

```bash
npm run db:dev
npm run db:migrate
npm run dev -- -p 3101
npm run worker
```

Затем запустите Nuxt из `apps/web`:

```bash
NUXT_PUBLIC_API_BASE=http://localhost:3101 npm run dev -- --port 3000
```

В Windows CMD переменную для Nuxt можно задать так: `set NUXT_PUBLIC_API_BASE=http://localhost:3101&& npm run dev -- --port 3000`.

`npm run db:dev` поднимает встроенный PostgreSQL на порту `54329`. Оставьте процесс базы запущенным. Web доступен по адресу `http://localhost:3000`, API — `http://localhost:3101`.

Production-запуск API, Nuxt и worker, nginx, health/readiness, backup и restore описаны в [DEPLOYMENT.md](DEPLOYMENT.md).

## Тесты и браузерные проверки

Для полного набора нужны PostgreSQL, применённые миграции и установленные зависимости API и Nuxt:

```bash
npm test
npm run typecheck
npm run lint
```

Браузерные проверки используют только fake/test-провайдеры. Перед ними должны быть запущены Nuxt на `:3000`, API на `:3101` и worker; `AITUNNEL_LIVE=0` обязателен. Chromium устанавливается командой `npx playwright install chromium`.

```bash
node scripts/verify-reader-redesign.mjs
node tests/browser-preview-check.mjs
node tests/browser-edit-check.mjs
```

Адреса можно переопределить через `PANELTALE_WEB_URL` и `PANELTALE_API_URL`, путь к Chromium — через `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Проверка reader мокирует API и не требует worker. Остальные две проходят реальный wizard с неплатной генерацией. Скриншоты и временные артефакты сохраняются только в игнорируемом `tests/.tmp/`.

GitHub Actions (`.github/workflows/test.yml`) запускает тот же набор с изолированным PostgreSQL 17, без внешних AI- и платёжных вызовов.

### Миграции Prisma

`npm run db:migrate` применяет миграции из `prisma/migrations` в development и позволяет создать следующую миграцию после изменения `prisma/schema.prisma`. Не используйте `prisma db push` для обычного обновления схемы: история миграций должна быть общей для всех окружений.

На production и в другом уже подготовленном окружении применяйте только проверенные миграции без интерактивных вопросов:

```bash
npm run db:deploy
# Эквивалент: npx prisma migrate deploy
```

#### Подключение существующей БД без истории Prisma

Эти команды предназначены только для БД, созданной через `db:push` из схемы базового коммита `d176196`. Сначала создайте резервную копию. Затем проверьте, что схема БД в точности совпадает с baseline: команда `migrate diff` должна завершиться кодом `0` и вывести `No difference detected`. Код `2` означает расхождение — остановитесь и устраните drift, не отмечайте baseline применённым.

```bash
mkdir -p .data/migration-baseline
git show d176196:prisma/schema.prisma > .data/migration-baseline/schema.prisma
npx prisma migrate diff \
  --from-url "$DATABASE_URL" \
  --to-schema-datamodel .data/migration-baseline/schema.prisma \
  --exit-code
npx prisma migrate resolve --applied 20261221000000_baseline
npm run db:deploy
```

`migrate resolve` только записывает baseline в `_prisma_migrations`; `migrate deploy` затем применяет последующие миграции. Для пустой БД baseline не отмечайте: сразу выполните `npm run db:deploy`.

В репозитории хранятся только up-миграции; готовых down-миграций нет. `migrate deploy` не откатывает изменения — для отката нужна отдельно проверенная forward-миграция или восстановление из резервной копии.

Перед запуском заполните необходимые значения в `.env`. Состав переменных и значения по умолчанию соответствуют `src/lib/env.ts`.

## Админка

Nuxt-интерфейс доступен по адресу `/admin` после входа по magic link. Доступ имеют только учётные записи из `ADMIN_EMAILS` (email-адреса через запятую, регистр не важен); остальные получают HTTP 403. Пустой список не даёт административного доступа никому.

В админке доступны поиск и фильтрация заказов, детали оплаты и генерации, фактические расходы, ошибки и история статусов. Для прерванной генерации кнопка «Возобновить» после подтверждения ставит в очередь продолжение с первой неготовой страницы. Незавершённые страницы могут потребовать новых платных запросов; готовые страницы повторно не создаются.

## Безопасность

API-ключи, пароли, токены и секреты подписи хранятся только в локальном `.env`. Не коммитьте `.env` и другие локальные файлы окружения в репозиторий и не переносите реальные секреты в `.env.example`: в нём секретные значения должны оставаться пустыми.
