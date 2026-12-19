import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/**
 * Короткоживущая подпись на конкретный файл конкретного черновика.
 * Замена постоянному guestToken в URL файла: подпись не даёт доступа
 * к другим файлам и не позволяет изменять черновик.
 *
 * Секрет — AUTH_SECRET. В разработке без него используется случайный
 * секрет процесса: после перезапуска backend подписи просто истекают,
 * frontend перезапрашивает черновик и получает свежие URL.
 */
let ephemeralSecret: string | null = null;

function secret(): string {
  const configured = env().AUTH_SECRET;
  if (configured) return configured;
  if (!ephemeralSecret) ephemeralSecret = randomBytes(32).toString("hex");
  return ephemeralSecret;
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
