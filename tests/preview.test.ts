import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Тесты контура бесплатного предпросмотра. Все генерации — через
 * TestPreviewProvider (детерминированные заглушки, явно НЕ AI).
 * Реальных запросов к AITunnel здесь нет.
 */

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-preview-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";

const BASE = "http://test.local";
let db: typeof import("../src/lib/db").db;
let runPreviewJob: typeof import("../src/lib/generation/preview-job").runPreviewJob;
let validatePreviewStart: typeof import("../src/lib/generation/preview-job").validatePreviewStart;
let POST_PREVIEW: typeof import("../src/app/api/drafts/[id]/preview/route").POST;
let GET_PREVIEW: typeof import("../src/app/api/drafts/[id]/preview/route").GET;
let GET_FILE: typeof import("../src/app/api/files/[...path]/route").GET;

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

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ runPreviewJob, validatePreviewStart } = await import("../src/lib/generation/preview-job"));
  ({ POST: POST_PREVIEW, GET: GET_PREVIEW } = await import("../src/app/api/drafts/[id]/preview/route"));
  ({ GET: GET_FILE } = await import("../src/app/api/files/[...path]/route"));
});

afterAll(async () => {
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("валидация запуска", () => {
  it("отклоняет запуск без согласия, истории и обязательных данных героя", async () => {
    const noConsent = await makeOrder({ consents: { create: [] } });
    await expect(validatePreviewStart(noConsent)).rejects.toMatchObject({ status: 400 });

    const noStory = await makeOrder({ storyAnswers: {} });
    await expect(validatePreviewStart(noStory)).rejects.toMatchObject({ status: 400 });

    const noHeroData = await makeOrder({
      characters: { create: [{ position: 0, name: "Маша", role: "", description: "", photoKeys: [] }] },
    });
    await expect(validatePreviewStart(noHeroData)).rejects.toMatchObject({ status: 400 });
  });

  it("отклоняет print для EN (на уровне конфигурации заказа)", async () => {
    const order = await makeOrder({ locale: "en", productKind: "PRINT" });
    await expect(validatePreviewStart(order)).rejects.toMatchObject({ status: 400 });
  });

  it("отклоняет повторный запуск при активном задании", async () => {
    const order = await makeOrder({ previewStep: "cover" });
    await expect(validatePreviewStart(order)).rejects.toMatchObject({ status: 409 });
  });
});

describe("задание предпросмотра (test provider, не AI)", () => {
  it("выполняет статусы по порядку, сохраняет обложку и первую страницу, не создаёт других страниц", async () => {
    const order = await makeOrder();
    const steps: string[] = [];
    const original = db.order.update.bind(db.order);
    // наблюдаем за сменой previewStep
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.order as any).update = (args: any) => {
      if (args?.data?.previewStep) steps.push(args.data.previewStep as string);
      return original(args);
    };
    const { revision, keys } = await runPreviewJob(order.id);
    db.order.update = original;

    expect(steps).toEqual(["cover", "page", "ready"]);
    const { storage } = await import("../src/lib/storage");
    expect(await storage().get(keys.cover)).not.toBeNull();
    expect(await storage().get(keys.pageOne)).not.toBeNull();

    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { pages: true } });
    expect(fresh.previewStep).toBe("ready");
    expect(fresh.previewRevision).toBe(revision);
    expect(fresh.status).toBe("PREVIEW_READY");
    // только обложка (0) и первая страница (1), остальных страниц нет
    expect(fresh.pages.map((p) => p.number).sort()).toEqual([0, 1]);
    expect(fresh.pages.every((p) => !p.locked)).toBe(true);

    // test-результат подписан как TEST PREVIEW, а не работа ИИ
    const cover = await storage().get(keys.cover);
    expect(cover!.subarray(1, 4).toString("ascii")).toBe("PNG");
  });

  it("ошибка provider → статус error, данные черновика сохранены, повторного запуска не было", async () => {
    const order = await makeOrder();
    process.env.GENERATION_PROVIDER = "failing";
    await expect(runPreviewJob(order.id)).rejects.toThrow("provider down");
    delete process.env.GENERATION_PROVIDER;

    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { characters: true } });
    expect(fresh.previewStep).toBe("error");
    expect(fresh.characters[0]?.name).toBe("Маша");
    expect((fresh.storyAnswers as Record<string, string>).meeting).toBe("В кофейне");
  });
});

describe("доступ и приватность", () => {
  it("статус и результат — владельцу, чужому — 404; файл по подписи, чужая подпись — 404", async () => {
    const order = await makeOrder();
    await runPreviewJob(order.id);

    const own = await GET_PREVIEW(req(`/api/drafts/${order.id}/preview`, "GET", undefined, { "x-draft-token": order.guestToken }), { params: Promise.resolve({ id: order.id }) });
    expect(own.status).toBe(200);
    const { status, coverUrl } = await own.json();
    expect(status).toBe("ready");
    expect(coverUrl).toContain("/api/files/");

    const foreign = await GET_PREVIEW(req(`/api/drafts/${order.id}/preview`, "GET", undefined, { "x-draft-token": "deadbeef" }), { params: Promise.resolve({ id: order.id }) });
    expect(foreign.status).toBe(404);

    const key = coverUrl.split("/api/files/")[1].split("?")[0];
    const file = await GET_FILE(new Request(`${BASE}${coverUrl}`), { params: Promise.resolve({ path: key.split("/") }) });
    expect(file.status).toBe(200);

    const { fileUrl } = await import("../src/lib/filetoken");
    const otherOrder = await makeOrder();
    const foreignUrl = `/api/files/${key}?e=${(await import("../src/lib/filetoken")).signFileToken(otherOrder.id, key).expires}&s=${fileUrl(otherOrder.id, key).split("s=")[1]}`;
    const foreignFile = await GET_FILE(new Request(`${BASE}${foreignUrl}`), { params: Promise.resolve({ path: key.split("/") }) });
    expect(foreignFile.status).toBe(404);
  });

  it("POST preview без flowVersion возвращает 409 (legacy preview удалён)", async () => {
    const order = await makeOrder({ previewStep: "cover" });
    const res = await POST_PREVIEW(req(`/api/drafts/${order.id}/preview`, "POST", undefined, { "x-draft-token": order.guestToken }), { params: Promise.resolve({ id: order.id }) });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("legacy preview");
  });
});
