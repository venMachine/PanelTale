import { mkdtempSync, rmSync, promises as fsp } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Регрессия: заказ авторизованного пользователя создаётся с userId сразу,
 * повторное создание не плодит дубликаты, claim гостевого заказа работает.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-bind-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";
const previousPrintEnabled = process.env.PRINT_ENABLED;
process.env.PRINT_ENABLED = "true";

const BASE = "http://test.local";
let POST_DRAFT: typeof import("../src/app/api/drafts/route").POST;
let POST_LOGIN: typeof import("../src/app/api/auth/login/route").POST;
let POST_VERIFY: typeof import("../src/app/api/auth/verify/route").POST;
let GET_ME: typeof import("../src/app/api/account/me/route").GET;
let GET_ORDERS: typeof import("../src/app/api/account/orders/route").GET;
type DeleteDraft = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let DELETE_DRAFT: DeleteDraft | undefined;
let db: typeof import("../src/lib/db").db;

const createdUsers: string[] = [];
const createdOrders: string[] = [];
const email = `bind-${Date.now()}@example.com`;

function req(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function loginAs(login: string) {
  await POST_LOGIN(req("/api/auth/login", "POST", { email: login }));
  const dir = path.resolve(".data/mail-outbox");
  const files = (await fsp.readdir(dir)).filter((f) => f.startsWith("login-")).sort().reverse();
  for (const file of files) {
    const data = JSON.parse(await fsp.readFile(path.join(dir, file), "utf8")) as { to: string; url: string };
    if (data.to === login) {
      const token = new URL(data.url).searchParams.get("token")!;
      const res = await POST_VERIFY(req("/api/auth/verify", "POST", { token }));
      const cookie = (res.headers.get("set-cookie") ?? "").match(/pt_session=([^;]+)/)?.[1];
      const me = await GET_ME(req("/api/account/me", "GET", undefined, { cookie: `pt_session=${cookie}` }));
      const { csrfToken } = await me.json();
      return { cookie: `pt_session=${cookie}`, csrfToken };
    }
  }
  throw new Error("login failed");
}

beforeAll(async () => {
  ({ POST: POST_DRAFT } = await import("../src/app/api/drafts/route"));
  ({ POST: POST_LOGIN } = await import("../src/app/api/auth/login/route"));
  ({ POST: POST_VERIFY } = await import("../src/app/api/auth/verify/route"));
  ({ GET: GET_ME } = await import("../src/app/api/account/me/route"));
  ({ GET: GET_ORDERS } = await import("../src/app/api/account/orders/route"));
  ({ DELETE: DELETE_DRAFT } = await import("../src/app/api/drafts/[id]/route") as { DELETE?: DeleteDraft });
  ({ db } = await import("../src/lib/db"));
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  await db.loginToken.deleteMany({ where: { email } });
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  if (previousPrintEnabled === undefined) delete process.env.PRINT_ENABLED;
  else process.env.PRINT_ENABLED = previousPrintEnabled;
});

describe("создание заказа авторизованным пользователем", () => {
  it("авторизованный заказ скрыт в кабинете до story_ready", async () => {
    const { cookie, csrfToken } = await loginAs(email);
    const res = await POST_DRAFT(req("/api/drafts", "POST",
      { locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL" },
      { cookie, "x-pt-csrf": csrfToken }));
    expect(res.status).toBe(201);
    const created = await res.json();
    createdOrders.push(created.id);

    const order = await db.order.findUniqueOrThrow({ where: { id: created.id } });
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    createdUsers.push(user.id);
    expect(order.userId).toBe(user.id);

    const temporaryList = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie }));
    expect((await temporaryList.json()).orders.map((o: { id: string }) => o.id)).not.toContain(created.id);

    await db.order.update({
      where: { id: created.id },
      data: { storyJson: { flowVersion: 2, status: "story_ready", attempts: 1, revision: 1 } },
    });
    const savedList = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie }));
    expect((await savedList.json()).orders.map((o: { id: string }) => o.id)).toContain(created.id);
  });

  it("saved story is not reused for a new comic", async () => {
    const { cookie, csrfToken } = await loginAs(email);
    const second = await POST_DRAFT(req("/api/drafts", "POST",
      { locale: "ru", occasion: "newyear", styleId: "superhero", productKind: "PRINT" },
      { cookie, "x-pt-csrf": csrfToken }));
    expect(second.status).toBe(201);
    const body = await second.json();
    expect(body.reused).toBeUndefined();
    expect(body.id).not.toBe(createdOrders[0]);
    createdOrders.push(body.id);

    const list = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie }));
    const orders = (await list.json()).orders;
    expect(orders).toHaveLength(1);
    expect(orders[0].id).toBe(createdOrders[0]);
  });

  it("temporary draft delete removes its photos", async () => {
    expect(DELETE_DRAFT).toBeTypeOf("function");
    if (!DELETE_DRAFT) return;
    const { cookie, csrfToken } = await loginAs(email);
    const draftId = createdOrders[1]!;
    const key = `orders/${draftId}/photos/test/0`;
    const { storage } = await import("../src/lib/storage");
    await storage().put(key, Buffer.from("temporary-photo"), "image/png");
    await db.character.create({ data: { orderId: draftId, position: 0, name: "Temp", photoKeys: [key] } });

    const res = await DELETE_DRAFT(
      req(`/api/drafts/${draftId}`, "DELETE", undefined, { cookie, "x-pt-csrf": csrfToken }),
      { params: Promise.resolve({ id: draftId }) },
    );
    expect(res.status).toBe(200);
    expect(await db.order.findUnique({ where: { id: draftId } })).toBeNull();
    expect(await storage().get(key)).toBeNull();
  });

  it("caps saved drafts at three without counting paid orders", async () => {
    const { cookie, csrfToken } = await loginAs(email);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const paid = await db.order.create({
      data: {
        guestToken: `paid-${Date.now()}`,
        userId: user.id,
        status: "PAID",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 100,
        currentStep: "preview",
        storyJson: { flowVersion: 2, status: "story_ready", attempts: 1, revision: 1 },
      },
    });
    createdOrders.push(paid.id);

    for (let index = 0; index < 2; index += 1) {
      const res = await POST_DRAFT(req("/api/drafts", "POST",
        { locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL" },
        { cookie, "x-pt-csrf": csrfToken }));
      expect(res.status).toBe(201);
      const body = await res.json();
      createdOrders.push(body.id);
      await db.order.update({
        where: { id: body.id },
        data: { storyJson: { flowVersion: 2, status: "story_ready", attempts: 1, revision: 1 } },
      });
    }

    const fourth = await POST_DRAFT(req("/api/drafts", "POST",
      { locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL" },
      { cookie, "x-pt-csrf": csrfToken }));
    const fourthBody = await fourth.json();
    if (fourthBody.id) createdOrders.push(fourthBody.id);
    expect(fourth.status).toBe(429);

    const list = await GET_ORDERS(req("/api/account/orders", "GET", undefined, { cookie }));
    const orders = (await list.json()).orders;
    expect(orders.filter((order: { status: string }) => order.status === "DRAFT")).toHaveLength(3);
    expect(orders.map((order: { id: string }) => order.id)).toContain(paid.id);
  });

  it("создание с сессией без CSRF — 403", async () => {
    const { cookie } = await loginAs(email);
    const res = await POST_DRAFT(req("/api/drafts", "POST",
      { locale: "ru", occasion: "birthday", styleId: "manga" }, { cookie }));
    expect(res.status).toBe(403);
  });
});
