import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, promises as fsp } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Тесты входа по ссылке, сессий, кабинета и привязки черновика.
 * Локальная embedded-БД + outbox-адаптер писем (.data/mail-outbox).
 * Токены и ссылки в вывод не печатаем.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-auth-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

const BASE = "http://test.local";
let POST_LOGIN: typeof import("../src/app/api/auth/login/route").POST;
let POST_VERIFY: typeof import("../src/app/api/auth/verify/route").POST;
let POST_LOGOUT: typeof import("../src/app/api/auth/logout/route").POST;
let GET_ME: typeof import("../src/app/api/account/me/route").GET;
let GET_ORDERS: typeof import("../src/app/api/account/orders/route").GET;
let GET_ORDER: typeof import("../src/app/api/account/orders/[id]/route").GET;
let POST_CLAIM: typeof import("../src/app/api/account/claim/route").POST;
let POST_DRAFT: typeof import("../src/app/api/drafts/route").POST;
let db: typeof import("../src/lib/db").db;

const createdUsers: string[] = [];
const createdOrders: string[] = [];
const testEmail = `user-${Date.now()}@example.com`;
const otherEmail = `other-${Date.now()}@example.com`;
const originalGuestLimit = process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
const originalTrustedIpHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
const trustedIpHeader = "x-paneltale-test-client-ip";
const testIp = `fd00::${Array.from({ length: 4 }, () => randomBytes(2).toString("hex")).join(":")}`;
process.env.TRUSTED_CLIENT_IP_HEADER = trustedIpHeader;

function req(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", [trustedIpHeader]: testIp, ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function readLastLoginUrl(email: string) {
  const dir = path.resolve(".data/mail-outbox");
  const files = (await fsp.readdir(dir)).filter((f) => f.startsWith("login-")).sort();
  for (const file of files.reverse()) {
    const data = JSON.parse(await fsp.readFile(path.join(dir, file), "utf8")) as { to: string; url: string };
    if (data.to === email) return data.url;
  }
  throw new Error("login email not found in outbox");
}

function sessionOf(res: Response) {
  const cookie = res.headers.get("set-cookie") ?? "";
  const match = cookie.match(/pt_session=([^;]+)/);
  if (!match) throw new Error("no session cookie");
  return match[1]!;
}

async function loginAs(email: string) {
  await POST_LOGIN(req("/api/auth/login", "POST", { email }));
  const url = await readLastLoginUrl(email);
  const token = new URL(url).searchParams.get("token")!;
  const res = await POST_VERIFY(req("/api/auth/verify", "POST", { token }));
  const session = sessionOf(res);
  const me = await GET_ME(req("/api/account/me", "GET", undefined, { cookie: `pt_session=${session}` }));
  const { csrfToken } = await me.json();
  return { session, csrfToken, cookie: `pt_session=${session}` };
}

