import { readdir, rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import type { Storage } from "./storage";
import { flushStorageDeletions, stageStorageDeletions, stageUnusedPhotoKeys } from "./storage-deletion";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionCleanupResult {
  deletedDrafts: number;
  deletedPhotos: number;
  deletedSheets: number;
  deletedStoryFiles: number;
}

export interface RetentionCleanupOptions {
  db: PrismaClient;
  store: Storage;
  now?: () => Date;
  flow2StoryDir?: string;
  draftAfterMs?: number;
  failedPhotosAfterMs?: number;
  readySheetsAfterMs?: number;
  storyFilesAfterMs?: number;
  hasActiveJob?: (orderId: string) => Promise<boolean>;
}

type Transaction = Prisma.TransactionClient;

async function hasLiveOrderJob(db: Pick<PrismaClient, "$queryRaw"> | Transaction, orderId: string) {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id::text AS id
    FROM pgboss.job
    WHERE name IN ('book.story', 'book.cover', 'book.full')
      AND state IN ('created', 'retry', 'active')
      AND data->>'orderId' = ${orderId}
    UNION ALL
    SELECT id
    FROM "JobOutbox"
    WHERE queue IN ('book.story', 'book.cover', 'book.full')
      AND status = 'pending'
      AND payload->>'orderId' = ${orderId}
    LIMIT 1
  `;
  return rows.length > 0;
}

async function lockOrder(tx: Transaction, orderId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE
  `;
  return rows.length === 1;
}

export interface StoryFileEntry {
  name: string;
  isDirectory(): boolean;
  isFile(): boolean;
}

export interface StoryFileSystem {
  readdir(root: string): Promise<StoryFileEntry[]>;
  stat(entryPath: string): Promise<{ mtimeMs: number }>;
  rm(entryPath: string, options: { force: true }): Promise<void>;
  rmdir(entryPath: string): Promise<void>;
}

const nodeStoryFileSystem: StoryFileSystem = {
  readdir: (root) => readdir(root, { withFileTypes: true }),
  stat,
  rm,
  rmdir,
};

export async function cleanupStoryFiles(
  root: string,
  cutoffMs: number,
  onError: (entryPath: string, error: unknown) => void = () => {},
  fs: StoryFileSystem = nodeStoryFileSystem,
): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") onError(root, error);
    return 0;
  }

  let deleted = 0;
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    try {
      if (entry.isDirectory()) {
        deleted += await cleanupStoryFiles(entryPath, cutoffMs, onError, fs);
        try {
          await fs.rmdir(entryPath);
        } catch (error) {
          if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
        }
      } else if (entry.isFile()) {
        const info = await fs.stat(entryPath);
        if (info.mtimeMs < cutoffMs) {
          await fs.rm(entryPath, { force: true });
          deleted++;
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") onError(entryPath, error);
    }
  }
  return deleted;
}

