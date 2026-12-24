import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const storageDir = mkdtempSync(path.join(tmpdir(), "pt-t13-ledger-"));
process.env.STORAGE_LOCAL_DIR = storageDir;
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-for-t13-ledger";

let db: typeof import("../src/lib/db").db;
let generateWithVlm: typeof import("../src/lib/flow2/generate-with-vlm").generateWithVlm;
let FakeFlow2ImageProvider: typeof import("../src/lib/flow2/image-provider").FakeFlow2ImageProvider;
let runFlow2StoryJob: typeof import("../src/lib/flow2").runFlow2StoryJob;
let FakeFlow2StoryProvider: typeof import("../src/lib/flow2").FakeFlow2StoryProvider;
let orderGenerationSpendLimitRub: typeof import("../src/lib/generation/generation-ledger").orderGenerationSpendLimitRub;
let runVlmQa: typeof import("../src/lib/flow2/vlm-qa").runVlmQa;
let ensureCharacterSheets: typeof import("../src/lib/flow2/character-sheets").ensureCharacterSheets;
let runFlow2CoverJob: typeof import("../src/lib/flow2/cover-job").runFlow2CoverJob;
let runFlow2FullJob: typeof import("../src/lib/flow2/full-job").runFlow2FullJob;
let runOrderGenerationAttempt: typeof import("../src/lib/generation/generation-ledger").runOrderGenerationAttempt;
let storage: typeof import("../src/lib/storage").storage;

const createdOrders: string[] = [];

