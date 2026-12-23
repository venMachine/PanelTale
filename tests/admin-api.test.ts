import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const run = `${Date.now()}-${randomBytes(4).toString("hex")}`;
const adminEmail = `admin-${run}@example.com`;
const customerEmail = `customer-${run}@example.com`;
process.env.ADMIN_EMAILS = adminEmail;
process.env.AUTH_SECRET ||= "test-secret-for-admin-api";

let db: typeof import("../src/lib/db").db;
let adminCookie = "";
let customerCookie = "";
const createdOrderIds: string[] = [];

function request(path: string, method = "GET", cookie?: string, csrfToken?: string) {
  return new Request(`http://test.local${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(csrfToken ? { "x-pt-csrf": csrfToken } : {}),
    },
  });
}

async function createSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  await db.session.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  return { cookie: `pt_session=${token}`, csrfToken: (await import("../src/lib/auth")).csrfForSession(token) };
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  const admin = await db.user.create({ data: { email: adminEmail } });
  const customer = await db.user.create({ data: { email: customerEmail } });
  const [adminSession, customerSession] = await Promise.all([
    createSession(admin.id),
    createSession(customer.id),
  ]);
  adminCookie = adminSession.cookie;
  customerCookie = customerSession.cookie;
});

afterAll(async () => {
  for (const id of createdOrderIds) await db.order.delete({ where: { id } }).catch(() => {});
  await db.user.deleteMany({ where: { email: { in: [adminEmail, customerEmail] } } });
  await db.$disconnect();
});

describe("admin authorization", () => {
  it("allows only configured admin emails and preserves authentication and CSRF checks", async () => {
    const { isAdminEmail, requireAdmin } = await import("../src/lib/admin-auth");

    expect(isAdminEmail(` ${adminEmail.toUpperCase()} `, `other@example.com, ${adminEmail}`)).toBe(true);
    expect(isAdminEmail(customerEmail, adminEmail)).toBe(false);
    expect(isAdminEmail(adminEmail, "")).toBe(false);

    await expect(requireAdmin(request("/api/admin/orders"))).rejects.toMatchObject<{ status: number }>({ status: 401 });
    await expect(requireAdmin(request("/api/admin/orders", "GET", customerCookie))).rejects.toMatchObject<{ status: number }>({ status: 403 });
    await expect(requireAdmin(request("/api/admin/orders", "GET", adminCookie))).resolves.toMatchObject({ email: adminEmail });

    const adminCsrf = (await import("../src/lib/auth")).csrfForSession(adminCookie.split("=")[1]!);
    await expect(requireAdmin(request("/api/admin/orders/1/resume", "POST", adminCookie))).rejects.toMatchObject<{ status: number }>({ status: 403 });
    await expect(requireAdmin(request("/api/admin/orders/1/resume", "POST", adminCookie, adminCsrf))).resolves.toMatchObject({ email: adminEmail });
  });
});

describe("admin orders API", () => {
  it("lists operational order data only for an admin without exposing draft secrets", async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { email: customerEmail } });
    const order = await db.order.create({
      data: {
        userId: customer.id,
        guestToken: `guest-secret-${run}`,
        status: "GENERATING",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
        title: "Admin test book",
        storyText: `private-story-${run}`,
        priceMinor: 129000,
        currency: "RUB",
        paidAt: new Date("2026-12-23T10:00:00.000Z"),
      },
    });
    createdOrderIds.push(order.id);
    await db.comicRevision.create({
      data: {
        orderId: order.id,
        revision: 2,
        modelId: "test-model",
        profileJson: {},
        status: "interrupted",
        lastSuccessPage: 1,
        errorReason: "image failed",
        errorRequestId: "request-safe-id",
      },
    });
    await db.generation.createMany({
      data: [
        { orderId: order.id, kind: "PANEL", model: "test-model", status: "SUCCEEDED", attempts: 1, costRub: "12.3456", finishedAt: new Date() },
        { orderId: order.id, kind: "PANEL", model: "test-model", status: "FAILED", attempts: 1, costRub: "2.0000", error: "safe failure", finishedAt: new Date() },
      ],
    });
    await db.payment.create({
      data: {
        orderId: order.id,
        provider: "YOOKASSA",
        externalId: `payment-${run}`,
        status: "SUCCEEDED",
        amountMinor: 129000,
        currency: "RUB",
        email: customerEmail,
        raw: { secret: `raw-payment-${run}` },
        paidAt: new Date("2026-12-23T10:00:00.000Z"),
      },
    });

    const { GET } = await import("../src/app/api/admin/orders/route");
    expect((await GET(request("/api/admin/orders"))).status).toBe(401);
    expect((await GET(request("/api/admin/orders", "GET", customerCookie))).status).toBe(403);

    const response = await GET(request(`/api/admin/orders?status=GENERATING&q=${order.id}&page=1`, "GET", adminCookie));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.total).toBe(1);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(50);
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0]).toMatchObject({
      id: order.id,
      title: "Admin test book",
      status: "GENERATING",
      customerEmail,
      productKind: "DIGITAL",
      pageCount: 4,
      priceMinor: 129000,
      currency: "RUB",
      generationCostRub: "14.3456",
      revision: { revision: 2, status: "interrupted", lastSuccessPage: 1, errorReason: "image failed" },
      payment: { status: "SUCCEEDED", amountMinor: 129000, currency: "RUB", provider: "YOOKASSA" },
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(`private-story-${run}`);
    expect(serialized).not.toContain(`guest-secret-${run}`);
    expect(serialized).not.toContain(`raw-payment-${run}`);
  });

  it("returns admin order details, costs and audit events without raw payment or story data", async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { email: customerEmail } });
    const order = await db.order.create({
      data: {
        userId: customer.id,
        guestToken: `detail-guest-secret-${run}`,
        status: "READY",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 2,
        title: "Detailed admin book",
        storyText: `detail-private-story-${run}`,
        priceMinor: 99000,
        currency: "RUB",
      },
    });
    createdOrderIds.push(order.id);
    await db.comicRevision.create({
      data: { orderId: order.id, revision: 1, modelId: "test-model", profileJson: {}, status: "completed", lastSuccessPage: 2 },
    });
    await db.generation.create({
      data: { orderId: order.id, kind: "PANEL", model: "test-model", status: "SUCCEEDED", attempts: 1, costRub: "3.5000", finishedAt: new Date() },
    });
    await db.review.create({
      data: { orderId: order.id, revision: 1, reviewerModel: "review-model", status: "completed", costRub: "1.2500" },
    });
    await db.payment.create({
      data: {
        orderId: order.id,
        provider: "YOOKASSA",
        externalId: `detail-payment-${run}`,
        status: "SUCCEEDED",
        amountMinor: 99000,
        currency: "RUB",
        email: customerEmail,
        raw: { secret: `detail-raw-payment-${run}` },
      },
    });
    await db.adminEvent.create({
      data: { orderId: order.id, revision: 1, eventType: "review_completed", safeText: "review completed", deliveryStatus: "sent" },
    });
    await db.orderStatusLog.create({
      data: { orderId: order.id, status: "READY", note: "completed", actor: "system" },
    });

    const { GET } = await import("../src/app/api/admin/orders/[id]/route");
    const context = { params: Promise.resolve({ id: order.id }) };
    expect((await GET(request(`/api/admin/orders/${order.id}`, "GET", customerCookie), context)).status).toBe(403);
    expect((await GET(request("/api/admin/orders/missing", "GET", adminCookie), { params: Promise.resolve({ id: "missing" }) })).status).toBe(404);

    const response = await GET(request(`/api/admin/orders/${order.id}`, "GET", adminCookie), context);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.order).toMatchObject({
      id: order.id,
      title: "Detailed admin book",
      status: "READY",
      customerEmail,
      canResume: false,
      generationCostRub: "3.5000",
      reviewCostRub: "1.2500",
      totalCostRub: "4.7500",
      revision: { revision: 1, status: "completed", lastSuccessPage: 2 },
    });
    expect(body.order.payments).toHaveLength(1);
    expect(body.order.payments[0]).toMatchObject({ externalId: `detail-payment-${run}`, status: "SUCCEEDED" });
    expect(body.order.generations).toHaveLength(1);
    expect(body.order.revisions).toHaveLength(1);
    expect(body.order.events).toHaveLength(1);
    expect(body.order.events[0]).toMatchObject({ eventType: "review_completed", deliveryStatus: "sent" });
    expect(body.order.statusLog).toHaveLength(1);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(`detail-private-story-${run}`);
    expect(serialized).not.toContain(`detail-guest-secret-${run}`);
    expect(serialized).not.toContain(`detail-raw-payment-${run}`);
  });

  it("matches the recovery revision and lease gate for every resume-eligibility case", async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { email: customerEmail } });
    const { GET } = await import("../src/app/api/admin/orders/[id]/route");
    const cases = [
      { name: "interrupted", orderStatus: "GENERATING", revisionStatus: "interrupted", lockedUntil: null, expected: true },
      { name: "expired-running", orderStatus: "GENERATING", revisionStatus: "running", lockedUntil: new Date(Date.now() - 1_000), expected: true },
      { name: "fresh-running", orderStatus: "GENERATING", revisionStatus: "running", lockedUntil: new Date(Date.now() + 60_000), expected: false },
      { name: "fresh-interrupted", orderStatus: "GENERATING", revisionStatus: "interrupted", lockedUntil: new Date(Date.now() + 60_000), expected: false },
      { name: "non-generating", orderStatus: "READY", revisionStatus: "interrupted", lockedUntil: null, expected: false },
    ] as const;

    for (const testCase of cases) {
      const order = await db.order.create({
        data: {
          userId: customer.id,
          guestToken: `gate-${testCase.name}-${run}`,
          status: testCase.orderStatus,
          locale: "ru",
          dialogLocale: "ru",
          occasion: "birthday",
          styleId: "manga",
          productKind: "DIGITAL",
          pageCount: 4,
        },
      });
      createdOrderIds.push(order.id);
      await db.comicRevision.create({
        data: {
          orderId: order.id,
          revision: 1,
          modelId: "test-model",
          profileJson: {},
          status: testCase.revisionStatus,
          lockedUntil: testCase.lockedUntil,
        },
      });

      const response = await GET(
        request(`/api/admin/orders/${order.id}`, "GET", adminCookie),
        { params: Promise.resolve({ id: order.id }) },
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.order.canResume, testCase.name).toBe(testCase.expected);
    }
  });

  it("does not offer another resume while a live full-generation job exists", async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { email: customerEmail } });
    const order = await db.order.create({
      data: {
        userId: customer.id,
        guestToken: `live-job-gate-${run}`,
        status: "GENERATING",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
      },
    });
    createdOrderIds.push(order.id);
    await db.comicRevision.create({
      data: { orderId: order.id, revision: 1, modelId: "test-model", profileJson: {}, status: "interrupted" },
    });
    const liveJobQuery = vi.spyOn(db, "$queryRaw").mockResolvedValue([{ id: "live-job-id" }]);

    try {
      const { GET } = await import("../src/app/api/admin/orders/[id]/route");
      const response = await GET(
        request(`/api/admin/orders/${order.id}`, "GET", adminCookie),
        { params: Promise.resolve({ id: order.id }) },
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.order.canResume).toBe(false);
      expect(liveJobQuery).toHaveBeenCalled();
    } finally {
      liveJobQuery.mockRestore();
    }
  });
});

describe("admin resume", () => {
  it("uses the recovery boundary and records which admin queued the resume", async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { email: customerEmail } });
    const order = await db.order.create({
      data: {
        userId: customer.id,
        guestToken: `resume-guest-${run}`,
        status: "GENERATING",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
      },
    });
    createdOrderIds.push(order.id);
    const { createAdminResumeHandler } = await import("../src/lib/admin-resume");
    let resumedOrderId: string | null = null;
    const POST = createAdminResumeHandler({
      requireAdmin: async () => ({ id: "admin-id", email: adminEmail }),
      resume: async (orderId) => {
        resumedOrderId = orderId;
        return { status: "queued", orderId, revision: 3, jobId: "job-admin-test", resumeNumber: 1 };
      },
    });

    const response = await POST(request(`/api/admin/orders/${order.id}/resume`, "POST"), { params: Promise.resolve({ id: order.id }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "queued", orderId: order.id, revision: 3, jobId: "job-admin-test", auditRecorded: true });
    expect(resumedOrderId).toBe(order.id);
    const audit = await db.orderStatusLog.findFirstOrThrow({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } });
    expect(audit).toMatchObject({ status: "GENERATING", actor: adminEmail });
    expect(audit.note).toContain("job-admin-test");
    expect(audit.note).toContain("revision=3");
  });

  it("returns the queued result without claiming an audit when the post-queue audit write fails", async () => {
    const { createAdminResumeHandler } = await import("../src/lib/admin-resume");
    let recordCalls = 0;
    const POST = createAdminResumeHandler({
      requireAdmin: async () => ({ id: "admin-id", email: adminEmail }),
      resume: async (orderId) => ({ status: "queued", orderId, revision: 4, jobId: "queued-before-audit", resumeNumber: 1 }),
      record: async () => {
        recordCalls += 1;
        throw new Error("audit unavailable");
      },
    });

    const response = await POST(
      request("/api/admin/orders/audit-failure/resume", "POST"),
      { params: Promise.resolve({ id: "audit-failure" }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "queued",
      orderId: "audit-failure",
      revision: 4,
      jobId: "queued-before-audit",
      auditRecorded: false,
    });
    expect(recordCalls).toBe(1);
  });

  it("preserves recovery failures that happen before any queue side effect", async () => {
    const { createAdminResumeHandler } = await import("../src/lib/admin-resume");
    let recordCalls = 0;
    const POST = createAdminResumeHandler({
      requireAdmin: async () => ({ id: "admin-id", email: adminEmail }),
      resume: async () => { throw new Error("queue unavailable"); },
      record: async () => { recordCalls += 1; },
    });

    await expect(POST(
      request("/api/admin/orders/pre-queue-failure/resume", "POST"),
      { params: Promise.resolve({ id: "pre-queue-failure" }) },
    )).rejects.toThrow("queue unavailable");
    expect(recordCalls).toBe(0);
  });

  it("rejects unauthenticated, non-admin and CSRF-less resume before any recovery side effect", async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { email: customerEmail } });
    const order = await db.order.create({
      data: {
        userId: customer.id,
        guestToken: `denied-resume-guest-${run}`,
        status: "GENERATING",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
      },
    });
    createdOrderIds.push(order.id);
    await db.comicRevision.create({
      data: { orderId: order.id, revision: 1, modelId: "test-model", profileJson: {}, status: "interrupted" },
    });
    const { POST } = await import("../src/app/api/admin/orders/[id]/resume/route");
    const { csrfForSession } = await import("../src/lib/auth");
    const context = { params: Promise.resolve({ id: order.id }) };
    const customerCsrf = csrfForSession(customerCookie.split("=")[1]!);

    expect((await POST(request(`/api/admin/orders/${order.id}/resume`, "POST"), context)).status).toBe(401);
    expect((await POST(request(`/api/admin/orders/${order.id}/resume`, "POST", customerCookie, customerCsrf), context)).status).toBe(403);
    expect((await POST(request(`/api/admin/orders/${order.id}/resume`, "POST", adminCookie), context)).status).toBe(403);

    const counter = await db.setting.findUnique({ where: { key: `flow2:resume-counter:${order.id}` } });
    expect(counter).toBeNull();
    expect(await db.orderStatusLog.count({ where: { orderId: order.id } })).toBe(0);
    expect(await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId: order.id, revision: 1 } } })).toMatchObject({ status: "interrupted" });
  });
});
