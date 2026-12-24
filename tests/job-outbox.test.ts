import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { enqueue, getBoss } from "../src/lib/queue";
import { db } from "../src/lib/db";
import { handleStory, type Flow2WorkerDeps } from "../src/lib/flow2/worker-handlers";
import {
  dispatchJobOutbox,
  flushJobOutbox,
  startJobOutboxRelay,
} from "../src/lib/job-outbox";

const createdOutboxIds: string[] = [];
const createdOrderIds: string[] = [];
let sharedBoss: Awaited<ReturnType<typeof getBoss>> | null = null;

async function makeOutbox(status: "pending" | "sent" = "pending", queue = "book.story") {
  const row = await db.jobOutbox.create({
    data: {
      queue,
      payload: { orderId: `outbox-${Date.now()}-${Math.random()}`, revision: 3, wishes: "durable" },
      singletonKey: `story:outbox:${Date.now()}:${Math.random()}`,
      retryLimit: 0,
      expireInSeconds: 3600,
      status,
      jobId: status === "sent" ? "already-sent" : null,
      sentAt: status === "sent" ? new Date() : null,
    },
  });
  createdOutboxIds.push(row.id);
  return row;
}

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await db.jobOutbox.deleteMany({ where: { id: { in: createdOutboxIds } } });
  await db.order.deleteMany({ where: { id: { in: createdOrderIds } } });
  await sharedBoss?.stop({ graceful: false, timeout: 1000, wait: true });
  await db.$disconnect();
});

