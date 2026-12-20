import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-fake-contour-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-fake-contour";
process.env.APP_URL = process.env.APP_URL || "http://localhost:3000";
process.env.PAYMENT_PROVIDER = "fake";

let db: typeof import("../src/lib/db").db;
let handleCheckout: typeof import("../src/lib/flow2/checkout-handler").handleCheckout;
let handleFakeComplete: typeof import("../src/lib/flow2/fake-complete-handler").handleFakeComplete;
let FakeYooKassaProvider: typeof import("../src/lib/flow2/yookassa").FakeYooKassaProvider;
let FakeFlow2ImageProvider: typeof import("../src/lib/flow2/image-provider").FakeFlow2ImageProvider;
let requireUserFn: typeof import("../src/lib/auth").requireUser;

const createdOrders: string[] = [];
const createdUsers: string[] = [];
const createdPayments: string[] = [];
const createdSessions: string[] = [];
const createdExternalIds: string[] = [];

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
  createdSessions.push(tokenHash);
  const csrfToken = createHmac("sha256", process.env.AUTH_SECRET || "pt-csrf")
    .update(`csrf:${tokenHash}`)
    .digest("hex");
  return { sessionToken, cookie: `pt_session=${sessionToken}`, csrfToken };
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
      storyJson: {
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
      },
      characters: { create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
      ...overrides,
    },
  });
  createdOrders.push(order.id);
  return order;
}

function fakeRequireDraft(order: Record<string, unknown>) {
  return async (_id: string, _req: Request) => order as any;
}

function fakeRequireUser(user: { id: string; email: string }) {
  return async (_req: Request) => user;
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ handleCheckout } = await import("../src/lib/flow2/checkout-handler"));
  ({ handleFakeComplete } = await import("../src/lib/flow2/fake-complete-handler"));
  ({ FakeYooKassaProvider } = await import("../src/lib/flow2/yookassa"));
  ({ FakeFlow2ImageProvider } = await import("../src/lib/flow2/image-provider"));
  ({ requireUser: requireUserFn } = await import("../src/lib/auth"));
});

