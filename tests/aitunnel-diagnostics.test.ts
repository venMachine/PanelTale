import { afterEach, describe, expect, it, vi } from "vitest";
import { AITunnelError, chatJson, networkErrorDiagnostics } from "../src/lib/aitunnel";
import { AitunnelVlmReviewer } from "../src/lib/flow2/vlm-qa";

function setup() {
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
  process.env.AITUNNEL_API_KEY = "test-only-key";
  process.env.AITUNNEL_BASE_URL = "https://api.aitunnel.ru/v1";
  process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AITUNNEL_API_KEY;
});

describe("безопасная диагностика AITunnel network errors", () => {
  it("извлекает DNS cause, syscall, адрес, endpoint и размер тела", () => {
    const error = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.aitunnel.ru"), {
        name: "Error",
        code: "ENOTFOUND",
        errno: -3008,
        syscall: "getaddrinfo",
        address: "api.aitunnel.ru",
        port: 443,
      }),
    });
    const result = networkErrorDiagnostics(error, {
      baseUrl: "https://api.aitunnel.ru/v1",
      path: "/chat/completions",
      timeoutMs: 600_000,
      requestBodyBytes: 4761,
      stage: "sending_or_waiting_response",
    });
    expect(result).toMatchObject({
      endpoint: "https://api.aitunnel.ru",
      path: "/chat/completions",
      timeoutMs: 600_000,
      requestBodyBytes: 4761,
      stage: "dns",
      causeCode: "ENOTFOUND",
      errno: -3008,
      syscall: "getaddrinfo",
      address: "api.aitunnel.ru",
      port: 443,
    });
  });

  it("сохраняет TLS cause без Authorization и URL и не повторяет одиночный запрос", async () => {
    setup();
    const error = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("TLS failed Authorization: Bearer secret https://private.example/path"), { code: "EPROTO" }),
    });
    const fetchMock = vi.fn().mockRejectedValue(error);
    vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try {
      await chatJson([], { model: "gpt-6.2-sol", maxAttempts: 1 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AITunnelError);
    const diagnostics = (caught as AITunnelError).diagnostics!;
    expect(diagnostics.stage).toBe("tls");
    expect(diagnostics.causeCode).toBe("EPROTO");
    expect(JSON.stringify(diagnostics)).not.toContain("secret");
    expect(JSON.stringify(diagnostics)).not.toContain("private.example");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("фиксирует сбой чтения тела и requestId из уже полученных headers", async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue({
      headers: new Headers({ "x-request-id": "request-before-body" }),
      text: async () => {
        throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("socket closed"), { code: "ECONNRESET" }) });
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try {
      await chatJson([], { model: "gpt-6.2-sol", maxAttempts: 1 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AITunnelError);
    expect((caught as AITunnelError).requestId).toBe("request-before-body");
    expect((caught as AITunnelError).diagnostics?.stage).toBe("reading_body");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps all receipts and total cost when a paid chat request succeeds after retry", async () => {
    setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "temporary failure" },
        usage: { cost_rub: 0.2 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "chat-failed", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: '{"ok":true}' } }],
        usage: { cost_rub: 0.3 },
      }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "chat-succeeded" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatJson<{ costRub: number; attempts?: unknown[] }>([], { model: "gpt-5-mini", maxAttempts: 2 });
    expect(result.costRub).toBe(0.5);
    expect(result.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "chat-failed", costRub: 0.2 },
      { status: 200, code: undefined, requestId: "chat-succeeded", costRub: 0.3 },
    ]);
  });

  it("keeps retry receipts when the final paid chat response is invalid", async () => {
    setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "temporary failure" },
        usage: { cost_rub: 0.2 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "invalid-failed", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: "not-json" } }],
        usage: { cost_rub: 0.3 },
      }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "invalid-succeeded" } }));
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await chatJson([], { model: "gpt-5-mini", maxAttempts: 2 });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AITunnelError);
    const error = caught as AITunnelError;
    expect(error.costRub).toBe(0.5);
    expect(error.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "invalid-failed", costRub: 0.2 },
      { status: 200, code: undefined, requestId: "invalid-succeeded", costRub: 0.3 },
    ]);
  });

  it("passes all paid chat receipts from the VLM reviewer to the generation ledger", async () => {
    setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { type: "server_error", message: "temporary failure" },
        usage: { cost_rub: 0.2 },
      }), { status: 500, headers: { "content-type": "application/json", "x-request-id": "vlm-failed", "retry-after": "0.001" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: '{"pass":true,"issues":[],"reason":"ok"}' } }],
        usage: { cost_rub: 0.3 },
      }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "vlm-succeeded" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new AitunnelVlmReviewer().review("ZmFrZQ==", "B", "test page");
    expect(result.costRub).toBe(0.5);
    expect(result.attempts).toEqual([
      { status: 500, code: "server_error", requestId: "vlm-failed", costRub: 0.2 },
      { status: 200, code: undefined, requestId: "vlm-succeeded", costRub: 0.3 },
    ]);
  });
});
