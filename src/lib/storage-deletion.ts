import type { Prisma, PrismaClient } from "@prisma/client";
import type { Storage } from "./storage";

type Transaction = Prisma.TransactionClient;

export function uniqueStorageKeys(keys: Array<string | null>) {
  return [...new Set(keys.filter((key): key is string => Boolean(key)))];
}

/** Persist storage deletion in the same transaction as the database transition. */
export async function stageStorageDeletions(tx: Transaction, keys: Array<string | null>) {
  const staged = uniqueStorageKeys(keys);
  if (staged.length) {
    await tx.retentionDeletion.createMany({ data: staged.map((key) => ({ key })), skipDuplicates: true });
  }
  return staged;
}

/** A photo object may be referenced by another character; stage only unreferenced keys. */
export async function stageUnusedPhotoKeys(tx: Transaction, keys: Array<string | null>) {
  const unused: string[] = [];
  for (const key of uniqueStorageKeys(keys)) {
    if (await tx.character.count({ where: { photoKeys: { has: key } } }) === 0) unused.push(key);
  }
  await stageStorageDeletions(tx, unused);
  return unused;
}

function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : "unknown storage deletion error").slice(0, 2000);
}

function retryAt(now: Date, attempts: number) {
  return new Date(now.getTime() + Math.min(60 * 60_000, 5_000 * 2 ** Math.min(attempts, 7)));
}

async function photoIsReferenced(db: PrismaClient, key: string) {
  return key.includes("/photos/") && await db.character.count({ where: { photoKeys: { has: key } } }) > 0;
}

async function processDeletion(db: PrismaClient, store: Storage, key: string, now: Date) {
  if (!key.endsWith("/")) {
    if (await photoIsReferenced(db, key)) {
      await db.retentionDeletion.updateMany({ where: { key }, data: { nextAttemptAt: new Date(now.getTime() + 60_000) } });
      return;
    }
    await store.delete(key);
    await db.retentionDeletion.deleteMany({ where: { key } });
    return;
  }

  const keys = await store.list(key);
  const errors: string[] = [];
  for (const child of keys) {
    // A broken child must not prevent its siblings from being erased.
    try {
      // Prefixes are unique per order, except that tests and legacy imports may share raw photos.
      if (!(await photoIsReferenced(db, child))) await store.delete(child);
    } catch (error) {
      errors.push(`${child}: ${errorMessage(error)}`);
    }
  }
  const remaining = await store.list(key);
  if (remaining.length === 0) {
    await db.retentionDeletion.deleteMany({ where: { key } });
  } else if (errors.length > 0) {
    throw new Error(errors.join("; ").slice(0, 2000));
  } else {
    await db.retentionDeletion.updateMany({
      where: { key },
      data: { nextAttemptAt: new Date(now.getTime() + 60_000), lastError: null },
    });
  }
}

/** Retry each intent independently; one broken object must not block the whole queue. */
export async function flushStorageDeletions(
  db: PrismaClient,
  store: Storage,
  options: { keys?: string[]; now?: () => Date; onError?: (key: string, error: unknown) => void } = {},
) {
  const now = options.now ?? (() => new Date());
  const requested = options.keys ? uniqueStorageKeys(options.keys) : null;
  let processed = 0;
  while (true) {
    const batch = requested ?? (await db.retentionDeletion.findMany({
      where: { nextAttemptAt: { lte: now() } },
      orderBy: { createdAt: "asc" },
      take: 500,
      select: { key: true },
    })).map((row) => row.key);
    if (batch.length === 0) return;
    for (const key of batch) {
      try {
        await processDeletion(db, store, key, now());
        processed++;
      } catch (error) {
        options.onError?.(key, error);
        try {
          const existing = await db.retentionDeletion.findUnique({ where: { key }, select: { attempts: true } });
          if (existing) {
            await db.retentionDeletion.update({
              where: { key },
              data: {
                attempts: { increment: 1 },
                lastError: errorMessage(error),
                nextAttemptAt: retryAt(now(), existing.attempts),
              },
            });
          }
        } catch (dbError) {
          options.onError?.(key, dbError);
        }
      }
    }
    if (requested || processed >= 5000) return;
  }
}
