import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/queue")>();
  return { ...actual, enqueue: vi.fn() };
});

import { enqueue, QUEUES } from "../src/lib/queue";
import { enqueueFlow2FullComic } from "../src/lib/flow2/full-queue";

const input = {
  orderId: "order-t08",
  revision: 3,
  flowVersion: 2 as const,
  pageCount: 4,
  occasion: "birthday",
  styleId: "superhero",
  locale: "ru" as const,
  modelId: "gpt-5-mini",
  mode: "start" as const,
};

describe("T-08 full queue send expiration", () => {
  beforeEach(() => {
    vi.mocked(enqueue).mockReset().mockResolvedValue("job-t08");
    vi.stubEnv("DATABASE_URL", "postgresql://fake:fake@localhost:54330/paneltale");
    vi.stubEnv("FLOW2_FULL_EXPIRE_BASE_SECONDS", "100");
    vi.stubEnv("FLOW2_FULL_EXPIRE_PER_PAGE_SECONDS", "25");
  });

  it("adds page-based expiry without changing the T-07 singleton/retry contract", async () => {
    await expect(enqueueFlow2FullComic(input)).resolves.toBe("job-t08");

    expect(enqueue).toHaveBeenCalledWith(
      QUEUES.fullBook,
      input,
      {
        singletonKey: "full:order-t08:3:start",
        retryLimit: 0,
        expireInSeconds: 200,
      },
    );
  });

  it("preserves the existing resume singleton key", async () => {
    const singletonKey = "full:order-t08:3:resume:7";
    await enqueueFlow2FullComic({ ...input, mode: "resume" }, { singletonKey });

    expect(enqueue).toHaveBeenCalledWith(
      QUEUES.fullBook,
      expect.objectContaining({ mode: "resume" }),
      expect.objectContaining({
        singletonKey,
        retryLimit: 0,
        expireInSeconds: 200,
      }),
    );
  });
});
