import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handleCover, handleStory, type Flow2WorkerDeps } from "../src/lib/flow2/worker-handlers";

let db: typeof import("../src/lib/db").db;
const createdOrders: string[] = [];

function storyJson(status: string, revision: number, flowVersion = 2) {
  return {
    flowVersion,
    status,
    attempts: revision,
    revision,
    title: status === "story_ready" ? "Finished story" : null,
    logline: null,
    script: null,
    scriptHash: null,
    modelId: null,
    requestId: null,
    costRub: null,
    error: status === "story_error" ? "finished error" : null,
  };
}

async function makeStoryOrder(status: string, revision: number, flowVersion = 2) {
  const order = await db.order.create({
    data: {
      guestToken: `test-delivery-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "birthday",
      styleId: "manga",
      productKind: "DIGITAL",
      pageCount: 4,
      storyJson: storyJson(status, revision, flowVersion),
      characters: {
        create: [{ position: 0, name: "Test Hero", role: "Hero", description: "Test description", photoKeys: [] }],
      },
    },
  });
  createdOrders.push(order.id);
  return order;
}

function storyDeps(runStory = vi.fn()) {
  return {
    db,
    runStory,
    runCover: vi.fn(),
    runFull: vi.fn(),
    createProviders: vi.fn(() => []),
  } as unknown as Flow2WorkerDeps;
}

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
});

describe("flow2 at-least-once consumer idempotency", () => {
  it("completes an orphan story delivery without invoking generation", async () => {
    const runStory = vi.fn();
    const deps = storyDeps(runStory);

    await expect(handleStory({ orderId: "test-delivery-definitely-missing", revision: 1, wishes: "orphan" }, deps)).resolves.toBeUndefined();

    expect(runStory).toHaveBeenCalledTimes(0);
    expect(deps.createProviders).toHaveBeenCalledTimes(0);
  });

  it("does not invoke runStory again for a completed story delivery", async () => {
    const order = await makeStoryOrder("story_ready", 3);
    const before = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson;
    const runStory = vi.fn().mockResolvedValue(storyJson("story_ready", 3));
    const deps = storyDeps(runStory);

    await handleStory({ orderId: order.id, revision: 3, wishes: "duplicate" }, deps);

    expect(runStory).toHaveBeenCalledTimes(0);
    expect(deps.createProviders).toHaveBeenCalledTimes(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toEqual(before);
  });

  it.each([
    { name: "a newer queued revision", status: "queued", storedRevision: 4, deliveredRevision: 3, flowVersion: 2 },
    { name: "an already-active revision", status: "writing_story", storedRevision: 3, deliveredRevision: 3, flowVersion: 2 },
    { name: "a terminal error revision", status: "story_error", storedRevision: 3, deliveredRevision: 3, flowVersion: 2 },
    { name: "a non-flow2 payload", status: "queued", storedRevision: 3, deliveredRevision: 3, flowVersion: 1 },
  ])("skips $name without overwriting current state", async ({ status, storedRevision, deliveredRevision, flowVersion }) => {
    const order = await makeStoryOrder(status, storedRevision, flowVersion);
    const before = (await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson;
    const runStory = vi.fn().mockResolvedValue(storyJson("story_ready", deliveredRevision));
    const deps = storyDeps(runStory);

    await handleStory({ orderId: order.id, revision: deliveredRevision, wishes: "stale" }, deps);

    expect(runStory).toHaveBeenCalledTimes(0);
    expect(deps.createProviders).toHaveBeenCalledTimes(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).storyJson).toEqual(before);
  });

  it("runs the current queued flow2 story delivery", async () => {
    const order = await makeStoryOrder("queued", 3);
    const runStory = vi.fn().mockResolvedValue(storyJson("story_ready", 3));
    const deps = storyDeps(runStory);

    await handleStory({ orderId: order.id, revision: 3, wishes: "current" }, deps);

    expect(runStory).toHaveBeenCalledTimes(1);
    expect(runStory).toHaveBeenCalledWith(
      order.id,
      3,
      expect.objectContaining({ wishes: "current" }),
      { providers: [] },
    );
  });

  it.each(["cover", "queued"])("allows a legitimate %s cover delivery", async (previewStep) => {
    const order = await makeStoryOrder("story_ready", 3);
    await db.order.update({ where: { id: order.id }, data: { previewStep } });
    const runCover = vi.fn().mockResolvedValue({ status: "cover_ready", revision: 1, modelId: "fake" });
    const deps = {
      db,
      runStory: vi.fn(),
      runCover,
      runFull: vi.fn(),
      createProviders: vi.fn(),
    } as unknown as Flow2WorkerDeps;

    await handleCover({ orderId: order.id }, deps);

    expect(runCover).toHaveBeenCalledTimes(1);
    expect(runCover).toHaveBeenCalledWith(order.id);
  });

  it.each([
    { name: "error", previewStep: "error", storyStatus: "story_ready", flowVersion: 2 },
    { name: "page", previewStep: "page", storyStatus: "story_ready", flowVersion: 2 },
    { name: "a stale story", previewStep: "cover", storyStatus: "writing_story", flowVersion: 2 },
    { name: "a non-flow2 story", previewStep: "queued", storyStatus: "story_ready", flowVersion: 1 },
  ])("skips a cover delivery from $name state", async ({ previewStep, storyStatus, flowVersion }) => {
    const order = await makeStoryOrder(storyStatus, 3, flowVersion);
    await db.order.update({ where: { id: order.id }, data: { previewStep } });
    const before = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const runCover = vi.fn().mockResolvedValue({ status: "cover_ready", revision: 1, modelId: "fake" });
    const deps = {
      db,
      runStory: vi.fn(),
      runCover,
      runFull: vi.fn(),
      createProviders: vi.fn(),
    } as unknown as Flow2WorkerDeps;

    await handleCover({ orderId: order.id }, deps);

    expect(runCover).toHaveBeenCalledTimes(0);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toEqual(before);
  });

  it("does not invoke runCover again for a completed cover delivery", async () => {
    const order = await makeStoryOrder("story_ready", 3);
    await db.order.update({
      where: { id: order.id },
      data: { status: "PREVIEW_READY", previewStep: "ready", coverKey: "orders/test/cover.png" },
    });
    const before = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    const runCover = vi.fn().mockResolvedValue({ status: "cover_ready", revision: 1, modelId: "fake" });
    const deps = {
      db,
      runStory: vi.fn(),
      runCover,
      runFull: vi.fn(),
      createProviders: vi.fn(),
    } as unknown as Flow2WorkerDeps;

    await handleCover({ orderId: order.id }, deps);

    expect(runCover).toHaveBeenCalledTimes(0);
    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toEqual(before);
  });
});