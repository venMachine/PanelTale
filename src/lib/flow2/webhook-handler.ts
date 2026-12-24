import type { PrismaClient } from "@prisma/client";
import { db as defaultDb } from "../db";
import { getFlow2PaymentProvider, isValidYooKassaPaymentId, type YooKassaPaymentProvider } from "./yookassa";
import { enqueueFlow2FullComic } from "./full-queue";
import { json } from "../draft";

export interface WebhookDeps {
  db: PrismaClient;
  paymentProvider: YooKassaPaymentProvider;
  fulfilment: (orderId: string) => Promise<void>;
  hasActiveFullJob: (orderId: string, revision: number) => Promise<boolean>;
}

export const PAYMENT_RECONCILE_AGE_MS = 15 * 60_000;

export class PaymentProcessingError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = "PaymentProcessingError";
  }
}

async function defaultHasActiveFullJob(orderId: string, revision: number): Promise<boolean> {
  const jobs = await defaultDb.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM pgboss.job
    WHERE name = 'book.full'
      AND state IN ('created', 'retry', 'active')
      AND data->>'orderId' = ${orderId}
      AND data->>'revision' = ${String(revision)}
    LIMIT 1
  `;
  return jobs.length > 0;
}

async function defaultFulfilment(orderId: string): Promise<void> {
  const order = await defaultDb.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, pageCount: true } });
  if (order.status === "READY") return;
  if (typeof order.pageCount !== "number" || !Number.isInteger(order.pageCount) || order.pageCount < 1) {
    throw new Error("Cannot enqueue full generation without a valid pageCount");
  }
  const revision = await defaultDb.comicRevision.findFirstOrThrow({
    where: { orderId, status: { in: ["cover_ready", "interrupted"] } },
    orderBy: { revision: "desc" },
    select: { revision: true },
  });
  await enqueueFlow2FullComic({ orderId, revision: revision.revision, mode: "start", flowVersion: 2, pageCount: order.pageCount });
}

function defaultDeps(): WebhookDeps {
  return {
    db: defaultDb,
    paymentProvider: getFlow2PaymentProvider(),
    fulfilment: defaultFulfilment,
    hasActiveFullJob: defaultHasActiveFullJob,
  };
}

/** Shared provider-status transition used by both webhook delivery and reconciliation. */
export async function processProviderPayment(
  externalId: string,
  deps?: Partial<WebhookDeps>,
): Promise<{ status: "pending" | "succeeded" | "canceled" }> {
  const d: WebhookDeps = { ...defaultDeps(), ...deps };

  let providerPayment;
  try {
    providerPayment = await d.paymentProvider.getPayment(externalId);
  } catch {
    throw new PaymentProcessingError("provider lookup failed", 500);
  }

  if (providerPayment.status === "pending") return { status: "pending" };
  if (providerPayment.status !== "succeeded" && providerPayment.status !== "canceled") {
    throw new PaymentProcessingError("unsupported payment status", 400);
  }
  if (providerPayment.currency !== "RUB") throw new PaymentProcessingError("currency mismatch", 400);

  const payment = await d.db.payment.findUnique({ where: { externalId } });
  if (!payment) throw new PaymentProcessingError("payment not found", 404);
  if (providerPayment.amountMinor !== payment.amountMinor) throw new PaymentProcessingError("amount mismatch", 400);
  if (!providerPayment.metadata?.orderId || providerPayment.metadata.orderId !== payment.orderId) {
    throw new PaymentProcessingError("order mismatch", 400);
  }

  // Terminal states have independent claims: a cancellation must never
  // suppress a later success notification for the same provider payment.
  const webhookEventId = `yookassa:${externalId}:${providerPayment.status}`;
  const existingEvent = await d.db.webhookEvent.findUnique({ where: { id: webhookEventId } });
  if (existingEvent) return { status: providerPayment.status };

  if (providerPayment.status === "canceled") {
    try {
      await d.db.$transaction([
        d.db.payment.updateMany({
          where: { id: payment.id, status: "PENDING" },
          data: { status: "CANCELED" },
        }),
        d.db.order.updateMany({
          where: { id: payment.orderId, status: "PAYMENT_PENDING" },
          data: { status: "PREVIEW_READY" },
        }),
        d.db.webhookEvent.create({ data: { id: webhookEventId } }),
      ]);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "P2002") return { status: "canceled" };
      await d.db.webhookEvent.delete({ where: { id: webhookEventId } }).catch(() => {});
      throw new PaymentProcessingError("webhook processing failed", 500);
    }
    return { status: "canceled" };
  }

  let shouldFulfil = true;
  let releaseClaimForLiveJob = false;
  try {
    const now = new Date();
    const [paymentTransition, orderTransition] = await d.db.$transaction([
      d.db.payment.updateMany({
        // A provider success is authoritative even if cancellation won locally first.
        where: { id: payment.id, status: { in: ["PENDING", "CANCELED"] } },
        data: { status: "SUCCEEDED", paidAt: now },
      }),
      d.db.order.updateMany({
        where: { id: payment.orderId, status: { in: ["PAYMENT_PENDING", "PREVIEW_READY"] } },
        data: { status: "PAID", paidAt: now },
      }),
      // Claim the terminal success before fulfilment so a parallel webhook
      // or reconcile tick cannot enqueue the paid generation twice.
      d.db.webhookEvent.create({ data: { id: webhookEventId } }),
    ]);

    if (paymentTransition.count === 0 && orderTransition.count === 0) {
      const currentOrder = await d.db.order.findUnique({
        where: { id: payment.orderId },
        select: { status: true },
      });
      if (currentOrder?.status === "PAID" || currentOrder?.status === "GENERATING") {
        const activeRevision = await d.db.comicRevision.findFirst({
          where: { orderId: payment.orderId, status: "running" },
          select: { revision: true },
        });
        if (activeRevision && await d.hasActiveFullJob(payment.orderId, activeRevision.revision)) {
          shouldFulfil = false;
          releaseClaimForLiveJob = true;
        }
      } else {
        // READY and every other terminal/non-payment state stay untouched.
        shouldFulfil = false;
      }
    }

    if (releaseClaimForLiveJob) {
      // This claim only observed a live job. A later delivery must be able
      // to re-evaluate fulfilment after that job finishes or fails.
      await d.db.webhookEvent.delete({ where: { id: webhookEventId } });
    }
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") return { status: "succeeded" };
    await d.db.webhookEvent.delete({ where: { id: webhookEventId } }).catch(() => {});
    throw new PaymentProcessingError("webhook processing failed", 500);
  }

  if (shouldFulfil) {
    try {
      await d.fulfilment(payment.orderId);
    } catch {
      // Release the event claim so a provider retry can run fulfilment again.
      await d.db.webhookEvent.delete({ where: { id: webhookEventId } }).catch(() => {});
      throw new PaymentProcessingError("fulfilment failed", 500);
    }
  }

  return { status: "succeeded" };
}

export interface ReconcileDeps extends Partial<WebhookDeps> {
  now?: () => Date;
  onError?: (externalId: string, error: unknown) => void;
}

export async function reconcilePendingPayments(deps: ReconcileDeps = {}) {
  const database = deps.db ?? defaultDb;
  const cutoff = new Date((deps.now?.() ?? new Date()).getTime() - PAYMENT_RECONCILE_AGE_MS);
  const pending = await database.payment.findMany({
    where: {
      status: "PENDING",
      createdAt: { lt: cutoff },
      externalId: { not: { startsWith: "pending:" } },
    },
    orderBy: { createdAt: "asc" },
    select: { externalId: true },
  });
  const result = { checked: pending.length, succeeded: 0, canceled: 0, pending: 0, failed: 0 };

  // Sequential provider lookups avoid an unbounded burst on every worker tick.
  for (const payment of pending) {
    try {
      const outcome = await processProviderPayment(payment.externalId, deps);
      result[outcome.status]++;
    } catch (error) {
      result.failed++;
      deps.onError?.(payment.externalId, error);
    }
  }
  return result;
}

export const PAYMENT_RECONCILE_INTERVAL_MS = 60_000;

export function schedulePaymentReconciliation(
  run: () => Promise<unknown>,
  onError: (error: unknown) => void = (error) => console.error("[payments] reconcile tick failed", error),
) {
  let active: Promise<void> | null = null;
  let stopped = false;
  const tick = () => {
    if (stopped || active) return;
    active = Promise.resolve()
      .then(async () => { await run(); })
      .catch(onError)
      .finally(() => { active = null; });
  };
  const timer = setInterval(tick, PAYMENT_RECONCILE_INTERVAL_MS);
  return {
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await active;
    },
  };
}

export async function handleWebhook(req: Request, deps?: Partial<WebhookDeps>): Promise<Response> {
  let body: { event?: string; event_id?: string; object?: { id?: string } };
  try {
    body = await req.json() as typeof body;
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  const externalId = body?.object?.id;
  if (!isValidYooKassaPaymentId(externalId)) return json({ error: "invalid payment id" }, 400);

  try {
    const result = await processProviderPayment(externalId, deps);
    if (result.status === "pending") return json({ error: "payment not succeeded" }, 400);
    return json({ ok: true }, 200);
  } catch (err) {
    if (err instanceof PaymentProcessingError) return json({ error: err.message }, err.statusCode);
    throw err;
  }
}
