import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AITunnelError } from "../src/lib/aitunnel";
import {
  chatJsonStreamOnce,
  type AITunnelStreamSink,
  type AITunnelStreamStart,
  type AITunnelStreamChunk,
  type AITunnelStreamComplete,
  type AITunnelStreamFailure,
} from "../src/lib/aitunnel-stream";

const MODEL = "gpt-6.2-sol";
const BASE_URL = "https://api.aitunnel.ru/v1";

function sseLine(payload: object): string {
  return `data: ${JSON.stringify(payload)}\n`;
}

function fakeReadableStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(encoder.encode(chunks[i++]!));
      } else {
        controller.close();
      }
    },
  });
}

function createSink() {
  const calls = {
    start: [] as AITunnelStreamStart[],
    append: [] as Array<{ delta: string; meta: AITunnelStreamChunk }>,
    terminal: [] as AITunnelStreamComplete[],
    complete: [] as AITunnelStreamComplete[],
    fail: [] as AITunnelStreamFailure[],
  };
  const sink: AITunnelStreamSink = {
    async start(meta) { calls.start.push(meta); },
    async append(delta, meta) { calls.append.push({ delta, meta }); },
    async terminal(meta) { calls.terminal.push(meta); },
    async complete(meta) { calls.complete.push(meta); },
    async fail(meta) { calls.fail.push(meta); },
  };
  return { sink, calls };
}

function mockFetchOk(sseChunks: string[], headers?: Record<string, string>) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ "x-request-id": "req-test-123", ...headers }),
    body: fakeReadableStream(sseChunks),
  });
}

function setupEnv() {
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
  process.env.AITUNNEL_API_KEY = "test-only-key";
  process.env.AITUNNEL_BASE_URL = BASE_URL;
  process.env.AITUNNEL_FALLBACK_BASE_URL = "https://ru-api.aitunnel.ru/v1";
}

beforeEach(() => {
  setupEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AITUNNEL_API_KEY;
});

