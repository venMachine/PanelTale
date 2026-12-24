import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { enqueue } from "../src/lib/queue";
import { dispatchJobOutbox, flushJobOutbox } from "../src/lib/job-outbox";

vi.mock("../src/lib/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/queue")>();
  return { ...actual, enqueue: vi.fn(actual.enqueue) };
});
vi.mock("../src/lib/job-outbox", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/job-outbox")>();
  return { ...actual, dispatchJobOutbox: vi.fn(actual.dispatchJobOutbox) };
});

const enqueueMock = vi.mocked(enqueue);
const dispatchMock = vi.mocked(dispatchJobOutbox);
let db: typeof import("../src/lib/db").db;
let previewPost: typeof import("../src/app/api/drafts/[id]/preview/route").POST;
const createdOrders: string[] = [];
const quotaSubjects = new Set<string>();
const originalTrustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
const originalPreviewLimit = process.env.PREVIEW_QUOTA_IP_PER_MONTH;
const originalCaptchaSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  process.env.PREVIEW_QUOTA_IP_PER_MONTH = "100";
  delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
  ({ db } = await import("../src/lib/db"));
  ({ POST: previewPost } = await import("../src/app/api/drafts/[id]/preview/route"));
});

beforeEach(() => {
  enqueueMock.mockClear();
  dispatchMock.mockClear();
  process.env.PREVIEW_QUOTA_IP_PER_MONTH = "100";
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE data->>${"orderId"} = ${id}`.catch(() => {});
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  for (const subject of quotaSubjects) await db.previewQuota.deleteMany({ where: { subject } });
  await db.$disconnect();
  if (originalTrustedHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedHeader;
  if (originalPreviewLimit === undefined) delete process.env.PREVIEW_QUOTA_IP_PER_MONTH;
  else process.env.PREVIEW_QUOTA_IP_PER_MONTH = originalPreviewLimit;
  if (originalCaptchaSecret === undefined) delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
  else process.env.YANDEX_SMARTCAPTCHA_SECRET = originalCaptchaSecret;
});

async function makeOrder() {
  const order = await db.order.create({
    data: {
      guestToken: `t10-preview-${Date.now()}-${Math.random()}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 50,
      previewStep: "not_started",
      storyJson: { flowVersion: 2, status: "story_ready", revision: 1, scriptHash: "t10-script-hash" },
      characters: { create: [{ position: 0, name: "Маша", role: "", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  return order;
}

function request(order: { id: string; guestToken: string }, ip: string) {
  quotaSubjects.add(`ip:${ip}`);
  return new Request(`http://test.local/api/drafts/${order.id}/preview`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-draft-token": order.guestToken,
      "x-nginx-client-ip": ip,
    },
    body: JSON.stringify({}),
  });
}

async function jobCount(orderId: string) {
  const rows = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.cover"} AND data->>${"orderId"} = ${orderId}`;
  return Number(rows[0]?.count ?? 0);
}

async function outboxes(orderId: string) {
  return db.jobOutbox.findMany({ where: { payload: { path: ["orderId"], equals: orderId } } });
}

async function outboxCount(orderId: string) {
  return db.jobOutbox.count({ where: { payload: { path: ["orderId"], equals: orderId } } });
}

describe("T-10 preview transaction and job safety", () => {
  it("serializes two starts for one draft to 202 + 200 with one job and one reservation", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.211";
    const responses = await Promise.all([
      previewPost(request(order, ip), { params: Promise.resolve({ id: order.id }) }),
      previewPost(request(order, ip), { params: Promise.resolve({ id: order.id }) }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 202]);
    expect(await jobCount(order.id)).toBe(1);
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    expect(await outboxes(order.id)).toHaveLength(1);
    expect((await outboxes(order.id))[0]).toMatchObject({
      queue: "book.cover",
      payload: { orderId: order.id },
      singletonKey: `cover:${order.id}`,
      retryLimit: 0,
      status: "sent",
    });
  });

  it("gives different drafts sharing an exhausted IP 202 + 429 and persists only the winner job", async () => {
    process.env.PREVIEW_QUOTA_IP_PER_MONTH = "1";
    const [first, second] = await Promise.all([makeOrder(), makeOrder()]);
    const ip = "198.51.100.212";
    const responses = await Promise.all([
      previewPost(request(first, ip), { params: Promise.resolve({ id: first.id }) }),
      previewPost(request(second, ip), { params: Promise.resolve({ id: second.id }) }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([202, 429]);
    const winner = responses[0]!.status === 202 ? first : second;
    const loser = winner.id === first.id ? second : first;
    expect(await jobCount(winner.id)).toBe(1);
    expect(await jobCount(loser.id)).toBe(0);
    expect(await outboxCount(winner.id)).toBe(1);
    expect(await outboxCount(loser.id)).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: loser.id } })).previewStep).toBe("not_started");
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
  });

  it("leaves no job, state, or reservation when the IP limit is zero", async () => {
    process.env.PREVIEW_QUOTA_IP_PER_MONTH = "0";
    const order = await makeOrder();
    const ip = "198.51.100.213";
    const response = await previewPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(429);
    expect(await jobCount(order.id)).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.previewStep).toBe("not_started");
    expect(fresh.status).toBe("DRAFT");
  });

  it("returns 202 with committed quota/state on enqueue failure and retries the same outbox", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.214";
    enqueueMock.mockRejectedValueOnce(new Error("t10 preview enqueue failed"));

    const response = await previewPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(202);
    expect(await jobCount(order.id)).toBe(0);
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    const committed = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(committed.previewStep).toBe("cover");
    expect(committed.status).toBe("PREVIEW_QUEUED");
    const durable = await outboxes(order.id);
    expect(durable).toHaveLength(1);
    expect(durable[0]).toMatchObject({
      queue: "book.cover",
      payload: { orderId: order.id },
      singletonKey: `cover:${order.id}`,
      retryLimit: 0,
      status: "pending",
      attempts: 1,
      jobId: null,
    });

    const repeated = await previewPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });
    expect(repeated.status).toBe(200);
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    expect(await outboxCount(order.id)).toBe(1);

    await expect(flushJobOutbox({ outboxIds: [durable[0]!.id] })).resolves.toMatchObject({ sent: 1, pending: 0 });
    expect(await jobCount(order.id)).toBe(1);
    expect(await db.previewQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: durable[0]!.id } })).toMatchObject({
      status: "sent",
      attempts: 1,
      lastError: null,
    });
  });
});
