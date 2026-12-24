import "dotenv/config";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import PgBoss from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { QUEUES, queueDefinitions } from "../src/lib/queue";
import { ActiveFullGenerationClaims, createWorkerLifecycle } from "../src/lib/worker-lifecycle";
import type { Flow2ImageProvider } from "../src/lib/flow2/image-provider";
import type { Flow2WorkerDeps } from "../src/lib/flow2/worker-handlers";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-t08-pgboss-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-t08-pgboss";
process.env.GENERATION_PROVIDER = "fake";
process.env.PAYMENT_PROVIDER = "fake";
process.env.AITUNNEL_LIVE = "0";

let db: typeof import("../src/lib/db").db;
const createdOrders: string[] = [];
const schemas: string[] = [];
const bosses: PgBoss[] = [];

function schemaName(): string {
  const schema = `t08_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  schemas.push(schema);
  return schema;
}

async function startBoss(schema: string): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: process.env.DATABASE_URL,
    schema,
    supervise: true,
    schedule: false,
    maintenanceIntervalSeconds: 1,
    pollingIntervalSeconds: 0.5,
    archiveCompletedAfterSeconds: 60,
    archiveFailedAfterSeconds: 60,
  });
  boss.on("error", () => {});
  await boss.start();
  bosses.push(boss);
  return boss;
}

async function makePaidWithCover(pageCount = 1) {
  const flow2 = await import("../src/lib/flow2");
  const order = await db.order.create({
    data: {
      guestToken: `test-t08-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount,
      storyAnswers: { meeting: "В кофейне", likes: "Горы" },
      characters: {
        create: [{
          position: 0,
          name: "Маша",
          role: "Жена",
          description: "Рыжая",
          photoKeys: [],
          sheetKey: null,
        }],
      },
      consents: { create: [{ kind: "photo_processing", textVersion: "2026-12" }] },
    },
  });
  createdOrders.push(order.id);
  await flow2.runFlow2StoryJob(order.id, 1, {
    occasion: "birthday",
    styleId: "manga",
    pageCount,
    locale: "ru",
    heroes: [{ name: "Маша", role: "Жена", description: "Рыжая" }],
    wishes: "История о любви",
  }, { providers: [new flow2.FakeFlow2StoryProvider("gemini-helium")] });
  const cover = await flow2.runFlow2CoverJob(order.id, {
    providers: [new flow2.FakeFlow2ImageProvider("gpt-image-2.6-sunburst")],
  });
  await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });
  return { order, revision: cover.revision };
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
}, 30_000);

