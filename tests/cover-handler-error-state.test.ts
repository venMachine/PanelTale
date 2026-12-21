import { describe, expect, it, vi } from "vitest";
import { handleCover } from "../src/lib/flow2/worker-handlers";

describe("flow2 cover handler", () => {
  it("marks the preview as retryable error when the job throws", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deps = {
      db: { order: { updateMany } },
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
});
