import { describe, expect, it, vi } from "vitest";
import { handleCover } from "../src/lib/flow2/worker-handlers";

describe("flow2 cover handler", () => {
  it("marks the preview as retryable error when the job throws", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deps = {
      db: {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            previewStep: "cover",
            storyJson: { flowVersion: 2, status: "story_ready" },
          }),
          updateMany,
        },
      },
      runCover: vi.fn().mockRejectedValue(new Error("boom")),
      runStory: vi.fn(),
      runFull: vi.fn(),
      createProviders: vi.fn(),
    };

    await expect(handleCover({ orderId: "order-1" }, deps as never)).rejects.toThrow("boom");
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "order-1", previewStep: "cover" },
      data: { previewStep: "error", status: "DRAFT" },
    });
  });

  it("rejects a cover_error result after keeping previewStep=error", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deps = {
      db: {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            previewStep: "cover",
            storyJson: { flowVersion: 2, status: "story_ready" },
          }),
          updateMany,
        },
      },
      runCover: vi.fn().mockResolvedValue({
        status: "cover_error",
        revision: 1,
        modelId: null,
        error: "all_models_unavailable",
      }),
      runStory: vi.fn(),
      runFull: vi.fn(),
      createProviders: vi.fn(),
    };

    await expect(handleCover({ orderId: "order-2" }, deps as never)).rejects.toThrow("all_models_unavailable");
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "order-2", previewStep: "cover" },
      data: { previewStep: "error", status: "DRAFT" },
    });
  });

  it("surfaces both cover failure and terminal preview persistence failure", async () => {
    const original = new Error("cover provider failed");
    const persistence = new Error("cover terminal write failed");
    const deps = {
      db: {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            previewStep: "cover",
            storyJson: { flowVersion: 2, status: "story_ready" },
          }),
          updateMany: vi.fn().mockRejectedValue(persistence),
        },
      },
      runCover: vi.fn().mockRejectedValue(original),
      runStory: vi.fn(),
      runFull: vi.fn(),
      createProviders: vi.fn(),
    };

    const rejection = await handleCover({ orderId: "order-dual-failure" }, deps as never)
      .then(() => null, (error: unknown) => error);

    expect(rejection).toBeInstanceOf(AggregateError);
    expect((rejection as AggregateError).errors).toEqual([original, persistence]);
  });
});