beforeAll(async () => {
  process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "1000";
  ({ POST: POST_LOGIN } = await import("../src/app/api/auth/login/route"));
  ({ POST: POST_VERIFY } = await import("../src/app/api/auth/verify/route"));
  ({ POST: POST_LOGOUT } = await import("../src/app/api/auth/logout/route"));
  ({ GET: GET_ME } = await import("../src/app/api/account/me/route"));
  ({ GET: GET_ORDERS } = await import("../src/app/api/account/orders/route"));
  ({ GET: GET_ORDER } = await import("../src/app/api/account/orders/[id]/route"));
  ({ POST: POST_CLAIM } = await import("../src/app/api/account/claim/route"));
  ({ POST: POST_DRAFT } = await import("../src/app/api/drafts/route"));
  ({ db } = await import("../src/lib/db"));
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  await db.loginToken.deleteMany({ where: { email: { in: [testEmail, otherEmail] } } });
  await db.guestDraftQuota.deleteMany({ where: { subject: `ip:${testIp}` } });
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  if (originalGuestLimit === undefined) delete process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
  else process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = originalGuestLimit;
  if (originalTrustedIpHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedIpHeader;
});

describe("вход по ссылке", () => {
  it("запрос ссылки: нейтральный ответ и для известного, и для неизвестного email", async () => {
    const known = await POST_LOGIN(req("/api/auth/login", "POST", { email: testEmail }));
    expect(known.status).toBe(200);
    expect(await known.json()).toEqual({ ok: true });
    const unknown = await POST_LOGIN(req("/api/auth/login", "POST", { email: "nobody@example.com" }));
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual({ ok: true });
  });

  it("успешный вход: сессия, /me, одноразовость и истёкшие ссылки", async () => {
    const { session } = await loginAs(testEmail);
    const user = await db.user.findUniqueOrThrow({ where: { email: testEmail } });
    createdUsers.push(user.id);

    const me = await GET_ME(req("/api/account/me", "GET", undefined, { cookie: `pt_session=${session}` }));
    expect(me.status).toBe(200);
    expect((await me.json()).email).toBe(testEmail);

    // повторное использование той же ссылки
    await POST_LOGIN(req("/api/auth/login", "POST", { email: testEmail }));
    const url = await readLastLoginUrl(testEmail);
    const token = new URL(url).searchParams.get("token")!;
    await POST_VERIFY(req("/api/auth/verify", "POST", { token }));
    const reuse = await POST_VERIFY(req("/api/auth/verify", "POST", { token }));
    expect(reuse.status).toBe(401);

    // истёкшая ссылка
    const { createHash, randomBytes } = await import("node:crypto");
    const expired = randomBytes(32).toString("hex");
    await db.loginToken.create({
      data: { email: testEmail, tokenHash: createHash("sha256").update(expired).digest("hex"), expiresAt: new Date(Date.now() - 1000) },
    });
    const stale = await POST_VERIFY(req("/api/auth/verify", "POST", { token: expired }));
    expect(stale.status).toBe(401);
  });
});

describe("привязка черновика и доступ", () => {
  it("claim привязывает, идемпотентен, чужой черновик — 404; владение списком и заказом", async () => {
    const alice = await loginAs(testEmail);
    const bob = await loginAs(otherEmail);
    const other = await db.user.findUniqueOrThrow({ where: { email: otherEmail } });
    createdUsers.push(other.id);

    // гостевой черновик
    const res = await POST_DRAFT(req("/api/drafts", "POST", { locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL" }));
    const { id: draftId, token: guestToken } = await res.json();
    createdOrders.push(draftId);

    // привязка без сессии — 401
    const noAuth = await POST_CLAIM(req("/api/account/claim", "POST", { draftId, guestToken }));
    expect(noAuth.status).toBe(401);

    // привязка владельцем гостевого токена
    const claim = await POST_CLAIM(req("/api/account/claim", "POST", { draftId, guestToken }, { cookie: alice.cookie, "x-pt-csrf": alice.csrfToken }));
    expect(claim.status).toBe(200);

    // повторная привязка — ok, дубликата нет
    const again = await POST_CLAIM(req("/api/account/claim", "POST", { draftId, guestToken }, { cookie: alice.cookie, "x-pt-csrf": alice.csrfToken }));
    expect(again.status).toBe(404); // старый guestToken ротирован — это и есть отзыв guest-доступа
    const orders = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie: alice.cookie }));
    expect((await orders.json()).orders.filter((o: { id: string }) => o.id === draftId)).toHaveLength(0);

    // черновик доступен владельцу по сессии без guestToken
    const mine = await GET_ORDER(req(`/api/account/orders/${draftId}`, "GET", undefined, { cookie: alice.cookie }), { params: Promise.resolve({ id: draftId }) });
    expect(mine.status).toBe(200);

    // чужой пользователь: список пуст, заказ 404
    const foreign = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie: bob.cookie }));
    expect((await foreign.json()).orders.filter((o: { id: string }) => o.id === draftId)).toHaveLength(0);
    const foreignOrder = await GET_ORDER(req(`/api/account/orders/${draftId}`, "GET", undefined, { cookie: bob.cookie }), { params: Promise.resolve({ id: draftId }) });
    expect(foreignOrder.status).toBe(404);

    // изменение чужого черновика по сессии Боба — 404
    const { PATCH } = await import("../src/app/api/drafts/[id]/route");
    const patch = await PATCH(req(`/api/drafts/${draftId}`, "PATCH", { currentStep: "story" }, { cookie: bob.cookie, "x-pt-csrf": bob.csrfToken }), { params: Promise.resolve({ id: draftId }) });
    expect(patch.status).toBe(404);

    // а владельцу можно
    const patchMine = await PATCH(req(`/api/drafts/${draftId}`, "PATCH", { currentStep: "story" }, { cookie: alice.cookie, "x-pt-csrf": alice.csrfToken }), { params: Promise.resolve({ id: draftId }) });
    expect(patchMine.status).toBe(200);

    await db.order.update({ where: { id: draftId }, data: { storyJson: { status: "story_ready" } } });
    const readyOrders = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie: alice.cookie }));
    expect((await readyOrders.json()).orders.filter((o: { id: string }) => o.id === draftId)).toHaveLength(1);

    // CSRF: без токена — 403
    const noCsrf = await POST_CLAIM(req("/api/account/claim", "POST", { draftId, guestToken }, { cookie: alice.cookie }));
    expect(noCsrf.status).toBe(403);
  });

  it("account reader exposes real pages only for READY order", async () => {
    const alice = await loginAs(testEmail);
    const user = await db.user.findUniqueOrThrow({ where: { email: testEmail } });
    const order = await db.order.create({
      data: {
        guestToken: `reader-${Date.now()}`,
        userId: user.id,
        status: "READY",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 1,
        title: "Ready book",
        characters: { create: [{ position: 0, name: "Masha", photoKeys: [] }] },
      },
    });
    createdOrders.push(order.id);
    await db.order.update({ where: { id: order.id }, data: { pdfKey: `orders/${order.id}/pdf/digital.pdf` } });
    await db.page.createMany({
      data: [
        { orderId: order.id, number: 0, layoutId: "flow2", locked: false, renderKey: `orders/${order.id}/full/r1/page-0.png` },
        { orderId: order.id, number: 1, layoutId: "flow2", locked: false, renderKey: `orders/${order.id}/full/r1/page-1.png` },
      ],
    });

    const res = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie: alice.cookie }));
    const body = await res.json();
    const row = body.orders.find((item: { id: string }) => item.id === order.id);
    expect(row.coverUrl).toContain(`/api/files/orders/${order.id}/full/r1/page-0.png?`);
    expect(row.pageUrls).toHaveLength(1);
    expect(row.pageUrls[0]).toContain(`/api/files/orders/${order.id}/full/r1/page-1.png?`);
    expect(row.pdfUrl).toContain(`/api/files/orders/${order.id}/pdf/digital.pdf?`);

    await db.order.update({ where: { id: order.id }, data: { status: "GENERATING" } });
    const generatingRes = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie: alice.cookie }));
    const generating = (await generatingRes.json()).orders.find((item: { id: string }) => item.id === order.id);
    expect(generating.coverUrl).toContain("page-0.png?");
    expect(generating.pageUrls).toEqual([]);

    await db.order.update({
      where: { id: order.id },
      data: { title: null, storyText: "Джесика и Пожиратель Неона" },
    });
    const titledRes = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie: alice.cookie }));
    const titled = (await titledRes.json()).orders.find((item: { id: string }) => item.id === order.id);
    expect(titled.title).toBe("Джесика и Пожиратель Неона");
    expect(titled.storyText).toBeUndefined();
  });

  it("выход: после logout сессия недействительна", async () => {
    const user = await loginAs(otherEmail);
    const out = await POST_LOGOUT(req("/api/auth/logout", "POST", undefined, { cookie: user.cookie }));
    expect(out.status).toBe(200);
    const me = await GET_ME(req("/api/account/me", "GET", undefined, { cookie: user.cookie }));
    expect(me.status).toBe(401);
  });
});
