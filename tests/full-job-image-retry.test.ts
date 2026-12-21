import { afterEach, describe, expect, it, vi } from "vitest";
import { createFullJobImageProvider } from "../src/lib/flow2/image-provider";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZqXcAAAAASUVORK5CYII=";

function networkError() {
  return Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("socket closed"), { code: "ECONNRESET" }),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AITUNNEL_API_KEY;
  delete process.env.AITUNNEL_LIVE;
});

describe("paid full-comic image generation", () => {
  it("retries transient AITunnel network failures and returns the successful page", async () => {
    process.env.DATABASE_URL = "postgresql://test:***@localhost:5432/test";
    process.env.AITUNNEL_API_KEY = "test-only-key";
    process.env.AITUNNEL_LIVE = "1";
    process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
    process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";

    const fetchMock = vi.fn()
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(networkError())
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ b64_json: PNG_1X1 }],
      }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createFullJobImageProvider("gpt-image-2.6-sunburst");
    const result = await provider.generate({
      prompt: "page 2",
      modelId: "gpt-image-2.6-sunburst",
      resolution: "1K",
      aspectRatio: "2:3",
      pageNumber: 2,
      references: [],
    });

    expect(result.image).toEqual(Buffer.from(PNG_1X1, "base64"));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      "https://api.aitunnel.ru/v1/images/generations",
      "https://ru-api.aitunnel.ru/v1/images/generations",
      "https://api.aitunnel.ru/v1/images/generations",
    ]);
  }, 15_000);
});
