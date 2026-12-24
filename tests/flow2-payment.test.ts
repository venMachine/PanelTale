import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-flow2-payment-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-flow2-payment";
process.env.APP_URL = process.env.APP_URL || "http://localhost:3000";
const previousPrintEnabled = process.env.PRINT_ENABLED;
process.env.PRINT_ENABLED = "true";

let db: typeof import("../src/lib/db").db;
let handleCheckout: typeof import("../src/lib/flow2/checkout-handler").handleCheckout;
let handleWebhook: typeof import("../src/lib/flow2/webhook-handler").handleWebhook;
let reconcilePendingPayments: typeof import("../src/lib/flow2/webhook-handler").reconcilePendingPayments;
let schedulePaymentReconciliation: typeof import("../src/lib/flow2/webhook-handler").schedulePaymentReconciliation;
let FakeYooKassaProvider: typeof import("../src/lib/flow2/yookassa").FakeYooKassaProvider;
let requireUserFn: typeof import("../src/lib/auth").requireUser;
let requireDraftFn: typeof import("../src/lib/draft").requireDraft;

const createdUsers: string[] = [];
const createdOrders: string[] = [];
const createdPayments: string[] = [];
const createdEventIds: string[] = [];
const createdRevisionIds: string[] = [];
const createdFullJobIds: string[] = [];

function req(url: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://test.local${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function createUser(email: string) {
  const user = await db.user.create({ data: { email } });
  createdUsers.push(user.id);
  return user;
}

async function createSession(userId: string) {
  const sessionToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(sessionToken).digest("hex");
  await db.session.create({
    data: { tokenHash, userId, expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
  });
  const csrfToken = createHmac("sha256", process.env.AUTH_SECRET || "pt-csrf")
    .update(`csrf:${tokenHash}`)
    .digest("hex");
  return { sessionToken, cookie: `pt_session=${sessionToken}`, csrfToken };
}

function storyJsonReady() {
  return {
    flowVersion: 2,
    status: "story_ready",
    attempts: 1,
    revision: 1,
    title: "Test Comic",
    logline: "A test",
    script: null,
    scriptHash: "abc123",
    modelId: "gpt-6.2-sol",
    requestId: "req-1",
    costRub: null,
    error: null,
  };
}

async function makeOrder(overrides: Record<string, unknown> = {}) {
  const order = await db.order.create({
    data: {
      guestToken: `test-${randomBytes(16).toString("hex")}`,
      status: "PREVIEW_READY",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 100,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      storyJson: storyJsonReady(),
      characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
  });
  createdOrders.push(order.id);
  return order;
}

function fakeRequireDraft(order: Record<string, unknown>) {
  return async () => order as unknown as import("../src/lib/flow2/checkout-handler").OrderForCheckout;
}

function fakeRequireUser(user: { id: string; email: string }) {
  return async () => user;
}

async function makeRunningWebhookOrder(testId: string, status: "PAID" | "GENERATING" = "PAID") {
  const user = await createUser(`wh-${testId}-${Date.now()}@example.com`);
  const order = await makeOrder({ userId: user.id, status, paidAt: new Date() });
  const provider = new FakeYooKassaProvider();
  const externalId = `fake-ext-${testId}-${randomBytes(8).toString("hex")}`;
  const payment = await db.payment.create({
    data: {
      orderId: order.id,
      provider: "YOOKASSA",
      externalId,
      status: "SUCCEEDED",
      amountMinor: 119900,
      currency: "RUB",
      email: user.email,
      paidAt: new Date(),
    },
  });
  createdPayments.push(payment.id);
  provider.payments.set(externalId, {
    status: "succeeded",
    amountMinor: payment.amountMinor,
    currency: "RUB",
    metadata: { orderId: order.id, paymentAttemptId: payment.id },
  });
  const revision = await db.comicRevision.create({
    data: { orderId: order.id, revision: 1, modelId: "fake", profileJson: {}, status: "running" },
  });
  createdRevisionIds.push(revision.id);
  return { order, payment, provider, revision };
}

async function insertFullJob(orderId: string, revision: number, state: "created" | "retry" | "active") {
  const [job] = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO pgboss.job (name, data, state)
    VALUES (
      'book.full',
      ${JSON.stringify({ orderId, revision, mode: "start", flowVersion: 2 })}::jsonb,
      ${state}::pgboss.job_state
    )
    RETURNING id
  `;
  createdFullJobIds.push(job!.id);
}

async function makeCheckoutPayment(testId: string, options: { stale?: boolean } = {}) {
  const user = await createUser(`t02-${testId}-${Date.now()}@example.com`);
  const order = await makeOrder({ userId: user.id });
  const provider = new FakeYooKassaProvider();
  const checkout = await handleCheckout(
    req("/api/orders/checkout", "POST"),
    { params: Promise.resolve({ id: order.id }) },
    { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
  );
  expect(checkout.status).toBe(200);
  const { paymentId } = (await checkout.json()) as { paymentId: string };
  createdPayments.push(paymentId);
  if (options.stale) {
    await db.payment.update({
      where: { id: paymentId },
      data: { createdAt: new Date(Date.now() - 16 * 60_000) },
    });
  }
  const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
  return { user, order, provider, payment };
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ handleCheckout } = await import("../src/lib/flow2/checkout-handler"));
  ({ handleWebhook, reconcilePendingPayments, schedulePaymentReconciliation } = await import("../src/lib/flow2/webhook-handler"));
  ({ FakeYooKassaProvider } = await import("../src/lib/flow2/yookassa"));
  ({ requireUser: requireUserFn } = await import("../src/lib/auth"));
  ({ requireDraft: requireDraftFn } = await import("../src/lib/draft"));
});

afterAll(async () => {
  for (const id of createdFullJobIds) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE id = ${id}::uuid`.catch(() => {});
  }
  const externalIds = createdPayments.length
    ? (await db.payment.findMany({ where: { id: { in: createdPayments } }, select: { externalId: true } })).map((row) => row.externalId)
    : [];
  await db.webhookEvent.deleteMany({
    where: {
      id: {
        in: [...createdEventIds, ...externalIds].flatMap((id) => [
          `yookassa:${id}`,
          `yookassa:${id}:succeeded`,
          `yookassa:${id}:canceled`,
          `yookassa:${id}:waiting_for_capture`,
          `yookassa:${id}:provider_status_from_future`,
        ]),
      },
    },
  });
  for (const id of createdPayments) await db.payment.delete({ where: { id } }).catch(() => {});
  for (const id of createdRevisionIds) await db.comicRevision.delete({ where: { id } }).catch(() => {});
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
  if (previousPrintEnabled === undefined) delete process.env.PRINT_ENABLED;
  else process.env.PRINT_ENABLED = previousPrintEnabled;
});

