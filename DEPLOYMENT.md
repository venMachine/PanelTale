# Production: запуск, обновление и восстановление

Документ описывает три процесса: Next.js API (`3101`), Nuxt web (`3210`) и pg-boss worker. Публичный трафик проходит через nginx. Команды предполагают Linux, Node.js 22+, PostgreSQL и установку проекта в `/opt/paneltale`; пути и домен нужно заменить на фактические.

## 1. Подготовка

```bash
cd /opt/paneltale
npm ci
npm ci --prefix apps/web
cp .env.example /etc/paneltale/paneltale.env
chmod 600 /etc/paneltale/paneltale.env
```

Заполнить `/etc/paneltale/paneltale.env` по `src/lib/env.ts`. Для production обязательны HTTPS URL, `AUTH_SECRET` длиной от 32 символов, PostgreSQL, приватный S3, AITunnel, ЮKassa и SMTP. `APP_URL` и `WEB_URL` должны указывать на публичный сайт, например `https://comics.example.ru`.

Не выводить env-файл в терминал или журнал. Не использовать `NODE_ENV=production` с fake-генерацией или fake-оплатой: startup guard это запрещает.

## 2. Миграции и сборка

```bash
cd /opt/paneltale
set -a
. /etc/paneltale/paneltale.env
set +a
npm run db:deploy
npm run build
npm run build --prefix apps/web
```

`db:deploy` не откатывает миграции. Перед обновлением сделать backup и проверить миграции на копии production-данных.

## 3. systemd

### `/etc/systemd/system/paneltale-api.service`

```ini
[Unit]
Description=PanelTale Next.js API
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=paneltale
Group=paneltale
WorkingDirectory=/opt/paneltale
EnvironmentFile=/etc/paneltale/paneltale.env
Environment=NODE_ENV=production
Environment=HOSTNAME=127.0.0.1
Environment=PORT=3101
ExecStart=/usr/bin/npm run start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### `/etc/systemd/system/paneltale-worker.service`

```ini
[Unit]
Description=PanelTale pg-boss worker
After=network-online.target postgresql.service paneltale-api.service
Wants=network-online.target

[Service]
Type=simple
User=paneltale
Group=paneltale
WorkingDirectory=/opt/paneltale
EnvironmentFile=/etc/paneltale/paneltale.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/npm run worker
Restart=on-failure
RestartSec=5
TimeoutStopSec=45

[Install]
WantedBy=multi-user.target
```

Worker корректно ожидает активные задачи до `WORKER_SHUTDOWN_TIMEOUT_MS`; `TimeoutStopSec` должен быть больше этого значения. Не запускать несколько экземпляров без отдельной проверки lease и queue semantics.

### `/etc/systemd/system/paneltale-web.service`

```ini
[Unit]
Description=PanelTale Nuxt web
After=network-online.target paneltale-api.service
Wants=network-online.target

[Service]
Type=simple
User=paneltale
Group=paneltale
WorkingDirectory=/opt/paneltale/apps/web
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3210
ExecStart=/usr/bin/node /opt/paneltale/apps/web/.output/server/index.mjs
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Запуск и обновление:

```bash
sudo systemctl daemon-reload
sudo systemctl enable paneltale-api paneltale-worker paneltale-web
sudo systemctl restart paneltale-api paneltale-worker paneltale-web
sudo systemctl status paneltale-api paneltale-worker paneltale-web
```

Логи:

```bash
journalctl -u paneltale-api -u paneltale-worker -u paneltale-web --since "15 minutes ago"
```

Job-логи worker — по одной JSON-строке: `orderId`, `jobId`, `operation`, `attempt`, а ledger-логи дополнительно содержат `costRub`. Тексты пожеланий, имена героев, email, содержимое изображений и сообщения ошибок в structured job logs не записываются.

## 4. nginx

`nitro.devProxy` работает только в development. В production `/api` проксируется nginx напрямую в Next.js, остальные запросы — в Nuxt.

