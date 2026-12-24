import { createHash, createHmac, randomBytes } from "node:crypto";
import { db } from "./db";
import { env } from "./env";
import { authSecret } from "./auth-secret";

/**
 * Passwordless-вход по одноразовой ссылке + серверные сессии.
 * В БД — только sha256-хэши токенов; сами токены и ссылки в логи не пишем.
 */

export const SESSION_COOKIE = "pt_session";
const LOGIN_TTL_MS = 24 * 60 * 60 * 1000; // ссылка живёт сутки
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // сессия 30 дней

// Простое ограничение частоты запросов ссылки (на email и на IP).
const loginAttempts = new Map<string, number[]>();
const LOGIN_LIMIT = 5; // писем в час на email
const IP_LIMIT = 30; // запросов в час с IP

function limitedBucket(key: string, limit: number) {
  const now = Date.now();
  const list = (loginAttempts.get(key) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  if (list.length >= limit) {
    loginAttempts.set(key, list);
    return true;
  }
  list.push(now);
  loginAttempts.set(key, list);
  return false;
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isRateLimited(email: string, ip: string) {
  if (limitedBucket(`email:${email}`, LOGIN_LIMIT)) return true;
  // "local" — маркер отсутствия внешнего IP в dev; в проде IP всегда реальный.
  if (ip !== "local" && limitedBucket(`ip:${ip}`, IP_LIMIT)) return true;
  return false;
}

export async function createLoginToken(email: string) {
  const token = randomBytes(32).toString("hex");
  await db.loginToken.create({
    data: { email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LOGIN_TTL_MS) },
  });
  return token;
}

export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function verifyLoginToken(token: string) {
  const record = await db.loginToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new AuthError(401, "link invalid or expired");
  }
  const user = await db.user.upsert({
    where: { email: record.email },
    create: { email: record.email },
    update: {},
  });
  const sessionToken = randomBytes(32).toString("hex");
  const [, session] = await db.$transaction([
    db.loginToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    db.session.create({
      data: { tokenHash: sha256(sessionToken), userId: user.id, expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
    }),
  ]);
  void session;
  return { user, sessionToken };
}

export function sessionCookie(token: string, maxAgeSec: number) {
  const secure = env().NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function getSessionUser(req: Request) {
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (!match) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(match[1]!) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
}

/** CSRF для cookie-сессии: hmac от хэша сессии, выдаётся в /api/account/me. */
export function csrfForSession(sessionToken: string) {
  return createHmac("sha256", authSecret()).update(`csrf:${sha256(sessionToken)}`).digest("hex");
}

export async function requireUser(req: Request) {
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (!match) throw new AuthError(401, "unauthorized");
  const user = await getSessionUser(req);
  if (!user) throw new AuthError(401, "unauthorized");
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    const csrf = req.headers.get("x-pt-csrf") ?? "";
    if (!csrf || csrf !== csrfForSession(match[1]!)) throw new AuthError(403, "bad csrf token");
  }
  return user;
}

/** CSRF-проверка для session-авторизации вне account-роутов (например, draft API). */
export function checkCsrf(req: Request) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return true;
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (!match) return false;
  const csrf = req.headers.get("x-pt-csrf") ?? "";
  return !!csrf && csrf === csrfForSession(match[1]!);
}

export async function destroySession(req: Request) {
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (match) await db.session.deleteMany({ where: { tokenHash: sha256(match[1]!) } });
}
