import { describe, expect, it, vi } from "vitest";
import { registerFlow2Handlers, handleStory, handleFull, type Flow2WorkerDeps } from "../src/lib/flow2/worker-handlers";
import { QUEUES } from "../src/lib/queue";
import { ActiveFullGenerationClaims } from "../src/lib/worker-lifecycle";

type WorkHandler = (jobs: Array<{ data: unknown; id?: string; retryCount?: number }>) => Promise<void>;

function fakeBoss() {
  const handlers = new Map<string, WorkHandler>();
  return {
    handlers,
    work: async (queue: string, handler: WorkHandler) => {
      handlers.set(queue, handler);
    },
  };
}

function fakeDeps(): Flow2WorkerDeps & { calls: { story: unknown[]; cover: unknown[]; full: unknown[] } } {
  const calls = { story: [] as unknown[], cover: [] as unknown[], full: [] as unknown[] };
  return {
    calls,
    db: {} as Flow2WorkerDeps["db"],
    runStory: vi.fn(async (...args: unknown[]) => { calls.story.push(args); }) as unknown as Flow2WorkerDeps["runStory"],
    runCover: vi.fn(async (...args: unknown[]) => { calls.cover.push(args); }) as unknown as Flow2WorkerDeps["runCover"],
    runFull: vi.fn(async (...args: unknown[]) => { calls.full.push(args); }) as unknown as Flow2WorkerDeps["runFull"],
    createProviders: vi.fn(() => []),
  };
}

describe("registerFlow2Handlers", () => {
  it("регистрирует ровно book.story, book.cover, book.full — без book.preview", async () => {
    const boss = fakeBoss();
    const deps = fakeDeps();
    await registerFlow2Handlers(boss as never, deps);

    const registered = [...boss.handlers.keys()].sort();
    expect(registered).toEqual([QUEUES.cover, QUEUES.fullBook, QUEUES.story].sort());
    expect(registered).not.toContain("book.preview");
    expect(registered).not.toContain("book.panel");
    expect(registered).not.toContain("book.pdf");
  });

  it("logs structured job context without story wishes", async () => {
    const boss = fakeBoss();
    const deps = fakeDeps();
    const logger = vi.fn();
    deps.db = {
      order: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          occasion: "birthday",
          styleId: "manga",
          pageCount: 4,
          locale: "ru",
          characters: [],
          storyJson: { flowVersion: 2, status: "queued", revision: 1 },
        }),
      },
    } as unknown as Flow2WorkerDeps["db"];
    deps.runStory = vi.fn().mockResolvedValue({ status: "story_ready", costRub: 3.25 }) as unknown as Flow2WorkerDeps["runStory"];
    await registerFlow2Handlers(boss as never, deps, { logger });

    await boss.handlers.get(QUEUES.story)!([{
      id: "job-story-7",
      retryCount: 1,
      data: { orderId: "story-7", revision: 1, wishes: "private wish" },
    }]);

    expect(logger.mock.calls.map(([entry]) => entry)).toEqual([
      {
        level: "info",
        event: "job.started",
        orderId: "story-7",
        jobId: "job-story-7",
        operation: QUEUES.story,
        attempt: 2,
        revision: 1,
      },
      {
        level: "info",
        event: "job.completed",
        orderId: "story-7",
        jobId: "job-story-7",
        operation: QUEUES.story,
        attempt: 2,
        revision: 1,
      },
    ]);
    expect(JSON.stringify(logger.mock.calls)).not.toContain("private wish");
  });

  it("rejects a story_error result so pg-boss records one failed attempt", async () => {
    const boss = fakeBoss();
    const deps = fakeDeps();
    deps.db = {
      order: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          occasion: "birthday",
          styleId: "manga",
          pageCount: 4,
          locale: "ru",
          characters: [],
          storyJson: { flowVersion: 2, status: "queued", revision: 1 },
        }),
      },
    } as unknown as Flow2WorkerDeps["db"];
    deps.runStory = vi.fn().mockResolvedValue({
      status: "story_error",
      revision: 1,
      error: "all story models failed",
    }) as unknown as Flow2WorkerDeps["runStory"];
    await registerFlow2Handlers(boss as never, deps);

    const storyHandler = boss.handlers.get(QUEUES.story)!;
    await expect(storyHandler([{ data: { orderId: "story-2", revision: 1, wishes: "wish" } }]))
      .rejects.toThrow("all story models failed");
    expect(deps.runStory).toHaveBeenCalledTimes(1);
  });

  it("rethrows a cover exception after persisting the terminal preview state", async () => {
    const boss = fakeBoss();
    const deps = fakeDeps();
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    deps.db = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          previewStep: "cover",
          storyJson: { flowVersion: 2, status: "story_ready" },
        }),
        updateMany,
      },
    } as unknown as Flow2WorkerDeps["db"];
    deps.runCover = vi.fn().mockRejectedValue(new Error("cover exploded")) as unknown as Flow2WorkerDeps["runCover"];
    await registerFlow2Handlers(boss as never, deps);

    const coverHandler = boss.handlers.get(QUEUES.cover)!;
    await expect(coverHandler([{ data: { orderId: "cover-1" } }])).rejects.toThrow("cover exploded");
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "cover-1", previewStep: "cover" },
      data: { previewStep: "error", status: "DRAFT" },
    });
    expect(deps.runCover).toHaveBeenCalledTimes(1);
  });

  it("rethrows a pre-claim rejected runFull without a generic terminal write", async () => {
    const boss = fakeBoss();
    const deps = fakeDeps();
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    deps.db = { comicRevision: { updateMany } } as unknown as Flow2WorkerDeps["db"];
    const original = new Error("pre-claim validation failed");
    deps.runFull = vi.fn().mockRejectedValue(original) as unknown as Flow2WorkerDeps["runFull"];
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    const data = { orderId: "full-1", revision: 5, mode: "start", flowVersion: 2 };
    await expect(fullHandler([{ data }])).rejects.toBe(original);
    expect(updateMany).not.toHaveBeenCalled();
    expect(deps.runFull).toHaveBeenCalledTimes(1);
  });

  it("legacy full payload (без flowVersion) не вызывает runFlow2FullJob", async () => {
    const deps = fakeDeps();
    const boss = fakeBoss();
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    await fullHandler([{ data: { orderId: "order-1", mode: "start" } }]);

    expect(deps.runFull).not.toHaveBeenCalled();
  });

  it("корректный flow2 payload вызывает runFlow2FullJob с orderId и revision", async () => {
    const deps = fakeDeps();
    const boss = fakeBoss();
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    await fullHandler([{ data: { orderId: "order-2", revision: 3, mode: "start", flowVersion: 2 } }]);

    expect(deps.runFull).toHaveBeenCalledWith("order-2", 3);
  });

  it("flow2 payload с revision < 1 игнорируется", async () => {
    const deps = fakeDeps();
    const boss = fakeBoss();
    await registerFlow2Handlers(boss as never, deps);

    const fullHandler = boss.handlers.get(QUEUES.fullBook)!;
    await fullHandler([{ data: { orderId: "order-3", revision: 0, mode: "start", flowVersion: 2 } }]);

    expect(deps.runFull).not.toHaveBeenCalled();
  });
});