```nginx
# Директива limit_req_zone задаётся в контексте http, не внутри server.
limit_req_zone $binary_remote_addr zone=paneltale_ready:1m rate=12r/m;

server {
    listen 443 ssl http2;
    server_name comics.example.ru;

    # ssl_certificate и ssl_certificate_key задаются после выпуска сертификата.
    client_max_body_size 25m;

    location = /api/health/ready {
        limit_req zone=paneltale_ready burst=5 nodelay;
        limit_req_status 429;
        proxy_pass http://127.0.0.1:3101;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Nginx-Client-IP $remote_addr;
        proxy_read_timeout 5s;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:3101;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        # Безусловно перезаписывает клиентское значение.
        proxy_set_header X-Nginx-Client-IP $remote_addr;
        proxy_read_timeout 120s;
    }

    location / {
        proxy_pass http://127.0.0.1:3210;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

В env API установить `TRUSTED_CLIENT_IP_HEADER=x-nginx-client-ip`. Не использовать этот заголовок как доверенный при другой схеме проксирования, если он не перезаписывается на каждый запрос.

Проверка конфигурации и reload:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

## 5. Health и readiness

- `GET /api/health/live` — liveness процесса Next.js, всегда без проверки зависимостей; ожидаемый ответ `200 {"status":"ok"}`.
- `GET /api/health` — совместимый alias liveness с тем же ответом.
- `GET /api/health/ready` — readiness: `SELECT 1` в PostgreSQL и запись/чтение/удаление временного объекта `.health/<uuid>` в storage. `200` означает готовность, `503` — ошибку, таймаут 3 секунд или недоступность БД/storage. Ответ содержит только статусы, без сообщений ошибок и секретов. Результат, включая `503`, кешируется в процессе на 5 секунд; параллельные запросы используют одну проверку. Nginx дополнительно ограничивает частоту запросов по IP.

```bash
curl --fail --silent https://comics.example.ru/api/health/live
curl --fail --silent https://comics.example.ru/api/health/ready
```

Для systemd после deploy проверять liveness и readiness. Readiness не использовать как liveness: временный сбой S3/БД не должен вызывать бесконечный restart API. Таймаут ограничивает ожидание HTTP-ответа, но не отменяет уже начатый вызов Prisma/S3; общий in-flight, кеш и nginx ограничивают число таких вызовов.

## 6. Backup PostgreSQL

```bash
sudo install -d -m 700 /var/backups/paneltale
set -a
. /etc/paneltale/paneltale.env
set +a
pg_dump "$DATABASE_URL" \
  --format=custom \
  --file="/var/backups/paneltale/paneltale-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Хранить копии вне сервера приложения, с ограничением доступа и политикой retention. Регулярно проверять восстановление на отдельной БД; наличие dump без restore-теста не считается проверенным backup.

Для S3 настроить versioning/object lock по правилам провайдера и отдельную копию бакета. При использовании AWS CLI:

```bash
aws s3 sync "s3://${S3_BUCKET}" /var/backups/paneltale/s3 \
  --endpoint-url "$S3_ENDPOINT"
```

## 7. Restore

Сначала восстановить dump в отдельную тестовую БД и проверить миграции/запуск. Restore в production — деструктивная операция: остановить запись, сохранить текущий dump и только затем заменять данные.

```bash
sudo systemctl stop paneltale-worker paneltale-web paneltale-api
pg_restore --clean --if-exists \
  --dbname="$DATABASE_URL" \
  /var/backups/paneltale/paneltale-YYYYMMDDTHHMMSSZ.dump
npm run db:deploy
sudo systemctl start paneltale-api paneltale-worker paneltale-web
curl --fail --silent https://comics.example.ru/api/health/ready
```

Для восстановления S3 сначала скопировать текущее состояние бакета. Затем синхронизировать проверенную копию в отдельный бакет, проверить доступ и переключить `S3_BUCKET`. Не запускать `aws s3 sync --delete` в production без отдельной проверки.

После восстановления проверить health/readiness, вход, доступ к файлам и состояние незавершённых заказов. Платные generation jobs вручную не перезапускать без проверки Generation ledger и лимита заказа.

## 8. Quality gates перед deploy

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run build --prefix apps/web
npm exec --prefix apps/web -- nuxi typecheck
```

Для Nuxt отдельные lint/test команды пока не настроены; не считать их выполненными. Платные live smoke-тесты в обязательный локальный/CI gate не включать.
