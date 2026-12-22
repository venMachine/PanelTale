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
let storyPost: typeof import("../src/app/api/drafts/[id]/story/generate/route").POST;
const createdOrders: string[] = [];
const quotaSubjects = new Set<string>();
const originalTrustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
const originalStoryLimit = process.env.STORY_QUOTA_IP_PER_MONTH;
const originalCaptchaSecret = process.env.YANDEX_SMARTCAPTCHA_SECRET;

beforeAll(async () => {
  process.env.TRUSTED_CLIENT_IP_HEADER = "x-nginx-client-ip";
  process.env.STORY_QUOTA_IP_PER_MONTH = "100";
  delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
  ({ db } = await import("../src/lib/db"));
  ({ POST: storyPost } = await import("../src/app/api/drafts/[id]/story/generate/route"));
});

beforeEach(() => {
  enqueueMock.mockClear();
  dispatchMock.mockClear();
  process.env.STORY_QUOTA_IP_PER_MONTH = "100";
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE data->>${"orderId"} = ${id}`.catch(() => {});
    await db.jobOutbox.deleteMany({ where: { payload: { path: ["orderId"], equals: id } } });
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  for (const subject of quotaSubjects) await db.storyQuota.deleteMany({ where: { subject } });
  await db.$disconnect();
  if (originalTrustedHeader === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = originalTrustedHeader;
  if (originalStoryLimit === undefined) delete process.env.STORY_QUOTA_IP_PER_MONTH;
  else process.env.STORY_QUOTA_IP_PER_MONTH = originalStoryLimit;
  if (originalCaptchaSecret === undefined) delete process.env.YANDEX_SMARTCAPTCHA_SECRET;
  else process.env.YANDEX_SMARTCAPTCHA_SECRET = originalCaptchaSecret;
});

async function makeOrder() {
  const order = await db.order.create({
    data: {
      guestToken: `t10-story-${Date.now()}-${Math.random()}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 50,
      storyAnswers: { wishes: "old wishes", meeting: "В кофейне" },
      characters: { create: [{ position: 0, name: "Маша", role: "", description: "Рыжая", photoKeys: [] }] },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  return order;
}

function request(order: { id: string; guestToken: string }, ip: string) {
  quotaSubjects.add(`ip:${ip}`);
  return new Request(`http://test.local/api/drafts/${order.id}/story/generate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-draft-token": order.guestToken,
      "x-nginx-client-ip": ip,
    },
    body: JSON.stringify({ wishes: "new wishes" }),
  });
}

async function jobCount(orderId: string) {
  const rows = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${orderId}`;
  return Number(rows[0]?.count ?? 0);
}

async function outboxes(orderId: string) {
  return db.jobOutbox.findMany({ where: { payload: { path: ["orderId"], equals: orderId } } });
}

async function outboxCount(orderId: string) {
  return db.jobOutbox.count({ where: { payload: { path: ["orderId"], equals: orderId } } });
}

describe("T-10 story transaction and job safety", () => {
  it("durably recovers a committed story when the process stops before dispatch", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.231";
    const subject = `ip:${ip}`;
    quotaSubjects.add(subject);
    const existing = await db.storyQuota.create({ data: { subject } });
    dispatchMock.mockResolvedValueOnce({ status: "skipped" });

    const response = await storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(202);
    expect(await jobCount(order.id)).toBe(0);
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(await db.storyQuota.count({ where: { subject } })).toBe(2);
    const committed = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(committed.storyJson).toMatchObject({ status: "queued", revision: 1 });
    expect(committed.storyAnswers).toEqual({ wishes: "new wishes", meeting: "В кофейне" });
    const durable = await outboxes(order.id);
    expect(durable).toHaveLength(1);
    expect(durable[0]).toMatchObject({
      queue: "book.story",
      payload: { orderId: order.id, revision: 1, wishes: "new wishes" },
      singletonKey: `story:${order.id}:1`,
      retryLimit: 0,
      status: "pending",
      jobId: null,
    });

    const repeated = await storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });
    expect(repeated.status).toBe(200);
    expect(await db.storyQuota.count({ where: { subject } })).toBe(2);
    expect(await outboxCount(order.id)).toBe(1);

    await expect(flushJobOutbox({ outboxIds: [durable[0]!.id] })).resolves.toMatchObject({ sent: 1, pending: 0 });
    expect(await jobCount(order.id)).toBe(1);
    expect((await db.storyQuota.findMany({ where: { subject } })).map((row) => row.id)).toHaveLength(2);
    expect((await db.storyQuota.findMany({ where: { subject } })).map((row) => row.id)).toContain(existing.id);
    expect((await db.jobOutbox.findUniqueOrThrow({ where: { id: durable[0]!.id } })).status).toBe("sent");
  });

  it("returns 202 with committed quota/state on enqueue failure and retries the same outbox", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.237";
    const enqueueError = new Error("t10 story enqueue failed");
    enqueueMock.mockRejectedValueOnce(enqueueError);

    const response = await storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(202);
    expect(await jobCount(order.id)).toBe(0);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toMatchObject({
      status: "queued",
      revision: 1,
    });
    const durable = await outboxes(order.id);
    expect(durable).toHaveLength(1);
    expect(durable[0]).toMatchObject({ status: "pending", attempts: 1, jobId: null });
    expect(durable[0]!.lastError).toContain("t10 story enqueue failed");

    const repeated = await storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });
    expect(repeated.status).toBe(200);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    expect(await outboxCount(order.id)).toBe(1);

    await expect(flushJobOutbox({ outboxIds: [durable[0]!.id] })).resolves.toMatchObject({ sent: 1, pending: 0 });
    expect(await jobCount(order.id)).toBe(1);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(1);
    expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: durable[0]!.id } })).toMatchObject({
      status: "sent",
      attempts: 1,
      lastError: null,
    });
  });

  it("leaves no job, active story, wishes write, or reservation at zero quota", async () => {
    process.env.STORY_QUOTA_IP_PER_MONTH = "0";
    const order = await makeOrder();
    const ip = "198.51.100.232";
    const response = await storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });

    expect(response.status).toBe(429);
    expect(await jobCount(order.id)).toBe(0);
    expect(await outboxCount(order.id)).toBe(0);
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.storyJson).toBeNull();
    expect(fresh.storyAnswers).toEqual({ wishes: "old wishes", meeting: "В кофейне" });
  });
});