describe("checkout", () => {
  it("создаёт платёж и возвращает confirmationUrl", async () => {
    const user = await createUser(`checkout-ok-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft(order),
      },
    );

    expect(res.status).toBe(200);
    const body = await res.json() as { paymentId: string; confirmationUrl: string };
    expect(body.paymentId).toBeTruthy();
    expect(body.confirmationUrl).toContain("/api/payments/yookassa/fake-complete");

    const payment = await db.payment.findUniqueOrThrow({ where: { id: body.paymentId } });
    createdPayments.push(payment.id);
    expect(payment.status).toBe("PENDING");
    expect(payment.amountMinor).toBe(119900);
    expect(payment.currency).toBe("RUB");
    expect(payment.email).toBe(user.email);
    expect(payment.externalId).toContain("fake-ext-");

    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updatedOrder.status).toBe("PAYMENT_PENDING");
  });

  it("T-03 PRINT order switches to selected DIGITAL and charges the shared digital price", async () => {
    const user = await createUser(`checkout-format-digital-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id, productKind: "PRINT" });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST", { productKind: "DIGITAL" }),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
    );

    expect(res.status).toBe(200);
    const body = await res.json() as { paymentId: string };
    createdPayments.push(body.paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: body.paymentId } });
    expect(payment.amountMinor).toBe(119900);
    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updatedOrder).toMatchObject({ status: "PAYMENT_PENDING", productKind: "DIGITAL" });
  });

  it("T-03 rejects an invalid selected format with 400 before creating a payment", async () => {
    const user = await createUser(`checkout-format-invalid-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST", { productKind: "PDF" }),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
    );

    expect(res.status).toBe(400);
    expect(provider.createCalls).toBe(0);
    expect(await db.payment.findMany({ where: { orderId: order.id } })).toHaveLength(0);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "PREVIEW_READY",
      productKind: "DIGITAL",
    });
  });

  it("T-04 rejects PRINT checkout when printing is disabled", async () => {
    const user = await createUser(`checkout-print-disabled-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id, productKind: "PRINT" });
    const provider = new FakeYooKassaProvider();
    const { env } = await import("../src/lib/env");
    const testEnv = env();
    const previousTestPrintEnabled = testEnv.PRINT_ENABLED;
    testEnv.PRINT_ENABLED = false;

    try {
      const res = await handleCheckout(
        req("/api/orders/checkout", "POST", { productKind: "PRINT" }),
        { params: Promise.resolve({ id: order.id }) },
        { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
      );
      const body = await res.json() as { paymentId?: string; error?: string };
      if (body.paymentId) createdPayments.push(body.paymentId);

      expect(res.status).toBe(409);
      expect(body.error).toBe("print is disabled");
      expect(provider.createCalls).toBe(0);
      expect(await db.payment.findMany({ where: { orderId: order.id } })).toHaveLength(0);
      expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        status: "PREVIEW_READY",
        productKind: "PRINT",
      });
    } finally {
      testEnv.PRINT_ENABLED = previousTestPrintEnabled;
    }
  });

  it("T-03 rejects selected PRINT when the order region forbids it", async () => {
    const user = await createUser(`checkout-format-forbidden-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id, locale: "en", dialogLocale: "en" });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST", { productKind: "PRINT" }),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
    );
    const body = await res.json() as { error?: string; reason?: string };

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(body).toEqual({ error: "invalid order configuration", reason: "REGION_FORMAT_FORBIDDEN" });
    expect(provider.createCalls).toBe(0);
    expect(await db.payment.findMany({ where: { orderId: order.id } })).toHaveLength(0);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "PREVIEW_READY",
      productKind: "DIGITAL",
    });
  });

  it("T-02 повторный checkout возвращает confirmationUrl живого pending без нового платежа", async () => {
    const user = await createUser(`checkout-two-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const deps = {
      db,
      paymentProvider: provider,
      requireUser: fakeRequireUser(user),
      requireDraft: fakeRequireDraft(order),
    };

    const first = await handleCheckout(req("/api/orders/checkout", "POST"), { params: Promise.resolve({ id: order.id }) }, deps);
    expect(first.status).toBe(200);
    const firstBody = await first.json() as { paymentId: string; confirmationUrl: string };
    createdPayments.push(firstBody.paymentId);

    const orderAfterFirst = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const second = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { ...deps, requireDraft: fakeRequireDraft(orderAfterFirst) },
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json() as { paymentId: string; confirmationUrl: string };
    expect(secondBody).toEqual(firstBody);
    expect(provider.createCalls).toBe(1);

    const payments = await db.payment.findMany({ where: { orderId: order.id } });
    const pending = payments.filter((p) => p.status === "PENDING");
    expect(pending).toHaveLength(1);
    expect(pending[0]!.raw).toMatchObject({ confirmationUrl: firstBody.confirmationUrl });
  });

  it("T-02 checkout после отмены создаёт новую попытку без fulfilment старой", async () => {
    const user = await createUser(`checkout-retry-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    let fulfilmentCalls = 0;
    const fulfilment = async () => { fulfilmentCalls++; };

    const first = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
    );
    const firstBody = await first.json() as { paymentId: string; confirmationUrl: string };
    createdPayments.push(firstBody.paymentId);
    const firstPayment = await db.payment.findUniqueOrThrow({ where: { id: firstBody.paymentId } });
    provider.payments.get(firstPayment.externalId)!.status = "canceled";
    const canceled = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.canceled", object: { id: firstPayment.externalId },
    }), { db, paymentProvider: provider, fulfilment });
    expect(canceled.status).toBe(200);

    const canceledOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const retry = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(canceledOrder) },
    );
    expect(retry.status).toBe(200);
    const retryBody = await retry.json() as { paymentId: string; confirmationUrl: string };
    createdPayments.push(retryBody.paymentId);
    expect(retryBody.paymentId).not.toBe(firstBody.paymentId);
    expect(retryBody.confirmationUrl).not.toBe(firstBody.confirmationUrl);
    expect(provider.createCalls).toBe(2);
    expect(fulfilmentCalls).toBe(0);
    expect((await db.payment.findUniqueOrThrow({ where: { id: firstBody.paymentId } })).status).toBe("CANCELED");
    expect((await db.payment.findUniqueOrThrow({ where: { id: retryBody.paymentId } })).status).toBe("PENDING");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAYMENT_PENDING");
  });

  it("ошибка создания платежа → revert PREVIEW_READY и payment CANCELED", async () => {
    const user = await createUser(`checkout-err-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    provider.createFail = new Error("YooKassa unavailable");

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft(order),
      },
    );

    expect(res.status).toBe(502);

    const revertedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(revertedOrder.status).toBe("PREVIEW_READY");

    const payments = await db.payment.findMany({ where: { orderId: order.id } });
    expect(payments).toHaveLength(1);
    expect(payments[0]!.status).toBe("CANCELED");
    createdPayments.push(payments[0]!.id);
  });

  it("не принимает заказ без story_ready", async () => {
    const user = await createUser(`checkout-nostory-${Date.now()}@example.com`);
    const order = await makeOrder({
      userId: user.id,
      storyJson: { ...storyJsonReady(), status: "story_error" },
    });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft(order),
      },
    );
    expect(res.status).toBe(409);
  });

  it("не принимает заказ не в PREVIEW_READY", async () => {
    const user = await createUser(`checkout-wrongstatus-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id, status: "DRAFT" });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft(order),
      },
    );
    expect(res.status).toBe(409);
  });

  it("цена с сервера, не из браузера", async () => {
    const user = await createUser(`checkout-price-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id, styleId: "manga", pageCount: 100, productKind: "DIGITAL" });
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST", { amountMinor: 1 }),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft(order),
      },
    );
    expect(res.status).toBe(200);
    const body = await res.json() as { paymentId: string };
    createdPayments.push(body.paymentId);

    const payment = await db.payment.findUniqueOrThrow({ where: { id: body.paymentId } });
    expect(payment.amountMinor).toBe(119900);
  });
});

