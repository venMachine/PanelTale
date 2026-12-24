import { afterEach, describe, expect, it, vi } from "vitest";
import { createFullJobImageProvider, AitunnelFlow2ImageProvider } from "../src/lib/flow2/image-provider";
import { AITunnelError } from "../src/lib/aitunnel";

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

  it("keeps every internal HTTP receipt and the total cost after a retry", async () => {
    process.env.DATABASE_URL = "postgresql://test:***@localhost:5432/test";
    process.env.AITUNNEL_API_KEY = "test-only-key";
    process.env.AITUNNEL_LIVE = "1";
    process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
    process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "temporary failure" },
        usage: { cost_rub: 0.25 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "paid-failed", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ b64_json: PNG_1X1 }],
        usage: { cost_rub: 0.75 },
      }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "paid-success" } }));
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

    expect(result.costRub).toBe(1);
    expect(result.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "paid-failed", costRub: 0.25 },
      { status: 200, code: undefined, requestId: "paid-success", costRub: 0.75 },
    ]);
  }, 15_000);

  it("keeps the total known cost and every receipt when all HTTP retries fail", async () => {
    process.env.DATABASE_URL = "postgresql://test:***@localhost:5432/test";
    process.env.AITUNNEL_API_KEY = "test-only-key";
    process.env.AITUNNEL_LIVE = "1";
    process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
    process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "first failure" },
        usage: { cost_rub: 0.25 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "failed-1", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "last failure" },
        usage: { cost_rub: 0.5 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "failed-2" } }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new AitunnelFlow2ImageProvider("gpt-image-2.6-sunburst", { explicitStart: true, maxAttempts: 2 });
    let caught: unknown;
    try {
      await provider.generate({
        prompt: "page 2",
        modelId: "gpt-image-2.6-sunburst",
        resolution: "1K",
        aspectRatio: "2:3",
        pageNumber: 2,
        references: [],
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    const error = caught as AITunnelError;
    expect(error.costRub).toBe(0.75);
    expect(error.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "failed-1", costRub: 0.25 },
      { status: 500, code: "server_error", requestId: "failed-2", costRub: 0.5 },
    ]);
  }, 15_000);

  it("keeps retry receipts when the paid image bytes are invalid", async () => {
    process.env.DATABASE_URL = "postgresql://test:***@localhost:5432/test";
    process.env.AITUNNEL_API_KEY = "test-only-key";
    process.env.AITUNNEL_LIVE = "1";
    process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
    process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "temporary failure" },
        usage: { cost_rub: 0.25 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "invalid-image-failed", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{ b64_json: Buffer.from("not an image").toString("base64") }],
        usage: { cost_rub: 0.75 },
      }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "invalid-image-succeeded" } }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new AitunnelFlow2ImageProvider("gpt-image-2.6-sunburst", { explicitStart: true, maxAttempts: 2 });
    let caught: unknown;
    try {
      await provider.generate({
        prompt: "page 2",
        modelId: "gpt-image-2.6-sunburst",
        resolution: "1K",
        aspectRatio: "2:3",
        pageNumber: 2,
        references: [],
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    const error = caught as AITunnelError;
    expect(error.code).toBe("invalid_image");
    expect(error.costRub).toBe(1);
    expect(error.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "invalid-image-failed", costRub: 0.25 },
      { status: 200, code: undefined, requestId: "invalid-image-succeeded", costRub: 0.75 },
    ]);
  }, 15_000);

  it("keeps an earlier paid receipt when the last retry has a network failure", async () => {
    process.env.DATABASE_URL = "postgresql://test:***@localhost:5432/test";
    process.env.AITUNNEL_API_KEY = "test-only-key";
    process.env.AITUNNEL_LIVE = "1";
    process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
    process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "paid failure" },
        usage: { cost_rub: 0.25 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "paid-before-network", "retry-after": "0.001" } }))
      .mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("socket closed"), { code: "ECONNRESET" }),
      }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new AitunnelFlow2ImageProvider("gpt-image-2.6-sunburst", { explicitStart: true, maxAttempts: 2 });
    let caught: unknown;
    try {
      await provider.generate({
        prompt: "page 2",
        modelId: "gpt-image-2.6-sunburst",
        resolution: "1K",
        aspectRatio: "2:3",
        pageNumber: 2,
        references: [],
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    const error = caught as AITunnelError;
    expect(error.costRub).toBe(0.25);
    expect(error.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "paid-before-network", costRub: 0.25 },
      { status: 0, code: "ECONNRESET", requestId: null, costRub: null },
    ]);
  }, 15_000);

  it("keeps retry receipts when the paid response contains no image", async () => {
    process.env.DATABASE_URL = "postgresql://test:***@localhost:5432/test";
    process.env.AITUNNEL_API_KEY = "test-only-key";
    process.env.AITUNNEL_LIVE = "1";
    process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
    process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "temporary failure" },
        usage: { cost_rub: 0.25 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "no-image-failed", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [],
        usage: { cost_rub: 0.75 },
      }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "no-image-succeeded" } }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new AitunnelFlow2ImageProvider("gpt-image-2.6-sunburst", { explicitStart: true, maxAttempts: 2 });
    let caught: unknown;
    try {
      await provider.generate({
        prompt: "page 2",
        modelId: "gpt-image-2.6-sunburst",
        resolution: "1K",
        aspectRatio: "2:3",
        pageNumber: 2,
        references: [],
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    const error = caught as AITunnelError;
    expect(error.costRub).toBe(1);
    expect(error.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "no-image-failed", costRub: 0.25 },
      { status: 200, code: undefined, requestId: "no-image-succeeded", costRub: 0.75 },
    ]);
  }, 15_000);
});
