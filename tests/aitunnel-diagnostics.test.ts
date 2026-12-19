import { afterEach, describe, expect, it, vi } from "vitest";
import { AITunnelError, chatJson, networkErrorDiagnostics } from "../src/lib/aitunnel";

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
});
