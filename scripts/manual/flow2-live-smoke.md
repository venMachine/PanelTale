# Flow2 live smoke (manual, paid)

НЕ запускается Vitest, CI или fake-E2E. Только после отдельного подтверждения владельца: модель, объём и лимит расходов.

## Подтверждённый контур T-20(b)

- 1 герой, 2 страницы; оплата только `PAYMENT_PROVIDER=fake`.
- Image cascade: `gpt-image-2.6-sunburst → flux-3-image → flux-3-1-image`.
- Story cascade: `gemini-helium → qwen4-max → deepseek-v4.1-flash-1214`; VLM QA обязателен.
- `GENERATION_SPEND_LIMIT_BASE_RUB=250`, `GENERATION_SPEND_LIMIT_PER_PAGE_RUB=0`.
- Без повторов ожидаются 8 платных вызовов: story, character sheet, cover, 2 страницы, 3 VLM QA.
- Это лимит остановки перед новыми вызовами, не абсолютный потолок: уже начатые network retry могут превысить его. Фактическая стоимость — только сумма `Generation.costRub` из `usage.cost_rub`.

## Preflight

1. `DATABASE_URL` указывает на изолированный PostgreSQL `54330`; `SELECT 1` успешен.
2. В `pgboss.job` нет `created/retry/active` заданий; других workers нет.
3. Provider availability проверен бесплатным public endpoint; сама генерация этим не проверяется.
4. API `3205`, Web `3206`, отдельное хранилище `.data/t20-live-storage`.
5. API и isolated worker используют `NODE_ENV=development`: production env запрещает HTTP и fake payments.
6. Live script без `PANELTALE_LIVE_SMOKE=1` завершается до запуска браузера.

## Запуск на Windows из корня репозитория

```bat
call storage\t20-live-api-env.bat
npx next dev --port 3205
```

```bat
call storage\t20-live-web-env.bat
node apps\web\.output\server\index.mjs
```

```bat
call storage\t20-live-worker-env.bat
npm run worker
```

Отдельная команда с явным live guard:

```bat
call storage\t20-live-api-env.bat
set PANELTALE_MAIL_OUTBOX_DIR=.data/mail-outbox
set PANELTALE_LIVE_SMOKE=1
set PANELTALE_WEB_URL=http://127.0.0.1:3206
set PANELTALE_API_URL=http://127.0.0.1:3205
set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=C:\Users\User\AppData\Local\ms-playwright\chromium-1260\chrome-win64\chrome.exe
npx tsx scripts/manual/flow2-live-smoke.mjs
```

## Продолжение после browser timeout

Не создавать новый заказ и не повторять story. Скрипт принимает явную пару `PANELTALE_LIVE_ORDER_ID` + `PANELTALE_LIVE_EMAIL`, проверяет владельца, `DRAFT`, 2 страницы и существующий `storyJson`, затем открывает сохранённый черновик. Перед обложкой дополнительно проверяется, что успешный `TEXT_STORY` ровно один.

```bat
set PANELTALE_LIVE_ORDER_ID=<existing-order-id>
set PANELTALE_LIVE_EMAIL=<existing-smoke-email>
```

После автоперехода middleware на `/preview` скрипт перезагружает страницу перед ручным запуском обложки: это убирает оставшийся `story-visual` overlay и проверяет восстановление после reload.

## Acceptance и evidence

- Story создан; до ручной кнопки есть только обложка.
- Fake checkout создаёт один `SUCCEEDED` payment и одну `book.full` job.
- Заказ `PAID → GENERATING → READY`; cover + 2 страницы открываются в ридере.
- PDF: HTTP 200, `%PDF`, ровно 3 встроенных страницы; повторный вход открывает тот же заказ и PDF.
- Rendered pages и raw panel artifacts существуют; исходные фото удалены после сборки.
- У каждого успешного Generation есть `costRub` и live `requestId`; страницы используют успешную cover-модель.
- Повторный `resume` для `READY` отклонён: новых Generation/payment нет. Прерванный resume и owner-token проверены отдельно fake-тестами T-20(a).
- Скрипт НЕ удаляет live-заказ. Evidence: `tests/.tmp/live-smoke-result.json`, `tests/.tmp/live-smoke-<orderId>.pdf` и `.data/t20-live-storage/orders/<orderId>/`.

После прогона остановить worker, API и Web. Live-заказ и ledger сохранить для аудита; секреты и signed URLs в репозиторий не включать.
