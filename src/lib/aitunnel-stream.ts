import { AITunnelError, networkErrorDiagnostics, type CallResult, type ChatMessage } from "./aitunnel";
import { env } from "./env";

export type AITunnelStreamStart = { modelId: string; endpoint: string; path: string; timeoutMs: number; startedAt: string };
export type AITunnelStreamChunk = { index: number; receivedAt: string; totalBytes: number };
export type AITunnelStreamComplete = {
  requestId: string | null;
  finishReason: string;
  usage: Record<string, unknown> | null;
  costRub: number | null;
  firstChunkAt: string | null;
  lastChunkAt: string | null;
  chunkCount: number;
  bytes: number;
};
export type AITunnelStreamFailure = {
  requestId: string | null;
  errorCode: string;
  message: string;
  diagnostics?: unknown;
  finishReason?: string | null;
  usage?: Record<string, unknown> | null;
  costRub?: number | null;
  firstChunkAt: string | null;
  lastChunkAt: string | null;
  chunkCount: number;
  bytes: number;
};
export interface AITunnelStreamSink {
  start(meta: AITunnelStreamStart): Promise<void>;
  append(delta: string, meta: AITunnelStreamChunk): Promise<void>;
  terminal(meta: AITunnelStreamComplete): Promise<void>;
  complete(meta: AITunnelStreamComplete): Promise<void>;
  fail(meta: AITunnelStreamFailure): Promise<void>;
}

export type AITunnelStreamResult<T> = CallResult<T> & {
  finishReason: string;
  usage: Record<string, unknown> | null;
  firstChunkAt: string | null;
  lastChunkAt: string | null;
  chunkCount: number;
  bytes: number;
};

type StreamChunk = {
  id?: string;
  choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
  usage?: Record<string, unknown>;
  error?: { code?: string | number; type?: string; message?: string; request_id?: string };
};

function errorMessage(value: unknown) {
  return typeof value === "string" ? value.slice(0, 500) : "AITunnel stream request failed";
}