afterAll(async () => {
  for (const id of createdPayments) await db.payment.delete({ where: { id } }).catch(() => {});
  for (const id of createdOrders) await db.order.delete({ where: { id } }).catch(() => {});
  for (const id of createdUsers) await db.user.delete({ where: { id } }).catch(() => {});
  for (const tokenHash of createdSessions) {
    await db.session.delete({ where: { tokenHash } }).catch(() => {});
  }
  await db.webhookEvent.deleteMany({
    where: { id: { in: createdExternalIds.map((externalId) => `yookassa:fake-complete:${externalId}`) } },
  });
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

async function checkoutOrder() {
  const user = await createUser(`fc-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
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
  createdPayments.push(body.paymentId);
  const payment = await db.payment.findUniqueOrThrow({ where: { id: body.paymentId } });
  createdExternalIds.push(payment.externalId);
  return { user, order, provider, paymentId: body.paymentId, confirmationUrl: body.confirmationUrl };
}

describe("fake-complete: success + redirect", () => {
  it("simulateSuccess → webhook → 302 на /account", async () => {
    const { user, order, provider, confirmationUrl } = await checkoutOrder();
    const payment = await db.payment.findUniqueOrThrow({ where: { id: (await db.payment.findFirstOrThrow({ where: { orderId: order.id } })).id } });

    let fulfilmentCalls = 0;
    const completeReq = new Request(confirmationUrl, { method: "GET" });
    const res = await handleFakeComplete(completeReq, {
      db,
      paymentProvider: provider,
      requireUser: fakeRequireUser(user),
      fulfilment: async () => { fulfilmentCalls++; },
    });

    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain(`/account`);
    expect(location).not.toContain(`/account/orders/`);

    expect(fulfilmentCalls).toBe(1);

    const paidPayment = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(paidPayment.status).toBe("SUCCEEDED");

    const paidOrder = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(paidOrder.status).toBe("PAID");
  });

  it("без DI fulfilment — handleWebhook использует defaultFulfilment (не подавляет)", async () => {
    const { user, order, provider, confirmationUrl } = await checkoutOrder();

    const completeReq = new Request(confirmationUrl, { method: "GET" });
    const res = await handleFakeComplete(completeReq, {
      db,
      paymentProvider: provider,
      requireUser: fakeRequireUser(user),
    });

    // defaultFulfilment tries enqueueFullComic which fails in test env (no worker)
    // This proves fulfilment is NOT suppressed — it's actually attempted
    expect(res.status).toBe(500);

    // Payment should still be SUCCEEDED (webhook processed it before fulfilment failed)
    const paidPayment = await db.payment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(paidPayment.status).toBe("SUCCEEDED");
  });
});

describe("fake-complete: webhook error propagation", () => {
  it("при ошибке webhook — не redirect, а ошибка", async () => {
    const { user, order, provider, confirmationUrl } = await checkoutOrder();

    const badProvider = new FakeYooKassaProvider();
    badProvider.createFail = null;
    // Simulate a scenario where getPayment fails
    const origGetPayment = badProvider.getPayment.bind(badProvider);
    badProvider.getPayment = async () => { throw new Error("provider boom"); };

    // First simulate success so the payment exists in the fake provider
    const payment = await db.payment.findFirstOrThrow({ where: { orderId: order.id } });
    provider.simulateSuccess(payment.externalId);

    const completeReq = new Request(confirmationUrl, { method: "GET" });
    const res = await handleFakeComplete(completeReq, {
      db,
      paymentProvider: badProvider,
      requireUser: fakeRequireUser(user),
    });

    expect(res.status).toBe(500);
  });
});

describe("fake-complete: идемпотентность", () => {
  it("повторный вызов → 302, без повторного fulfilment", async () => {
    const { user, order, provider, confirmationUrl } = await checkoutOrder();

    let fulfilmentCalls = 0;
    const deps = {
      db,
      paymentProvider: provider,
      requireUser: fakeRequireUser(user),
      fulfilment: async () => { fulfilmentCalls++; },
    };

    const first = await handleFakeComplete(new Request(confirmationUrl, { method: "GET" }), deps);
    expect(first.status).toBeGreaterThanOrEqual(300);
    expect(first.status).toBeLessThan(400);
    expect(fulfilmentCalls).toBe(1);

    const second = await handleFakeComplete(new Request(confirmationUrl, { method: "GET" }), deps);
    expect(second.status).toBeGreaterThanOrEqual(300);
    expect(second.status).toBeLessThan(400);
    expect(fulfilmentCalls).toBe(1);
  });
});

describe("fake-complete: недоступность вне fake", () => {
  it("PAYMENT_PROVIDER !== 'fake' → 404", async () => {
    const origProvider = process.env.PAYMENT_PROVIDER;
    process.env.PAYMENT_PROVIDER = "production";

    try {
      const fakeReq = new Request("http://test.local/api/payments/yookassa/fake-complete?externalId=xxx", { method: "GET" });
      const res = await handleFakeComplete(fakeReq);
      expect(res.status).toBe(404);
    } finally {
      process.env.PAYMENT_PROVIDER = origProvider;
    }
  });

  it("без externalId → 400", async () => {
    const fakeReq = new Request("http://test.local/api/payments/yookassa/fake-complete", { method: "GET" });
    const res = await handleFakeComplete(fakeReq);
    expect(res.status).toBe(400);
  });
});

describe("fake-complete: ownership / auth", () => {
  it("без сессии → 401", async () => {
    const { provider, confirmationUrl } = await checkoutOrder();

    const completeReq = new Request(confirmationUrl, { method: "GET" });
    const res = await handleFakeComplete(completeReq, {
      db,
      paymentProvider: provider,
      requireUser: requireUserFn,
    });

    expect(res.status).toBe(401);
  });

  it("чужой пользователь → 404", async () => {
    const { order, provider, confirmationUrl } = await checkoutOrder();
    const stranger = await createUser(`stranger-${Date.now()}@example.com`);
    const strangerSession = await createSession(stranger.id);

    const completeReq = new Request(confirmationUrl, {
      method: "GET",
      headers: {
        cookie: strangerSession.cookie,
        "x-pt-csrf": strangerSession.csrfToken,
      },
    });
    const res = await handleFakeComplete(completeReq, {
      db,
      paymentProvider: provider,
      requireUser: requireUserFn,
    });

    expect(res.status).toBe(404);
  });

  it("владелец заказа — успешно (с DI fulfilment)", async () => {
    const { user, order, provider, confirmationUrl } = await checkoutOrder();
    const ownerSession = await createSession(user.id);

    const completeReq = new Request(confirmationUrl, {
      method: "GET",
      headers: {
        cookie: ownerSession.cookie,
        "x-pt-csrf": ownerSession.csrfToken,
      },
    });
    const res = await handleFakeComplete(completeReq, {
      db,
      paymentProvider: provider,
      requireUser: requireUserFn,
      fulfilment: async () => {},
    });

    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
  });
});

describe("fake image: локальные fixtures по pageNumber", () => {
  const fixturesDir = path.join(process.cwd(), "src/assets/fake-comic");
  const coverPng = readFileSync(path.join(fixturesDir, "cover.png"));
  const pagePng = readFileSync(path.join(fixturesDir, "page-1.png"));

  function sameFixture(a: Buffer, b: Buffer): boolean {
    return a.length === b.length && a.subarray(0, 64).equals(b.subarray(0, 64));
  }

  it("pageNumber=0 → cover.png fixture", async () => {
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await provider.generate({
      prompt: "any prompt text",
      modelId: "gpt-image-2.6-sunburst",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 0,
    });

    expect(sameFixture(result.image, coverPng)).toBe(true);
    expect(result.image.length).toBe(coverPng.length);
    expect(result.costRub).toBeNull();
    expect(result.requestId).toContain("fake-");
  });

  it("pageNumber=1 → page-1.png fixture", async () => {
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await provider.generate({
      prompt: "any prompt text",
      modelId: "gpt-image-2.6-sunburst",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 1,
    });

    expect(sameFixture(result.image, pagePng)).toBe(true);
    expect(result.image.length).toBe(pagePng.length);
  });

  it("pageNumber>=1 все → page-1.png", async () => {
    const provider = new FakeFlow2ImageProvider("flux-3-image");

    const page1 = await provider.generate({
      prompt: "page 1",
      modelId: "flux-3-image",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 1,
    });
    const page5 = await provider.generate({
      prompt: "page 5",
      modelId: "flux-3-image",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 5,
    });

    expect(sameFixture(page1.image, pagePng)).toBe(true);
    expect(sameFixture(page5.image, pagePng)).toBe(true);
  });

  it("prompt не влияет на выбор fixture (только pageNumber)", async () => {
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const withCoverPrompt = await provider.generate({
      prompt: "Cover artwork for a comic book",
      modelId: "gpt-image-2.6-sunburst",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 1,
    });
    expect(sameFixture(withCoverPrompt.image, pagePng)).toBe(true);

    const withPagePrompt = await provider.generate({
      prompt: "Comic page 1 action scene",
      modelId: "gpt-image-2.6-sunburst",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 0,
    });
    expect(sameFixture(withPagePrompt.image, coverPng)).toBe(true);
  });

  it("не обращается к внешним API (нет fetch к aitunnel)", async () => {
    const originalFetch = globalThis.fetch;
    let externalCalls = 0;
    globalThis.fetch = new Proxy(originalFetch, {
      apply(target, thisArg, args) {
        const url = typeof args[0] === "string" ? args[0] : (args[0] as URL)?.toString() ?? "";
        if (url.includes("aitunnel") || url.includes("api.yookassa")) {
          externalCalls++;
        }
        return Reflect.apply(target, thisArg, args);
      },
    });

    try {
      const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
      await provider.generate({
        prompt: "Cover artwork test",
        modelId: "gpt-image-2.6-sunburst",
        resolution: "2K",
        aspectRatio: "2:3",
        pageNumber: 0,
      });
      await provider.generate({
        prompt: "Comic page 1 test",
        modelId: "gpt-image-2.6-sunburst",
        resolution: "2K",
        aspectRatio: "2:3",
        pageNumber: 1,
      });

      expect(externalCalls).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("contentType — image/png (PNG signature)", async () => {
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const result = await provider.generate({
      prompt: "Cover artwork check",
      modelId: "gpt-image-2.6-sunburst",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 0,
    });

    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(result.image.subarray(0, 8)).toEqual(pngSignature);
  });
});