describe("webhook", () => {
  it("успешная оплата: payment SUCCEEDED, order PAID, WebhookEvent создан", async () => {
    const user = await createUser(`wh-ok-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }),
      },
    );
    expect(checkoutRes.status).toBe(200);
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);

    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);

    let fulfilmentCalls = 0;
    const eventId = `evt-ok-${Date.now()}`;
    createdEventIds.push(eventId);
    const whRes = await handleWebhook(
      req("/api/payments/yookassa/webhook", "POST", {
        event: "payment.succeeded",
        event_id: eventId,
        object: { id: payment.externalId },
      }),
      {
        db,
        paymentProvider: provider,
        fulfilment: async () => { fulfilmentCalls++; },
      },
    );
    expect(whRes.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);

    const paidPayment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(paidPayment.status).toBe("SUCCEEDED");
    expect(paidPayment.paidAt).toBeTruthy();

    const paidOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(paidOrder.status).toBe("PAID");
    expect(paidOrder.paidAt).toBeTruthy();
  });

  it("webhook без event_id принимает оплату один раз", async () => {
    const user = await createUser(`wh-no-event-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }) },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);
    let fulfilmentCalls = 0;
    const deps = { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } };
    const body = { event: "payment.succeeded", object: { id: payment.externalId } };

    const first = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    const second = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe("SUCCEEDED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAID");
  });

  it("T-02 payment.canceled marks the attempt canceled and returns the order to checkout", async () => {
    const user = await createUser(`wh-cancel-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.payments.get(payment.externalId)!.status = "canceled";
    let fulfilmentCalls = 0;

    const response = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.canceled", object: { id: payment.externalId },
    }), { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } });

    expect(response.status).toBe(200);
    expect(fulfilmentCalls).toBe(0);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe("CANCELED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PREVIEW_READY");
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:canceled` } })).toHaveLength(1);
  });

  it("T-02 late success after cancellation wins and fulfils exactly once", async () => {
    const user = await createUser(`wh-late-success-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft(order) },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    let fulfilmentCalls = 0;
    const deps = { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } };

    provider.payments.get(payment.externalId)!.status = "canceled";
    const canceled = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.canceled", object: { id: payment.externalId },
    }), deps);
    expect(canceled.status).toBe(200);

    provider.simulateSuccess(payment.externalId);
    const succeededBody = { event: "payment.succeeded", object: { id: payment.externalId } };
    const firstSuccess = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", succeededBody), deps);
    const repeatedSuccess = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", succeededBody), deps);

    expect(firstSuccess.status).toBe(200);
    expect(repeatedSuccess.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe("SUCCEEDED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAID");
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:canceled` } })).toHaveLength(1);
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(1);
  });

  it.each(["waiting_for_capture", "provider_status_from_future"] as const)(
    "T-02 webhook rejects unsupported provider status %s without any state changes",
    async (providerStatus) => {
      const { order, provider, payment } = await makeCheckoutPayment(`wh-unsupported-${providerStatus}`);
      (provider.payments.get(payment.externalId)! as { status: string }).status = providerStatus;
      let fulfilmentCalls = 0;

      const response = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
        event: "payment.waiting_for_capture", object: { id: payment.externalId },
      }), { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } });

      expect(response.status).toBe(400);
      expect(fulfilmentCalls).toBe(0);
      const storedPayment = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(storedPayment.status).toBe("PENDING");
      expect(storedPayment.paidAt).toBeNull();
      const storedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(storedOrder.status).toBe("PAYMENT_PENDING");
      expect(storedOrder.paidAt).toBeNull();
      expect(await db.webhookEvent.findMany({
        where: { id: { startsWith: `yookassa:${payment.externalId}` } },
      })).toHaveLength(0);
    },
  );

  it("webhook отклоняет небезопасный payment id до запроса провайдера", async () => {
    const provider = new FakeYooKassaProvider();
    const res = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.succeeded",
      object: { id: "../payments/another" },
    }), { db, paymentProvider: provider, fulfilment: async () => {} });

    expect(res.status).toBe(400);
  });

  it("webhook дважды: второй возвращает 200 без повторного fulfilment", async () => {
    const user = await createUser(`wh-dedup-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }),
      },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);

    let fulfilmentCalls = 0;
    const eventId = `evt-dedup-${Date.now()}`;
    createdEventIds.push(eventId);
    const webhookBody = {
      event: "payment.succeeded",
      event_id: eventId,
      object: { id: payment.externalId },
    };
    const fulfilmentFn = async () => { fulfilmentCalls++; };
    const whDeps = { db, paymentProvider: provider, fulfilment: fulfilmentFn };

    const first = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", webhookBody), whDeps);
    expect(first.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);

    const second = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", webhookBody), whDeps);
    expect(second.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);
  });

  it("повторный webhook с другим event_id не откатывает READY", async () => {
    const user = await createUser(`wh-ready-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }) },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);
    const firstEventId = `evt-ready-first-${Date.now()}`;
    const secondEventId = `evt-ready-second-${Date.now()}`;
    createdEventIds.push(firstEventId, secondEventId, payment.externalId);
    let fulfilmentCalls = 0;
    const deps = { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } };
    const first = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.succeeded", event_id: firstEventId, object: { id: payment.externalId },
    }), deps);
    expect(first.status).toBe(200);
    await db.order.update({ where: { id: order.id }, data: { status: "READY" } });
    await db.webhookEvent.delete({ where: { id: `yookassa:${payment.externalId}:succeeded` } });

    const second = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.succeeded", event_id: secondEventId, object: { id: payment.externalId },
    }), deps);

    expect(second.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(1);
  });

  it("T-01 post-claim job query failure returns 500 and permits a retry", async () => {
    const { order, payment, provider } = await makeRunningWebhookOrder("query-failure");
    let failQuery = true;
    let fulfilmentCalls = 0;
    const deps = {
      db,
      paymentProvider: provider,
      hasActiveFullJob: async () => {
        if (failQuery) throw new Error("pgboss query failed");
        return false;
      },
      fulfilment: async () => {
        fulfilmentCalls++;
        throw new Error("Revision must be cover_ready or interrupted, got running");
      },
    };
    const body = { event: "payment.succeeded", object: { id: payment.externalId } };

    const failed = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(failed.status).toBe(500);
    expect(fulfilmentCalls).toBe(0);
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);

    failQuery = false;
    const retried = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(retried.status).toBe(500);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAID");
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);
  });

  it("T-01 live-job claim release allows a later GENERATING retry", async () => {
    const { order, payment, provider } = await makeRunningWebhookOrder("live-release");
    let hasLiveJob = true;
    let fulfilmentCalls = 0;
    const deps = {
      db,
      paymentProvider: provider,
      hasActiveFullJob: async () => hasLiveJob,
      fulfilment: async () => {
        fulfilmentCalls++;
        throw new Error("Revision must be cover_ready or interrupted, got running");
      },
    };
    const body = { event: "payment.succeeded", object: { id: payment.externalId } };

    const observed = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(observed.status).toBe(200);
    expect(fulfilmentCalls).toBe(0);
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);

    hasLiveJob = false;
    await db.order.update({ where: { id: order.id }, data: { status: "GENERATING" } });
    const retried = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(retried.status).toBe(500);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);
  });

  it.each([
    ["created", "PAID"],
    ["retry", "GENERATING"],
    ["active", "PAID"],
  ] as const)("T-01 %s pg-boss job releases the claim for %s order", async (state, orderStatus) => {
    const { order, payment, provider, revision } = await makeRunningWebhookOrder(`live-${state}`, orderStatus);
    await insertFullJob(order.id, revision.revision, state);
    let fulfilmentCalls = 0;

    const response = await handleWebhook(
      req("/api/payments/yookassa/webhook", "POST", {
        event: "payment.succeeded",
        object: { id: payment.externalId },
      }),
      { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } },
    );

    expect(response.status).toBe(200);
    expect(fulfilmentCalls).toBe(0);
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);
  });

  it("T-01 stale running revision retry is attempted and remains non-acknowledged", async () => {
    const user = await createUser(`wh-stale-running-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }) },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);

    let fulfilmentCalls = 0;
    const deps = {
      db,
      paymentProvider: provider,
      hasActiveFullJob: async () => false,
      fulfilment: async () => {
        fulfilmentCalls++;
        if (fulfilmentCalls === 1) {
          const revision = await db.comicRevision.create({ data: {
            orderId: order.id, revision: 1, modelId: "fake", profileJson: {}, status: "running",
          } });
          createdRevisionIds.push(revision.id);
          throw new Error("fulfilment failed after creating revision");
        }
        throw new Error("Revision must be cover_ready or interrupted, got running");
      },
    };
    const body = { event: "payment.succeeded", object: { id: payment.externalId } };

    const first = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(first.status).toBe(500);

    const second = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(second.status).toBe(500);
    expect(fulfilmentCalls).toBe(2);
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);

    const third = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", body), deps);
    expect(third.status).toBe(500);
    expect(fulfilmentCalls).toBe(3);
    expect(await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } })).toHaveLength(0);
  });

  it("параллельные webhook: оба 200, WebhookEvent создан один раз", async () => {
    const user = await createUser(`wh-par-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }),
      },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);

    let fulfilmentCalls = 0;
    const eventId = `evt-par-${Date.now()}`;
    createdEventIds.push(eventId);
    const webhookBody = {
      event: "payment.succeeded",
      event_id: eventId,
      object: { id: payment.externalId },
    };
    const fulfilmentFn = async () => { fulfilmentCalls++; };
    const whDeps = { db, paymentProvider: provider, fulfilment: fulfilmentFn };

    const [r1, r2] = await Promise.all([
      handleWebhook(req("/api/payments/yookassa/webhook", "POST", webhookBody), whDeps),
      handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
        ...webhookBody,
        event_id: `${eventId}-second`,
      }), whDeps),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);

    const events = await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } });
    expect(events).toHaveLength(1);
  });

  it("неизвестный локальный платёж → 404", async () => {
    const provider = new FakeYooKassaProvider();
    const externalId = `fake-ext-unknown-${Date.now()}`;
    provider.payments.set(externalId, {
      status: "succeeded", amountMinor: 119900, currency: "RUB",
      metadata: { orderId: "unknown-order", paymentAttemptId: "unknown-attempt" },
    });

    const res = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.succeeded", object: { id: externalId },
    }), { db, paymentProvider: provider, fulfilment: async () => {} });

    expect(res.status).toBe(404);
  });

  it("неверная сумма → 400", async () => {
    const user = await createUser(`wh-amount-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }),
      },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });

    provider.simulateSuccess(payment.externalId);
    provider.simulateAmount(payment.externalId, 99999);

    const whRes = await handleWebhook(
      req("/api/payments/yookassa/webhook", "POST", {
        event: "payment.succeeded",
        event_id: `evt-amount-${Date.now()}`,
        object: { id: payment.externalId },
      }),
      { db, paymentProvider: provider, fulfilment: async () => {} },
    );
    expect(whRes.status).toBe(400);

    const paidOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(paidOrder.status).not.toBe("PAID");
  });

  it("неверная валюта → 400", async () => {
    const user = await createUser(`wh-currency-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();
    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      { db, paymentProvider: provider, requireUser: fakeRequireUser(user), requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }) },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);
    provider.simulateCurrency(payment.externalId, "USD");

    const res = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.succeeded", object: { id: payment.externalId },
    }), { db, paymentProvider: provider, fulfilment: async () => {} });

    expect(res.status).toBe(400);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAYMENT_PENDING");
  });

  it("чужой платёж (metadata.orderId mismatch) → 400", async () => {
    const user = await createUser(`wh-foreign-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }),
      },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });

    provider.simulateSuccess(payment.externalId);
    provider.simulateMetadata(payment.externalId, { orderId: "other-order-id", paymentAttemptId: "x" });

    const whRes = await handleWebhook(
      req("/api/payments/yookassa/webhook", "POST", {
        event: "payment.succeeded",
        event_id: `evt-foreign-${Date.now()}`,
        object: { id: payment.externalId },
      }),
      { db, paymentProvider: provider, fulfilment: async () => {} },
    );
    expect(whRes.status).toBe(400);
  });

  it("ошибка fulfilment: paid остаётся, повтор успешен", async () => {
    const user = await createUser(`wh-ful-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: user.id });
    const provider = new FakeYooKassaProvider();

    const checkoutRes = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: fakeRequireUser(user),
        requireDraft: fakeRequireDraft({ ...order, status: "PREVIEW_READY" }),
      },
    );
    const { paymentId } = (await checkoutRes.json()) as { paymentId: string };
    createdPayments.push(paymentId);
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    provider.simulateSuccess(payment.externalId);

    let shouldFail = true;
    const eventId = `evt-ful-${Date.now()}`;
    createdEventIds.push(eventId);
    const webhookBody = {
      event: "payment.succeeded",
      event_id: eventId,
      object: { id: payment.externalId },
    };
    const fulfilmentFn = async () => { if (shouldFail) throw new Error("fulfilment boom"); };

    const first = await handleWebhook(
      req("/api/payments/yookassa/webhook", "POST", webhookBody),
      { db, paymentProvider: provider, fulfilment: fulfilmentFn },
    );
    expect(first.status).toBe(500);

    const paidPayment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(paidPayment.status).toBe("SUCCEEDED");
    const paidOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(paidOrder.status).toBe("PAID");

    const eventsBefore = await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } });
    expect(eventsBefore).toHaveLength(0);

    shouldFail = false;
    const second = await handleWebhook(
      req("/api/payments/yookassa/webhook", "POST", webhookBody),
      { db, paymentProvider: provider, fulfilment: fulfilmentFn },
    );
    expect(second.status).toBe(200);

    const eventsAfter = await db.webhookEvent.findMany({ where: { id: `yookassa:${payment.externalId}:succeeded` } });
    expect(eventsAfter).toHaveLength(1);
  });
});