afterAll(async () => {
  for (const boss of bosses.reverse()) {
    await boss.stop({ graceful: false, timeout: 1000, wait: true }).catch(() => {});
  }
  for (const schema of schemas.reverse()) {
    if (!/^t08_\d+_\d+_[a-z0-9]+$/.test(schema)) throw new Error("Unsafe test schema");
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  }
  for (const id of createdOrders) {
    await db.adminEvent.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.page.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
}, 30_000);

describe("T-08 real pg-boss v10 behavior", () => {
  it("expires an active job after the configured short lease", async () => {
    const boss = await startBoss(schemaName());
    const queue = "t08.expire";
    await boss.createQueue(queue, { name: queue, expireInSeconds: 1, retryLimit: 0 });
    let signalStarted!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await boss.work(queue, async () => {
      signalStarted();
      await gate;
    });

    const jobId = await boss.send(queue, { test: true }, { expireInSeconds: 1, retryLimit: 0 });
    await started;
    try {
      await expect.poll(async () => (await boss.getJobById(queue, jobId!))?.state, {
        timeout: 12_000,
        interval: 200,
      }).toBe("failed");
    } finally {
      release();
    }
    await boss.stop({ graceful: true, timeout: 1000, wait: true });
  }, 20_000);

  it("lets an active full job finish within the graceful timeout", async () => {
    const boss = await startBoss(schemaName());
    for (const { name, ...options } of queueDefinitions({
      storySeconds: 60,
      coverSeconds: 60,
      fullBaseSeconds: 60,
      fullPerPageSeconds: 60,
    })) {
      await boss.createQueue(name, { name, ...options });
    }
    const { order, revision } = await makePaidWithCover(1);
    const activeFullClaims = new ActiveFullGenerationClaims();
    let signalProvider!: () => void;
    let releaseProvider!: () => void;
    const providerStarted = new Promise<void>((resolve) => { signalProvider = resolve; });
    const providerGate = new Promise<void>((resolve) => { releaseProvider = resolve; });
    const { FakeFlow2ImageProvider } = await import("../src/lib/flow2/image-provider");
    const fake = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = fake.generate.bind(fake);
    const provider: Flow2ImageProvider = {
      modelId: fake.modelId,
      generate: async (input) => {
        signalProvider();
        await providerGate;
        return originalGenerate(input);
      },
    };
    const { runFlow2FullJob } = await import("../src/lib/flow2/full-job");
    let fullRun: ReturnType<typeof runFlow2FullJob> | undefined;
    const deps: Flow2WorkerDeps = {
      db,
      runStory: vi.fn(),
      runCover: vi.fn(),
      runFull: (orderId, revisionNumber, options) => {
        fullRun = runFlow2FullJob(orderId, revisionNumber, { ...options, provider });
        return fullRun;
      },
      createProviders: vi.fn(),
    };
    const { registerFlow2Handlers } = await import("../src/lib/flow2/worker-handlers");
    await registerFlow2Handlers(boss, deps, { activeFullClaims });
    await boss.send(QUEUES.fullBook, {
      orderId: order.id,
      revision,
      mode: "start",
      flowVersion: 2,
      pageCount: 1,
    }, { singletonKey: `full:${order.id}:${revision}:start`, retryLimit: 0, expireInSeconds: 120 });
    await providerStarted;

    const lifecycle = createWorkerLifecycle({
      boss,
      controllers: [],
      activeFullClaims,
      shutdownTimeoutMs: 5000,
    });
    const stopping = lifecycle.stop();
    releaseProvider();

    await expect(stopping).resolves.toEqual({ timedOut: false, interrupted: 0 });
    expect(fullRun).toBeDefined();
    await expect(fullRun!).resolves.toMatchObject({ status: "ready" });
    expect(activeFullClaims.snapshot()).toEqual([]);
    expect(await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    })).toMatchObject({ status: "ready", lockedBy: null, lockedUntil: null });
  }, 20_000);

  it("marks a timed-out active full revision interrupted and explicitly resumable", async () => {
    const boss = await startBoss(schemaName());
    for (const { name, ...options } of queueDefinitions({
      storySeconds: 60,
      coverSeconds: 60,
      fullBaseSeconds: 60,
      fullPerPageSeconds: 60,
    })) {
      await boss.createQueue(name, { name, ...options });
    }
    const { order, revision } = await makePaidWithCover(1);
    const activeFullClaims = new ActiveFullGenerationClaims();
    let signalProvider!: () => void;
    let releaseProvider!: () => void;
    const providerStarted = new Promise<void>((resolve) => { signalProvider = resolve; });
    const providerGate = new Promise<void>((resolve) => { releaseProvider = resolve; });
    const fake = new (await import("../src/lib/flow2/image-provider")).FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = fake.generate.bind(fake);
    const provider: Flow2ImageProvider = {
      modelId: fake.modelId,
      generate: async (input) => {
        signalProvider();
        await providerGate;
        return originalGenerate(input);
      },
    };
    const { runFlow2FullJob } = await import("../src/lib/flow2/full-job");
    let fullRun: ReturnType<typeof runFlow2FullJob> | undefined;
    const deps: Flow2WorkerDeps = {
      db,
      runStory: vi.fn(),
      runCover: vi.fn(),
      runFull: (orderId, revisionNumber, options) => {
        fullRun = runFlow2FullJob(orderId, revisionNumber, { ...options, provider });
        return fullRun;
      },
      createProviders: vi.fn(),
    };
    const { registerFlow2Handlers } = await import("../src/lib/flow2/worker-handlers");
    await registerFlow2Handlers(boss, deps, { activeFullClaims });
    await boss.send(QUEUES.fullBook, {
      orderId: order.id,
      revision,
      mode: "start",
      flowVersion: 2,
      pageCount: 1,
    }, { singletonKey: `full:${order.id}:${revision}:start`, retryLimit: 0, expireInSeconds: 120 });
    await providerStarted;

    const controller = { stop: vi.fn().mockResolvedValue(undefined) };
    const lifecycle = createWorkerLifecycle({
      boss,
      controllers: [controller],
      activeFullClaims,
      shutdownTimeoutMs: 1000,
    });
    let stopResult;
    try {
      stopResult = await lifecycle.stop();

      expect(stopResult).toEqual({ timedOut: true, interrupted: 1 });
      const stored = await db.comicRevision.findUniqueOrThrow({
        where: { orderId_revision: { orderId: order.id, revision } },
      });
      expect(stored).toMatchObject({
        status: "interrupted",
        errorReason: "worker_shutdown_timeout",
        lockedBy: null,
        lockedUntil: null,
      });
      const { resumeFullComic } = await import("../src/lib/flow2/recovery");
      const enqueue = vi.fn().mockResolvedValue("manual-resume-after-shutdown");
      await expect(resumeFullComic(order.id, { db, enqueue })).resolves.toMatchObject({
        status: "queued",
        jobId: "manual-resume-after-shutdown",
      });
      expect(enqueue).toHaveBeenCalledTimes(1);
      await lifecycle.stop();
      expect(controller.stop).toHaveBeenCalledTimes(1);
    } finally {
      releaseProvider();
    }
    expect(fullRun).toBeDefined();
    await expect(fullRun!).resolves.toMatchObject({ status: "interrupted" });
  }, 20_000);
});
