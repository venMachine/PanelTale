import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resumeFullComic, reconcileStaleOrders, startStaleOrderReconciliation, STALE_FULL_REASON } from "../src/lib/flow2/recovery";
import { handleFull } from "../src/lib/flow2/worker-handlers";
import type { Flow2FullJobPayload } from "../src/lib/flow2/full-queue";
import { db } from "../src/lib/db";
import {
  FakeFlow2ImageProvider,
  FakeFlow2StoryProvider,
  runFlow2CoverJob,
  runFlow2FullJob,
  runFlow2StoryJob,
} from "../src/lib/flow2";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-flow2-recovery-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-flow2-recovery";
process.env.GENERATION_PROVIDER = "fake";
process.env.PAYMENT_PROVIDER = "fake";
process.env.AITUNNEL_LIVE = "0";

const createdOrders: string[] = [];
const createdJobIds: string[] = [];

async function insertLiveResumeJob(orderId: string, revision: number) {
  const [job] = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO pgboss.job (name, data, state)
    VALUES (
      'book.full',
      ${JSON.stringify({ orderId, revision, mode: "resume", flowVersion: 2 })}::jsonb,
      'created'::pgboss.job_state
    )
    RETURNING id
  `;
  createdJobIds.push(job!.id);
  return job!.id;
}

async function makePaidWithCover(pageCount = 3) {
  const order = await db.order.create({
    data: {
      guestToken: `test-recovery-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: {
        create: [{ position: 0, name: "Маша", role: "Жена", description: "Рыжая", photoKeys: [] }],
      },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  await runFlow2StoryJob(order.id, 1, {
    occasion: "birthday",
    styleId: "manga",
    pageCount,
    locale: "ru",
    heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
    wishes: "История о любви",
  }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
  const cover = await runFlow2CoverJob(order.id, {
    providers: [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")],
  });
  await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });
  return { order, revision: cover.revision };
}

async function interruptAfterFirstPage(orderId: string, revision: number) {
  const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
  const originalGenerate = provider.generate.bind(provider);
  provider.generate = async (input) => {
    if (input.pageNumber === 2) throw new Error("deterministic interruption");
    return originalGenerate(input);
  };
  const result = await runFlow2FullJob(orderId, revision, { provider });
  expect(result.status).toBe("interrupted");
}

beforeAll(async () => {
  await db.$queryRaw`SELECT 1`;
});

