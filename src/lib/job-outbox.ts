import { Prisma, type PrismaClient } from "@prisma/client";
import { db as defaultDb } from "./db";
import { enqueue, type QueueName } from "./queue";
import { sanitizeWorkerErrorMessage } from "./worker-error-handlers";

export const DEFAULT_JOB_OUTBOX_BATCH_SIZE = 50;
export const DEFAULT_JOB_OUTBOX_RELAY_INTERVAL_MS = 5_000;

export interface JobOutboxDeps {
  db?: PrismaClient;
  enqueue?: typeof enqueue;
}

export type DispatchJobOutboxResult =
  | { status: "sent"; jobId: string }
  | { status: "pending"; error: string }
  | { status: "skipped" };

interface LockedOutboxRow {
  id: string;
  queue: string;
  payload: Prisma.JsonValue;
  singletonKey: string | null;
  retryLimit: number;
  expireInSeconds: number | null;
}

/**
 * Deliver one durable row while holding its database row lock. If a process
 * crashes after enqueue but before marking sent, a later relay may enqueue it
 * again: this is at-least-once delivery, not exactly-once delivery.
 */
export async function dispatchJobOutbox(
  outboxId: string,
  deps: JobOutboxDeps = {},
): Promise<DispatchJobOutboxResult> {
  const database = deps.db ?? defaultDb;
  const send = deps.enqueue ?? enqueue;
  try {
    return await database.$transaction(async (tx): Promise<DispatchJobOutboxResult> => {
      const rows = await tx.$queryRaw<LockedOutboxRow[]>`
        SELECT "id", "queue", "payload", "singletonKey", "retryLimit", "expireInSeconds"
        FROM "JobOutbox"
        WHERE "id" = ${outboxId} AND "status" = 'pending'
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) return { status: "skipped" };

      let jobId = await send(
        row.queue as QueueName,
        row.payload as object,
        {
          id: row.id,
          singletonKey: row.singletonKey ?? undefined,
          retryLimit: row.retryLimit,
          ...(row.expireInSeconds === null ? {} : { expireInSeconds: row.expireInSeconds }),
        },
      );
      if (!jobId) {
        const existing = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"::text AS "id" FROM pgboss.job WHERE "id" = ${row.id}::uuid LIMIT 1
        `;
        if (existing.length > 0) jobId = row.id;
      }
      if (!jobId) throw new Error("queue enqueue returned no job id and no existing deterministic job");
      const sentAt = new Date();
      await tx.jobOutbox.update({
        where: { id: row.id },
        data: { status: "sent", jobId, sentAt, lastError: null },
      });
      return { status: "sent", jobId };
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    const message = sanitizeWorkerErrorMessage(
      error instanceof Error ? error.message : "unknown outbox dispatch error",
    );
    await database.jobOutbox.updateMany({
      where: { id: outboxId, status: "pending" },
      data: { attempts: { increment: 1 }, lastError: message },
    });
    return { status: "pending", error: message };
  }
}

export interface FlushJobOutboxOptions extends JobOutboxDeps {
  limit?: number;
  outboxIds?: string[];
}

/** Flush a bounded oldest-first batch; each row remains retryable on failure. */
export async function flushJobOutbox(options: FlushJobOutboxOptions = {}) {
  const database = options.db ?? defaultDb;
  const limit = options.limit ?? DEFAULT_JOB_OUTBOX_BATCH_SIZE;
  if (!Number.isInteger(limit) || limit < 1) throw new Error("outbox flush limit must be a positive integer");
  const rows = await database.jobOutbox.findMany({
    where: {
      status: "pending",
      ...(options.outboxIds ? { id: { in: options.outboxIds } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });
  const results: DispatchJobOutboxResult[] = [];
  for (const row of rows) {
    results.push(await dispatchJobOutbox(row.id, { db: database, enqueue: options.enqueue }));
  }
  return {
    sent: results.filter((result) => result.status === "sent").length,
    pending: results.filter((result) => result.status === "pending").length,
    results,
  };
}

export interface JobOutboxRelayOptions {
  intervalMs?: number;
  onError?: (error: unknown) => void;
}

/** Single-flight periodic recovery. stop() prevents later ticks and drains the active one. */
export function scheduleJobOutboxRelay(
  run: () => unknown | Promise<unknown> = () => flushJobOutbox(),
  options: JobOutboxRelayOptions = {},
) {
  const configuredInterval = options.intervalMs ?? DEFAULT_JOB_OUTBOX_RELAY_INTERVAL_MS;
  const intervalMs = Number.isFinite(configuredInterval) && configuredInterval > 0
    ? configuredInterval
    : DEFAULT_JOB_OUTBOX_RELAY_INTERVAL_MS;
  let active: Promise<void> | null = null;
  let stopped = false;
  const tick = () => {
    if (stopped || active) return active ?? Promise.resolve();
    active = Promise.resolve()
      .then(run)
      .then(() => undefined)
      .catch((error: unknown) => { options.onError?.(error); })
      .finally(() => { active = null; });
    return active;
  };
  const timer = setInterval(() => { void tick(); }, intervalMs);
  timer.unref();
  return {
    tick,
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await active;
    },
  };
}

export async function startJobOutboxRelay(
  run: () => unknown | Promise<unknown> = () => flushJobOutbox(),
  options: JobOutboxRelayOptions = {},
) {
  const controller = scheduleJobOutboxRelay(run, options);
  await controller.tick();
  return controller;
}
