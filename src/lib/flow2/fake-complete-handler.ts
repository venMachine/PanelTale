import type { PrismaClient } from "@prisma/client";
import { getFakeYooKassaProvider, FakeYooKassaProvider, type YooKassaPaymentProvider } from "./yookassa";
import { handleWebhook } from "./webhook-handler";
import { db as defaultDb } from "../db";
import { requireUser as defaultRequireUser, AuthError } from "../auth";
import { json } from "../draft";
import { fakePaymentsAllowed } from "../env";

export interface FakeCompleteDeps {
  db: PrismaClient;
  paymentProvider: FakeYooKassaProvider;
  requireUser: (req: Request) => Promise<{ id: string; email: string }>;
  fulfilment?: (orderId: string) => Promise<void>;
}

function defaultDeps(): Omit<FakeCompleteDeps, "fulfilment"> {
  return {
    db: defaultDb,
    paymentProvider: getFakeYooKassaProvider(),
    requireUser: defaultRequireUser,
  };
}

export async function handleFakeComplete(
  req: Request,
  deps?: Partial<FakeCompleteDeps>,
): Promise<Response> {
  if (!fakePaymentsAllowed()) {
    return json({ error: "not found" }, 404);
  }

  const url = new URL(req.url);
  const externalId = url.searchParams.get("externalId");
  if (!externalId) {
    return json({ error: "externalId is required" }, 400);
  }

  const d = { ...defaultDeps(), ...deps };

  let user: { id: string; email: string };
  try {
    user = await d.requireUser(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return json({ error: err.message }, err.status);
    }
    throw err;
  }

  const payment = await d.db.payment.findUnique({
    where: { externalId },
    include: { order: { select: { userId: true } } },
  });
  if (!payment) {
    return json({ error: "payment not found" }, 404);
  }
  if (payment.order.userId !== user.id) {
    return json({ error: "not found" }, 404);
  }

  d.paymentProvider.simulateSuccess(externalId);

  const webhookReq = new Request(`${url.origin}/api/payments/yookassa/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      event: "payment.succeeded",
      event_id: `fake-complete:${externalId}`,
      object: { id: externalId },
    }),
  });

  const webhookRes = await handleWebhook(webhookReq, {
    db: d.db,
    paymentProvider: d.paymentProvider as YooKassaPaymentProvider,
    ...(d.fulfilment ? { fulfilment: d.fulfilment } : {}),
  });
  if (!webhookRes.ok) {
    return webhookRes;
  }

  const appUrl = process.env.APP_URL || "http://localhost:3000";
  return Response.redirect(`${appUrl}/account`, 302);
}