describe("transactional job outbox", () => {
  it("creates UUID outbox ids that pg-boss accepts as deterministic job ids", async () => {
    const row = await makeOutbox();
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it("reconciles a null send conflict when the deterministic job already exists", async () => {
    const queue = `t10_outbox_${Math.random().toString(36).slice(2, 10)}`;
    const row = await makeOutbox("pending", queue);
    sharedBoss = await getBoss();
    const boss = sharedBoss;
    await boss.createQueue(queue, { name: queue });
    const options = {
      id: row.id,
      singletonKey: row.singletonKey ?? undefined,
      retryLimit: 0,
      expireInSeconds: 3600,
    };
    try {
      expect(await boss.send(queue, row.payload as object, options)).toBe(row.id);
      expect(await boss.send(queue, row.payload as object, options)).toBeNull();
      const send = vi.fn(async () => null);

      await expect(dispatchJobOutbox(row.id, { enqueue: send as unknown as typeof enqueue }))
        .resolves.toEqual({ status: "sent", jobId: row.id });

      expect(send).toHaveBeenCalledWith(queue, row.payload, options);
      expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
        status: "sent",
        jobId: row.id,
        attempts: 0,
        lastError: null,
      });
      const jobs = await db.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE id = ${row.id}::uuid
      `;
      expect(Number(jobs[0]?.count)).toBe(1);
    } finally {
      await boss.deleteJob(queue, row.id).catch(() => {});
      await boss.deleteQueue(queue).catch(() => {});
    }
  });

  it("recovers an ambiguous committed send after the original completed without a second job or provider run", async () => {
    const queue = `t10_outbox_${Math.random().toString(36).slice(2, 10)}`;
    const row = await makeOutbox("pending", queue);
    const order = await db.order.create({
      data: {
        guestToken: `test-outbox-ambiguous-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
        storyJson: {
          flowVersion: 2,
          status: "queued",
          attempts: 0,
          revision: 3,
          title: null,
          logline: null,
          script: null,
          scriptHash: null,
          modelId: null,
          requestId: null,
          costRub: null,
          error: null,
        },
      },
    });
    createdOrderIds.push(order.id);
    const payload = { orderId: order.id, revision: 3, wishes: "durable" };
    const singletonKey = `story:${order.id}:3`;
    await db.jobOutbox.update({ where: { id: row.id }, data: { payload, singletonKey } });
    sharedBoss = await getBoss();
    const boss = sharedBoss;
    await boss.createQueue(queue, { name: queue });
    const options = { id: row.id, singletonKey, retryLimit: 0, expireInSeconds: 3600 };
    const runStory = vi.fn(async () => {
      const current = await db.order.findUniqueOrThrow({ where: { id: order.id } });
      const storyJson = { ...(current.storyJson as object), status: "story_ready" };
      await db.order.update({ where: { id: order.id }, data: { storyJson } });
      return { status: "story_ready" as const, revision: 3 };
    });
    const deps = {
      db,
      runStory,
      runCover: vi.fn(),
      runFull: vi.fn(),
      createProviders: vi.fn(),
    } as unknown as Flow2WorkerDeps;

    try {
      // External queue commit survives the simulated crash before JobOutbox.sentAt is written.
      expect(await enqueue(queue as Parameters<typeof enqueue>[0], payload, options)).toBe(row.id);
      expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
        status: "pending",
        jobId: null,
        sentAt: null,
      });

      const fetched = await boss.fetch(queue);
      expect(fetched.map((job) => job.id)).toEqual([row.id]);
      await handleStory(payload, deps);
      await boss.complete(queue, row.id);
      expect(runStory).toHaveBeenCalledTimes(1);

      await expect(dispatchJobOutbox(row.id)).resolves.toEqual({ status: "sent", jobId: row.id });
      await handleStory(payload, deps);

      expect(runStory).toHaveBeenCalledTimes(1);
      expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
        status: "sent",
        jobId: row.id,
      });
      expect(await db.$queryRaw<Array<{ id: string; state: string }>>`
        SELECT "id"::text AS "id", "state"::text AS "state" FROM pgboss.job WHERE "id" = ${row.id}::uuid
      `).toEqual([{ id: row.id, state: "completed" }]);
    } finally {
      await boss.deleteJob(queue, row.id).catch(() => {});
      await boss.deleteQueue(queue).catch(() => {});
    }
  });

  it("flushes a committed pending row exactly once and marks it sent with its job id", async () => {
    const pending = await makeOutbox();
    const alreadySent = await makeOutbox("sent");
    const send = vi.fn(async () => pending.id);

    const result = await flushJobOutbox({
      outboxIds: [pending.id, alreadySent.id],
      enqueue: send as unknown as typeof enqueue,
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      "book.story",
      pending.payload,
      { id: pending.id, singletonKey: pending.singletonKey, retryLimit: 0, expireInSeconds: 3600 },
    );
    expect(result).toMatchObject({ sent: 1, pending: 0 });
    const recovered = await db.jobOutbox.findUniqueOrThrow({ where: { id: pending.id } });
    expect(recovered).toMatchObject({ status: "sent", jobId: pending.id, attempts: 0, lastError: null });
    expect(recovered.sentAt).toBeInstanceOf(Date);
    expect((await db.jobOutbox.findUniqueOrThrow({ where: { id: alreadySent.id } })).jobId).toBe("already-sent");
  });

  it("uses the row lock so concurrent dispatchers send only once", async () => {
    const row = await makeOutbox();
    let signalEnqueue!: () => void;
    let releaseEnqueue!: () => void;
    const enqueueEntered = new Promise<void>((resolve) => { signalEnqueue = resolve; });
    const enqueueGate = new Promise<void>((resolve) => { releaseEnqueue = resolve; });
    const send = vi.fn(async () => {
      signalEnqueue();
      await enqueueGate;
      return "job-concurrent";
    });

    const first = dispatchJobOutbox(row.id, { enqueue: send as unknown as typeof enqueue });
    await enqueueEntered;
    const second = dispatchJobOutbox(row.id, { enqueue: send as unknown as typeof enqueue });
    releaseEnqueue();
    const results = await Promise.all([first, second]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(results.filter((result) => result.status === "sent")).toHaveLength(1);
    expect(results.filter((result) => result.status === "skipped")).toHaveLength(1);
    expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: "sent",
      jobId: "job-concurrent",
    });
  });

  it("keeps a null send pending when no deterministic job exists", async () => {
    const row = await makeOutbox();
    const send = vi.fn(async () => null);

    await expect(dispatchJobOutbox(row.id, { enqueue: send as unknown as typeof enqueue }))
      .resolves.toMatchObject({ status: "pending" });

    expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: "pending",
      jobId: null,
      sentAt: null,
      attempts: 1,
      lastError: "queue enqueue returned no job id and no existing deterministic job",
    });
  });

  it("keeps a failed dispatch pending with a bounded sanitized error and allows retry", async () => {
    const row = await makeOutbox();
    const send = vi.fn()
      .mockRejectedValueOnce(new Error(`api_key=sk-outbox-secret ${"x".repeat(700)}`))
      .mockResolvedValueOnce("job-after-retry");
    const deps = { enqueue: send as unknown as typeof enqueue };

    const failed = await dispatchJobOutbox(row.id, deps);
    expect(failed.status).toBe("pending");
    const pending = await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } });
    expect(pending.status).toBe("pending");
    expect(pending.jobId).toBeNull();
    expect(pending.sentAt).toBeNull();
    expect(pending.attempts).toBe(1);
    expect(pending.lastError).toContain("api_key=[redacted]");
    expect(pending.lastError).not.toContain("sk-outbox-secret");
    expect(pending.lastError!.length).toBeLessThanOrEqual(500);

    await expect(dispatchJobOutbox(row.id, deps)).resolves.toMatchObject({ status: "sent", jobId: "job-after-retry" });
    expect(await db.jobOutbox.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: "sent",
      jobId: "job-after-retry",
      attempts: 1,
      lastError: null,
    });
  });

  it("runs recovery at relay startup, avoids overlapping ticks, and stops cleanly", async () => {
    vi.useFakeTimers();
    let releaseTick!: () => void;
    const tickGate = new Promise<void>((resolve) => { releaseTick = resolve; });
    const flush = vi.fn()
      .mockResolvedValueOnce({ sent: 1, pending: 0 })
      .mockImplementationOnce(() => tickGate)
      .mockResolvedValue({ sent: 0, pending: 0 });

    const relay = await startJobOutboxRelay(flush, { intervalMs: 1000 });
    expect(flush).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(flush).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(flush).toHaveBeenCalledTimes(2);

    releaseTick();
    await vi.advanceTimersByTimeAsync(1000);
    expect(flush).toHaveBeenCalledTimes(3);
    await relay.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(flush).toHaveBeenCalledTimes(3);
  });
});
