import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Интеграционные тесты серверного черновика и фото-API.
 * Работают против локальной embedded-БД (npm run db:dev) и изолированного
 * временного хранилища. Личные фото и production-данные не используются.
 */

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const TEXT = Buffer.from("hello, not an image");

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-file-urls";
const previousPrintEnabled = process.env.PRINT_ENABLED;
const previousGuestDraftLimit = process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
// The RU PRINT creation case below is the explicit opt-in path; T-04 has a separate disabled suite.
process.env.PRINT_ENABLED = "true";

const BASE = "http://test.local";
let POST_DRAFT: typeof import("../src/app/api/drafts/route").POST;
let GET_DRAFT: typeof import("../src/app/api/drafts/[id]/route").GET;
let PATCH_DRAFT: typeof import("../src/app/api/drafts/[id]/route").PATCH;
let POST_PHOTO: typeof import("../src/app/api/drafts/[id]/photos/route").POST;
let PUT_PHOTO: typeof import("../src/app/api/drafts/[id]/photos/route").PUT;
let DELETE_PHOTO: typeof import("../src/app/api/drafts/[id]/photos/route").DELETE;
let GET_FILE: typeof import("../src/app/api/files/[...path]/route").GET;
let db: typeof import("../src/lib/db").db;
let fileUrl: typeof import("../src/lib/filetoken").fileUrl;
const createdOrderIds: string[] = [];

function jsonReq(url: string, method: string, body: unknown, token?: string) {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { "x-draft-token": token } : {}) },
    ...(method === "GET" || method === "HEAD" ? {} : { body: JSON.stringify(body) }),
  });
}

function uploadReq(url: string, method: string, body: Buffer, token: string, declaredLength = body.length) {
  return new Request(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/octet-stream", "content-length": String(declaredLength), "x-draft-token": token },
    body: new Uint8Array(body),
  });
}

async function createDraft(body: Record<string, unknown> = {}) {
  const res = await POST_DRAFT(jsonReq("/api/drafts", "POST", {
    locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL", ...body,
  }));
  return res;
}

beforeAll(async () => {
  process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "1000";
  ({ POST: POST_DRAFT } = await import("../src/app/api/drafts/route"));
  ({ GET: GET_DRAFT, PATCH: PATCH_DRAFT } = await import("../src/app/api/drafts/[id]/route"));
  ({ POST: POST_PHOTO, PUT: PUT_PHOTO, DELETE: DELETE_PHOTO } = await import("../src/app/api/drafts/[id]/photos/route"));
  ({ GET: GET_FILE } = await import("../src/app/api/files/[...path]/route"));
  ({ db } = await import("../src/lib/db"));
  ({ fileUrl } = await import("../src/lib/filetoken"));
});