export async function chatJsonStreamOnce<T>(
  messages: ChatMessage[],
  options: {
    model: string;
    maxTokens: number;
    timeoutMs: number;
    sink: AITunnelStreamSink;
  },
): Promise<AITunnelStreamResult<T>> {
  const e = env();
  if (!e.AITUNNEL_API_KEY) throw new AITunnelError("AITUNNEL_API_KEY is empty", 0, "no_key", undefined, false);
  const path = "/chat/completions";
  const body = JSON.stringify({
    model: options.model,
    messages,
    response_format: { type: "json_object" },
    max_tokens: options.maxTokens,
    stream: true,
  });
  const timeoutMs = options.timeoutMs;
  const startedAt = new Date().toISOString();
  await options.sink.start({ modelId: options.model, endpoint: new URL(e.AITUNNEL_BASE_URL).origin, path, timeoutMs, startedAt });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let requestId: string | null = null;
  let firstChunkAt: string | null = null;
  let lastChunkAt: string | null = null;
  let chunkCount = 0;
  let bytes = 0;
  let finishReason: string | null = null;
  let usage: Record<string, unknown> | null = null;
  let costRub: number | null = null;
  let costPending = false;
  let doneReceived = false;
  let stage: "sending_or_waiting_response" | "reading_body" = "sending_or_waiting_response";
  let accumulated = "";

  try {
    const response = await fetch(`${e.AITUNNEL_BASE_URL}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${e.AITUNNEL_API_KEY}`, "Content-Type": "application/json" },
      body,
      signal: ctrl.signal,
      redirect: "follow",
    });
    requestId = response.headers.get("x-request-id");
    costPending = response.headers.get("x-aitunnel-cost-pending") === "true";
    stage = "reading_body";
    if (!response.ok) {
      const text = await response.text();
      let payload: { error?: StreamChunk["error"] } = {};
      try { payload = JSON.parse(text) as typeof payload; } catch {}
      const code = payload.error?.type ?? (typeof payload.error?.code === "string" ? payload.error.code : undefined);
      requestId = requestId ?? payload.error?.request_id ?? null;
      throw new AITunnelError(errorMessage(payload.error?.message ?? text), response.status, code, requestId ?? undefined, false);
    }
    if (!response.body) throw new AITunnelError("AITunnel returned an empty stream", 200, "empty_stream", requestId ?? undefined, false);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const processLine = async (sourceLine: string) => {
      const line = sourceLine.trim();
      if (!line.startsWith("data:")) return false;
      const data = line.slice(5).trimStart();
      if (data === "[DONE]") {
        doneReceived = true;
        return true;
      }
      if (!data) return false;
      const receivedAt = new Date().toISOString();
      chunkCount += 1;
      firstChunkAt = firstChunkAt ?? receivedAt;
      lastChunkAt = receivedAt;
      let chunk: StreamChunk;
      try {
        chunk = JSON.parse(data) as StreamChunk;
      } catch {
        throw new AITunnelError("AITunnel returned invalid stream JSON", 200, "invalid_stream", requestId ?? undefined, false);
      }
      requestId = requestId ?? chunk.id ?? null;
      if (chunk.usage && typeof chunk.usage === "object") {
        usage = chunk.usage;
        const rawCost = chunk.usage.cost_rub ?? chunk.usage.cost;
        costRub = !costPending && typeof rawCost === "number" ? rawCost : null;
      }
      if (chunk.error) {
        const code = chunk.error.type ?? (typeof chunk.error.code === "string" ? chunk.error.code : undefined);
        requestId = requestId ?? chunk.error.request_id ?? null;
        throw new AITunnelError(errorMessage(chunk.error.message), typeof chunk.error.code === "number" ? chunk.error.code : 200, code, requestId ?? undefined, false, undefined, costRub);
      }
      const choice = chunk.choices?.[0];
      if (typeof choice?.finish_reason === "string") finishReason = choice.finish_reason;
      const delta = choice?.delta?.content;
      if (typeof delta === "string" && delta) {
        accumulated += delta;
        bytes = Buffer.byteLength(accumulated);
        await options.sink.append(delta, { index: chunkCount - 1, receivedAt, totalBytes: bytes });
      }
      return false;
    };

    streamLoop: while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      while (true) {
        const lineEnd = buffer.indexOf("\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 1);
        if (await processLine(line)) break streamLoop;
      }
    }
    if (!doneReceived) {
      buffer += decoder.decode();
      if (buffer.trim()) await processLine(buffer);
    }
    if (!doneReceived) throw new AITunnelError("AITunnel stream ended without [DONE]", 200, "incomplete_stream", requestId ?? undefined, false, undefined, costRub);
    if (finishReason !== "stop") throw new AITunnelError("Model returned an incomplete stream", 200, "incomplete_response", requestId ?? undefined, false, undefined, costRub);

    await options.sink.terminal({
      requestId,
      finishReason,
      usage,
      costRub,
      firstChunkAt,
      lastChunkAt,
      chunkCount,
      bytes,
    });
    let parsed: T;
    try {
      parsed = JSON.parse(accumulated) as T;
    } catch {
      throw new AITunnelError("Model returned invalid JSON", 200, "invalid_json", requestId ?? undefined, false, undefined, costRub);
    }
    return {
      data: parsed,
      costRub,
      requestId: requestId ?? undefined,
      finishReason,
      usage,
      firstChunkAt,
      lastChunkAt,
      chunkCount,
      bytes,
    };
  } catch (error) {
    const diagnostics = error instanceof AITunnelError
      ? error.diagnostics
      : networkErrorDiagnostics(error, { baseUrl: e.AITUNNEL_BASE_URL, path, timeoutMs, requestBodyBytes: Buffer.byteLength(body), stage });
    const wrapped = error instanceof AITunnelError
      ? error
      : new AITunnelError("AITunnel network stream failed", 0, diagnostics?.causeCode ?? "network_error", requestId ?? undefined, true, diagnostics, costRub);
    await options.sink.fail({
      requestId,
      errorCode: wrapped.code ?? "stream_error",
      message: errorMessage(wrapped.message),
      diagnostics,
      finishReason,
      usage,
      costRub,
      firstChunkAt,
      lastChunkAt,
      chunkCount,
      bytes,
    }).catch(() => {});
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
}