afterAll(async () => {
  for (const id of createdJobIds) {
    await db.$executeRaw`DELETE FROM pgboss.job WHERE id = ${id}::uuid`.catch(() => {});
  }
  for (const orderId of createdOrders) {
    await db.setting.deleteMany({ where: { key: `flow2:resume-counter:${orderId}` } }).catch(() => {});
    await db.adminEvent.deleteMany({ where: { orderId } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId } }).catch(() => {});
    await db.page.deleteMany({ where: { orderId } }).catch(() => {});
    await db.order.delete({ where: { id: orderId } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("T-07 explicit resume", () => {
  it("enqueues an interrupted revision and finishes only missing pages through READY", async () => {
    const { order, revision } = await makePaidWithCover(3);
    await interruptAfterFirstPage(order.id, revision);
    const enqueue = vi.fn<(payload: Flow2FullJobPayload, options?: { singletonKey?: string }) => Promise<string>>(async () => "resume-job-1");

    const resumed = await resumeFullComic(order.id, { db, enqueue });

    expect(resumed).toMatchObject({ status: "queued", revision, jobId: "resume-job-1" });
    expect(enqueue).toHaveBeenCalledTimes(1);
    const payload = enqueue.mock.calls[0]![0];
    expect(payload).toEqual({ orderId: order.id, revision, mode: "resume", flowVersion: 2, pageCount: 3 });

    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    await handleFull(payload, {
      db,
      runFull: (orderId: string, revisionNumber: number) => runFlow2FullJob(orderId, revisionNumber, { provider }),
      runStory: vi.fn(),
      runCover: vi.fn(),
      createProviders: vi.fn(),
    } as never);

    expect(provider.inputs.map((input) => input.pageNumber)).toEqual([2, 3]);
    expect(provider.calls).toBe(2);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(4);
    const completedPages = await db.page.findMany({
      where: { orderId: order.id },
      select: { id: true, number: true, layoutId: true, locked: true, renderKey: true },
      orderBy: { number: "asc" },
    });

    const reconciled = await reconcileStaleOrders({ db, orderIds: [order.id] });

    expect(reconciled.interruptedOrderIds).not.toContain(order.id);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
    expect((await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    })).status).toBe("ready");
    expect(await db.page.findMany({
      where: { orderId: order.id },
      select: { id: true, number: true, layoutId: true, locked: true, renderKey: true },
      orderBy: { number: "asc" },
    })).toEqual(completedPages);
  });

  it("returns the existing live job instead of enqueueing a duplicate resume", async () => {
    const { order, revision } = await makePaidWithCover(2);
    await interruptAfterFirstPage(order.id, revision);
    const enqueue = vi.fn(async () => insertLiveResumeJob(order.id, revision));

    const first = await resumeFullComic(order.id, { db, enqueue });
    const repeated = await resumeFullComic(order.id, { db, enqueue });

    expect(first.status).toBe("queued");
    expect(repeated).toEqual({ status: "already_queued", orderId: order.id, revision, jobId: first.jobId });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM pgboss.job
      WHERE name = 'book.full' AND state IN ('created', 'retry', 'active') AND data->>'orderId' = ${order.id}
    `).toEqual([{ count: BigInt(1) }]);
  });

  it("serializes concurrent resumes and keeps one live job", async () => {
    const { order, revision } = await makePaidWithCover(2);
    await interruptAfterFirstPage(order.id, revision);
    const enqueue = vi.fn(async () => insertLiveResumeJob(order.id, revision));

    const results = await Promise.all([
      resumeFullComic(order.id, { db, enqueue }),
      resumeFullComic(order.id, { db, enqueue }),
    ]);

    expect(results.map(result => result.status).sort()).toEqual(["already_queued", "queued"]);
    expect(results[1]!.jobId).toBe(results[0]!.jobId);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM pgboss.job
      WHERE name = 'book.full' AND state IN ('created', 'retry', 'active') AND data->>'orderId' = ${order.id}
    `).toEqual([{ count: BigInt(1) }]);
  });

  it("allows a later resume after failure with a distinct persistent singleton key", async () => {
    const { order, revision } = await makePaidWithCover(2);
    await interruptAfterFirstPage(order.id, revision);
    const enqueue = vi.fn<(payload: unknown, options?: { singletonKey?: string }) => Promise<string>>(async () =>
      insertLiveResumeJob(order.id, revision));

    const first = await resumeFullComic(order.id, { db, enqueue });
    await db.$executeRaw`UPDATE pgboss.job SET state = 'failed'::pgboss.job_state WHERE id = ${first.jobId}::uuid`;
    const second = await resumeFullComic(order.id, { db, enqueue });

    expect(second.status).toBe("queued");
    expect(second.jobId).not.toBe(first.jobId);
    expect(enqueue).toHaveBeenCalledTimes(2);
    const firstKey = enqueue.mock.calls[0]![1]?.singletonKey;
    const secondKey = enqueue.mock.calls[1]![1]?.singletonKey;
    expect(firstKey).toContain(`full:${order.id}:${revision}:resume:`);
    expect(secondKey).toContain(`full:${order.id}:${revision}:resume:`);
    expect(secondKey).not.toBe(firstKey);
    const counter = await db.setting.findUniqueOrThrow({ where: { key: `flow2:resume-counter:${order.id}` } });
    expect(counter.value).toBe(2);
  });

  it("uses a new persistent singleton key after enqueue succeeds and the Prisma transaction rolls back", async () => {
    const { order, revision } = await makePaidWithCover(2);
    await interruptAfterFirstPage(order.id, revision);
    const enqueue = vi.fn<(payload: unknown, options?: { singletonKey?: string }) => Promise<string>>(async () => insertLiveResumeJob(order.id, revision));
    const commitError = new Error("injected Prisma commit failure");
    const failingCommitDb = new Proxy(db, {
      get(target, property) {
        if (property === "$transaction") {
          return async (callback: (tx: unknown) => Promise<unknown>) => target.$transaction(async tx => {
            await callback(tx);
            throw commitError;
          });
        }
        return Reflect.get(target, property);
      },
    });

    await expect(resumeFullComic(order.id, { db: failingCommitDb, enqueue })).rejects.toBe(commitError);

    const firstJobId = createdJobIds.at(-1)!;
    await db.$executeRaw`UPDATE pgboss.job SET state = 'failed'::pgboss.job_state WHERE id = ${firstJobId}::uuid`;
    const second = await resumeFullComic(order.id, { db, enqueue });

    expect(second.status).toBe("queued");
    expect(enqueue).toHaveBeenCalledTimes(2);
    const firstKey = enqueue.mock.calls[0]![1]?.singletonKey;
    const secondKey = enqueue.mock.calls[1]![1]?.singletonKey;
    expect(firstKey).toBe(`full:${order.id}:${revision}:resume:1`);
    expect(secondKey).toBe(`full:${order.id}:${revision}:resume:2`);
    expect(secondKey).not.toBe(firstKey);
    const counter = await db.setting.findUniqueOrThrow({ where: { key: `flow2:resume-counter:${order.id}` } });
    expect(counter.value).toBe(2);
  });

  it("rejects resume while a fresh running lease is healthy", async () => {
    const { order, revision } = await makePaidWithCover(1);
    await db.order.update({ where: { id: order.id }, data: { status: "GENERATING" } });
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "healthy-owner", lockedUntil: new Date(Date.now() + 60_000) },
    });
    const enqueue = vi.fn();

    await expect(resumeFullComic(order.id, { db, enqueue })).rejects.toMatchObject({
      name: "ResumeFullComicError",
      statusCode: 409,
      code: "FRESH_LEASE",
    });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("allows resume for the current running revision after its lease expires", async () => {
    const { order, revision } = await makePaidWithCover(1);
    await db.order.update({ where: { id: order.id }, data: { status: "GENERATING" } });
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "expired-owner", lockedUntil: new Date(Date.now() - 1_000) },
    });
    const enqueue = vi.fn(async () => insertLiveResumeJob(order.id, revision));

    const result = await resumeFullComic(order.id, { db, enqueue });

    expect(result).toMatchObject({ status: "queued", revision });
    expect(enqueue).toHaveBeenCalledWith(
      { orderId: order.id, revision, mode: "resume", flowVersion: 2, pageCount: 1 },
      { singletonKey: `full:${order.id}:${revision}:resume:1` },
    );
  });

  it.each(["READY", "PAID", "DRAFT"] as const)("allows resume only for GENERATING, rejects %s", async (status) => {
    const { order, revision } = await makePaidWithCover(2);
    await interruptAfterFirstPage(order.id, revision);
    await db.order.update({ where: { id: order.id }, data: { status } });
    const enqueue = vi.fn();

    await expect(resumeFullComic(order.id, { db, enqueue })).rejects.toMatchObject({
      name: "ResumeFullComicError",
      statusCode: 409,
      code: "INVALID_ORDER_STATUS",
    });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("T-07 revision validation", () => {
  it("rejects a non-positive current revision before enqueueing", async () => {
    const { order, revision } = await makePaidWithCover(1);
    await db.order.update({ where: { id: order.id }, data: { status: "GENERATING" } });
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { revision: 0, status: "running", lockedUntil: new Date(Date.now() - 1_000) },
    });
    const enqueue = vi.fn();

    await expect(resumeFullComic(order.id, { db, enqueue })).rejects.toMatchObject({
      statusCode: 409,
      code: "INVALID_REVISION",
    });
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("T-07 stale-order reconciliation", () => {
  it("backfills a PAID interrupted revision with a reason without enqueueing", async () => {
    const { order, revision } = await makePaidWithCover(2);
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "interrupted", errorReason: null },
    });

    const result = await reconcileStaleOrders({ db, orderIds: [order.id] });

    expect(result.interruptedOrderIds).toContain(order.id);
    expect(await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    })).toMatchObject({ status: "interrupted", errorReason: STALE_FULL_REASON });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
    expect(await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = 'book.full' AND data->>'orderId' = ${order.id}
    `).toEqual([{ count: BigInt(0) }]);
  });

  it("does not clobber a fresh replacement lease", async () => {
    const { order, revision } = await makePaidWithCover(2);
    const lockedUntil = new Date(Date.now() + 60_000);
    await db.order.update({ where: { id: order.id }, data: { status: "GENERATING" } });
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "replacement-owner", lockedUntil },
    });

    const result = await reconcileStaleOrders({ db, orderIds: [order.id] });

    expect(result.interruptedOrderIds).not.toContain(order.id);
    expect(await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    })).toMatchObject({ status: "running", lockedBy: "replacement-owner", lockedUntil });
  });

  it.each(["PAID", "GENERATING"] as const)("marks a stale %s full revision interrupted without enqueueing", async (status) => {
    const { order, revision } = await makePaidWithCover(2);
    await db.order.update({ where: { id: order.id }, data: { status } });
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "stale-owner", lockedUntil: new Date(Date.now() - 60_000) },
    });

    const result = await reconcileStaleOrders({ db, orderIds: [order.id] });

    expect(result.interruptedOrderIds).toContain(order.id);
    const stored = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(stored.status).toBe("interrupted");
    expect(stored.errorReason).toContain("no live book.full job");
    expect(stored.lockedBy).toBeNull();
    expect(stored.lockedUntil).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
    expect(await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = 'book.full' AND data->>'orderId' = ${order.id}
    `).toEqual([{ count: BigInt(0) }]);
  });

  it("marks a cover older than the configured threshold as DRAFT error without requeueing", async () => {
    const { order } = await makePaidWithCover(1);
    const now = new Date("2026-12-21T12:00:00.000Z");
    await db.order.update({
      where: { id: order.id },
      data: {
        status: "PREVIEW_QUEUED",
        previewStep: "cover",
        updatedAt: new Date(now.getTime() - 61_000),
      },
    });

    const result = await reconcileStaleOrders({
      db,
      orderIds: [order.id],
      now: () => now,
      coverStaleAfterMs: 60_000,
    });

    expect(result.staleCoverOrderIds).toContain(order.id);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "DRAFT",
      previewStep: "error",
    });
    expect(await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM pgboss.job WHERE name = 'book.cover' AND data->>'orderId' = ${order.id}
    `).toEqual([{ count: BigInt(0) }]);
  });

  it("leaves a cover inside the configured threshold untouched", async () => {
    const { order } = await makePaidWithCover(1);
    const now = new Date("2026-12-21T12:00:00.000Z");
    await db.order.update({
      where: { id: order.id },
      data: { status: "PREVIEW_QUEUED", previewStep: "cover", updatedAt: new Date(now.getTime() - 59_000) },
    });

    const result = await reconcileStaleOrders({
      db,
      orderIds: [order.id],
      now: () => now,
      coverStaleAfterMs: 60_000,
    });

    expect(result.staleCoverOrderIds).not.toContain(order.id);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "PREVIEW_QUEUED",
      previewStep: "cover",
    });
  });
});

describe("T-07 recovery scheduling", () => {
  it("reconciles at startup, never overlaps ticks, and can be stopped", async () => {
    vi.useFakeTimers();
    try {
      let releaseStartup!: () => void;
      const startupGate = new Promise<void>((resolve) => { releaseStartup = resolve; });
      const run = vi.fn()
        .mockImplementationOnce(() => startupGate)
        .mockResolvedValue(undefined);

      const starting = startStaleOrderReconciliation(run, { intervalMs: 1_000 });
      await vi.advanceTimersByTimeAsync(0);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(run).toHaveBeenCalledTimes(1);

      releaseStartup();
      const controller = await starting;
      await vi.advanceTimersByTimeAsync(1_000);
      expect(run).toHaveBeenCalledTimes(2);
      await controller.stop();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