afterAll(async () => {
  for (const id of createdOrderIds) {
    await db.retentionDeletion.deleteMany({ where: { key: { startsWith: `orders/${id}/` } } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$executeRaw`DELETE FROM "GuestDraftQuota" WHERE subject = 'ip:198.51.100.130'`;
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  if (previousPrintEnabled === undefined) delete process.env.PRINT_ENABLED;
  else process.env.PRINT_ENABLED = previousPrintEnabled;
  if (previousGuestDraftLimit === undefined) delete process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH;
  else process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = previousGuestDraftLimit;
});

async function draftWithHero() {
  const res = await createDraft();
  const { id, token } = await res.json();
  createdOrderIds.push(id);
  await PATCH_DRAFT(jsonReq(`/api/drafts/${id}`, "PATCH", {
    heroes: [{ position: 0, name: "Маша", role: "Жена", description: "" }],
  }, token), { params: Promise.resolve({ id }) });
  return { id, token };
}

describe("черновик", () => {
  it("atomically limits parallel guest creation to three per trusted IP", async () => {
    const originalHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
    const ip = "198.51.100.130";
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
    process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "3";
    const request = () => new Request(`${BASE}/api/drafts`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-nginx-client-ip": ip },
      body: JSON.stringify({ locale: "ru", occasion: "birthday", styleId: "manga", pageCount: 100, productKind: "DIGITAL" }),
    });

    try {
      const responses = await Promise.all(Array.from({ length: 4 }, () => POST_DRAFT(request())));
      expect(responses.map((response) => response.status).sort()).toEqual([201, 201, 201, 429]);
      const payloads = await Promise.all(responses.map((response) => response.json())) as Array<{ id?: string }>;
      createdOrderIds.push(...payloads.flatMap((payload) => payload.id ? [payload.id] : []));
      expect(await db.order.count({ where: { userId: null, clientIp: ip } })).toBe(3);
    } finally {
      if (originalHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
      else process.env.TRUSTED_CLIENT_IP_HEADER = originalHeader;
      process.env.GUEST_DRAFT_QUOTA_IP_PER_MONTH = "1000";
      await db.order.deleteMany({ where: { userId: null, clientIp: ip } });
    }
  });

  it("создаёт черновик и обновляет без дубликатов героев", async () => {
    const res = await createDraft();
    expect(res.status).toBe(201);
    const { id, token } = await res.json();
    createdOrderIds.push(id);

    for (let i = 0; i < 2; i++) {
      const patch = await PATCH_DRAFT(jsonReq(`/api/drafts/${id}`, "PATCH", {
        currentStep: "heroes",
        heroes: [{ position: 0, name: "Маша", role: "Жена", description: "" }],
      }, token), { params: Promise.resolve({ id }) });
      expect(patch.status).toBe(200);
    }
    const get = await GET_DRAFT(jsonReq(`/api/drafts/${id}`, "GET", {}, token), { params: Promise.resolve({ id }) });
    const { draft } = await get.json();
    expect(draft.heroes).toHaveLength(1);
    expect(draft.currentStep).toBe("heroes");
  });

  it("отклоняет print для EN и ZH, разрешает для RU", async () => {
    const en = await createDraft({ locale: "en", productKind: "PRINT" });
    expect(en.status).toBe(400);
    const zh = await createDraft({ locale: "zh", productKind: "PRINT" });
    expect(zh.status).toBe(400);
    const ru = await createDraft({ locale: "ru", productKind: "PRINT" });
    expect(ru.status).toBe(201);
    createdOrderIds.push((await ru.json()).id);
  });

  it("отклоняет недопустимый стиль и объём", async () => {
    expect((await createDraft({ styleId: "hack" })).status).toBe(400);
    expect((await createDraft({ styleId: "manga", pageCount: 40 })).status).toBe(400);
    const ok = await createDraft({ styleId: "superhero", pageCount: 40 });
    expect(ok.status).toBe(201);
    createdOrderIds.push((await ok.json()).id);
  });

  it("не отдаёт черновик с чужим или отсутствующим токеном", async () => {
    const res = await createDraft();
    const { id } = await res.json();
    createdOrderIds.push(id);
    const wrong = await GET_DRAFT(jsonReq(`/api/drafts/${id}`, "GET", {}, "deadbeef"), { params: Promise.resolve({ id }) });
    expect(wrong.status).toBe(404);
    const none = await GET_DRAFT(jsonReq(`/api/drafts/${id}`, "GET", {}), { params: Promise.resolve({ id }) });
    expect(none.status).toBe(404);
  });

  it("сохраняет старый недопустимый объём и generation revision без молчаливой миграции", async () => {
    const order = await db.order.create({
      data: {
        guestToken: `legacy-${Date.now()}`,
        status: "PREVIEW_READY",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "superhero",
        productKind: "DIGITAL",
        pageCount: 25,
        previewStep: "ready",
        previewRevision: 4,
        previewDisplayRevision: 3,
      },
    });
    createdOrderIds.push(order.id);
    const res = await GET_DRAFT(jsonReq(`/api/drafts/${order.id}`, "GET", {}, order.guestToken), { params: Promise.resolve({ id: order.id }) });
    expect(res.status).toBe(200);
    expect((await res.json()).draft.pageCount).toBe(25);
    const { checkOrderConfiguration } = await import("../src/lib/order-configuration");
    expect(checkOrderConfiguration(order)).toEqual({ ok: false, reason: "INVALID_PAGE_COUNT" });
    const patch = await PATCH_DRAFT(jsonReq(`/api/drafts/${order.id}`, "PATCH", { title: "Не сохранять поверх ошибки" }, order.guestToken), { params: Promise.resolve({ id: order.id }) });
    expect(patch.status).toBe(400);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.pageCount).toBe(25);
    expect(fresh.title).toBeNull();
    expect(fresh.previewRevision).toBe(4);
    expect(fresh.previewDisplayRevision).toBe(3);
    expect(fresh.previewStep).toBe("ready");
  });

  it("возвращает отсутствующий pageCount и требует его для оформления", async () => {
    const order = await db.order.create({
      data: {
        guestToken: `missing-pages-${Date.now()}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: null,
      },
    });
    createdOrderIds.push(order.id);
    const res = await GET_DRAFT(jsonReq(`/api/drafts/${order.id}`, "GET", {}, order.guestToken), { params: Promise.resolve({ id: order.id }) });
    expect((await res.json()).draft.pageCount).toBeNull();
    const { checkOrderConfiguration } = await import("../src/lib/order-configuration");
    expect(checkOrderConfiguration(order)).toEqual({ ok: false, reason: "MISSING_REQUIRED" });
  });

  it("не пропускает защищённые поля через PATCH и не запускает генерацию при смене объёма", async () => {
    const created = await createDraft();
    const { id, token } = await created.json();
    createdOrderIds.push(id);
    const forbidden = await PATCH_DRAFT(jsonReq(`/api/drafts/${id}`, "PATCH", { status: "READY", priceMinor: 1, previewRevision: 99 }, token), { params: Promise.resolve({ id }) });
    expect(forbidden.status).toBe(400);
    let fresh = await db.order.findUniqueOrThrow({ where: { id } });
    expect(fresh.status).toBe("DRAFT");
    expect(fresh.priceMinor).toBeNull();
    expect(fresh.previewRevision).toBe(0);

    const generationCount = await db.generation.count({ where: { orderId: id } });
    const changed = await PATCH_DRAFT(jsonReq(`/api/drafts/${id}`, "PATCH", { pageCount: 150 }, token), { params: Promise.resolve({ id }) });
    expect(changed.status).toBe(200);
    fresh = await db.order.findUniqueOrThrow({ where: { id } });
    expect(fresh.pageCount).toBe(150);
    expect(fresh.previewRevision).toBe(0);
    expect(await db.generation.count({ where: { orderId: id } })).toBe(generationCount);
  });
});

describe("фотографии", () => {
  it("загружает допустимый файл и отклоняет четвёртый", async () => {
    const { id, token } = await draftWithHero();
    for (let i = 0; i < 3; i++) {
      const res = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
    }
    const fourth = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) });
    expect(fourth.status).toBe(409);
  });

  it("отклоняет неподдерживаемый файл и превышение размера", async () => {
    const { id, token } = await draftWithHero();
    const text = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", TEXT, token), { params: Promise.resolve({ id }) });
    expect(text.status).toBe(415);
    const big = Buffer.alloc(11 * 1024 * 1024, 1);
    const huge = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", big, token), { params: Promise.resolve({ id }) });
    expect(huge.status).toBe(413);
  });

  it("normalizes every upload to JPEG and strips EXIF before writing storage", async () => {
    const { id, token } = await draftWithHero();
    const input = await sharp({
      create: { width: 2, height: 1, channels: 3, background: { r: 10, g: 20, b: 30 } },
    }).jpeg().withExif({ IFD0: { Copyright: "private-t17-metadata" } }).toBuffer();
    const res = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", input, token), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(201);
    const uploaded = await res.json();
    const { storage } = await import("../src/lib/storage");
    const stored = await storage().get(uploaded.key);
    expect(stored).not.toBeNull();
    const metadata = await sharp(stored!).metadata();
    expect(metadata.format).toBe("jpeg");
    expect(metadata.exif).toBeUndefined();
    expect(stored!.includes(Buffer.from("private-t17-metadata"))).toBe(false);
  });

  it("rejects images over 20 megapixels and oversized declared bodies before storage", async () => {
    const { id, token } = await draftWithHero();
    const oversized = await sharp({
      create: { width: 5000, height: 4001, channels: 3, background: { r: 1, g: 2, b: 3 } },
    }).jpeg({ quality: 60 }).toBuffer();
    const pixels = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", oversized, token), { params: Promise.resolve({ id }) });
    expect(pixels.status).toBe(400);
    const declared = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token, 11 * 1024 * 1024), { params: Promise.resolve({ id }) });
    expect(declared.status).toBe(413);
    expect(await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } })).toMatchObject({ photoKeys: [] });
  }, 20_000);

  it("serializes concurrent additions and leaves no orphan on the losing request", async () => {
    const { id, token } = await draftWithHero();
    await db.character.update({
      where: { orderId_position: { orderId: id, position: 0 } },
      data: { photoKeys: ["orders/test/existing-0.jpg", "orders/test/existing-1.jpg"] },
    });
    const responses = await Promise.all([
      POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) }),
      POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const character = await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } });
    expect(character.photoKeys).toHaveLength(3);
    const { storage } = await import("../src/lib/storage");
    const storedKeys = await Promise.all(character.photoKeys.map((key) => storage().get(key)));
    expect(storedKeys.filter((value) => value !== null)).toHaveLength(1);
  });

  it("does not read or store a photo for a paid order", async () => {
    const { id, token } = await draftWithHero();
    await db.order.update({ where: { id }, data: { status: "PAID" } });
    let reads = 0;
    const body = { getReader() { reads += 1; throw new Error("paid order body must not be read"); } };
    const req = {
      url: `${BASE}/api/drafts/${id}/photos?position=0`,
      headers: new Headers({ "content-type": "application/octet-stream", "x-draft-token": token }),
      body,
    } as unknown as Request;
    const res = await POST_PHOTO(req, { params: Promise.resolve({ id }) });
    expect(res.status).toBe(409);
    expect(reads).toBe(0);
  });

  it("allows replacing a photo when the hero is already at the three-photo limit", async () => {
    const { id, token } = await draftWithHero();
    for (let slot = 0; slot < 3; slot++) {
      const res = await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) });
      expect(res.status).toBe(201);
    }
    const replaced = await PUT_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0&slot=1`, "PUT", PNG, token), { params: Promise.resolve({ id }) });
    expect(replaced.status).toBe(200);
    expect((await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } })).photoKeys).toHaveLength(3);
  });

  it("does not retain a database key when storage fails", async () => {
    const { id, token } = await draftWithHero();
    const { storage } = await import("../src/lib/storage");
    const put = vi.spyOn(storage(), "put").mockRejectedValueOnce(new Error("storage unavailable"));
    try {
      await expect(POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) })).rejects.toThrow("storage unavailable");
      expect((await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } })).photoKeys).toEqual([]);
    } finally {
      put.mockRestore();
    }
  });

  it("keeps a committed photo when the client sees an ambiguous commit error", async () => {
    const { id, token } = await draftWithHero();
    const originalTransaction = db.$transaction.bind(db);
    const transaction = vi.spyOn(db, "$transaction").mockImplementationOnce((async (callback: unknown) => {
      await originalTransaction(callback as never);
      throw new Error("connection lost after commit");
    }) as never);
    try {
      await expect(POST_PHOTO(
        uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token),
        { params: Promise.resolve({ id }) },
      )).rejects.toThrow("connection lost after commit");
    } finally {
      transaction.mockRestore();
    }

    const character = await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } });
    expect(character.photoKeys).toHaveLength(1);
    const { storage } = await import("../src/lib/storage");
    expect(await storage().get(character.photoKeys[0]!)).not.toBeNull();
    expect(await db.retentionDeletion.count({ where: { key: character.photoKeys[0]! } })).toBe(0);
  });

  it("durably stages the old PUT photo before an ambiguous commit response", async () => {
    const { id, token } = await draftWithHero();
    const first = await (await POST_PHOTO(
      uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token),
      { params: Promise.resolve({ id }) },
    )).json();
    const originalTransaction = db.$transaction.bind(db);
    const transaction = vi.spyOn(db, "$transaction").mockImplementationOnce((async (callback: unknown) => {
      await originalTransaction(callback as never);
      throw new Error("connection lost after PUT commit");
    }) as never);
    try {
      await expect(PUT_PHOTO(
        uploadReq(`/api/drafts/${id}/photos?position=0&slot=0`, "PUT", PNG, token),
        { params: Promise.resolve({ id }) },
      )).rejects.toThrow("connection lost after PUT commit");
    } finally {
      transaction.mockRestore();
    }

    const character = await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } });
    expect(character.photoKeys).toHaveLength(1);
    expect(character.photoKeys[0]).not.toBe(first.key);
    expect(await db.retentionDeletion.count({ where: { key: first.key } })).toBe(1);
    const { storage } = await import("../src/lib/storage");
    expect(await storage().get(first.key)).not.toBeNull();
    expect(await storage().get(character.photoKeys[0]!)).not.toBeNull();
  });

  it("durably stages a deleted photo before an ambiguous commit response", async () => {
    const { id, token } = await draftWithHero();
    const first = await (await POST_PHOTO(
      uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token),
      { params: Promise.resolve({ id }) },
    )).json();
    const originalTransaction = db.$transaction.bind(db);
    const transaction = vi.spyOn(db, "$transaction").mockImplementationOnce((async (callback: unknown) => {
      await originalTransaction(callback as never);
      throw new Error("connection lost after DELETE commit");
    }) as never);
    try {
      await expect(DELETE_PHOTO(
        jsonReq(`/api/drafts/${id}/photos`, "DELETE", { position: 0, slot: 0 }, token),
        { params: Promise.resolve({ id }) },
      )).rejects.toThrow("connection lost after DELETE commit");
    } finally {
      transaction.mockRestore();
    }

    const character = await db.character.findUniqueOrThrow({ where: { orderId_position: { orderId: id, position: 0 } } });
    expect(character.photoKeys).toEqual([]);
    expect(await db.retentionDeletion.count({ where: { key: first.key } })).toBe(1);
    const { storage } = await import("../src/lib/storage");
    expect(await storage().get(first.key)).not.toBeNull();
  });

  it("замена версионирует ключ, удаляет старый файл; удаление убирает файл", async () => {
    const { id, token } = await draftWithHero();
    const first = await (await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) })).json();
    const secondResponse = await PUT_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0&slot=0`, "PUT", PNG, token), { params: Promise.resolve({ id }) });
    expect(secondResponse.status).toBe(200);
    const second = await secondResponse.json();
    expect(second.key).not.toBe(first.key);
    expect(second.key).toMatch(/-v[0-9a-f]+\.jpg$/);
    const { storage } = await import("../src/lib/storage");
    expect(await storage().get(first.key)).toBeNull();
    expect(await storage().get(second.key)).not.toBeNull();

    const del = await DELETE_PHOTO(jsonReq(`/api/drafts/${id}/photos`, "DELETE", { position: 0, slot: 0 }, token), { params: Promise.resolve({ id }) });
    expect(del.status).toBe(200);
    expect(await storage().get(second.key)).toBeNull();
  });
});

describe("file token", () => {
  it("подписанный URL отдаёт файл, чужой файл не отдаёт", async () => {
    const { id, token } = await draftWithHero();
    const uploaded = await (await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) })).json();
    const ok = await GET_FILE(new Request(`${BASE}${uploaded.url}`), { params: Promise.resolve({ path: uploaded.key.split("/") }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("referrer-policy")).toBe("no-referrer");

    const other = await draftWithHero();
    const foreign = await GET_FILE(new Request(`${BASE}${fileUrl(other.id, uploaded.key)}`), { params: Promise.resolve({ path: uploaded.key.split("/") }) });
    expect(foreign.status).toBe(404);
  });

  it("file token не позволяет изменять черновик", async () => {
    const { id } = await draftWithHero();
    const { expires, signature } = await import("../src/lib/filetoken").then((m) => m.signFileToken(id, "orders/x/photos/0/0-v1.jpg"));
    const res = await PATCH_DRAFT(jsonReq(`/api/drafts/${id}`, "PATCH", { currentStep: "story" }, `e=${expires}&s=${signature}`), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(404);
  });

  it("истёкший file token отклоняется", async () => {
    const { id, token } = await draftWithHero();
    const uploaded = await (await POST_PHOTO(uploadReq(`/api/drafts/${id}/photos?position=0`, "POST", PNG, token), { params: Promise.resolve({ id }) })).json();
    const { verifyFileToken, signFileToken } = await import("../src/lib/filetoken");
    const past = Math.floor(Date.now() / 1000) - 10;
    expect(verifyFileToken(id, uploaded.key, past, signFileToken(id, uploaded.key).signature)).toBe(false);
    const staleUrl = `/api/files/${uploaded.key}?e=${past}&s=${signFileToken(id, uploaded.key).signature}`;
    const res = await GET_FILE(new Request(`${BASE}${staleUrl}`), { params: Promise.resolve({ path: uploaded.key.split("/") }) });
    expect(res.status).toBe(404);
  });
});