describe("chatJsonStreamOnce", () => {
  it("stream:true, точный model gpt-6.2-sol, один fetch, split chunks, комментарии, [DONE], JSON result, usage/cost_rub, requestId, first/last chunk, chunkCount/bytes, incremental sink.append", async () => {
    const sseChunks = [
      ": keep-alive comment\n",
      sseLine({ id: "ch-1", choices: [{ delta: { content: '{"ans' } }] }),
      sseLine({ id: "ch-1", choices: [{ delta: { content: 'wer":"hello"}' } }] }),
      sseLine({
        id: "ch-1",
        choices: [{ finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, cost_rub: 0.5 },
      }),
      "data: [DONE]\n",
    ];

    const fetchMock = mockFetchOk(sseChunks);
    vi.stubGlobal("fetch", fetchMock);
    const { sink, calls } = createSink();

    const result = await chatJsonStreamOnce<{ answer: string }>(
      [{ role: "user", content: "test" }],
      { model: MODEL, maxTokens: 1024, timeoutMs: 30_000, sink },
    );

    // --- request shape ---
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE_URL}/chat/completions`);
    const sentBody = JSON.parse(init.body as string);
    expect(sentBody.stream).toBe(true);
    expect(sentBody.model).toBe(MODEL);
    expect(sentBody.response_format).toEqual({ type: "json_object" });

    // --- result ---
    expect(result.data).toEqual({ answer: "hello" });
    expect(result.requestId).toBe("req-test-123");
    expect(result.finishReason).toBe("stop");
    expect(result.usage).toEqual({ prompt_tokens: 10, completion_tokens: 5, cost_rub: 0.5 });
    expect(result.costRub).toBe(0.5);
    expect(result.chunkCount).toBe(3);
    expect(result.bytes).toBe(18);
    expect(typeof result.firstChunkAt).toBe("string");
    expect(typeof result.lastChunkAt).toBe("string");
    expect(result.firstChunkAt! <= result.lastChunkAt!).toBe(true);

    // --- sink.start ---
    expect(calls.start).toHaveLength(1);
    expect(calls.start[0]).toMatchObject({
      modelId: MODEL,
      endpoint: "https://api.aitunnel.ru",
      path: "/chat/completions",
      timeoutMs: 30_000,
    });
    expect(typeof calls.start[0]!.startedAt).toBe("string");

    // --- incremental sink.append ---
    expect(calls.append).toHaveLength(2);
    expect(calls.append[0]!.delta).toBe('{"ans');
    expect(calls.append[0]!.meta.index).toBe(0);
    expect(calls.append[0]!.meta.totalBytes).toBe(5);
    expect(calls.append[1]!.delta).toBe('wer":"hello"}');
    expect(calls.append[1]!.meta.index).toBe(1);
    expect(calls.append[1]!.meta.totalBytes).toBe(18);

    expect(calls.terminal).toHaveLength(1);
    expect(calls.terminal[0]).toMatchObject({ requestId: "req-test-123", finishReason: "stop", costRub: 0.5 });

    // --- no fail on success ---
    expect(calls.fail).toHaveLength(0);
  });

  it("обрыв без [DONE] сохраняет partial через sink.append и вызывает sink.fail с incomplete_stream", async () => {
    const sseChunks = [
      sseLine({ id: "ch-2", choices: [{ delta: { content: "partial" } }] }),
      sseLine({ id: "ch-2", choices: [{ delta: { content: " text" } }] }),
    ];

    const fetchMock = mockFetchOk(sseChunks);
    vi.stubGlobal("fetch", fetchMock);
    const { sink, calls } = createSink();

    let caught: unknown;
    try {
      await chatJsonStreamOnce<{ x: string }>(
        [{ role: "user", content: "test" }],
        { model: MODEL, maxTokens: 512, timeoutMs: 10_000, sink },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    expect((caught as AITunnelError).code).toBe("incomplete_stream");

    // partial content was appended before the error
    expect(calls.append).toHaveLength(2);
    expect(calls.append[0]!.delta).toBe("partial");
    expect(calls.append[1]!.delta).toBe(" text");

    // sink.fail received incomplete_stream
    expect(calls.fail).toHaveLength(1);
    expect(calls.fail[0]!.errorCode).toBe("incomplete_stream");
    expect(calls.fail[0]!.chunkCount).toBe(2);
    expect(calls.fail[0]!.bytes).toBeGreaterThan(0);
    expect(calls.fail[0]!.firstChunkAt).toBeTruthy();
    expect(calls.fail[0]!.lastChunkAt).toBeTruthy();
  });

  it("finish_reason length не принимается", async () => {
    const sseChunks = [
      sseLine({ id: "ch-3", choices: [{ delta: { content: '{"x":1}' } }] }),
      sseLine({ id: "ch-3", choices: [{ finish_reason: "length" }] }),
      "data: [DONE]\n",
    ];

    const fetchMock = mockFetchOk(sseChunks);
    vi.stubGlobal("fetch", fetchMock);
    const { sink, calls } = createSink();

    let caught: unknown;
    try {
      await chatJsonStreamOnce<{ x: number }>(
        [{ role: "user", content: "test" }],
        { model: MODEL, maxTokens: 2, timeoutMs: 10_000, sink },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    expect((caught as AITunnelError).code).toBe("incomplete_response");

    // sink.fail called
    expect(calls.fail).toHaveLength(1);
    expect(calls.fail[0]!.errorCode).toBe("incomplete_response");
  });

  it("invalid JSON после [DONE] отклоняется", async () => {
    const sseChunks = [
      sseLine({ id: "ch-4", choices: [{ delta: { content: "not valid json at all" } }] }),
      sseLine({ id: "ch-4", choices: [{ finish_reason: "stop" }] }),
      "data: [DONE]\n",
    ];

    const fetchMock = mockFetchOk(sseChunks);
    vi.stubGlobal("fetch", fetchMock);
    const { sink, calls } = createSink();

    let caught: unknown;
    try {
      await chatJsonStreamOnce<{ x: number }>(
        [{ role: "user", content: "test" }],
        { model: MODEL, maxTokens: 256, timeoutMs: 10_000, sink },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    expect((caught as AITunnelError).code).toBe("invalid_json");
    expect(calls.fail).toHaveLength(1);
    expect(calls.fail[0]!.errorCode).toBe("invalid_json");
  });

  it("SSE error вызывает ошибку без retry/fallback", async () => {
    const sseChunks = [
      sseLine({
        id: "ch-5",
        choices: [{ delta: { content: '{"x":' } }],
        usage: { prompt_tokens: 10, completion_tokens: 1, cost_rub: 0.42 },
      }),
      sseLine({
        id: "ch-5",
        error: { type: "rate_limit", code: 429, message: "Too many requests" },
      }),
    ];

    const fetchMock = mockFetchOk(sseChunks);
    vi.stubGlobal("fetch", fetchMock);
    const { sink, calls } = createSink();

    let caught: unknown;
    try {
      await chatJsonStreamOnce<{ x: number }>(
        [{ role: "user", content: "test" }],
        { model: MODEL, maxTokens: 256, timeoutMs: 10_000, sink },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    const err = caught as AITunnelError;
    expect(err.code).toBe("rate_limit");
    expect(err.message).toContain("Too many requests");
    expect(err.costRub).toBe(0.42);

    // exactly one fetch — no retry
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // sink.fail called
    expect(calls.fail).toHaveLength(1);
    expect(calls.fail[0]!.errorCode).toBe("rate_limit");
    expect(calls.fail[0]!.costRub).toBe(0.42);
  });

  it("network error сохраняет safe cause и один fetch", async () => {
    const networkError = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.aitunnel.ru"), {
        name: "Error",
        code: "ENOTFOUND",
        errno: -3008,
        syscall: "getaddrinfo",
        address: "api.aitunnel.ru",
        port: 443,
      }),
    });

    const fetchMock = vi.fn().mockRejectedValue(networkError);
    vi.stubGlobal("fetch", fetchMock);
    const { sink, calls } = createSink();

    let caught: unknown;
    try {
      await chatJsonStreamOnce<{ x: number }>(
        [{ role: "user", content: "test" }],
        { model: MODEL, maxTokens: 256, timeoutMs: 10_000, sink },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AITunnelError);
    const err = caught as AITunnelError;
    expect(err.retryable).toBe(true);
    expect(err.diagnostics).toBeDefined();
    expect(err.diagnostics!.stage).toBe("dns");
    expect(err.diagnostics!.causeCode).toBe("ENOTFOUND");
    expect(err.diagnostics!.syscall).toBe("getaddrinfo");

    // diagnostics must not leak the API key
    const diagJson = JSON.stringify(err.diagnostics);
    expect(diagJson).not.toContain("test-only-key");
    // safe cause fields are preserved
    expect(err.diagnostics!.causeCode).toBe("ENOTFOUND");

    // exactly one fetch — no retry in stream mode
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // sink.fail called with the diagnostics cause code
    expect(calls.fail).toHaveLength(1);
    expect(calls.fail[0]!.errorCode).toBe("ENOTFOUND");
    expect(calls.fail[0]!.chunkCount).toBe(0);
    expect(calls.fail[0]!.bytes).toBe(0);
  });
});
