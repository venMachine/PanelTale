import { afterEach, describe, expect, it, vi } from "vitest";
import { createFlow2Providers } from "../src/lib/flow2/providers";
import { createFlow2ImageProviders, FakeFlow2ImageProvider } from "../src/lib/flow2/image-provider";
import { runFlow2FullJob } from "../src/lib/flow2/full-job";
import { getPreviewProvider } from "../src/lib/generation/provider";
import { db } from "../src/lib/db";

vi.mock("../src/lib/db", () => ({
  db: {
    order: { findUniqueOrThrow: vi.fn() },
    comicRevision: { findUniqueOrThrow: vi.fn() },
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("production generation provider guard", () => {
  it.each([
    ["story", createFlow2Providers],
    ["image", createFlow2ImageProviders],
    ["preview", getPreviewProvider],
  ])("rejects the default %s fake provider in production", (_name, createProvider) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GENERATION_PROVIDER", "fake");

    expect(() => createProvider()).toThrow("Fake generation is forbidden in production");
  });

  it("rejects a paid full job before database access when the default provider is fake", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GENERATION_PROVIDER", "fake");

    await expect(runFlow2FullJob("order-production", 1)).rejects.toThrow("Fake generation is forbidden in production");
  });

  it.each(["fake", "aitunnel"] as const)(
    "rejects an injected fake full-job provider before database access with GENERATION_PROVIDER=%s",
    async (generationProvider) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("GENERATION_PROVIDER", generationProvider);

      await expect(runFlow2FullJob("order-production", 1, {
        provider: new FakeFlow2ImageProvider("fake-model"),
      })).rejects.toThrow("Fake generation is forbidden in production");
      expect(db.order.findUniqueOrThrow).not.toHaveBeenCalled();
      expect(db.comicRevision.findUniqueOrThrow).not.toHaveBeenCalled();
    },
  );

  it("keeps fake providers available outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("GENERATION_PROVIDER", "fake");

    expect(createFlow2Providers()).toHaveLength(3);
    expect(createFlow2ImageProviders()).toHaveLength(3);
  });
});
