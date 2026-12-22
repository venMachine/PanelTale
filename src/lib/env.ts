import { z } from "zod";

/**
 * Все переменные окружения проекта. Единственный источник правды для .env.example.
 * Секреты только в .env, в код и логи не попадают.
 */
const bool = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  // Публичный URL фронтенда (Nuxt): сюда ведут magic link и редиректы после входа
  WEB_URL: z.url().default("http://localhost:3210"),
  DATABASE_URL: z.string().min(1),

  // AITunnel — единственный провайдер ИИ
  AITUNNEL_API_KEY: z.string().default(""),
  AITUNNEL_BASE_URL: z.url().default("https://api.aitunnel.ru/v1"),
  AITUNNEL_FALLBACK_BASE_URL: z.url().default("https://ru-api.aitunnel.ru/v1"),
  AITUNNEL_TEXT_MODEL: z.string().default("gpt-5-mini"),
  AITUNNEL_IMAGE_MODEL: z.string().default("flux-3-1-image"),
  AITUNNEL_IMAGE_RESOLUTION: z.enum(["1K", "2K", "4K"]).default("2K"),

  // Хранилище: local (папка) для разработки, s3 для прода
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("./.data/storage"),
  S3_ENDPOINT: z.string().default(""),
  S3_REGION: z.string().default("ru-central1"),
  S3_BUCKET: z.string().default(""),
  S3_ACCESS_KEY_ID: z.string().default(""),
  S3_SECRET_ACCESS_KEY: z.string().default(""),

  // Сессии, подпись токенов
  AUTH_SECRET: z.string().default(""),

  // Почта (вход по ссылке, письма покупателю и в типографию)
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  MAIL_FROM: z.string().default(""),

  // ЮKassa (самозанятый: чеки уходят в «Мой налог» на стороне ЮKassa)
  YOOKASSA_SHOP_ID: z.string().default(""),
  YOOKASSA_SECRET_KEY: z.string().default(""),

  // Stripe — выключен до появления зарубежного юрлица
  STRIPE_ENABLED: bool,
  STRIPE_SECRET_KEY: z.string().default(""),
  STRIPE_WEBHOOK_SECRET: z.string().default(""),

  // Гео: имя заголовка страны от CDN/nginx, иначе локальная GeoLite2
  GEO_COUNTRY_HEADER: z.string().default("x-country-code"),
  GEOLITE2_DB_PATH: z.string().default(""),

  // Капча
  SMARTCAPTCHA_CLIENT_KEY: z.string().default(""),
  SMARTCAPTCHA_SERVER_KEY: z.string().default(""),
  YANDEX_SMARTCAPTCHA_SECRET: z.string().default(""),

  // Preview quota
  PREVIEW_QUOTA_IP_PER_MONTH: z.coerce.number().default(2),
  PREVIEW_QUOTA_USER_PER_MONTH: z.coerce.number().default(3),

  // VLM QA
  FLOW2_VLM_MAX_RETRIES: z.coerce.number().default(1),
  FLOW2_STORY_EXPIRE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(60 * 60),
  FLOW2_COVER_EXPIRE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(2 * 60 * 60),
  FLOW2_FULL_EXPIRE_BASE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(60 * 60),
  FLOW2_FULL_EXPIRE_PER_PAGE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(60 * 60),
  WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(30_000),
  VLM_QA_REQUIRED: bool,

  // СДЭК
  CDEK_API_URL: z.url().default("https://api.edu.cdek.ru/v2"),
  CDEK_CLIENT_ID: z.string().default(""),
  CDEK_CLIENT_SECRET: z.string().default(""),
  CDEK_FROM_CITY_CODE: z.coerce.number().default(44), // Москва

  // Печатная версия: новые PRINT-заказы и оформление оплаты отключены по умолчанию
  PRINT_ENABLED: bool,

  // Типография: куда и как отправлять заказ
  PRINTSHOP_EMAIL: z.string().default(""),
  PRINTSHOP_EMAIL_CC: z.string().default(""),
  PRINTSHOP_SUBJECT_PREFIX: z.string().default("PanelTale заказ"),
  PRINTSHOP_ATTACH_MODE: z.enum(["attachment", "link"]).default("link"),

  // Telegram-уведомления владельцу
  TELEGRAM_BOT_TOKEN: z.string().default(""),
  TELEGRAM_CHAT_ID: z.string().default(""),

  // Самозанятый: годовой лимит и порог предупреждения, ₽
  NPD_YEAR_LIMIT_RUB: z.coerce.number().default(2_400_000),
  NPD_WARN_AT_RUB: z.coerce.number().default(2_000_000),

  // Админка
  ADMIN_EMAILS: z.string().default(""),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}