describe("T-02 payment reconciliation", () => {
  it("cancels a stale provider-canceled attempt and returns the order to checkout", async () => {
    const { order, provider, payment } = await makeCheckoutPayment("reconcile-cancel", { stale: true });
    provider.payments.get(payment.externalId)!.status = "canceled";
    let fulfilmentCalls = 0;
    expect(reconcilePendingPayments).toBeTypeOf("function");

    const result = await reconcilePendingPayments({
      db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; },
    });

    expect(result).toMatchObject({ checked: 1, canceled: 1 });
    expect(fulfilmentCalls).toBe(0);
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("CANCELED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PREVIEW_READY");
  });

  it("uses the success fulfilment path for a stale succeeded payment without a duplicate webhook fulfilment", async () => {
    const { order, provider, payment } = await makeCheckoutPayment("reconcile-success", { stale: true });
    provider.simulateSuccess(payment.externalId);
    let fulfilmentCalls = 0;
    const deps = { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } };
    expect(reconcilePendingPayments).toBeTypeOf("function");

    const result = await reconcilePendingPayments(deps);
    const duplicate = await handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
      event: "payment.succeeded", object: { id: payment.externalId },
    }), deps);

    expect(result).toMatchObject({ checked: 1, succeeded: 1 });
    expect(duplicate.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("SUCCEEDED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAID");
  });

  it("does not query or change a fresh pending payment", async () => {
    const { order, provider, payment } = await makeCheckoutPayment("reconcile-fresh");
    const getPayment = vi.spyOn(provider, "getPayment");
    expect(reconcilePendingPayments).toBeTypeOf("function");

    const result = await reconcilePendingPayments({
      db, paymentProvider: provider, fulfilment: async () => { throw new Error("must not fulfil"); },
    });

    expect(result).toMatchObject({ checked: 0 });
    expect(getPayment).not.toHaveBeenCalled();
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAYMENT_PENDING");
  });

  it("leaves a stale provider-pending payment unchanged", async () => {
    const { order, provider, payment } = await makeCheckoutPayment("reconcile-pending", { stale: true });
    const getPayment = vi.spyOn(provider, "getPayment");
    expect(reconcilePendingPayments).toBeTypeOf("function");

    const result = await reconcilePendingPayments({
      db, paymentProvider: provider, fulfilment: async () => { throw new Error("must not fulfil"); },
    });

    expect(result).toMatchObject({ checked: 1, pending: 1 });
    expect(getPayment).toHaveBeenCalledWith(payment.externalId);
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAYMENT_PENDING");
  });

  it.each(["waiting_for_capture", "provider_status_from_future"] as const)(
    "T-02 reconcile fails unsupported provider status %s without claims or state changes",
    async (providerStatus) => {
      const { order, provider, payment } = await makeCheckoutPayment(
        `reconcile-unsupported-${providerStatus}`,
        { stale: true },
      );
      (provider.payments.get(payment.externalId)! as { status: string }).status = providerStatus;
      const staleAt = new Date("2020-01-01T00:00:00.000Z");
      await db.payment.update({ where: { id: payment.id }, data: { createdAt: staleAt } });
      let fulfilmentCalls = 0;
      const errors: Array<{ externalId: string; error: unknown }> = [];

      const result = await reconcilePendingPayments({
        db,
        paymentProvider: provider,
        now: () => new Date(staleAt.getTime() + 16 * 60_000),
        fulfilment: async () => { fulfilmentCalls++; },
        onError: (externalId, error) => { errors.push({ externalId, error }); },
      });

      expect(result).toEqual({ checked: 1, succeeded: 0, canceled: 0, pending: 0, failed: 1 });
      expect(errors).toHaveLength(1);
      expect(errors[0]!.externalId).toBe(payment.externalId);
      expect(fulfilmentCalls).toBe(0);
      const storedPayment = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(storedPayment.status).toBe("PENDING");
      expect(storedPayment.paidAt).toBeNull();
      const storedOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(storedOrder.status).toBe("PAYMENT_PENDING");
      expect(storedOrder.paidAt).toBeNull();
      expect(await db.webhookEvent.findMany({
        where: { id: { startsWith: `yookassa:${payment.externalId}` } },
      })).toHaveLength(0);
      await db.payment.update({ where: { id: payment.id }, data: { createdAt: new Date() } });
    },
  );

  it("races reconcile with webhook without duplicate fulfilment", async () => {
    const { order, provider, payment } = await makeCheckoutPayment("reconcile-race", { stale: true });
    provider.simulateSuccess(payment.externalId);
    let fulfilmentCalls = 0;
    const deps = { db, paymentProvider: provider, fulfilment: async () => { fulfilmentCalls++; } };
    expect(reconcilePendingPayments).toBeTypeOf("function");

    const [result, webhook] = await Promise.all([
      reconcilePendingPayments(deps),
      handleWebhook(req("/api/payments/yookassa/webhook", "POST", {
        event: "payment.succeeded", object: { id: payment.externalId },
      }), deps),
    ]);

    expect(result).toMatchObject({ succeeded: 1 });
    expect(webhook.status).toBe(200);
    expect(fulfilmentCalls).toBe(1);
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("SUCCEEDED");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAID");
  });
});

