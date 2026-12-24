import { z } from "zod";

export function envFlagEnabled(value: string | undefined): boolean {
  return value === "true" || value === "1";
}

/**
 * Все переменные окружения проекта. Единственный источник правды для .env.example.
 * Секреты только в .env, в код и логи не попадают.
 */
const bool = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform(envFlagEnabled);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  // Публичный URL фронтенда (Nuxt): сюда ведут magic link и редиректы после входа
  WEB_URL: z.url().default("http://localhost:3210"),
  DATABASE_URL: z.string().min(1),
  GENERATION_PROVIDER: z.enum(["test", "fake", "failing", "aitunnel"]).default("fake"),

  // AITunnel — единственный провайдер ИИ
  AITUNNEL_API_KEY: z.string().default(""),
  AITUNNEL_LIVE: z.enum(["0", "1"]).default("0"),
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
  PAYMENT_PROVIDER: z.enum(["fake", "yookassa"]).default("yookassa"),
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

  // Доверенный IP: имя одиночного заголовка, который nginx перезаписывает на каждом запросе.
  // Пустое значение безопасно: клиентские X-Forwarded-For/X-Real-IP игнорируются, используется unknown.
  TRUSTED_CLIENT_IP_HEADER: z.string().default(""),

  // Preview quota
  PREVIEW_QUOTA_IP_PER_MONTH: z.coerce.number().default(2),
  PREVIEW_QUOTA_USER_PER_MONTH: z.coerce.number().default(3),
  STORY_QUOTA_IP_PER_MONTH: z.coerce.number().int().nonnegative().default(2),
  STORY_QUOTA_USER_PER_MONTH: z.coerce.number().int().nonnegative().default(3),
  GUEST_DRAFT_QUOTA_IP_PER_MONTH: z.coerce.number().int().nonnegative().default(3),

  // VLM QA
  FLOW2_VLM_MAX_RETRIES: z.coerce.number().default(1),
  FLOW2_STORY_EXPIRE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(60 * 60),
  FLOW2_COVER_EXPIRE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(2 * 60 * 60),
  FLOW2_FULL_EXPIRE_BASE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(60 * 60),
  FLOW2_FULL_EXPIRE_PER_PAGE_SECONDS: z.coerce.number().int().min(1).max(86_399).default(60 * 60),
  WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(30_000),
  RETENTION_INTERVAL_MS: z.coerce.number().int().min(1_000).default(3_600_000),
  RETENTION_DRAFT_DAYS: z.coerce.number().int().min(1).default(30),
  RETENTION_FAILED_PHOTOS_DAYS: z.coerce.number().int().min(1).default(30),
  RETENTION_READY_SHEETS_DAYS: z.coerce.number().int().min(1).default(90),
  RETENTION_STORY_FILES_DAYS: z.coerce.number().int().min(1).default(30),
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
}).superRefine((value, ctx) => {
  if (value.NODE_ENV !== "production") return;

  const required = (key: keyof typeof value, message = `${key} is required in production`) => {
    if (!value[key]) ctx.addIssue({ code: "custom", path: [key], message });
  };
  const https = (key: "APP_URL" | "WEB_URL" | "S3_ENDPOINT") => {
    if (!value[key].startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: [key], message: `${key} must use HTTPS in production` });
    }
  };

  https("APP_URL");
  https("WEB_URL");
  if (value.AUTH_SECRET.length < 32) {
    ctx.addIssue({ code: "custom", path: ["AUTH_SECRET"], message: "AUTH_SECRET must contain at least 32 characters in production" });
  }
  required("AITUNNEL_API_KEY");
  if (value.GENERATION_PROVIDER !== "aitunnel") {
    ctx.addIssue({ code: "custom", path: ["GENERATION_PROVIDER"], message: "Fake generation is forbidden in production" });
  }
  if (value.AITUNNEL_LIVE !== "1") {
    ctx.addIssue({ code: "custom", path: ["AITUNNEL_LIVE"], message: "AITUNNEL_LIVE=1 is required in production" });
  }
  if (value.PAYMENT_PROVIDER !== "yookassa") {
    ctx.addIssue({ code: "custom", path: ["PAYMENT_PROVIDER"], message: "Fake payments are forbidden in production" });
  }
  required("YOOKASSA_SHOP_ID");
  required("YOOKASSA_SECRET_KEY");
  required("SMTP_HOST");
  required("SMTP_USER");
  required("SMTP_PASSWORD");
  required("MAIL_FROM");
  if (value.STORAGE_DRIVER !== "s3") {
    ctx.addIssue({ code: "custom", path: ["STORAGE_DRIVER"], message: "Private S3 storage is required in production" });
  }
  required("S3_ENDPOINT");
  https("S3_ENDPOINT");
  required("S3_BUCKET");
  required("S3_ACCESS_KEY_ID");
  required("S3_SECRET_ACCESS_KEY");
});

export type Env = z.infer<typeof schema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  return schema.parse(source);
}

export function fakePaymentsAllowed(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.NODE_ENV !== "production" && source.PAYMENT_PROVIDER === "fake";
}

export function assertGenerationProviderAllowed(source: NodeJS.ProcessEnv = process.env) {
  if (source.NODE_ENV === "production" && source.GENERATION_PROVIDER !== "aitunnel") {
    throw new Error("Fake generation is forbidden in production");
  }
}

let cached: Env | null = null;

export function env(): Env {
  if (!cached) cached = parseEnv(process.env);
  return cached;
}