export async function runRetentionCleanup(options: RetentionCleanupOptions): Promise<RetentionCleanupResult> {
  const {
    db,
    store,
    now = () => new Date(),
    flow2StoryDir = path.resolve(".data/flow2-story"),
    draftAfterMs = 30 * DAY_MS,
    failedPhotosAfterMs = 30 * DAY_MS,
    readySheetsAfterMs = 90 * DAY_MS,
    storyFilesAfterMs = 30 * DAY_MS,
  } = options;
  const nowMs = now().getTime();
  const activeJob = options.hasActiveJob;
  const flush = (keys?: string[]) => flushStorageDeletions(db, store, {
    keys,
    now,
    onError: (key, error) => console.error("[retention] storage deletion deferred", { key, error }),
  });
  const result: RetentionCleanupResult = {
    deletedDrafts: 0,
    deletedPhotos: 0,
    deletedSheets: 0,
    deletedStoryFiles: 0,
  };

  await flush();

  const drafts = await db.order.findMany({
    where: { status: "DRAFT", updatedAt: { lt: new Date(nowMs - draftAfterMs) } },
    select: { id: true },
    take: 100,
  });
  for (const candidate of drafts) {
    const staged = await db.$transaction(async (tx) => {
      if (!(await lockOrder(tx, candidate.id))) return null;
      const order = await tx.order.findUnique({ where: { id: candidate.id } });
      if (!order || order.status !== "DRAFT" || order.updatedAt.getTime() >= nowMs - draftAfterMs) return null;
      if (await (activeJob ? activeJob(order.id) : hasLiveOrderJob(tx, order.id))) return null;

      // The durable prefix covers raw files and old revisions no longer referenced by DB rows.
      const pending = await stageStorageDeletions(tx, [`orders/${order.id}/`]);
      await tx.order.delete({ where: { id: order.id } });
      return pending;
    });
    if (staged) {
      result.deletedDrafts++;
      await flush(staged);
    }
  }

  const failedOrders = await db.order.findMany({
    where: {
      status: { in: ["FAILED", "CANCELLED"] },
      updatedAt: { lt: new Date(nowMs - failedPhotosAfterMs) },
      characters: { some: { photoKeys: { isEmpty: false } } },
    },
    select: { id: true },
    take: 100,
  });
  for (const candidate of failedOrders) {
    const cleaned = await db.$transaction(async (tx) => {
      if (!(await lockOrder(tx, candidate.id))) return null;
      const order = await tx.order.findUnique({
        where: { id: candidate.id },
        include: { characters: true },
      });
      if (!order || !["FAILED", "CANCELLED"].includes(order.status)
        || order.updatedAt.getTime() >= nowMs - failedPhotosAfterMs) return null;
      if (await (activeJob ? activeJob(order.id) : hasLiveOrderJob(tx, order.id))) return null;

      const characters = order.characters.filter((character) => !character.photosDeletedAt && character.photoKeys.length > 0);
      for (const character of characters) {
        await tx.character.update({
          where: { id: character.id },
          data: { photoKeys: [], photosDeletedAt: now() },
        });
      }
      const staged = await stageUnusedPhotoKeys(tx, characters.flatMap((character) => character.photoKeys));
      return { deleted: characters.reduce((sum, character) => sum + character.photoKeys.length, 0), staged };
    });
    if (cleaned) {
      result.deletedPhotos += cleaned.deleted;
      await flush(cleaned.staged);
    }
  }

  const readyOrders = await db.order.findMany({
    where: {
      status: "READY",
      readyAt: { not: null, lt: new Date(nowMs - readySheetsAfterMs) },
      characters: { some: { sheetKey: { not: null } } },
    },
    select: { id: true },
    take: 100,
  });
  for (const candidate of readyOrders) {
    const cleaned = await db.$transaction(async (tx) => {
      if (!(await lockOrder(tx, candidate.id))) return null;
      const order = await tx.order.findUnique({
        where: { id: candidate.id },
        include: { characters: true },
      });
      if (!order || order.status !== "READY" || !order.readyAt
        || order.readyAt.getTime() >= nowMs - readySheetsAfterMs) return null;
      if (await (activeJob ? activeJob(order.id) : hasLiveOrderJob(tx, order.id))) return null;

      const characters = order.characters.filter((character) => Boolean(character.sheetKey));
      const staged = await stageStorageDeletions(tx, characters.map((character) => character.sheetKey));
      for (const character of characters) {
        await tx.character.update({ where: { id: character.id }, data: { sheetKey: null } });
      }
      return { deleted: characters.length, staged };
    });
    if (cleaned) {
      result.deletedSheets += cleaned.deleted;
      await flush(cleaned.staged);
    }
  }

  result.deletedStoryFiles = await cleanupStoryFiles(
    flow2StoryDir,
    nowMs - storyFilesAfterMs,
    (entryPath, error) => console.error("[retention] story file cleanup deferred", { path: entryPath, error }),
  );
  return result;
}

export interface RetentionSchedulerOptions {
  intervalMs?: number;
  stopTimeoutMs?: number;
  onError?: (error: unknown) => void;
}

export function scheduleRetentionCleanup(
  run: () => Promise<unknown>,
  { intervalMs = 60 * 60_000, stopTimeoutMs = 30_000, onError }: RetentionSchedulerOptions = {},
) {
  let timer: NodeJS.Timeout | null = null;
  let active: Promise<void> | null = null;
  let stopped = false;

  const tick = () => {
    if (stopped) return Promise.resolve();
    if (active) return active;
    const running = Promise.resolve().then(run).then(() => undefined);
    const tracked = running.finally(() => {
      if (active === tracked) active = null;
    });
    active = tracked;
    return tracked;
  };

  timer = setInterval(() => {
    void tick().catch((error) => onError?.(error));
  }, intervalMs);
  timer.unref();

  const waitForActive = async () => {
    const pending = active;
    if (!pending) return;
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("retention shutdown timeout")), stopTimeoutMs);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  };

  return {
    tick,
    stop: async () => {
      if (stopped) return waitForActive();
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      await waitForActive();
    },
  };
}