describe("T-02 payment reconciliation scheduler", () => {
  it("runs every 60 seconds and skips ticks while a previous run is active", async () => {
    expect(schedulePaymentReconciliation).toBeTypeOf("function");
    vi.useFakeTimers();
    try {
      let calls = 0;
      let release!: () => void;
      const scheduler = schedulePaymentReconciliation(() => {
        calls++;
        return new Promise<void>((resolve) => { release = resolve; });
      });

      await vi.advanceTimersByTimeAsync(59_999);
      expect(calls).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(calls).toBe(1);

      const stopping = scheduler.stop();
      release();
      await stopping;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(calls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clearInterval on stop prevents later ticks and waits for the active run", async () => {
    expect(schedulePaymentReconciliation).toBeTypeOf("function");
    vi.useFakeTimers();
    try {
      let calls = 0;
      let release!: () => void;
      const scheduler = schedulePaymentReconciliation(() => {
        calls++;
        return new Promise<void>((resolve) => { release = resolve; });
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(calls).toBe(1);

      let stopped = false;
      const stopping = scheduler.stop().then(() => { stopped = true; });
      await Promise.resolve();
      expect(stopped).toBe(false);
      release();
      await stopping;
      expect(stopped).toBe(true);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(calls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ownership / CSRF", () => {
  it("чужой пользователь → 404", async () => {
    const alice = await createUser(`own-alice-${Date.now()}@example.com`);
    const bob = await createUser(`own-bob-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: alice.id });
    const bobSession = await createSession(bob.id);
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST", undefined, {
        cookie: bobSession.cookie,
        "x-pt-csrf": bobSession.csrfToken,
      }),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: requireUserFn,
        requireDraft: async (id, r) => requireDraftFn(id, r),
      },
    );
    expect(res.status).toBe(404);
  });

  it("без CSRF → 403", async () => {
    const alice = await createUser(`csrf-alice-${Date.now()}@example.com`);
    const order = await makeOrder({ userId: alice.id });
    const aliceSession = await createSession(alice.id);
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST", undefined, {
        cookie: aliceSession.cookie,
      }),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: requireUserFn,
        requireDraft: async (id, r) => requireDraftFn(id, r),
      },
    );
    expect(res.status).toBe(403);
  });

  it("без сессии → 401", async () => {
    const order = await makeOrder({});
    const provider = new FakeYooKassaProvider();

    const res = await handleCheckout(
      req("/api/orders/checkout", "POST"),
      { params: Promise.resolve({ id: order.id }) },
      {
        db,
        paymentProvider: provider,
        requireUser: requireUserFn,
        requireDraft: async (id, r) => requireDraftFn(id, r),
      },
    );
    expect(res.status).toBe(401);
  });
});