describe("handleStory (unit)", () => {
  it("does not write a terminal state when the pre-claim order read fails", async () => {
    const original = new Error("pre-claim story order read failed");
    const update = vi.fn();
    const updateMany = vi.fn();
    const deps = fakeDeps();
    deps.db = {
      order: {
        findUniqueOrThrow: vi.fn().mockRejectedValue(original),
        update,
        updateMany,
      },
    } as unknown as Flow2WorkerDeps["db"];

    await expect(handleStory({ orderId: "story-preclaim", revision: 2, wishes: "wish" }, deps))
      .rejects.toBe(original);
    expect(update).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(deps.runStory).not.toHaveBeenCalled();
  });

  it("surfaces both story failure and terminal-state persistence failure", async () => {
    const original = new Error("story provider failed");
    const persistence = new Error("story terminal write failed");
    const deps = fakeDeps();
    deps.db = {
      order: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          occasion: "birthday",
          styleId: "manga",
          pageCount: 4,
          locale: "ru",
          characters: [],
          storyJson: { flowVersion: 2, status: "queued", revision: 2 },
        }),
        updateMany: vi.fn().mockRejectedValue(persistence),
      },
    } as unknown as Flow2WorkerDeps["db"];
    deps.runStory = vi.fn().mockRejectedValue(original) as unknown as Flow2WorkerDeps["runStory"];

    const rejection = await handleStory({ orderId: "story-dual-failure", revision: 2, wishes: "wish" }, deps)
      .then(() => null, (error: unknown) => error);

    expect(rejection).toBeInstanceOf(AggregateError);
    expect((rejection as AggregateError).errors).toEqual([original, persistence]);
  });

  it("persists story_error and rethrows when pageCount is missing", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deps = fakeDeps();
    deps.db = {
      order: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          occasion: "birthday",
          styleId: "manga",
          pageCount: null,
          locale: "ru",
          characters: [],
          storyJson: {
            flowVersion: 2,
            status: "queued",
            attempts: 0,
            revision: 2,
            title: null,
            logline: null,
            script: null,
            scriptHash: null,
            modelId: null,
            requestId: null,
            costRub: null,
            error: null,
          },
        }),
        updateMany,
      },
    } as unknown as Flow2WorkerDeps["db"];

    await expect(handleStory({ orderId: "story-1", revision: 2, wishes: "wish" }, deps))
      .rejects.toThrow("pageCount is required");

    expect(deps.runStory).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: "story-1",
        storyJson: {
          equals: {
            flowVersion: 2,
            status: "queued",
            attempts: 0,
            revision: 2,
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
      },
      data: { storyJson: expect.any(Object) },
    });
    const storyJson = updateMany.mock.calls[0]![0].data.storyJson;
    expect(storyJson).toMatchObject({
      flowVersion: 2,
      status: "story_error",
      revision: 2,
      error: "pageCount is required",
    });
    expect(storyJson.status).not.toBe("queued");
  });
});

