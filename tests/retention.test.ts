import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { mkdir, readFile, readdir, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { OrderStatus } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-23T12:00:00.000Z");
const storageDir = mkdtempSync(path.join(tmpdir(), "pt-retention-storage-"));
const storyDir = mkdtempSync(path.join(tmpdir(), "pt-retention-story-"));
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-retention";

let db: typeof import("../src/lib/db").db;
let store: import("../src/lib/storage").Storage;
let runRetentionCleanup: typeof import("../src/lib/retention").runRetentionCleanup;
let cleanupStoryFiles: typeof import("../src/lib/retention").cleanupStoryFiles;
let scheduleRetentionCleanup: typeof import("../src/lib/retention").scheduleRetentionCleanup;
const createdOrderIds: string[] = [];
const createdOutboxIds: string[] = [];

function daysAgo(days: number) {
  return new Date(NOW.getTime() - days * DAY);
}

async function makeOrder(
  status: OrderStatus,
  ageDays: number,
  options: { photo?: boolean; sheet?: boolean; readyAt?: Date | null; pdf?: boolean; storyRaw?: boolean } = {},
) {
  const id = randomUUID();
  const photoKey = `orders/${id}/photos/0/0-v1.jpg`;
  const sheetKey = `orders/${id}/sheets/0-v1.png`;
  const renderKey = `orders/${id}/pages/1.webp`;
  const panelKey = `orders/${id}/panels/panel-v1.png`;
  const coverKey = `orders/${id}/cover/cover.png`;
  const pdfKey = `orders/${id}/pdf/digital.pdf`;
  const storyRawKey = `orders/${id}/story/v1/raw.json`;
  const timestamp = daysAgo(ageDays);
  const order = await db.order.create({
    data: {
      id,
      guestToken: `retention-${id}`,
      status,
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 100,
      createdAt: timestamp,
      updatedAt: timestamp,
      paidAt: ["PAID", "GENERATING", "READY"].includes(status) ? timestamp : null,
      ...(options.readyAt !== undefined ? { readyAt: options.readyAt } : {}),
      ...(options.pdf ? { coverKey, pdfKey } : {}),
      ...(options.storyRaw ? { storyJson: { flowVersion: 2, status: "story_ready", revision: 1 } } : {}),
      characters: {
        create: [{
          position: 0,
          name: "Маша",
          photoKeys: options.photo ? [photoKey] : [],
          sheetKey: options.sheet ? sheetKey : null,
        }],
      },
      ...(options.pdf ? {
        pages: {
          create: [{
            number: 1,
            layoutId: "flow2",
            locked: false,
            renderKey,
            panels: {
              create: [{ slot: 0, sceneDesc: "test", characterIds: [], bubbles: [], imageKey: panelKey }],
            },
          }],
        },
      } : {}),
    },
    include: { characters: true, pages: true },
  });
  createdOrderIds.push(id);
  if (options.photo) await store.put(photoKey, Buffer.from("private photo"), "image/jpeg");
  if (options.sheet) await store.put(sheetKey, Buffer.from("derived face sheet"), "image/png");
  if (options.pdf) {
    await store.put(renderKey, Buffer.from("page"), "image/webp");
    await store.put(panelKey, Buffer.from("panel"), "image/png");
    await store.put(coverKey, Buffer.from("cover"), "image/png");
    await store.put(pdfKey, Buffer.from("pdf"), "application/pdf");
  }
  if (options.storyRaw) await store.put(storyRawKey, Buffer.from("raw story"), "application/json");
  return { order, photoKey, sheetKey, renderKey, panelKey, coverKey, pdfKey, storyRawKey };
}

function cleanup(options: Partial<Parameters<typeof runRetentionCleanup>[0]> = {}) {
  return runRetentionCleanup({
    db,
    store,
    now: () => NOW,
    flow2StoryDir: storyDir,
    draftAfterMs: 30 * DAY,
    failedPhotosAfterMs: 30 * DAY,
    readySheetsAfterMs: 90 * DAY,
    storyFilesAfterMs: 30 * DAY,
    ...options,
  });
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ runRetentionCleanup, cleanupStoryFiles, scheduleRetentionCleanup } = await import("../src/lib/retention"));
  const storageModule = await import("../src/lib/storage");
  store = storageModule.storage();
});

