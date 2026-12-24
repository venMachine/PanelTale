import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Flow2FullJobPayload } from "../src/lib/flow2/full-queue";
import { resumeFullComic } from "../src/lib/flow2/recovery";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-storage-full-job-lease-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-full-job-lease";

let db: typeof import("../src/lib/db").db;
let runFlow2StoryJob: typeof import("../src/lib/flow2").runFlow2StoryJob;
let runFlow2CoverJob: typeof import("../src/lib/flow2").runFlow2CoverJob;
let runFlow2FullJob: typeof import("../src/lib/flow2").runFlow2FullJob;
let FakeFlow2StoryProvider: typeof import("../src/lib/flow2").FakeFlow2StoryProvider;
let FakeFlow2ImageProvider: typeof import("../src/lib/flow2").FakeFlow2ImageProvider;
let handleFull: typeof import("../src/lib/flow2/worker-handlers").handleFull;
let interruptFlow2FullGeneration: typeof import("../src/lib/flow2/full-job").interruptFlow2FullGeneration;

const createdOrders: string[] = [];

async function makePaidWithCover(pageCount = 2) {
  const order = await db.order.create({
    data: {
      guestToken: `test-full-lease-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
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

async function resumeWithoutRegenerating(orderId: string, revision: number) {
  const pagesBefore = await db.page.findMany({
    where: { orderId },
    select: { id: true, number: true, renderKey: true },
    orderBy: { number: "asc" },
  });
  const generationsBefore = await db.generation.count({ where: { orderId } });
  const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
  const enqueue = vi.fn<(payload: Flow2FullJobPayload, options?: { singletonKey?: string }) => Promise<string>>(
    async () => `t20-resume-${orderId}`,
  );

  const resumed = await resumeFullComic(orderId, { db, enqueue });
  expect(resumed).toMatchObject({ status: "queued", orderId, revision, jobId: `t20-resume-${orderId}` });
  expect(enqueue).toHaveBeenCalledTimes(1);
  const payload = enqueue.mock.calls[0]![0];
  expect(payload).toMatchObject({ orderId, revision, mode: "resume", flowVersion: 2 });

  await handleFull(payload, {
    db,
    runFull: (id: string, revisionNumber: number) => runFlow2FullJob(id, revisionNumber, { provider }),
    runStory: vi.fn(),
    runCover: vi.fn(),
    createProviders: vi.fn(),
  } as never);

  expect(provider.calls).toBe(0);
  expect(await db.page.findMany({
    where: { orderId },
    select: { id: true, number: true, renderKey: true },
    orderBy: { number: "asc" },
  })).toEqual(pagesBefore);
  expect(await db.generation.count({ where: { orderId } })).toBe(generationsBefore);
  expect(await db.comicRevision.findUniqueOrThrow({
    where: { orderId_revision: { orderId, revision } },
  })).toMatchObject({ status: "ready", lockedBy: null, lockedUntil: null });
  expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
    status: "READY",
    pdfKey: expect.any(String),
  });
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  const flow2 = await import("../src/lib/flow2");
  runFlow2StoryJob = flow2.runFlow2StoryJob;
  runFlow2CoverJob = flow2.runFlow2CoverJob;
  runFlow2FullJob = flow2.runFlow2FullJob;
  FakeFlow2StoryProvider = flow2.FakeFlow2StoryProvider;
  FakeFlow2ImageProvider = flow2.FakeFlow2ImageProvider;
  ({ handleFull } = await import("../src/lib/flow2/worker-handlers"));
  ({ interruptFlow2FullGeneration } = await import("../src/lib/flow2/full-job"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.setting.deleteMany({ where: { key: `flow2:resume-counter:${id}` } }).catch(() => {});
    await db.adminEvent.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.comicRevision.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.page.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("T-05 full-generation lease", () => {
  it("allows only one provider-call set during a truly concurrent invocation", async () => {
    const { order, revision } = await makePaidWithCover(2);
    const firstProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const secondProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = firstProvider.generate.bind(firstProvider);
    let signalFirstCall!: () => void;
    let releaseFirstCall!: () => void;
    const firstCallEntered = new Promise<void>((resolve) => { signalFirstCall = resolve; });
    const firstCallGate = new Promise<void>((resolve) => { releaseFirstCall = resolve; });
    firstProvider.generate = async (input) => {
      if (input.pageNumber === 1) {
        signalFirstCall();
        await firstCallGate;
      }
      return originalGenerate(input);
    };

    const firstRun = runFlow2FullJob(order.id, revision, { provider: firstProvider });
    await firstCallEntered;
    let secondResult: Awaited<ReturnType<typeof runFlow2FullJob>>;
    try {
      secondResult = await runFlow2FullJob(order.id, revision, { provider: secondProvider });
    } finally {
      releaseFirstCall();
    }
    const firstResult = await firstRun;

    expect(firstResult.status).toBe("ready");
    expect(secondResult.status).toBe("already_running");
    expect(firstProvider.calls).toBe(2);
    expect(secondProvider.calls).toBe(0);
    expect(await db.generation.count({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
    })).toBe(2);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(3);
  });

  it("clears the lease after successful completion", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const result = await runFlow2FullJob(order.id, revision, { provider });

    expect(result.status).toBe("ready");
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("ready");
    expect(storedRevision.lockedBy).toBeNull();
    expect(storedRevision.lockedUntil).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).readyAt).not.toBeNull();
  });

  it("clears the lease after interrupted completion", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst", { failMode: "error" });

    const result = await runFlow2FullJob(order.id, revision, { provider });

    expect(result.status).toBe("interrupted");
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("interrupted");
    expect(storedRevision.lockedBy).toBeNull();
    expect(storedRevision.lockedUntil).toBeNull();
  });

  it("handleFull surfaces both generation and interrupted-persistence failures", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const original = new Error("deterministic full generation failure");
    const persistence = new Error("deterministic interrupted write failure");
    let providerCalled = false;
    const provider = {
      modelId: "gpt-image-2.6-sunburst",
      generate: async () => {
        providerCalled = true;
        throw original;
      },
    };
    const originalTransaction = db.$transaction.bind(db);
    const transactionSpy = vi.spyOn(db, "$transaction").mockImplementation((async (callback: unknown) => {
      if (providerCalled) throw persistence;
      return originalTransaction(callback as never);
    }) as never);

    let rejection: unknown;
    try {
      rejection = await handleFull(
        { orderId: order.id, revision, flowVersion: 2 },
        {
          db,
          runFull: (orderId: string, revisionNumber: number) => runFlow2FullJob(orderId, revisionNumber, { provider }),
          runStory: vi.fn(),
          runCover: vi.fn(),
          createProviders: vi.fn(),
        } as never,
      ).then(() => null, (error: unknown) => error);
    } finally {
      transactionSpy.mockRestore();
    }

    expect(rejection).toBeInstanceOf(AggregateError);
    expect((rejection as AggregateError).errors).toEqual([original, persistence]);
  });

  it("surfaces both generation and last-success read failures", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const original = new Error("deterministic generation failure before rejected read");
    const readFailure = new Error("deterministic last-success read failure");
    const provider = {
      modelId: "gpt-image-2.6-sunburst",
      generate: async () => { throw original; },
    };
    const originalRead = db.comicRevision.findUniqueOrThrow.bind(db.comicRevision);
    let readCalls = 0;
    const readSpy = vi.spyOn(db.comicRevision, "findUniqueOrThrow").mockImplementation((async (args: unknown) => {
      readCalls += 1;
      if (readCalls === 2) throw readFailure;
      return originalRead(args as never);
    }) as never);

    let rejection: unknown;
    try {
      rejection = await runFlow2FullJob(order.id, revision, { provider })
        .then(() => null, (error: unknown) => error);
    } finally {
      readSpy.mockRestore();
    }

    expect(readCalls).toBe(2);
    expect(rejection).toBeInstanceOf(AggregateError);
    expect((rejection as AggregateError).errors).toEqual([original, readFailure]);
  });

  it("preserves generated pages and omits a next page when PDF finalization fails", async () => {
    const { order, revision } = await makePaidWithCover(2);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const { keys, storage } = await import("../src/lib/storage");
    const store = storage();
    const originalGet = store.get.bind(store);
    const pdfKey = keys.pdf(order.id, "digital");
    const getSpy = vi.spyOn(store, "get").mockImplementation(async (key) => {
      if (key === pdfKey) throw new Error("deterministic PDF failure");
      return originalGet(key);
    });

    let result: Awaited<ReturnType<typeof runFlow2FullJob>>;
    try {
      result = await runFlow2FullJob(order.id, revision, { provider });
    } finally {
      getSpy.mockRestore();
    }

    expect(result.status).toBe("interrupted");
    expect(result.pageNumber).toBeUndefined();
    expect(result.reason).toContain("deterministic PDF failure");
    expect(result.reason).toContain("stage=pdf");
    expect(provider.calls).toBe(2);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(3);
    expect(await db.generation.count({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
    })).toBe(2);
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("interrupted");
    expect(storedRevision.lastSuccessPage).toBe(2);
    expect(storedRevision.errorReason).toContain("deterministic PDF failure");
    expect(storedRevision.errorReason).toContain("stage=pdf");

    await resumeWithoutRegenerating(order.id, revision);
  });

  it("preserves generated pages and omits a next page when photo cleanup fails", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalTransaction = db.$transaction.bind(db);
    const cleanupSpy = vi.spyOn(db, "$transaction").mockImplementation((async (callback: unknown) => {
      if (typeof callback !== "function") return originalTransaction(callback as never);
      return originalTransaction(async (tx: Prisma.TransactionClient) => {
        const character = new Proxy(tx.character, {
          get(target, property, receiver) {
            if (property !== "findMany") return Reflect.get(target, property, receiver);
            return async (args: Prisma.CharacterFindManyArgs) => {
              if (args.select && "photosDeletedAt" in args.select) {
                throw new Error("deterministic cleanup failure");
              }
              return target.findMany(args);
            };
          },
        });
        const proxied = new Proxy(tx, {
          get(target, property, receiver) {
            return property === "character" ? character : Reflect.get(target, property, receiver);
          },
        });
        return (callback as (transaction: Prisma.TransactionClient) => unknown)(proxied);
      });
    }) as never);

    let result: Awaited<ReturnType<typeof runFlow2FullJob>>;
    try {
      result = await runFlow2FullJob(order.id, revision, { provider });
    } finally {
      cleanupSpy.mockRestore();
    }

    expect(result.status).toBe("interrupted");
    expect(result.pageNumber).toBeUndefined();
    expect(result.reason).toContain("deterministic cleanup failure");
    expect(result.reason).toContain("stage=cleanup");
    expect(provider.calls).toBe(1);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(2);
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("interrupted");
    expect(storedRevision.lastSuccessPage).toBe(1);
    expect(storedRevision.errorReason).toContain("stage=cleanup");

    await resumeWithoutRegenerating(order.id, revision);
  });

  it("keeps READY-transaction failure in finalization without inventing a next page", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const readyFailure = new Error("deterministic READY transaction failure");
    const originalTransaction = db.$transaction.bind(db);
    const transactionSpy = vi.spyOn(db, "$transaction").mockImplementation((async (callback: unknown) => {
      if (typeof callback !== "function") return originalTransaction(callback as never);
      return originalTransaction(async (tx: Prisma.TransactionClient) => {
        const comicRevision = new Proxy(tx.comicRevision, {
          get(target, property, receiver) {
            if (property !== "updateMany") return Reflect.get(target, property, receiver);
            return async (args: Prisma.ComicRevisionUpdateManyArgs) => {
              if (args.data.status === "ready") throw readyFailure;
              return target.updateMany(args);
            };
          },
        });
        const wrappedTx = new Proxy(tx, {
          get(target, property, receiver) {
            if (property === "comicRevision") return comicRevision;
            return Reflect.get(target, property, receiver);
          },
        });
        return (callback as (tx: Prisma.TransactionClient) => Promise<unknown>)(wrappedTx);
      });
    }) as never);

    let result: Awaited<ReturnType<typeof runFlow2FullJob>>;
    try {
      result = await runFlow2FullJob(order.id, revision, { provider });
    } finally {
      transactionSpy.mockRestore();
    }

    expect(result.status).toBe("interrupted");
    expect(result.pageNumber).toBeUndefined();
    expect(result.reason).toContain("deterministic READY transaction failure");
    expect(result.reason).toContain("stage=finalize");
    expect(provider.calls).toBe(1);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(2);
    expect(await db.generation.count({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
    })).toBe(1);
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("interrupted");
    expect(storedRevision.lastSuccessPage).toBe(1);
    expect(storedRevision.errorReason).toContain("stage=finalize");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");

    await resumeWithoutRegenerating(order.id, revision);
  });

  it("clears a claimed lease when post-claim provider setup fails and allows retry", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const previousGenerationProvider = process.env.GENERATION_PROVIDER;
    const previousLive = process.env.AITUNNEL_LIVE;
    process.env.GENERATION_PROVIDER = "aitunnel";
    process.env.AITUNNEL_LIVE = "0";

    let result: Awaited<ReturnType<typeof runFlow2FullJob>>;
    try {
      result = await runFlow2FullJob(order.id, revision);
    } finally {
      if (previousGenerationProvider === undefined) delete process.env.GENERATION_PROVIDER;
      else process.env.GENERATION_PROVIDER = previousGenerationProvider;
      if (previousLive === undefined) delete process.env.AITUNNEL_LIVE;
      else process.env.AITUNNEL_LIVE = previousLive;
    }

    expect(result.status).toBe("interrupted");
    expect(result.reason).toContain("AITUNNEL_LIVE");
    const interruptedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(interruptedRevision.status).toBe("interrupted");
    expect(interruptedRevision.lockedBy).toBeNull();
    expect(interruptedRevision.lockedUntil).toBeNull();

    const retryProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const retry = await runFlow2FullJob(order.id, revision, { provider: retryProvider });
    expect(retry.status).toBe("ready");
    expect(retryProvider.calls).toBe(1);
  });

  it("claims an expired running lease and resumes at the first missing page", async () => {
    const { order, revision } = await makePaidWithCover(3);
    const interruptedProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = interruptedProvider.generate.bind(interruptedProvider);
    interruptedProvider.generate = async (input) => {
      if (input.pageNumber === 2) {
        await originalGenerate(input);
        throw new Error("stop after page 1");
      }
      return originalGenerate(input);
    };
    const interrupted = await runFlow2FullJob(order.id, revision, { provider: interruptedProvider });
    expect(interrupted.status).toBe("interrupted");
    expect(interruptedProvider.calls).toBe(2);

    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: {
        status: "running",
        lockedBy: "stale-owner",
        lockedUntil: new Date("2020-01-01T00:00:00.000Z"),
      },
    });
    const replacementProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const replacement = await runFlow2FullJob(order.id, revision, { provider: replacementProvider });

    expect(replacement.status).toBe("ready");
    expect(replacementProvider.calls).toBe(2);
    expect(replacementProvider.inputs.map((input) => input.pageNumber)).toEqual([2, 3]);
    expect(await db.generation.count({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
    })).toBe(3);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(4);
  });

  it("refreshes the lease before every image-provider call", async () => {
    const { order, revision } = await makePaidWithCover(2);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = provider.generate.bind(provider);
    const observedLeaseExpirations: number[] = [];
    provider.generate = async (input) => {
      const current = await db.comicRevision.findUniqueOrThrow({
        where: { orderId_revision: { orderId: order.id, revision } },
      });
      observedLeaseExpirations.push(current.lockedUntil?.getTime() ?? 0);
      return originalGenerate(input);
    };

    const result = await runFlow2FullJob(order.id, revision, { provider });

    expect(result.status).toBe("ready");
    expect(provider.calls).toBe(2);
    expect(observedLeaseExpirations).toHaveLength(2);
    expect(observedLeaseExpirations[0]).toBeGreaterThan(Date.now());
    expect(observedLeaseExpirations[1]!).toBeGreaterThan(observedLeaseExpirations[0]!);
  });

  it("stops before a paid call when the lease is no longer valid", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");

    const result = await runFlow2FullJob(order.id, revision, { provider, leaseTtlMs: -1 });

    expect(result.status).toBe("interrupted");
    expect(result.reason).toContain("lease");
    expect(provider.calls).toBe(0);
    expect(await db.generation.count({
      where: { orderId: order.id, kind: "PANEL" },
    })).toBe(0);
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.lockedBy).toBeNull();
    expect(storedRevision.lockedUntil).toBeNull();
  });

  it("skips a page that appears before a retry provider call", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    let reviewCalls = 0;
    const vlmReviewer = {
      review: async () => {
        reviewCalls += 1;
        if (reviewCalls === 1) {
          await db.$transaction([
            db.page.create({
              data: {
                orderId: order.id,
                number: 1,
                layoutId: "flow2",
                locked: false,
                renderKey: `orders/${order.id}/full/r${revision}/page-1.png`,
              },
            }),
            db.generation.create({
              data: {
                orderId: order.id,
                kind: "PANEL",
                model: provider.modelId,
                status: "SUCCEEDED",
                finishedAt: new Date(),
                requestMeta: { revision, pageNumber: 1, requestId: "concurrent-page" },
              },
            }),
          ]);
        }
        return {
          result: { pass: reviewCalls > 1, issues: reviewCalls === 1 ? ["retry"] : [], reason: "" },
          requestId: `review-${reviewCalls}`,
          costRub: null,
        };
      },
    };

    const result = await runFlow2FullJob(order.id, revision, { provider, vlmReviewer });

    expect(result.status).toBe("ready");
    expect(provider.calls).toBe(1);
    expect(reviewCalls).toBe(1);
    const panelAttempts = await db.generation.findMany({
      where: { orderId: order.id, kind: "PANEL", status: "SUCCEEDED" },
      select: { status: true, costRub: true },
    });
    expect(panelAttempts).toHaveLength(2);
    expect(panelAttempts.map((attempt) => attempt.costRub === null ? null : Number(attempt.costRub))).toEqual([null, 0]);
    expect(await db.page.count({ where: { orderId: order.id } })).toBe(2);
  });

  it("does not let a failed old owner clear a replacement lease", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = provider.generate.bind(provider);
    let signalProviderCall!: () => void;
    let releaseProviderCall!: () => void;
    const providerCallEntered = new Promise<void>((resolve) => { signalProviderCall = resolve; });
    const providerCallGate = new Promise<void>((resolve) => { releaseProviderCall = resolve; });
    provider.generate = async (input) => {
      await originalGenerate(input);
      signalProviderCall();
      await providerCallGate;
      throw new Error("old owner failed");
    };

    const oldRun = runFlow2FullJob(order.id, revision, { provider });
    await providerCallEntered;
    const replacementExpiry = new Date(Date.now() + 60_000);
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "replacement-owner", lockedUntil: replacementExpiry },
    });
    releaseProviderCall();
    const result = await oldRun;

    expect(result.status).toBe("interrupted");
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("running");
    expect(storedRevision.lockedBy).toBe("replacement-owner");
    expect(storedRevision.lockedUntil).toEqual(replacementExpiry);
    const oldOwnerAttempt = await db.generation.findFirstOrThrow({
      where: { orderId: order.id, kind: "PANEL" },
    });
    expect(oldOwnerAttempt.status).toBe("FAILED");
    expect(oldOwnerAttempt.costRub).toBeNull();
  });

  it("rejects ready completion when the lease expires during PDF finalization", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const { keys, storage } = await import("../src/lib/storage");
    const store = storage();
    const originalGet = store.get.bind(store);
    const pdfKey = keys.pdf(order.id, "digital");
    const getSpy = vi.spyOn(store, "get").mockImplementation(async (key) => {
      const value = await originalGet(key);
      if (key === pdfKey) {
        await db.comicRevision.update({
          where: { orderId_revision: { orderId: order.id, revision } },
          data: { lockedUntil: new Date(Date.now() - 1_000) },
        });
      }
      return value;
    });

    let result: Awaited<ReturnType<typeof runFlow2FullJob>>;
    try {
      result = await runFlow2FullJob(order.id, revision, { provider });
    } finally {
      getSpy.mockRestore();
    }

    expect(result.status).toBe("interrupted");
    expect(result.reason).toContain("lease");
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("interrupted");
    expect(storedRevision.lockedBy).toBeNull();
    expect(storedRevision.lockedUntil).toBeNull();
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
  });

  it("does not let a successful old owner finish with a replacement lease", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = provider.generate.bind(provider);
    let signalProviderCall!: () => void;
    let releaseProviderCall!: () => void;
    const providerCallEntered = new Promise<void>((resolve) => { signalProviderCall = resolve; });
    const providerCallGate = new Promise<void>((resolve) => { releaseProviderCall = resolve; });
    provider.generate = async (input) => {
      const artifact = await originalGenerate(input);
      signalProviderCall();
      await providerCallGate;
      return artifact;
    };

    const oldRun = runFlow2FullJob(order.id, revision, { provider });
    await providerCallEntered;
    const replacementExpiry = new Date(Date.now() + 60_000);
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "replacement-owner", lockedUntil: replacementExpiry },
    });
    releaseProviderCall();
    const result = await oldRun;

    expect(result.status).toBe("interrupted");
    expect(result.reason).toContain("lease");
    const storedRevision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(storedRevision.status).toBe("running");
    expect(storedRevision.lockedBy).toBe("replacement-owner");
    expect(storedRevision.lockedUntil).toEqual(replacementExpiry);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
    const oldOwnerAttempt = await db.generation.findFirstOrThrow({
      where: { orderId: order.id, kind: "PANEL" },
    });
    expect(oldOwnerAttempt.status).toBe("SUCCEEDED");
    expect(oldOwnerAttempt.costRub).toBeNull();
  });
});

describe("T-08 owner-safe full-generation shutdown", () => {
  it("awaits a rejected post-claim shutdown path before any paid provider call", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const shutdownFailure = new Error("late-claim shutdown interruption failed");
    const rejectedPostClaim = Promise.reject(shutdownFailure);
    void rejectedPostClaim.catch(() => {});

    const result = await runFlow2FullJob(order.id, revision, {
      provider,
      onClaim: () => rejectedPostClaim,
    });

    expect(result).toMatchObject({ status: "interrupted" });
    expect(result.reason).toContain("late-claim shutdown interruption failed");
    expect(provider.calls).toBe(0);
    expect(await db.generation.count({
      where: { orderId: order.id, kind: "PANEL" },
    })).toBe(0);
    expect(await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    })).toMatchObject({ status: "interrupted", lockedBy: null, lockedUntil: null });
  });

  it("reports the claimed owner token to the worker lifecycle", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const onClaim = vi.fn();

    const result = await runFlow2FullJob(order.id, revision, {
      provider: new FakeFlow2ImageProvider("gpt-image-2.6-sunburst"),
      onClaim,
    });

    expect(result.status).toBe("ready");
    expect(onClaim).toHaveBeenCalledWith({
      orderId: order.id,
      revision,
      ownerToken: expect.any(String),
    });
  });

  it("interrupts only the claimed owner and leaves an explicitly resumable revision", async () => {
    const { order, revision } = await makePaidWithCover(1);
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "shutdown-owner", lockedUntil: new Date(Date.now() + 60_000) },
    });

    await expect(interruptFlow2FullGeneration({
      orderId: order.id,
      revision,
      ownerToken: "shutdown-owner",
    }, "worker_shutdown_timeout")).resolves.toBe(true);

    const stored = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(stored).toMatchObject({
      status: "interrupted",
      errorReason: "worker_shutdown_timeout",
      lockedBy: null,
      lockedUntil: null,
    });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");

    const { resumeFullComic } = await import("../src/lib/flow2/recovery");
    const enqueue = vi.fn().mockResolvedValue("explicit-resume-job");
    await expect(resumeFullComic(order.id, { db, enqueue })).resolves.toMatchObject({
      status: "queued",
      jobId: "explicit-resume-job",
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("does not clobber a fresh replacement lease or its revision state", async () => {
    const { order, revision } = await makePaidWithCover(1);
    const replacementExpiry = new Date(Date.now() + 60_000);
    await db.comicRevision.update({
      where: { orderId_revision: { orderId: order.id, revision } },
      data: { status: "running", lockedBy: "replacement-owner", lockedUntil: replacementExpiry },
    });

    await expect(interruptFlow2FullGeneration({
      orderId: order.id,
      revision,
      ownerToken: "old-shutdown-owner",
    }, "worker_shutdown_timeout")).resolves.toBe(false);

    const stored = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision } },
    });
    expect(stored.status).toBe("running");
    expect(stored.lockedBy).toBe("replacement-owner");
    expect(stored.lockedUntil).toEqual(replacementExpiry);
    expect(stored.errorReason).not.toBe("worker_shutdown_timeout");
  });
});
