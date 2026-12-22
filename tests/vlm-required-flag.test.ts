import { afterEach, describe, expect, it, vi } from "vitest";
import { runVlmQa } from "../src/lib/flow2/vlm-qa";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("VLM_QA_REQUIRED flag", () => {
  it.each(["1", "true"])("treats %s as required when VLM is disabled", async (value) => {
    vi.stubEnv("VLM_QA_REQUIRED", value);

    await expect(runVlmQa(Buffer.from("test"), "B", "test context", {
      enabled: false,
      orderId: "order-test",
      revision: 1,
      pageNumber: 1,
    })).rejects.toThrow("VLM QA is required");
  });

  it.each(["0", "false", ""])("treats %s as optional", async (value) => {
    vi.stubEnv("VLM_QA_REQUIRED", value);

    await expect(runVlmQa(Buffer.from("test"), "B", "test context", {
      enabled: false,
      orderId: "order-test",
      revision: 1,
      pageNumber: 1,
    })).resolves.toBeNull();
  });
});
