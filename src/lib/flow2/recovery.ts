import type { PrismaClient } from "@prisma/client";
import { db as defaultDb } from "../db";
import { enqueueFlow2FullComic } from "./full-queue";

export interface ResumeFullComicDeps {
  db: PrismaClient;
  enqueue: typeof enqueueFlow2FullComic;
}

export class ResumeFullComicError extends Error {
  constructor(message: string, public readonly statusCode: number, public readonly code: string) {
    super(message);
    this.name = "ResumeFullComicError";
  }
}

export async function resumeFullComic(orderId: string, deps: Partial<ResumeFullComicDeps> = {}) {
  const database = deps.db ?? defaultDb;
  const enqueue = deps.enqueue ?? enqueueFlow2FullComic;
  const counterKey = `flow2:resume-counter:${orderId}`;
  const counters = await database.$queryRaw<Array<{ value: number }>>`
    INSERT INTO "Setting" ("key", "value", "updatedAt")
    VALUES (${counterKey}, '1'::jsonb, NOW())
    ON CONFLICT ("key") DO UPDATE SET
      "value" = to_jsonb(COALESCE(("Setting"."value" #>> '{}')::int, 0) + 1),
      "updatedAt" = NOW()
    RETURNING ("value" #>> '{}')::int AS value
  `;
  const resumeNumber = counters[0]!.value;
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`flow2:resume:${orderId}`}))`;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true, pageCount: true } });
    if (order?.status !== "GENERATING") {
      throw new ResumeFullComicError("Only a GENERATING order can be resumed", 409, "INVALID_ORDER_STATUS");
    }
    if (typeof order.pageCount !== "number" || !Number.isInteger(order.pageCount) || order.pageCount < 1) {
      throw new ResumeFullComicError("Current pageCount is invalid", 409, "INVALID_PAGE_COUNT");
    }
    const revision = await tx.comicRevision.findFirst({
      where: { orderId },
      orderBy: { revision: "desc" },
      select: { revision: true, status: true, lockedUntil: true },
    });
    if (!revision || !Number.isInteger(revision.revision) || revision.revision < 1) {
      throw new ResumeFullComicError("Current revision is invalid", 409, "INVALID_REVISION");
    }
    if (revision.lockedUntil && revision.lockedUntil.getTime() > Date.now()) {
      throw new ResumeFullComicError("A fresh generation lease is still active", 409, "FRESH_LEASE");
    }
    const expiredLease = revision.status === "running" && revision.lockedUntil !== null;
    if (revision.status !== "interrupted" && !expiredLease) {
      throw new ResumeFullComicError("Current revision is not interrupted", 409, "NOT_INTERRUPTED");
    }
    const liveJobs = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM pgboss.job
      WHERE name = 'book.full'
        AND state IN ('created', 'retry', 'active')
        AND data->>'orderId' = ${orderId}
      ORDER BY created_on DESC
      LIMIT 1
    `;
    if (liveJobs[0]) {
      return { status: "already_queued" as const, orderId, revision: revision.revision, jobId: liveJobs[0].id };
    }
    const payload = { orderId, revision: revision.revision, mode: "resume" as const, flowVersion: 2 as const, pageCount: order.pageCount };
    const jobId = await enqueue(payload, {
      singletonKey: `full:${orderId}:${revision.revision}:resume:${resumeNumber}`,
    });
    return { status: "queued" as const, orderId, revision: revision.revision, jobId, resumeNumber };
  });
}

export interface ReconcileStaleOrdersDeps {
  db?: PrismaClient;
  now?: () => Date;
  orderIds?: string[];
  coverStaleAfterMs?: number;
}

export const STALE_FULL_REASON = "reconcile: no live book.full job and no fresh generation lease";
export const DEFAULT_COVER_STALE_AFTER_MS = 30 * 60_000;