afterAll(async () => {
  if (createdOrderIds.length) {
    await db.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    await db.retentionDeletion.deleteMany({
      where: { OR: createdOrderIds.map((id) => ({ key: { startsWith: `orders/${id}/` } })) },
    });
  }
  if (createdOutboxIds.length) await db.jobOutbox.deleteMany({ where: { id: { in: createdOutboxIds } } });
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  rmSync(storyDir, { recursive: true, force: true });
});

describe("retention cleanup", () => {
  it("deletes an abandoned draft but preserves fresh, PAID and resumable GENERATING data", async () => {
    const abandoned = await makeOrder("DRAFT", 31, { photo: true, sheet: true, pdf: true, storyRaw: true });
    const fresh = await makeOrder("DRAFT", 29, { photo: true, sheet: true });
    const paid = await makeOrder("PAID", 120, { photo: true, sheet: true });
    const generating = await makeOrder("GENERATING", 120, { photo: true, sheet: true });
    await db.comicRevision.create({
      data: {
        orderId: generating.order.id,
        revision: 1,
        modelId: "fake",
        profileJson: {},
        status: "interrupted",
      },
    });

    const result = await cleanup();

    expect(result.deletedDrafts).toBe(1);
    expect(await db.order.findUnique({ where: { id: abandoned.order.id } })).toBeNull();
    expect(await store.get(abandoned.photoKey)).toBeNull();
    expect(await store.get(abandoned.sheetKey)).toBeNull();
    expect(await store.get(abandoned.coverKey)).toBeNull();
    expect(await store.get(abandoned.renderKey)).toBeNull();
    expect(await store.get(abandoned.panelKey)).toBeNull();
    expect(await store.get(abandoned.pdfKey)).toBeNull();
    expect(await store.get(abandoned.storyRawKey)).toBeNull();
    for (const kept of [fresh, paid, generating]) {
      expect(await db.order.findUnique({ where: { id: kept.order.id } })).not.toBeNull();
      expect(await store.get(kept.photoKey)).not.toBeNull();
      expect(await store.get(kept.sheetKey)).not.toBeNull();
    }
  });

  it("deletes raw photos of old FAILED/CANCELLED orders but retains their sheets", async () => {
    const failed = await makeOrder("FAILED", 31, { photo: true, sheet: true });
    const cancelled = await makeOrder("CANCELLED", 31, { photo: true, sheet: true });
    const fresh = await makeOrder("FAILED", 29, { photo: true, sheet: true });

    const result = await cleanup();

    expect(result.deletedPhotos).toBe(2);
    for (const cleaned of [failed, cancelled]) {
      const character = await db.character.findUniqueOrThrow({ where: { id: cleaned.order.characters[0]!.id } });
      expect(character.photoKeys).toEqual([]);
      expect(character.photosDeletedAt).not.toBeNull();
      expect(character.sheetKey).toBe(cleaned.sheetKey);
      expect(await store.get(cleaned.photoKey)).toBeNull();
      expect(await store.get(cleaned.sheetKey)).not.toBeNull();
      expect(await db.order.findUnique({ where: { id: cleaned.order.id } })).not.toBeNull();
    }
    expect(await store.get(fresh.photoKey)).not.toBeNull();
  });

  it("deletes sheets 90 days after READY but keeps the book and legacy READY without a timestamp", async () => {
    const expired = await makeOrder("READY", 100, { sheet: true, readyAt: daysAgo(91), pdf: true });
    const fresh = await makeOrder("READY", 100, { sheet: true, readyAt: daysAgo(89), pdf: true });
    const legacy = await makeOrder("READY", 200, { sheet: true, readyAt: null, pdf: true });

    const result = await cleanup();

    expect(result.deletedSheets).toBe(1);
    const expiredCharacter = await db.character.findUniqueOrThrow({ where: { id: expired.order.characters[0]!.id } });
    expect(expiredCharacter.sheetKey).toBeNull();
    expect(await store.get(expired.sheetKey)).toBeNull();
    expect(await store.get(expired.renderKey)).not.toBeNull();
    expect(await store.get(expired.panelKey)).not.toBeNull();
    expect(await store.get(expired.coverKey)).not.toBeNull();
    expect(await store.get(expired.pdfKey)).not.toBeNull();
    for (const kept of [fresh, legacy]) {
      expect(await store.get(kept.sheetKey)).not.toBeNull();
      expect((await db.character.findUniqueOrThrow({ where: { id: kept.order.characters[0]!.id } })).sheetKey).toBe(kept.sheetKey);
    }
  });

  it("rechecks active jobs before deleting any order data", async () => {
    const activeDraft = await makeOrder("DRAFT", 60, { photo: true, sheet: true });
    const activeFailed = await makeOrder("FAILED", 60, { photo: true, sheet: true });
    const active = new Set([activeDraft.order.id, activeFailed.order.id]);

    const result = await cleanup({ hasActiveJob: async (orderId) => active.has(orderId) });

    expect(result.deletedDrafts).toBe(0);
    expect(result.deletedPhotos).toBe(0);
    for (const kept of [activeDraft, activeFailed]) {
      expect(await db.order.findUnique({ where: { id: kept.order.id } })).not.toBeNull();
      expect(await store.get(kept.photoKey)).not.toBeNull();
      expect(await store.get(kept.sheetKey)).not.toBeNull();
    }
  });

  it("treats a pending durable outbox row as live work", async () => {
    const draft = await makeOrder("DRAFT", 60, { photo: true });
    const outbox = await db.jobOutbox.create({
      data: { queue: "book.story", payload: { orderId: draft.order.id }, singletonKey: `retention-${draft.order.id}` },
    });
    createdOutboxIds.push(outbox.id);

    await cleanup();
    expect(await db.order.findUnique({ where: { id: draft.order.id } })).not.toBeNull();
    expect(await store.get(draft.photoKey)).not.toBeNull();

    await db.jobOutbox.update({ where: { id: outbox.id }, data: { status: "sent", sentAt: NOW } });
    await cleanup();
    expect(await db.order.findUnique({ where: { id: draft.order.id } })).toBeNull();
    expect(await store.get(draft.photoKey)).toBeNull();
  });

  it("preserves a shared photo until its last character reference is removed", async () => {
    const draft = await makeOrder("DRAFT", 60, { photo: true });
    const paid = await makeOrder("PAID", 60);
    await db.character.update({
      where: { id: paid.order.characters[0]!.id },
      data: { photoKeys: [draft.photoKey] },
    });

    await cleanup();
    expect(await db.order.findUnique({ where: { id: draft.order.id } })).toBeNull();
    expect(await store.get(draft.photoKey)).not.toBeNull();

    await db.character.update({ where: { id: paid.order.characters[0]!.id }, data: { photoKeys: [] } });
    await cleanup({ now: () => new Date(NOW.getTime() + 120_000) });
    expect(await store.get(draft.photoKey)).toBeNull();
  });

  it("deletes unreferenced raw and previous-revision artifacts under the order prefix", async () => {
    const draft = await makeOrder("DRAFT", 60, { photo: true, storyRaw: true });
    const oldStory = `orders/${draft.order.id}/story/v0/raw.json`;
    const oldRawPage = `orders/${draft.order.id}/full/r1/raw/page-1.png`;
    const oldRender = `orders/${draft.order.id}/full/r1/page-1.png`;
    for (const key of [oldStory, oldRawPage, oldRender]) {
      await store.put(key, Buffer.from(key), key.endsWith(".json") ? "application/json" : "image/png");
    }

    await cleanup();
    for (const key of [draft.storyRawKey, oldStory, oldRawPage, oldRender]) {
      expect(await store.get(key)).toBeNull();
    }
  });

  it("isolates a failing storage key and continues other deletion work", async () => {
    const blocked = await makeOrder("DRAFT", 60, { photo: true });
    const cleaned = await makeOrder("DRAFT", 60, { photo: true });
    const blockedSibling = `orders/${blocked.order.id}/story/old/raw.json`;
    await store.put(blockedSibling, Buffer.from("old raw story"), "application/json");
    const failingStore: typeof store = {
      put: store.put.bind(store),
      get: store.get.bind(store),
      list: store.list.bind(store),
      delete: async (key: string) => {
        if (key === blocked.photoKey) throw new Error("one key unavailable");
        await store.delete(key);
      },
      presignUpload: store.presignUpload.bind(store),
    };

    await expect(cleanup({ store: failingStore })).resolves.toMatchObject({ deletedDrafts: 2 });
    expect(await store.get(cleaned.photoKey)).toBeNull();
    expect(await store.get(blocked.photoKey)).not.toBeNull();
    expect(await store.get(blockedSibling)).toBeNull();
    const intent = await db.retentionDeletion.findFirstOrThrow({ where: { key: `orders/${blocked.order.id}/` } });
    expect(intent.attempts).toBeGreaterThan(0);
    expect(intent.lastError).toContain("one key unavailable");

    await cleanup({ now: () => new Date(NOW.getTime() + 120_000) });
    expect(await store.get(blocked.photoKey)).toBeNull();
  });

  it("commits deletion intents before storage I/O and retries failed deletes", async () => {
    const draft = await makeOrder("DRAFT", 60, { photo: true, storyRaw: true });
    let deleteCalls = 0;
    const failingStore: typeof store = {
      put: store.put.bind(store),
      get: store.get.bind(store),
      list: store.list.bind(store),
      delete: async () => {
        deleteCalls++;
        throw new Error("storage unavailable");
      },
      presignUpload: store.presignUpload.bind(store),
    };

    await expect(cleanup({ store: failingStore })).resolves.toMatchObject({ deletedDrafts: 1 });
    expect(deleteCalls).toBeGreaterThan(0);
    expect(await db.order.findUnique({ where: { id: draft.order.id } })).toBeNull();
    expect(await store.get(draft.photoKey)).not.toBeNull();
    expect(await db.retentionDeletion.count({ where: { key: { startsWith: `orders/${draft.order.id}/` } } })).toBe(1);

    await cleanup({ now: () => new Date(NOW.getTime() + 120_000) });
    expect(await store.get(draft.photoKey)).toBeNull();
    expect(await store.get(draft.storyRawKey)).toBeNull();
    expect(await db.retentionDeletion.count({ where: { key: { startsWith: `orders/${draft.order.id}/` } } })).toBe(0);
  });

  it("uses live pg-boss rows by default and cleans the order after the job completes", async () => {
    const draft = await makeOrder("DRAFT", 60, { photo: true, sheet: true });
    await db.$executeRaw`
      INSERT INTO pgboss.job (id, name, data, state)
      VALUES (gen_random_uuid(), 'book.full', ${JSON.stringify({ orderId: draft.order.id })}::jsonb, 'active')
    `;

    await cleanup();
    expect(await db.order.findUnique({ where: { id: draft.order.id } })).not.toBeNull();
    expect(await store.get(draft.photoKey)).not.toBeNull();

    await db.$executeRaw`
      UPDATE pgboss.job SET state = 'completed'
      WHERE name = 'book.full' AND data->>'orderId' = ${draft.order.id}
    `;
    const completedResult = await cleanup();
    expect(completedResult.deletedDrafts).toBe(1);
    expect(await db.order.findUnique({ where: { id: draft.order.id } })).toBeNull();
    expect(await store.get(draft.photoKey)).toBeNull();
  });

  it("removes only expired flow2-story files and prunes empty attempt directories", async () => {
    const oldAttempt = path.join(storyDir, "gpt-test", "old-attempt");
    const freshAttempt = path.join(storyDir, "gpt-test", "fresh-attempt");
    await mkdir(oldAttempt, { recursive: true });
    await mkdir(freshAttempt, { recursive: true });
    await writeFile(path.join(oldAttempt, "response.full.txt"), "private old story");
    await writeFile(path.join(freshAttempt, "response.partial.txt"), "private fresh story");
    const oldTime = daysAgo(31);
    utimesSync(path.join(oldAttempt, "response.full.txt"), oldTime, oldTime);

    const result = await cleanup();

    expect(result.deletedStoryFiles).toBe(1);
    await expect(stat(oldAttempt)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(path.join(freshAttempt, "response.partial.txt"), "utf8")).resolves.toBe("private fresh story");
  });

  it("continues story cleanup after a per-file filesystem error", async () => {
    const attempt = path.join(storyDir, "gpt-test", "partially-unavailable");
    await mkdir(attempt, { recursive: true });
    const blocked = path.join(attempt, "a-blocked.txt");
    const healthy = path.join(attempt, "b-healthy.txt");
    await writeFile(blocked, "private old story");
    await writeFile(healthy, "private old story");
    const oldTime = daysAgo(31);
    utimesSync(blocked, oldTime, oldTime);
    utimesSync(healthy, oldTime, oldTime);
    const errors: string[] = [];
    const failingFs: import("../src/lib/retention").StoryFileSystem = {
      readdir: (root) => readdir(root, { withFileTypes: true }),
      stat: async (entryPath) => {
        if (entryPath === blocked) throw Object.assign(new Error("filesystem unavailable"), { code: "EACCES" });
        return stat(entryPath);
      },
      rm,
      rmdir,
    };

    await expect(cleanupStoryFiles(
      attempt,
      NOW.getTime(),
      (entryPath) => errors.push(entryPath),
      failingFs,
    )).resolves.toBe(1);
    expect(errors).toEqual([blocked]);
    await expect(readFile(healthy, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(blocked, "utf8")).resolves.toBe("private old story");
  });
});

describe("retention scheduler", () => {
  it("does not overlap ticks and waits for the active cleanup on stop", async () => {
    let runs = 0;
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const controller = scheduleRetentionCleanup(() => {
      runs++;
      return pending;
    }, { intervalMs: 60_000 });

    const first = controller.tick();
    const second = controller.tick();
    await Promise.resolve();
    expect(runs).toBe(1);
    let stopped = false;
    const stopping = controller.stop().then(() => { stopped = true; });
    await Promise.resolve();
    expect(stopped).toBe(false);
    release!();
    await Promise.all([first, second, stopping]);
    expect(stopped).toBe(true);
  });

  it("recovers after a synchronous cleanup failure", async () => {
    let runs = 0;
    const controller = scheduleRetentionCleanup(() => {
      runs++;
      if (runs === 1) throw new Error("synchronous setup failure");
      return Promise.resolve();
    }, { intervalMs: 60_000 });

    await expect(controller.tick()).rejects.toThrow("synchronous setup failure");
    await expect(controller.tick()).resolves.toBeUndefined();
    expect(runs).toBe(2);
    await controller.stop();
  });

  it("bounds shutdown when the active storage cleanup hangs", async () => {
    const controller = scheduleRetentionCleanup(() => new Promise<void>(() => {}), {
      intervalMs: 60_000,
      stopTimeoutMs: 10,
    });
    void controller.tick();
    await expect(controller.stop()).rejects.toThrow("retention shutdown timeout");
  });
});
