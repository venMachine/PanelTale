import { randomBytes } from "node:crypto";
import { env } from "./env";

/**
 * В production AUTH_SECRET обязателен по схеме env. Для development/test без
 * секрета используется случайный ключ процесса на globalThis: Next dev загружает
 * роуты в отдельных module registry, но подписи должны оставаться совместимыми.
 */
const secretGlobal = globalThis as typeof globalThis & { __panelTaleAuthSecret?: string };

export function authSecret(): string {
  const config = env();
  if (config.AUTH_SECRET) return config.AUTH_SECRET;
  if (config.NODE_ENV === "production") throw new Error("AUTH_SECRET is required in production");
  if (!secretGlobal.__panelTaleAuthSecret) secretGlobal.__panelTaleAuthSecret = randomBytes(32).toString("hex");
  return secretGlobal.__panelTaleAuthSecret;
}