export async function reconcileStaleOrders(deps: ReconcileStaleOrdersDeps = {}) {
  const database = deps.db ?? defaultDb;
  const now = deps.now?.() ?? new Date();
  const orders = await database.order.findMany({
    where: {
      status: { in: ["PAID", "GENERATING"] },
      ...(deps.orderIds ? { id: { in: deps.orderIds } } : {}),
    },
    select: { id: true },
  });
  const interruptedOrderIds: string[] = [];

  for (const candidate of orders) {
    const changed = await database.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`flow2:resume:${candidate.id}`}))`;
      const order = await tx.order.findUnique({
        where: { id: candidate.id },
        select: { status: true },
      });
      if (!order || !["PAID", "GENERATING"].includes(order.status)) return false;
      const revision = await tx.comicRevision.findFirst({
        where: { orderId: candidate.id },
        orderBy: { revision: "desc" },
        select: { revision: true, status: true, lockedBy: true, lockedUntil: true, errorReason: true },
      });
      if (!revision || !["cover_ready", "running", "interrupted"].includes(revision.status)) return false;
      if (revision.lockedUntil && revision.lockedUntil > now) return false;
      const needsChange = revision.status !== "interrupted"
        || revision.errorReason !== STALE_FULL_REASON
        || revision.lockedBy !== null
        || revision.lockedUntil !== null
        || order.status !== "GENERATING";
      if (!needsChange) return false;
      const liveJobs = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM pgboss.job
        WHERE name = 'book.full'
          AND state IN ('created', 'retry', 'active')
          AND data->>'orderId' = ${candidate.id}
        LIMIT 1
      `;
      if (liveJobs.length) return false;
      const updated = await tx.comicRevision.updateMany({
        where: {
          orderId: candidate.id,
          revision: revision.revision,
          status: revision.status,
          lockedBy: revision.lockedBy,
          lockedUntil: revision.lockedUntil,
          errorReason: revision.errorReason,
        },
        data: {
          status: "interrupted",
          errorReason: STALE_FULL_REASON,
          errorRequestId: null,
          lockedBy: null,
          lockedUntil: null,
        },
      });
      if (updated.count !== 1) return false;
      await tx.order.updateMany({
        where: { id: candidate.id, status: { in: ["PAID", "GENERATING"] } },
        data: { status: "GENERATING" },
      });
      return true;
    });
    if (changed) interruptedOrderIds.push(candidate.id);
  }

  const coverStaleAfterMs = deps.coverStaleAfterMs
    ?? Number(process.env.FLOW2_COVER_STALE_AFTER_MS ?? DEFAULT_COVER_STALE_AFTER_MS);
  const coverCutoff = new Date(now.getTime() - coverStaleAfterMs);
  const staleCovers = await database.order.findMany({
    where: {
      previewStep: "cover",
      updatedAt: { lt: coverCutoff },
      ...(deps.orderIds ? { id: { in: deps.orderIds } } : {}),
    },
    select: { id: true },
  });
  const staleCoverOrderIds: string[] = [];
  for (const cover of staleCovers) {
    const updated = await database.order.updateMany({
      where: { id: cover.id, previewStep: "cover", updatedAt: { lt: coverCutoff } },
      data: { previewStep: "error", status: "DRAFT" },
    });
    if (updated.count === 1) staleCoverOrderIds.push(cover.id);
  }

  return { interruptedOrderIds, staleCoverOrderIds };
}

export const DEFAULT_RECONCILE_INTERVAL_MS = 60_000;

export interface ReconciliationScheduleOptions {
  intervalMs?: number;
  onError?: (error: unknown) => void;
}

export function scheduleStaleOrderReconciliation(
  run: () => unknown | Promise<unknown>,
  options: ReconciliationScheduleOptions = {},
) {
  const intervalMs = options.intervalMs
    ?? Number(process.env.FLOW2_RECONCILE_INTERVAL_MS ?? DEFAULT_RECONCILE_INTERVAL_MS);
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
  return {
    tick,
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await active;
    },
  };
}

export async function startStaleOrderReconciliation(
  run: () => unknown | Promise<unknown>,
  options: ReconciliationScheduleOptions = {},
) {
  const controller = scheduleStaleOrderReconciliation(run, options);
  await controller.tick();
  return controller;
}