describe("handleFull (unit)", () => {
  it("does not clear a replacement lease when an old rejected runFull finishes", async () => {
    const deps = fakeDeps();
    const replacementExpiry = new Date(Date.now() + 60_000);
    const replacement = {
      status: "running",
      lockedBy: "replacement-owner" as string | null,
      lockedUntil: replacementExpiry as Date | null,
    };
    const updateMany = vi.fn().mockImplementation(async () => {
      replacement.status = "interrupted";
      replacement.lockedBy = null;
      replacement.lockedUntil = null;
      return { count: 1 };
    });
    deps.db = { comicRevision: { updateMany } } as unknown as Flow2WorkerDeps["db"];
    const original = new Error("old owner failed");
    deps.runFull = vi.fn().mockRejectedValue(original) as unknown as Flow2WorkerDeps["runFull"];

    await expect(handleFull({ orderId: "full-replacement", revision: 7, flowVersion: 2 }, deps))
      .rejects.toBe(original);
    expect(updateMany).not.toHaveBeenCalled();
    expect(replacement).toEqual({
      status: "running",
      lockedBy: "replacement-owner",
      lockedUntil: replacementExpiry,
    });
  });

  it("не вызывает runFull для legacy payload", async () => {
    const deps = fakeDeps();
    await handleFull({ orderId: "x" }, deps);
    expect(deps.runFull).not.toHaveBeenCalled();
  });

  it("rejects an interrupted result with its persisted reason", async () => {
    const deps = fakeDeps();
    deps.runFull = vi.fn().mockResolvedValue({
      status: "interrupted",
      revision: 3,
      modelId: "fake-model",
      pageNumber: 2,
      reason: "page 2 generation failed",
    }) as unknown as Flow2WorkerDeps["runFull"];

    await expect(handleFull({ orderId: "full-2", revision: 3, flowVersion: 2 }, deps))
      .rejects.toThrow("page 2 generation failed");
    expect(deps.runFull).toHaveBeenCalledTimes(1);
  });

  it("keeps already_running as a non-error outcome", async () => {
    const deps = fakeDeps();
    const updateMany = vi.fn();
    deps.db = { comicRevision: { updateMany } } as unknown as Flow2WorkerDeps["db"];
    deps.runFull = vi.fn().mockResolvedValue({
      status: "already_running",
      revision: 4,
      modelId: "fake-model",
    }) as unknown as Flow2WorkerDeps["runFull"];

    await expect(handleFull({ orderId: "full-3", revision: 4, flowVersion: 2 }, deps)).resolves.toBeUndefined();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("вызывает runFull для flowVersion=2 и revision>=1", async () => {
    const deps = fakeDeps();
    await handleFull({ orderId: "x", revision: 1, mode: "start", flowVersion: 2 }, deps);
    expect(deps.runFull).toHaveBeenCalledWith("x", 1);
  });

  it("tracks the claimed full owner only while handleFull is active", async () => {
    const deps = fakeDeps();
    const activeFullClaims = new ActiveFullGenerationClaims();
    const claim = { orderId: "x", revision: 1, ownerToken: "owner-x" };
    let activeDuringRun = 0;
    deps.runFull = vi.fn(async (
      _orderId: string,
      _revision: number,
      options?: { onClaim?: (value: typeof claim) => void },
    ) => {
      options?.onClaim?.(claim);
      activeDuringRun = activeFullClaims.snapshot().length;
      return { status: "ready" as const, revision: 1, modelId: "fake" };
    }) as unknown as Flow2WorkerDeps["runFull"];

    await handleFull(
      { orderId: "x", revision: 1, mode: "start", flowVersion: 2 },
      deps,
      { jobId: "job-x", activeFullClaims },
    );

    expect(activeDuringRun).toBe(1);
    expect(activeFullClaims.snapshot()).toEqual([]);
  });
});
