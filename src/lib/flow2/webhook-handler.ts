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
  const order = await defaultDb.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
  if (order.status === "READY") return;
  const revision = await defaultDb.comicRevision.findFirstOrThrow({
    where: { orderId, status: { in: ["cover_ready", "interrupted"] } },
    orderBy: { revision: "desc" },
    select: { revision: true },
  });
  await enqueueFlow2FullComic({ orderId, revision: revision.revision, mode: "start", flowVersion: 2 });
}

function defaultDeps(): WebhookDeps {
  return {
    db: defaultDb,
    paymentProvider: getFlow2PaymentProvider(),
    fulfilment: defaultFulfilment,
    hasActiveFullJob: defaultHasActiveFullJob,
  };
}

export async function handleWebhook(req: Request, deps?: Partial<WebhookDeps>): Promise<Response> {
  const d: WebhookDeps = { ...defaultDeps(), ...deps };

  let body: { event?: string; event_id?: string; object?: { id?: string } };
  try {
    body = await req.json() as typeof body;
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  const externalId = body?.object?.id;
  if (!isValidYooKassaPaymentId(externalId)) return json({ error: "invalid payment id" }, 400);

  let providerPayment;
  try {
    providerPayment = await d.paymentProvider.getPayment(externalId);
  } catch {
    return json({ error: "provider lookup failed" }, 500);
  }

  if (providerPayment.status !== "succeeded") return json({ error: "payment not succeeded" }, 400);
  if (providerPayment.currency !== "RUB") return json({ error: "currency mismatch" }, 400);

  const payment = await d.db.payment.findUnique({ where: { externalId } });
  if (!payment) return json({ error: "payment not found" }, 404);
  if (providerPayment.amountMinor !== payment.amountMinor) return json({ error: "amount mismatch" }, 400);
  if (!providerPayment.metadata?.orderId || providerPayment.metadata.orderId !== payment.orderId) {
    return json({ error: "order mismatch" }, 400);
  }

  // The provider notification is not guaranteed to contain event_id.
  // The payment id is the stable idempotency key across delivery retries.
  const webhookEventId = `yookassa:${externalId}`;

  const existingEvent = await d.db.webhookEvent.findUnique({ where: { id: webhookEventId } });
  if (existingEvent) return json({ ok: true }, 200);

  let shouldFulfil = true;
  let releaseClaimForLiveJob = false;
  try {
    const now = new Date();
    const [paymentTransition, orderTransition] = await d.db.$transaction([
      d.db.payment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: { status: "SUCCEEDED", paidAt: now },
      }),
      d.db.order.updateMany({
        where: { id: payment.orderId, status: "PAYMENT_PENDING" },
        data: { status: "PAID", paidAt: now },
      }),
      // Claim the payment before fulfilment so a parallel webhook
      // cannot enqueue the paid generation twice.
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
    if (code === "P2002") return json({ ok: true }, 200);
    await d.db.webhookEvent.delete({ where: { id: webhookEventId } }).catch(() => {});
    return json({ error: "webhook processing failed" }, 500);
  }

  if (!shouldFulfil) return json({ ok: true }, 200);

  try {
    await d.fulfilment(payment.orderId);
  } catch {
    // Release the event claim so YooKassa's retry can run fulfilment again.
    await d.db.webhookEvent.delete({ where: { id: webhookEventId } }).catch(() => {});
    return json({ error: "fulfilment failed" }, 500);
  }

  return json({ ok: true }, 200);
}
