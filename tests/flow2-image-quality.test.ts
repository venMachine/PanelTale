import { beforeEach, describe, expect, it, vi } from "vitest";

const { generateImageOnceMock } = vi.hoisted(() => ({
  generateImageOnceMock: vi.fn(),
}));

vi.mock("../src/lib/aitunnel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/aitunnel")>();
  return { ...actual, generateImageOnce: generateImageOnceMock };
});

import { AitunnelFlow2ImageProvider } from "../src/lib/flow2/image-provider";

// Минимальный валидный PNG (8x8) для прохождения sniffImage.
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const input = {
  prompt: "A comic page",
  modelId: "flux-3-1-image",
  resolution: "2K" as const,
  aspectRatio: "2:3",
};

describe("AitunnelFlow2ImageProvider quality", () => {
  beforeEach(() => {
    process.env.AITUNNEL_LIVE = "1";
    generateImageOnceMock.mockReset();
    generateImageOnceMock.mockResolvedValue({
      data: PNG_1PX,
      costRub: 5.4,
      requestId: "req-test",
    });
  });

  it("defaults flux models to low quality", async () => {
    const provider = new AitunnelFlow2ImageProvider("flux-3-1-image", { explicitStart: true });
    await provider.generate(input);
    expect(generateImageOnceMock).toHaveBeenCalledWith(
      expect.objectContaining({ extra: { quality: "low" } }),
    );
  });

  it("defaults flux-3-image to low quality too", async () => {
    const provider = new AitunnelFlow2ImageProvider("flux-3-image", { explicitStart: true });
    await provider.generate({ ...input, modelId: "flux-3-image" });
    expect(generateImageOnceMock).toHaveBeenCalledWith(
      expect.objectContaining({ extra: { quality: "low" } }),
    );
  });

  it("allows high quality override for covers or close-ups", async () => {
    const provider = new AitunnelFlow2ImageProvider("flux-3-1-image", { explicitStart: true, quality: "high" });
    await provider.generate(input);
    expect(generateImageOnceMock).toHaveBeenCalledWith(
      expect.objectContaining({ extra: { quality: "high" } }),
    );

    await provider.generate({ ...input, quality: "low" });
    expect(generateImageOnceMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ extra: { quality: "low" } }),
    );
  });

  it("does not send quality for non-flux models unless requested", async () => {
    const provider = new AitunnelFlow2ImageProvider("gpt-image-2.6-sunburst", { explicitStart: true });
    await provider.generate({ ...input, modelId: "gpt-image-2.6-sunburst" });
    expect(generateImageOnceMock).toHaveBeenCalledWith(
      expect.objectContaining({ extra: undefined }),
    );
  });
});
