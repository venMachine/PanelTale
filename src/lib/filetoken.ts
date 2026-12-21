import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/**
 * Короткоживущая подпись на конкретный файл конкретного черновика.
 * Замена постоянному guestToken в URL файла: подпись не даёт доступа
 * к другим файлам и не позволяет изменять черновик.
 *
 * Секрет — AUTH_SECRET. В разработке без него используется случайный
 * секрет процесса на globalThis: Next dev загружает роуты в отдельных
 * module registry, поэтому модульная переменная даёт разные подписи.
 * После перезапуска backend подписи истекают, frontend получает свежие URL.
 */
const secretGlobal = globalThis as typeof globalThis & { __panelTaleFileSecret?: string };

function secret(): string {
  const configured = env().AUTH_SECRET;
  if (configured) return configured;
  if (!secretGlobal.__panelTaleFileSecret) secretGlobal.__panelTaleFileSecret = randomBytes(32).toString("hex");
  return secretGlobal.__panelTaleFileSecret;
}

const DEFAULT_TTL_SEC = 3600;

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

export function signFileToken(orderId: string, key: string, ttlSec = DEFAULT_TTL_SEC) {
  const expires = Math.floor(Date.now() / 1000) + ttlSec;
  const signature = sign(`${orderId}:${key}:${expires}`);
  return { expires, signature };
}

export function fileUrl(orderId: string, key: string, ttlSec = DEFAULT_TTL_SEC) {
  const { expires, signature } = signFileToken(orderId, key, ttlSec);
  return `/api/files/${key}?e=${expires}&s=${signature}`;
}

export function verifyFileToken(orderId: string, key: string, expires: number, signature: string) {
  if (!Number.isInteger(expires) || expires < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(sign(`${orderId}:${key}:${expires}`), "hex");
  const provided = Buffer.from(signature, "hex");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
