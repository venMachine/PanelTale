import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  orderFind: vi.fn(),
  revisionFind: vi.fn(),
  generationFind: vi.fn(),
  generationCreate: vi.fn(),
  updateMany: vi.fn(),
  ensureSheets: vi.fn(),
  availability: vi.fn(),
  generateWithVlm: vi.fn(),
}));

vi.mock("../src/lib/db", () => ({
  db: {
    order: { findUniqueOrThrow: mocks.orderFind, updateMany: mocks.updateMany },
    comicRevision: { findFirst: mocks.revisionFind },
    generation: { findFirst: mocks.generationFind, create: mocks.generationCreate },
  },
}));
vi.mock("../src/lib/admin-events", () => ({ createAdminEvent: vi.fn() }));
vi.mock("../src/lib/draft", () => ({ previewInputHashOf: vi.fn(() => "input-hash") }));
vi.mock("../src/lib/flow2/runner", () => ({ readFlow2StoryScript: vi.fn(async () => ({ title: "Test" })) }));
vi.mock("../src/lib/flow2/image-prompts", () => ({ buildFlow2CoverPrompt: vi.fn(), assertImagePromptClean: vi.fn() }));
vi.mock("../src/lib/flow2/image-provider", () => ({
  checkFlow2ImageAvailability: mocks.availability,
  createFlow2ImageProviders: vi.fn(),
  loadFlow2ImageReferences: vi.fn(async () => []),
}));
vi.mock("../src/lib/generation/availability", () => ({ availabilityFromError: vi.fn(() => ({ status: "unavailable", reason: "down" })) }));
vi.mock("../src/lib/generation/profile", () => ({ createProductionProfile: vi.fn(() => ({})) }));
vi.mock("../src/lib/generation/script-normalize", () => ({ hashComicScript: vi.fn(() => "script-hash") }));
vi.mock("../src/lib/flow2/render-page", () => ({ getPagePanels: vi.fn(() => []) }));
vi.mock("../src/lib/flow2/character-sheets", () => ({ ensureCharacterSheets: mocks.ensureSheets }));
vi.mock("../src/lib/flow2/generate-with-vlm", () => ({ generateWithVlm: mocks.generateWithVlm }));

import { runFlow2CoverJob } from "../src/lib/flow2/cover-job";

describe("flow2 cover failure state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.orderFind.mockResolvedValue({ id: "order-1", characters: [] });
    mocks.revisionFind.mockResolvedValue(null);
    mocks.generationFind.mockResolvedValue(null);
    mocks.generationCreate.mockResolvedValue({});
    mocks.ensureSheets.mockResolvedValue(undefined);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.availability.mockResolvedValue("unavailable");
    mocks.generateWithVlm.mockRejectedValue(new Error("provider unavailable"));
  });

  it("marks the preview as retryable error when every provider is unavailable", async () => {
    const result = await runFlow2CoverJob("order-1", {
      providers: [{ modelId: "gpt-image-2.6-sunburst" } as never, { modelId: "flux-3-image" } as never],
    });

    expect(result.status).toBe("cover_error");
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "order-1", previewStep: "cover" },
      data: { previewStep: "error", status: "DRAFT" },
    });
  });
});
