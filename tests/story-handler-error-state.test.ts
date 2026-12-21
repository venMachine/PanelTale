import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handleStory, type Flow2WorkerDeps } from "../src/lib/flow2/worker-handlers";

let db: typeof import("../src/lib/db").db;
const createdOrders: string[] = [];

beforeAll(async () => {
  ({ db } = await import("../src/lib/db"));
});

afterAll(async () => {
  for (const id of createdOrders) {
    await db.order.delete({ where: { id } }).catch(() => {});
  }
  await db.$disconnect();
});

describe("handleStory terminal-state ownership (Prisma)", () => {
  it("does not overwrite a newer story_ready revision when a stale worker fails", async () => {
    const snapshot = {
      flowVersion: 2,
      status: "writing_story",
      attempts: 1,
      revision: 1,
      title: null,
      logline: null,
      script: null,
      scriptHash: null,
      modelId: "old-model",
      requestId: null,
      costRub: null,
      error: null,
    };
    const order = await db.order.create({
      data: {
        guestToken: `test-story-stale-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
        storyJson: snapshot,
      },
    });
    createdOrders.push(order.id);
    const newer = {
      ...snapshot,
      status: "story_ready",
      attempts: 2,
      revision: 2,
      title: "Newer story",
      modelId: "new-model",
    };
    const original = new Error("stale story worker failed");
    const deps = {
      db,
      runStory: vi.fn(async () => {
        await db.order.update({ where: { id: order.id }, data: { storyJson: newer } });
        throw original;
      }),
      runCover: vi.fn(),
      runFull: vi.fn(),
      createProviders: vi.fn(() => []),
    } as unknown as Flow2WorkerDeps;

    await expect(handleStory({ orderId: order.id, revision: 1, wishes: "wish" }, deps))
      .rejects.toBe(original);

    const stored = await db.order.findUniqueOrThrow({
      where: { id: order.id },
      select: { storyJson: true },
    });
    expect(stored.storyJson).toEqual(newer);
  });

  it("persists story_error for the current snapshot owner and rethrows the original error", async () => {
    const snapshot = {
      flowVersion: 2,
      status: "writing_story",
      attempts: 3,
      revision: 3,
      title: null,
      logline: null,
      script: null,
      scriptHash: null,
      modelId: "current-model",
      requestId: null,
      costRub: null,
      error: null,
    };
    const order = await db.order.create({
      data: {
        guestToken: `test-story-current-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
        status: "DRAFT",
        locale: "ru",
        dialogLocale: "ru",
        occasion: "birthday",
        styleId: "manga",
        productKind: "DIGITAL",
        pageCount: 4,
        storyJson: snapshot,
      },
    });
    createdOrders.push(order.id);
    const original = new Error("current story worker failed");
    const deps = {
      db,
      runStory: vi.fn().mockRejectedValue(original),
      runCover: vi.fn(),
      runFull: vi.fn(),
      createProviders: vi.fn(() => []),
    } as unknown as Flow2WorkerDeps;

    await expect(handleStory({ orderId: order.id, revision: 3, wishes: "wish" }, deps))
      .rejects.toBe(original);

    const stored = await db.order.findUniqueOrThrow({
      where: { id: order.id },
      select: { storyJson: true },
    });
    expect(stored.storyJson).toEqual({
      ...snapshot,
      status: "story_error",
      error: original.message,
    });
  });
});
