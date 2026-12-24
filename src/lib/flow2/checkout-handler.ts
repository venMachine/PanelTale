import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { AuthError, requireUser as defaultRequireUser } from "../auth";
import { requireDraft as defaultRequireDraft, DraftError, corsHeaders, corsPreflight, json } from "../draft";
import { db as defaultDb } from "../db";
import { checkOrderConfiguration } from "../order-configuration";
import { computeOrderPriceMinor, PricingError } from "./pricing";
import { getFlow2PaymentProvider, type YooKassaPaymentProvider } from "./yookassa";
import { env } from "../env";

type Ctx = { params: Promise<{ id: string }> };

export interface OrderForCheckout {
  id: string;
  userId: string | null;
  status: string;
  storyJson: unknown;
  locale: string;
  occasion: string;
  styleId: string;
  pageCount: number | null;
  productKind: string | null;
}

export interface CheckoutDeps {
  db: PrismaClient;
  paymentProvider: YooKassaPaymentProvider;
  requireUser: (req: Request) => Promise<{ id: string; email: string }>;
  requireDraft: (id: string, req: Request) => Promise<OrderForCheckout>;
}

class CheckoutConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutConflict";
  }
}

function defaultDeps(): CheckoutDeps {
  return {
    db: defaultDb,
    paymentProvider: getFlow2PaymentProvider(),
    requireUser: defaultRequireUser,
    requireDraft: async (id, req) => defaultRequireDraft(id, req) as unknown as OrderForCheckout,
  };
}

export async function handleCheckout(req: Request, ctx: Ctx, deps?: Partial<CheckoutDeps>): Promise<Response> {
  const d: CheckoutDeps = { ...defaultDeps(), ...deps };
  const cors = corsHeaders(req);

  try {
    const user = await d.requireUser(req);
    const { id: orderId } = await ctx.params;
    const order = await d.requireDraft(orderId, req);

    if (order.userId !== user.id) return json({ error: "not found" }, 404, cors);

    if (order.status === "PAYMENT_PENDING") {
      const existing = await d.db.payment.findFirst({
        where: { orderId, status: "PENDING" },
        orderBy: { createdAt: "desc" },
      });
      if (existing) {
        let providerPayment;
        try {
          providerPayment = await d.paymentProvider.getPayment(existing.externalId);
        } catch {
          return json({ error: "payment status lookup failed" }, 502, cors);
        }
        if (providerPayment.status === "pending") {
          const raw = existing.raw as { confirmationUrl?: unknown } | null;
          if (typeof raw?.confirmationUrl === "string" && raw.confirmationUrl) {
            return json({ paymentId: existing.id, confirmationUrl: raw.confirmationUrl }, 200, cors);
          }
          return json({ error: "payment confirmation URL unavailable" }, 409, cors);
        }
        return json({ error: "payment requires reconciliation" }, 409, cors);
      }
    }

    if (order.status !== "PREVIEW_READY") return json({ error: "order not ready for checkout" }, 409, cors);

    const sj = order.storyJson as { flowVersion?: number; status?: string } | null;
    if (!sj || sj.flowVersion !== 2 || sj.status !== "story_ready") return json({ error: "story not ready" }, 409, cors);
    if (!order.userId) return json({ error: "guest checkout not allowed" }, 403, cors);

    let requestBody: unknown = {};
    const rawBody = await req.text();
    if (rawBody) {
      try {
        requestBody = JSON.parse(rawBody);
      } catch {
        return json({ error: "invalid JSON body" }, 400, cors);
      }
    }
    if (!requestBody || typeof requestBody !== "object" || Array.isArray(requestBody)) {
      return json({ error: "invalid request body" }, 400, cors);
    }
    const requestedKind = (requestBody as Record<string, unknown>).productKind;
    const productKind = requestedKind === undefined ? order.productKind : requestedKind;
    if (productKind !== "DIGITAL" && productKind !== "PRINT") {
      return json({ error: "invalid productKind" }, 400, cors);
    }
    if (productKind === "PRINT" && !env().PRINT_ENABLED) {
      return json({ error: "print is disabled" }, 409, cors);
    }
    const configuration = checkOrderConfiguration({ ...order, productKind });
    if (!configuration.ok) {
      const status = configuration.reason === "INVALID_FORMAT" ? 400 : 409;
      return json({ error: "invalid order configuration", reason: configuration.reason }, status, cors);
    }

    let price;
    try {
      price = computeOrderPriceMinor({ ...order, productKind: configuration.productKind });
    } catch (err) {
      if (err instanceof PricingError) return json({ error: err.message }, 409, cors);
      throw err;
    }

    const email = user.email;
    const paymentId = randomUUID();
    const idempotencyKey = `${orderId}:${paymentId}`;

    let payment: { id: string };
    try {
      const result = await d.db.$transaction(async (tx) => {
        const updated = await tx.order.updateMany({
          where: { id: orderId, status: "PREVIEW_READY" },
          data: { status: "PAYMENT_PENDING", productKind: configuration.productKind },
        });
        if (updated.count === 0) throw new CheckoutConflict("status changed");
        return tx.payment.create({
          data: {
            id: paymentId,
            orderId,
            provider: "YOOKASSA",
            externalId: `pending:${paymentId}`,
            status: "PENDING",
            amountMinor: price.amountMinor,
            currency: "RUB",
            email,
          },
        });
      });
      payment = result;
    } catch (err) {
      if (err instanceof CheckoutConflict) return json({ error: "order status changed" }, 409, cors);
      throw err;
    }

    const appUrl = env().APP_URL;
    const returnUrl = `${appUrl}/account/orders/${orderId}`;

    try {
      const { externalId, confirmationUrl } = await d.paymentProvider.createPayment({
        idempotencyKey,
        amountMinor: price.amountMinor,
        currency: price.currency,
        returnUrl,
        orderId,
        paymentAttemptId: payment.id,
      });
      await d.db.payment.update({
        where: { id: payment.id },
        data: { externalId, raw: { confirmationUrl } },
      });
      return json({ paymentId: payment.id, confirmationUrl }, 200, cors);
    } catch {
      await d.db.$transaction([
        d.db.order.update({ where: { id: orderId }, data: { status: "PREVIEW_READY" } }),
        d.db.payment.update({ where: { id: payment.id }, data: { status: "CANCELED" } }),
      ]);
      return json({ error: "payment creation failed" }, 502, cors);
    }
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, cors);
    if (err instanceof DraftError) return json({ error: err.message }, err.status, cors);
    if (err instanceof CheckoutConflict) return json({ error: err.message }, 409, cors);
    throw err;
  }
}

export { corsPreflight };