async function postAfterMutation(
  order: { id: string; guestToken: string },
  ip: string,
  mutate: () => Promise<void>,
) {
  let markTransaction!: () => void;
  let releaseTransaction!: () => void;
  const transactionEntered = new Promise<void>((resolve) => { markTransaction = resolve; });
  const transactionGate = new Promise<void>((resolve) => { releaseTransaction = resolve; });
  const originalTransaction = db.$transaction.bind(db);
  const transactionSpy = vi.spyOn(db, "$transaction").mockImplementation((async (callback: unknown) => {
    markTransaction();
    await transactionGate;
    return originalTransaction(callback as never);
  }) as never);

  const pending = storyPost(request(order, ip), { params: Promise.resolve({ id: order.id }) });
  await transactionEntered;
  await mutate();
  releaseTransaction();
  try {
    return await pending;
  } finally {
    transactionSpy.mockRestore();
  }
}

describe("T-10 story fresh state under the draft lock", () => {
  it("does not overwrite story_ready when a delayed request resumes", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.233";
    const latestStory = { flowVersion: 2, status: "story_ready", attempts: 1, revision: 7, title: "Latest" };
    const response = await postAfterMutation(order, ip, async () => {
      await db.order.update({ where: { id: order.id }, data: { storyJson: latestStory } });
    });

    expect(response.status).toBe(409);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toEqual(latestStory);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await jobCount(order.id)).toBe(0);
  });

  it("rechecks max attempts when a delayed request resumes after story_error", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.234";
    const latestStory = { flowVersion: 2, status: "story_error", attempts: 1, revision: 8, error: "latest error" };
    const response = await postAfterMutation(order, ip, async () => {
      await db.order.update({ where: { id: order.id }, data: { storyJson: latestStory } });
    });

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "max attempts reached", attempts: 1 });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toEqual(latestStory);
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await jobCount(order.id)).toBe(0);
  });

  it("rechecks latest characters and consents before paying quota", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.235";
    const response = await postAfterMutation(order, ip, async () => {
      await db.character.updateMany({ where: { orderId: order.id }, data: { name: " ", description: "" } });
      await db.consent.deleteMany({ where: { orderId: order.id } });
    });

    expect(response.status).toBe(400);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toBeNull();
    expect(await db.storyQuota.count({ where: { subject: `ip:${ip}` } })).toBe(0);
    expect(await jobCount(order.id)).toBe(0);
  });

  it("computes revision and job payload from the latest story state", async () => {
    const order = await makeOrder();
    const ip = "198.51.100.236";
    const response = await postAfterMutation(order, ip, async () => {
      await db.order.update({
        where: { id: order.id },
        data: {
          storyJson: { flowVersion: 2, status: "story_error", attempts: 0, revision: 4, error: "retry" },
          storyAnswers: { meeting: "latest meeting", wishes: "latest old wishes" },
        },
      });
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ revision: 5, attempts: 0 });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyAnswers).toEqual({ meeting: "latest meeting", wishes: "new wishes" });
    const jobs = await db.$queryRaw<Array<{ data: { orderId: string; revision: number } }>>`SELECT data FROM pgboss.job WHERE name = ${"book.story"} AND data->>${"orderId"} = ${order.id}`;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.data.revision).toBe(5);
  });
});
