import type { PrismaClient } from "@prisma/client";
import { db as defaultDb } from "../db";
import { getFlow2PaymentProvider, type YooKassaPaymentProvider } from "./yookassa";
import { enqueueFlow2FullComic } from "./full-queue";
import { json } from "../draft";

export interface WebhookDeps {
  db: PrismaClient;
  paymentProvider: YooKassaPaymentProvider;
  fulfilment: (orderId: string) => Promise<void>;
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
  if (!externalId || typeof externalId !== "string") return json({ error: "missing payment id" }, 400);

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

  const eventId = body?.event_id;
  if (!eventId || typeof eventId !== "string") return json({ error: "missing event_id" }, 400);
  const webhookEventId = `yookassa:${eventId}`;

  const existingEvent = await d.db.webhookEvent.findUnique({ where: { id: webhookEventId } });
  if (existingEvent) return json({ ok: true }, 200);

  try {
    await d.db.$transaction([
      d.db.payment.update({
        where: { id: payment.id },
        data: { status: "SUCCEEDED", paidAt: new Date() },
      }),
      d.db.order.update({
        where: { id: payment.orderId },
        data: { status: "PAID", paidAt: new Date() },
      }),
      // Claim the event id before fulfilment so a parallel webhook
      // cannot enqueue the paid generation twice.
      d.db.webhookEvent.create({ data: { id: webhookEventId } }),
    ]);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") return json({ ok: true }, 200);
    throw err;
  }

  try {
    await d.fulfilment(payment.orderId);
  } catch {
    // Release the event claim so YooKassa's retry can run fulfilment again.
    await d.db.webhookEvent.delete({ where: { id: webhookEventId } }).catch(() => {});
    return json({ error: "fulfilment failed" }, 500);
  }

  return json({ ok: true }, 200);
}
