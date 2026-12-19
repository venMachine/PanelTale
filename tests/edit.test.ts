import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Редактирование заказа в кабинете: название, статусы, optimistic lock,
 * устаревание preview. Генерация — test provider (не AI).
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-edit-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

const BASE = "http://test.local";
let db: typeof import("../src/lib/db").db;
let PATCH: typeof import("../src/app/api/drafts/[id]/route").PATCH;
let GET_PREVIEW: typeof import("../src/app/api/drafts/[id]/preview/route").GET;
let runPreviewJob: typeof import("../src/lib/generation/preview-job").runPreviewJob;

const createdOrders: string[] = [];

function req(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function makeOrder(overrides: Record<string, unknown> = {}) {
  const order = await db.order.create({
    data: {
      guestToken: `test-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 100,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
    include: { characters: true, consents: true },
  });
  createdOrders.push(order.id);
  return order;
}

function patchReq(order: { id: string; guestToken: string }, body: unknown, headers: Record<string, string> = {}) {
  return PATCH(req(`/api/drafts/${order.id}`, "PATCH", body, { "x-draft-token": order.guestToken, ...headers }), {
    params: Promise.resolve({ id: order.id }),
  });
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ PATCH } = await import("../src/app/api/drafts/[id]/route"));
  ({ GET: GET_PREVIEW } = await import("../src/app/api/drafts/[id]/preview/route"));
  ({ runPreviewJob } = await import("../src/lib/generation/preview-job"));
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("редактирование заказа", () => {
  it("название сохраняется с очисткой пробелов и отображается в draft", async () => {
    const order = await makeOrder();
    const res = await patchReq(order, { title: "  Наша история  " });
    expect(res.status).toBe(200);
    const { draft } = await res.json();
    expect(draft.title).toBe("Наша история");
  });

  it("оплаченный/недопустимый статус — 409, данные не меняются", async () => {
    const order = await makeOrder({ status: "PAID" });
    const res = await patchReq(order, { title: "Попытка" });
    expect(res.status).toBe(409);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.title).toBeNull();
  });

  it("optimistic lock: устаревший updatedAt — 409", async () => {
    const order = await makeOrder();
    const res = await patchReq(order, { title: "X", ifMatchUpdatedAt: new Date(order.updatedAt.getTime() - 5000).toISOString() });
    expect(res.status).toBe(409);
  });

  it("чужой заказ — 404", async () => {
    const order = await makeOrder();
    const res = await PATCH(req(`/api/drafts/${order.id}`, "PATCH", { title: "X" }, { "x-draft-token": "deadbeef" }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(res.status).toBe(404);
  });

  it("preview помечается устаревшим после правки, генерация при правке не запускается", async () => {
    const order = await makeOrder();
    await runPreviewJob(order.id);
    let res = await GET_PREVIEW(req(`/api/drafts/${order.id}/preview`, "GET", undefined, { "x-draft-token": order.guestToken }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect((await res.json()).stale).toBe(false);

    const patch = await patchReq(order, { storyAnswers: { meeting: "Другая история", likes: "Горы" } });
    expect(patch.status).toBe(200);

    res = await GET_PREVIEW(req(`/api/drafts/${order.id}/preview`, "GET", undefined, { "x-draft-token": order.guestToken }), {
      params: Promise.resolve({ id: order.id }),
    });
    const body = await res.json();
    expect(body.stale).toBe(true);
    expect(body.status).toBe("ready"); // файлы и revision не тронуты

    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.previewRevision).toBe(1); // новая генерация не запускалась
    expect(fresh.previewStep).toBe("ready"); // не ушла в queued
  });

  it("операции с фото запрещены для неоплаченного статуса", async () => {
    const order = await makeOrder({ status: "PAID" });
    const { POST, DELETE } = await import("../src/app/api/drafts/[id]/photos/route");
    const body = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
    const upload = await POST(new Request(`${BASE}/api/drafts/${order.id}/photos?position=0`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "content-length": String(body.length), "x-draft-token": order.guestToken },
      body,
    }), { params: Promise.resolve({ id: order.id }) });
    expect(upload.status).toBe(409);
    const del = await DELETE(req(`/api/drafts/${order.id}/photos`, "DELETE", { position: 0, slot: 0 }, { "x-draft-token": order.guestToken }), { params: Promise.resolve({ id: order.id }) });
    expect(del.status).toBe(409);
  });

  it("имена героев и история обновляются, фото и прочие поля не теряются", async () => {
    const order = await makeOrder({ dedicationTo: "Маше", dedicationFrom: "Саши" });
    const res = await patchReq(order, {
      heroes: [{ position: 0, name: "Мария", role: "Жена", description: "Рыжая" }],
      storyAnswers: { likes: "Море" },
      title: "Новая версия",
    });
    expect(res.status).toBe(200);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { characters: true } });
    expect(fresh.characters[0]?.name).toBe("Мария");
    expect(fresh.characters[0]?.description).toBe("Рыжая"); // не сброшено
    expect((fresh.storyAnswers as Record<string, string>).meeting).toBe("В кофейне"); // не сброшено
    expect((fresh.storyAnswers as Record<string, string>).likes).toBe("Море");
    expect(fresh.dedicationTo).toBe("Маше"); // посвящение не тронуто
  });
});