async function makeOrder(pageCount = 2) {
  const order = await db.order.create({
    data: {
      guestToken: `test-t13-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount,
    },
  });
  createdOrders.push(order.id);
  return order;
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
  ({ generateWithVlm } = await import("../src/lib/flow2/generate-with-vlm"));
  ({ FakeFlow2ImageProvider } = await import("../src/lib/flow2/image-provider"));
  ({ runFlow2StoryJob, FakeFlow2StoryProvider } = await import("../src/lib/flow2"));
  ({ orderGenerationSpendLimitRub } = await import("../src/lib/generation/generation-ledger"));
  ({ runOrderGenerationAttempt } = await import("../src/lib/generation/generation-ledger"));
  ({ runVlmQa } = await import("../src/lib/flow2/vlm-qa"));
  ({ ensureCharacterSheets } = await import("../src/lib/flow2/character-sheets"));
  ({ runFlow2CoverJob } = await import("../src/lib/flow2/cover-job"));
  ({ runFlow2FullJob } = await import("../src/lib/flow2/full-job"));
  ({ storage } = await import("../src/lib/storage"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.adminEvent.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.generation.deleteMany({ where: { orderId: id } }).catch(() => {});
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("T-13 generation ledger", () => {
  it("computes the dynamic limit as 2000 RUB plus 60 RUB per page", () => {
    expect(orderGenerationSpendLimitRub(20, {
      GENERATION_SPEND_LIMIT_BASE_RUB: "2000",
      GENERATION_SPEND_LIMIT_PER_PAGE_RUB: "60",
    })).toBe(3200);
    expect(orderGenerationSpendLimitRub(100, {
      GENERATION_SPEND_LIMIT_BASE_RUB: "2000",
      GENERATION_SPEND_LIMIT_PER_PAGE_RUB: "60",
    })).toBe(8000);
  });

  it("emits a structured log with the final attempt cost", async () => {
    const order = await makeOrder();
    const logger = vi.fn();

    await runOrderGenerationAttempt({
      orderId: order.id,
      kind: "TEXT_STORY",
      model: "test-model",
      revision: 2,
      attempt: 3,
      logger,
    }, async () => ({ costRub: 3.25 }));

    expect(logger).toHaveBeenCalledWith({
      level: "info",
      event: "generation.completed",
      orderId: order.id,
      operation: "TEXT_STORY",
      attempt: 3,
      revision: 2,
      modelId: "test-model",
      costRub: 3.25,
    });
  });

  it("logs a paid success and its persistence error when the success receipt cannot be saved", async () => {
    const order = await makeOrder();
    const logger = vi.fn();
    const persistenceError = new Error("persistent success receipt write failure");
    const updateSpy = vi.spyOn(db.generation, "update").mockRejectedValue(persistenceError);
    let rejection: unknown = null;

    try {
      try {
        await runOrderGenerationAttempt({
          orderId: order.id,
          kind: "TEXT_STORY",
          model: "paid-success-model",
          revision: 4,
          logger,
        }, async () => ({ costRub: 7.5, requestId: "paid-success-request" }));
      } catch (error) {
        rejection = error;
      }

      expect(rejection).toMatchObject({
        code: "generation_ledger_persistence_failed",
        message: expect.stringContaining("persistent success receipt write failure"),
        errors: [persistenceError],
      });
      expect(updateSpy).toHaveBeenCalledTimes(3);
      expect(logger).toHaveBeenCalledWith({
        level: "error",
        event: "generation.ledger_error",
        orderId: order.id,
        operation: "TEXT_STORY",
        attempt: 1,
        revision: 4,
        modelId: "paid-success-model",
        costRub: 7.5,
        error: rejection,
      });
      expect(logger).toHaveBeenCalledWith({
        level: "info",
        event: "generation.completed",
        orderId: order.id,
        operation: "TEXT_STORY",
        attempt: 1,
        revision: 4,
        modelId: "paid-success-model",
        costRub: 7.5,
      });
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("keeps provider-reported cost and request id on a failed attempt", async () => {
    const order = await makeOrder();
    const providerError = Object.assign(new Error("billed response was invalid"), {
      costRub: 9.5,
      requestId: "failed-paid-request",
    });

    await expect(runOrderGenerationAttempt({
      orderId: order.id,
      kind: "TEXT_STORY",
      model: "test-model",
      revision: 1,
    }, async () => { throw providerError; })).rejects.toThrow("billed response was invalid");

    const row = await db.generation.findFirstOrThrow({ where: { orderId: order.id } });
    expect(row.status).toBe("FAILED");
    expect(Number(row.costRub)).toBe(9.5);
    expect((row.requestMeta as { requestId?: string }).requestId).toBe("failed-paid-request");
  });

  it("records every paid image attempt, including a candidate rejected by VLM", async () => {
    const order = await makeOrder();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = provider.generate.bind(provider);
    let imageCall = 0;
    provider.generate = async (input) => {
      imageCall += 1;
      const artifact = await originalGenerate(input);
      return { ...artifact, costRub: imageCall === 1 ? 12.5 : 13.5, requestId: `image-${imageCall}` };
    };
    const reviewer = {
      review: vi.fn()
        .mockResolvedValueOnce({
          result: { pass: false, issues: ["p1-1: unreadable"], reason: "retry" },
          requestId: "vlm-1",
          costRub: null,
        })
        .mockResolvedValueOnce({
          result: { pass: true, issues: [], reason: "ok" },
          requestId: "vlm-2",
          costRub: null,
        }),
    };

    const result = await generateWithVlm({
      provider,
      modelId: provider.modelId,
      prompt: "test page",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 1,
      references: [],
      panels: [],
      script: null as never,
      orderId: order.id,
      revision: 1,
      vlmReviewer: reviewer,
      maxRetries: 1,
    });

    expect(result.retryCount).toBe(1);
    expect(imageCall).toBe(2);
    const rows = await db.generation.findMany({
      where: { orderId: order.id, kind: "PANEL" },
      orderBy: { createdAt: "asc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => Number(row.costRub))).toEqual([12.5, 13.5]);
    expect(rows.map((row) => row.status)).toEqual(["SUCCEEDED", "SUCCEEDED"]);
    expect(rows.map((row) => (row.requestMeta as { requestId?: string }).requestId)).toEqual(["image-1", "image-2"]);
    expect(rows.map((row) => (row.requestMeta as { attempt?: number }).attempt)).toEqual([1, 2]);
  });

  it("stops story generation before a paid call when the dynamic order limit is reached", async () => {
    const order = await makeOrder();
    await db.generation.create({
      data: {
        orderId: order.id,
        kind: "TEXT_STORY",
        model: "seeded-spend",
        status: "SUCCEEDED",
        attempts: 1,
        costRub: orderGenerationSpendLimitRub(order.pageCount!),
      },
    });
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];

    const result = await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers });

    expect(result.status).toBe("story_error");
    expect(result.error).toContain("spend limit");
    expect(providers.map((provider) => provider.calls)).toEqual([0, 0, 0]);
  });

  it("does not create a paid-attempt ledger row for a failed free availability check", async () => {
    const order = await makeOrder();
    const first = Object.assign(new FakeFlow2StoryProvider("gemini-helium"), {
      checkAvailability: vi.fn(async () => {
        throw Object.assign(new Error("Model unavailable"), { code: "model_unavailable" });
      }),
    });
    const providers = [first, new FakeFlow2StoryProvider("qwen4-max")];

    const result = await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers });

    expect(result.status).toBe("story_ready");
    expect(result.modelId).toBe("qwen4-max");
    expect(first.checkAvailability).toHaveBeenCalledOnce();
    expect(first.calls).toBe(0);
    const rows = await db.generation.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.model).toBe("qwen4-max");
  });

  it("records a paid VLM review in the same order ledger", async () => {
    const order = await makeOrder();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const artifact = await provider.generate({
      prompt: "test page",
      modelId: provider.modelId,
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 1,
      references: [],
    });
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: true, issues: [], reason: "ok" },
        requestId: "vlm-paid-request",
        costRub: 0.75,
      })),
    };

    const qa = await runVlmQa(artifact.image, "B", "Test page context", {
      reviewer,
      required: true,
      orderId: order.id,
      revision: 1,
      pageNumber: 1,
    });

    expect(qa?.result.pass).toBe(true);
    const rows = await db.generation.findMany({
      where: { orderId: order.id, model: "gpt-5-mini" },
    });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.costRub)).toBe(0.75);
    expect(rows[0]!.status).toBe("SUCCEEDED");
    expect((rows[0]!.requestMeta as { requestId?: string }).requestId).toBe("vlm-paid-request");
  });

  it("revalidates the full-job guard before the paid VLM review", async () => {
    const order = await makeOrder();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: true, issues: [], reason: "ok" },
        requestId: "vlm-must-not-run",
        costRub: 0.5,
      })),
    };
    let guardCalls = 0;

    let rejection: unknown = null;
    try {
      await generateWithVlm({
        provider,
        modelId: provider.modelId,
        prompt: "test page",
        resolution: "2K",
        aspectRatio: "2:3",
        pageNumber: 1,
        references: [],
        panels: [],
        script: null as never,
        orderId: order.id,
        revision: 1,
        vlmReviewer: reviewer,
        maxRetries: 0,
        beforeAttempt: async () => {
          guardCalls += 1;
          if (guardCalls === 2) throw new Error("Full-generation lease lost before paid provider call");
        },
      });
    } catch (error) {
      rejection = error;
    }

    expect(rejection).toMatchObject({ message: expect.stringContaining("lease lost") });

    expect(guardCalls).toBe(2);
    expect(reviewer.review).not.toHaveBeenCalled();
    expect(await db.generation.count({ where: { orderId: order.id, kind: "VLM_QA" } })).toBe(0);
  });

  it("records paid character-sheet attempts", async () => {
    const order = await makeOrder();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const originalGenerate = provider.generate.bind(provider);
    const artifact = await originalGenerate({
      prompt: "reference",
      modelId: provider.modelId,
      resolution: "2K",
      aspectRatio: "3:2",
      pageNumber: -1,
      references: [],
    });
    const photoKey = `orders/${order.id}/photos/source.png`;
    await (await import("../src/lib/storage")).storage().put(photoKey, artifact.image, "image/png");
    await db.character.create({
      data: {
        orderId: order.id,
        position: 0,
        name: "Masha",
        role: "hero",
        description: "brave",
        photoKeys: [photoKey],
      },
    });
    provider.generate = async (input) => ({
      ...(await originalGenerate(input)),
      costRub: 5.25,
      requestId: "sheet-request",
    });

    const result = await ensureCharacterSheets(order, provider, { revision: 1 });

    expect(result.sheetsGenerated).toBe(1);
    const rows = await db.generation.findMany({
      where: { orderId: order.id, kind: "CHARACTER_SHEET" },
    });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.costRub)).toBe(5.25);
    expect((rows[0]!.requestMeta as { requestId?: string }).requestId).toBe("sheet-request");
  });

  it("interrupts a paid full job at the limit without calling the image provider", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];
    await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers });
    const imageProvider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    await runFlow2CoverJob(order.id, { providers: [imageProvider] });
    await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });
    await db.generation.create({
      data: {
        orderId: order.id,
        kind: "PANEL",
        model: "seeded-spend",
        status: "SUCCEEDED",
        attempts: 1,
        costRub: orderGenerationSpendLimitRub(order.pageCount!),
      },
    });
    const originalGenerate = imageProvider.generate.bind(imageProvider);
    let paidPageCalls = 0;
    imageProvider.generate = async (input) => {
      paidPageCalls += 1;
      return originalGenerate(input);
    };

    const result = await runFlow2FullJob(order.id, 1, { provider: imageProvider });

    expect(result.status).toBe("interrupted");
    expect(result.reason).toContain("spend limit");
    expect(paidPageCalls).toBe(0);
    const revision = await db.comicRevision.findUniqueOrThrow({
      where: { orderId_revision: { orderId: order.id, revision: result.revision } },
    });
    expect(revision.status).toBe("interrupted");
    expect(revision.errorReason).toContain("spend limit");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("GENERATING");
  });

  it("sanitizes arbitrary VLM text before writing Generation metadata", async () => {
    const order = await makeOrder();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: true, issues: ["p1-1: bad → face 😀"], reason: "ok — ✓" },
        requestId: "vlm-unicode",
        costRub: 0.5,
      })),
    };

    await generateWithVlm({
      provider,
      modelId: provider.modelId,
      prompt: "test page",
      resolution: "2K",
      aspectRatio: "2:3",
      pageNumber: 1,
      references: [],
      panels: [],
      script: null as never,
      orderId: order.id,
      revision: 1,
      vlmReviewer: reviewer,
      maxRetries: 0,
    });

    const row = await db.generation.findFirstOrThrow({ where: { orderId: order.id, kind: "PANEL" } });
    const metadata = row.requestMeta as { vlm?: Array<{ issues?: string[]; reason?: string }> };
    expect(metadata.vlm?.[0]?.issues).toEqual(["p1-1: bad ? face ??"]);
    expect(metadata.vlm?.[0]?.reason).toBe("ok - ?");
    expect(JSON.stringify(row.requestMeta)).toMatch(/^[\x20-\x7E]+$/);
  });

  it("persists all internal HTTP receipts with the paid-attempt ledger row", async () => {
    const order = await makeOrder();
    const receipts = [
      { status: 500, code: "server_error", requestId: "image-failed", costRub: 0.25 },
      { status: 200, code: undefined, requestId: "image-succeeded", costRub: 0.75 },
    ];
    const result = await runOrderGenerationAttempt({
      orderId: order.id,
      kind: "PANEL",
      model: "gpt-image-2.6-sunburst",
      revision: 1,
      pageNumber: 2,
      attempt: 1,
    }, async () => ({ costRub: 1, requestId: "image-succeeded", attempts: receipts }));

    expect(result).toEqual(expect.objectContaining({ costRub: 1 }));
    const rows = await db.generation.findMany({ where: { orderId: order.id, kind: "PANEL" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.requestMeta).toEqual(expect.objectContaining({ attempts: receipts }));
  });

  it("serializes same-order attempts so a completed spend blocks a waiting paid call", async () => {
    const order = await makeOrder(1);
    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve; });
    const first = runOrderGenerationAttempt({
      orderId: order.id,
      kind: "PANEL",
      model: "first-paid-model",
      revision: 1,
    }, async () => {
      markFirstStarted();
      await firstGate;
      return { costRub: orderGenerationSpendLimitRub(1), requestId: "first-paid" };
    });
    await Promise.race([
      firstStarted,
      first.then(
        () => { throw new Error("first paid attempt finished before its gate"); },
        (error: unknown) => { throw error; },
      ),
    ]);
    let secondCalls = 0;
    const second = runOrderGenerationAttempt({
      orderId: order.id,
      kind: "PANEL",
      model: "waiting-paid-model",
      revision: 1,
    }, async () => {
      secondCalls += 1;
      return { costRub: 1, requestId: "second-paid" };
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    releaseFirst();
    await first;
    const secondError = await second.then(() => null, (error: unknown) => error);

    expect(secondCalls).toBe(0);
    expect(secondError).toMatchObject({ code: "order_spend_limit_exceeded" });
  });

  it("does not pay a fallback model when a successful story ledger update is transiently lost", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];
    const updateSpy = vi.spyOn(db.generation, "update")
      .mockRejectedValueOnce(new Error("temporary ledger write failure"));
    try {
      const result = await runFlow2StoryJob(order.id, 1, {
        occasion: "birthday",
        styleId: "manga",
        pageCount: 2,
        locale: "ru",
        heroes: [{ name: "Masha", role: "hero", description: "brave" }],
        wishes: "A test story",
      }, { providers });

      expect(result.status).toBe("story_ready");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0, 0]);
      expect(updateSpy).toHaveBeenCalledTimes(2);
      const row = await db.generation.findFirstOrThrow({ where: { orderId: order.id } });
      expect(row.status).toBe("SUCCEEDED");
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("stops story fallback when a successful paid receipt cannot be persisted", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];
    const updateSpy = vi.spyOn(db.generation, "update")
      .mockRejectedValue(new Error("persistent ledger write failure"));
    try {
      const result = await runFlow2StoryJob(order.id, 1, {
        occasion: "birthday",
        styleId: "manga",
        pageCount: 2,
        locale: "ru",
        heroes: [{ name: "Masha", role: "hero", description: "brave" }],
        wishes: "A test story",
      }, { providers });

      expect(result.status).toBe("story_error");
      expect(result.error).toContain("generation-ledger");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0, 0]);
      expect(updateSpy).toHaveBeenCalledTimes(3);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("stops story fallback when a failed paid receipt cannot be persisted", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
      new FakeFlow2StoryProvider("deepseek-v4.1-flash-1214"),
    ];
    providers[0]!.write = async () => {
      providers[0]!.calls += 1;
      throw Object.assign(new Error("paid response was invalid"), {
        costRub: 2.5,
        requestId: "failed-paid-story",
        attempts: [{ status: 200, requestId: "failed-paid-story", costRub: 2.5 }],
      });
    };
    const updateSpy = vi.spyOn(db.generation, "update")
      .mockRejectedValue(new Error("persistent ledger write failure"));
    try {
      const result = await runFlow2StoryJob(order.id, 1, {
        occasion: "birthday",
        styleId: "manga",
        pageCount: 2,
        locale: "ru",
        heroes: [{ name: "Masha", role: "hero", description: "brave" }],
        wishes: "A test story",
      }, { providers });

      expect(result.status).toBe("story_error");
      expect(result.error).toContain("generation-ledger");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0, 0]);
      expect(updateSpy).toHaveBeenCalledTimes(3);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("does not pay a cover fallback after VLM metadata persistence fails", async () => {
    const order = await makeOrder();
    await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
    const providers = [
      new FakeFlow2ImageProvider("gpt-image-2.6-sunburst"),
      new FakeFlow2ImageProvider("flux-3-image"),
      new FakeFlow2ImageProvider("flux-3-1-image"),
    ];
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: true, issues: [], reason: "ok" },
        requestId: "cover-vlm",
        costRub: 0.5,
      })),
    };
    const originalUpdate = db.generation.update.bind(db.generation);
    const updateSpy = vi.spyOn(db.generation, "update").mockImplementation((args) => {
      const requestMeta = args.data.requestMeta;
      if (requestMeta && typeof requestMeta === "object" && !Array.isArray(requestMeta) && "vlm" in requestMeta) {
        throw new Error("persistent VLM metadata write failure");
      }
      return originalUpdate(args);
    });
    try {
      const result = await runFlow2CoverJob(order.id, { providers, vlmReviewer: reviewer });

      expect(result.status).toBe("cover_error");
      expect(result.error).toContain("generation-ledger");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0, 0]);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("propagates a paid character-sheet ledger persistence failure", async () => {
    const order = await makeOrder();
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const artifact = await provider.generate({
      prompt: "reference",
      modelId: provider.modelId,
      resolution: "2K",
      aspectRatio: "3:2",
      pageNumber: -1,
      references: [],
    });
    const photoKey = `orders/${order.id}/photos/source.png`;
    await (await import("../src/lib/storage")).storage().put(photoKey, artifact.image, "image/png");
    await db.character.create({
      data: {
        orderId: order.id,
        position: 0,
        name: "Masha",
        role: "hero",
        description: "brave",
        photoKeys: [photoKey],
      },
    });
    const updateSpy = vi.spyOn(db.generation, "update")
      .mockRejectedValue(new Error("persistent sheet ledger write failure"));
    try {
      await expect(ensureCharacterSheets(order, provider, { revision: 1 })).rejects.toMatchObject({
        code: "generation_ledger_persistence_failed",
      });
      expect(provider.calls).toBe(2);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("preserves the production profile in cover ledger metadata", async () => {
    const order = await makeOrder();
    await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
    const storyRow = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const storyJson = structuredClone(storyRow.storyJson) as {
      title: string;
      script: { title: string; cover: { panels: Array<{ text?: string }> } };
    };
    const longTitle = "День рождения Маши — праздник. ".repeat(4);
    const previousTitle = storyJson.script.title;
    storyJson.title = longTitle;
    storyJson.script.title = longTitle;
    const titlePanel = storyJson.script.cover.panels.find((panel) => panel.text === previousTitle);
    if (!titlePanel) throw new Error("Test fixture has no exact title panel");
    titlePanel.text = longTitle;
    await db.order.update({ where: { id: order.id }, data: { storyJson } });
    const provider = new FakeFlow2ImageProvider("gpt-image-2.6-sunburst");
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: true, issues: [], reason: "ok" },
        requestId: "cover-profile-vlm",
        costRub: 0.5,
      })),
    };

    const result = await runFlow2CoverJob(order.id, { providers: [provider], vlmReviewer: reviewer });

    expect(result.status).toBe("cover_ready");
    const row = await db.generation.findFirstOrThrow({ where: { orderId: order.id, kind: "COVER" } });
    expect(row.requestMeta).toMatchObject({
      profile: {
        modelId: "gpt-image-2.6-sunburst",
        resolution: "2K",
        quality: "provider_default",
        aspectRatio: "2:3",
      },
    });
    const revision = await db.comicRevision.findFirstOrThrow({ where: { orderId: order.id, revision: 1 } });
    const savedProfile = (row.requestMeta as { profile?: unknown }).profile;
    expect(savedProfile).toMatchObject({
      script: { title: longTitle.trim() },
      scriptHash: (revision.profileJson as { scriptHash: string }).scriptHash,
    });
    expect(JSON.stringify(savedProfile)).toContain("Рассказчик");
    expect(JSON.stringify(savedProfile)).not.toContain("????");
  });

  it("preserves the production profile in panel ledger metadata", async () => {
    const order = await makeOrder();
    await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: true, issues: [], reason: "ok" },
        requestId: "panel-profile-vlm",
        costRub: 0.5,
      })),
    };
    await runFlow2CoverJob(order.id, {
      providers: [new FakeFlow2ImageProvider("gpt-image-2.6-sunburst")],
      vlmReviewer: reviewer,
    });
    await db.order.update({ where: { id: order.id }, data: { status: "PAID" } });

    const result = await runFlow2FullJob(order.id, 1, {
      provider: new FakeFlow2ImageProvider("gpt-image-2.6-sunburst"),
      vlmReviewer: reviewer,
    });

    expect(result.status).toBe("ready");
    const rows = await db.generation.findMany({ where: { orderId: order.id, kind: "PANEL" } });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.requestMeta).toMatchObject({
        profile: {
          modelId: "gpt-image-2.6-sunburst",
          resolution: "2K",
          quality: "provider_default",
          aspectRatio: "2:3",
        },
      });
    }
  });

  it("does not pay a story fallback after post-processing a successful paid result fails", async () => {
    const order = await makeOrder();
    const providers = [
      new FakeFlow2StoryProvider("gemini-helium"),
      new FakeFlow2StoryProvider("qwen4-max"),
    ];
    const putSpy = vi.spyOn(storage(), "put").mockRejectedValue(new Error("story storage unavailable"));

    try {
      const result = await runFlow2StoryJob(order.id, 1, {
        occasion: "birthday",
        styleId: "manga",
        pageCount: 2,
        locale: "ru",
        heroes: [{ name: "Masha", role: "hero", description: "brave" }],
        wishes: "A test story",
      }, { providers });

      expect(result.status).toBe("story_error");
      expect(result.error).toContain("story storage unavailable");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0]);
      const rows = await db.generation.findMany({ where: { orderId: order.id, kind: "TEXT_STORY" } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe("SUCCEEDED");
    } finally {
      putSpy.mockRestore();
    }
  });

  it("does not pay a cover fallback after post-processing a successful paid result fails", async () => {
    const order = await makeOrder();
    await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
    const providers = [
      new FakeFlow2ImageProvider("gpt-image-2.6-sunburst"),
      new FakeFlow2ImageProvider("flux-3-image"),
      new FakeFlow2ImageProvider("flux-3-1-image"),
    ];
    const putSpy = vi.spyOn(storage(), "put").mockRejectedValue(new Error("cover storage unavailable"));

    try {
      const result = await runFlow2CoverJob(order.id, { providers });

      expect(result.status).toBe("cover_error");
      expect(result.error).toContain("cover storage unavailable");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0, 0]);
      const rows = await db.generation.findMany({ where: { orderId: order.id, kind: "COVER" } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe("SUCCEEDED");
    } finally {
      putSpy.mockRestore();
    }
  });

  it("does not fail open when a paid VLM review cannot be persisted", async () => {
    const order = await makeOrder();
    const review = vi.fn().mockResolvedValue({
      result: { pass: true, issues: [], reason: "ok" },
      requestId: "vlm-request-1",
      costRub: 0.1,
    });
    const updateSpy = vi.spyOn(db.generation, "update").mockRejectedValue(new Error("VLM ledger unavailable"));

    try {
      await expect(runVlmQa(
        Buffer.from("fake-image"),
        "B",
        "persistence regression",
        {
          orderId: order.id,
          revision: 1,
          pageNumber: 1,
          required: false,
          reviewer: { review },
        },
      )).rejects.toMatchObject({ code: "generation_ledger_persistence_failed" });
      expect(review).toHaveBeenCalledTimes(1);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("does not pay a cover fallback when the final VLM failure event cannot be saved", async () => {
    const order = await makeOrder();
    await runFlow2StoryJob(order.id, 1, {
      occasion: "birthday",
      styleId: "manga",
      pageCount: 2,
      locale: "ru",
      heroes: [{ name: "Masha", role: "hero", description: "brave" }],
      wishes: "A test story",
    }, { providers: [new FakeFlow2StoryProvider("gemini-helium")] });
    const providers = [
      new FakeFlow2ImageProvider("gpt-image-2.6-sunburst"),
      new FakeFlow2ImageProvider("flux-3-image"),
    ];
    const reviewer = {
      review: vi.fn(async () => ({
        result: { pass: false, issues: ["Unreadable title"], reason: "title failed" },
        requestId: "cover-failed-vlm",
        costRub: 0.5,
      })),
    };
    const originalCreate = db.adminEvent.create.bind(db.adminEvent);
    const eventSpy = vi.spyOn(db.adminEvent, "create").mockImplementation((args) => {
      if (args.data.eventType === "vlm_qa_failed") return Promise.reject(new Error("final VLM event unavailable")) as never;
      return originalCreate(args);
    });
    const previousMaxRetries = process.env.FLOW2_VLM_MAX_RETRIES;
    process.env.FLOW2_VLM_MAX_RETRIES = "0";

    try {
      const result = await runFlow2CoverJob(order.id, { providers, vlmReviewer: reviewer });

      expect(result.status).toBe("cover_error");
      expect(result.error).toContain("final VLM event unavailable");
      expect(providers.map((provider) => provider.calls)).toEqual([1, 0]);
      const rows = await db.generation.findMany({ where: { orderId: order.id, kind: "COVER" } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe("SUCCEEDED");
    } finally {
      eventSpy.mockRestore();
      if (previousMaxRetries === undefined) delete process.env.FLOW2_VLM_MAX_RETRIES;
      else process.env.FLOW2_VLM_MAX_RETRIES = previousMaxRetries;
    }
  });
});
