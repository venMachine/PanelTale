import { env } from "./env";

/**
 * Клиент AITunnel (OpenAI-совместимый). Единственная точка выхода к моделям.
 * Ретраи на сетевые/5xx/429, переключение на зеркало ru-api при сетевой ошибке,
 * стоимость из usage.cost_rub (или «отложенная» — тогда добираем по X-Request-Id).
 */

export type AITunnelNetworkDiagnostics = {
  endpoint: string;
  path: string;
  timeoutMs: number;
  requestBodyBytes: number;
  stage: "dns" | "tcp" | "tls" | "sending_or_waiting_response" | "reading_body" | "unknown";
  timedOut: boolean;
  causeName: string | null;
  causeCode: string | null;
  causeMessage: string | null;
  errno: string | number | null;
  syscall: string | null;
  address: string | null;
  port: string | number | null;
};

function safeDiagnosticText(value: unknown) {
  if (typeof value !== "string" || !value) return null;
  return value
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(authorization|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .slice(0, 300);
}

export function networkErrorDiagnostics(error: unknown, context: { baseUrl: string; path: string; timeoutMs: number; requestBodyBytes: number; stage: AITunnelNetworkDiagnostics["stage"] }): AITunnelNetworkDiagnostics {
  const outer = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const cause = outer.cause && typeof outer.cause === "object" ? outer.cause as Record<string, unknown> : outer;
  const code = typeof cause.code === "string" ? cause.code : null;
  const message = safeDiagnosticText(cause.message);
  const name = typeof cause.name === "string" ? cause.name : null;
  let stage = context.stage;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") stage = "dns";
  else if (["ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"].includes(code ?? "")) stage = "tcp";
  else if (code === "EPROTO" || /TLS|SSL|certificate|CERT_/i.test(`${code ?? ""} ${message ?? ""}`)) stage = "tls";
  else if (code === "UND_ERR_HEADERS_TIMEOUT") stage = "sending_or_waiting_response";
  else if (code === "UND_ERR_BODY_TIMEOUT") stage = "reading_body";
  const timedOut = name === "AbortError" || name === "TimeoutError" || code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT" || code === "UND_ERR_HEADERS_TIMEOUT" || code === "UND_ERR_BODY_TIMEOUT";
  return {
    endpoint: new URL(context.baseUrl).origin,
    path: context.path,
    timeoutMs: context.timeoutMs,
    requestBodyBytes: context.requestBodyBytes,
    stage,
    timedOut,
    causeName: name,
    causeCode: code,
    causeMessage: message,
    errno: typeof cause.errno === "string" || typeof cause.errno === "number" ? cause.errno : null,
    syscall: typeof cause.syscall === "string" ? cause.syscall : null,
    address: typeof cause.address === "string" ? cause.address : null,
    port: typeof cause.port === "string" || typeof cause.port === "number" ? cause.port : null,
  };
}

export class AITunnelError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string | undefined,
    public requestId: string | undefined,
    public retryable: boolean,
    public diagnostics?: AITunnelNetworkDiagnostics,
    public costRub: number | null = null,
    public attempts: AITunnelAttemptReceipt[] = [],
  ) {
    super(message);
    this.name = "AITunnelError";
  }
}

export type AITunnelAttemptReceipt = {
  status: number;
  code: string | undefined;
  requestId: string | null;
  costRub: number | null;
};

function totalAttemptCost(attempts: AITunnelAttemptReceipt[]): number | null {
  const knownCosts = attempts.map((item) => item.costRub).filter((value): value is number => value !== null);
  return knownCosts.length > 0 ? knownCosts.reduce((sum, value) => sum + value, 0) : null;
}

export type CallResult<T> = {
  data: T;
  costRub: number | null; // null — стоимость ещё не рассчитана (cost pending)
  requestId?: string;
  attempts?: AITunnelAttemptReceipt[];
};

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function post<T>(
  path: string,
  body: unknown,
  opts: { timeoutMs: number; maxAttempts?: number },
): Promise<CallResult<T>> {
  const e = env();
  if (!e.AITUNNEL_API_KEY) throw new AITunnelError("AITUNNEL_API_KEY is empty", 0, "no_key", undefined, false);
  const bases = [e.AITUNNEL_BASE_URL, e.AITUNNEL_FALLBACK_BASE_URL];
  const maxAttempts = opts.maxAttempts ?? 3;
  const serializedBody = JSON.stringify(body);
  const requestBodyBytes = Buffer.byteLength(serializedBody);
  let baseIdx = 0;
  let lastErr: unknown;
  const attempts: AITunnelAttemptReceipt[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    let responseRequestId: string | undefined;
    let responseStatus = 0;
    let stage: AITunnelNetworkDiagnostics["stage"] = "sending_or_waiting_response";
    try {
      const res = await fetch(`${bases[baseIdx]}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${e.AITUNNEL_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: serializedBody,
        signal: ctrl.signal,
        redirect: "follow",
      });
      responseRequestId = res.headers.get("x-request-id") ?? undefined;
      responseStatus = res.status;
      const requestId = responseRequestId;
      stage = "reading_body";
      const text = await res.text();
      if (!res.ok) {
        let code: string | undefined;
        let msg = text.slice(0, 500);
        let payload: { error?: { type?: string; code?: string; message?: string }; usage?: { cost_rub?: unknown; cost?: unknown } } = {};
        try {
          payload = JSON.parse(text) as typeof payload;
          code = payload.error?.type ?? payload.error?.code;
          msg = payload.error?.message ?? msg;
        } catch {}
        const pending = res.headers.get("x-aitunnel-cost-pending") === "true";
        const rawCost = payload.usage?.cost_rub ?? payload.usage?.cost;
        const costRub = !pending && typeof rawCost === "number" ? rawCost : null;
        attempts.push({ status: res.status, code, requestId: requestId ?? null, costRub });
        const retryable = RETRYABLE_STATUS.has(res.status) && code !== "provider_error";
        const err = new AITunnelError(msg, res.status, code, requestId, retryable, undefined, totalAttemptCost(attempts), [...attempts]);
        if (!retryable || attempt === maxAttempts) throw err;
        lastErr = err;
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * attempt);
        continue;
      }
      const json = JSON.parse(text);
      const pending = res.headers.get("x-aitunnel-cost-pending") === "true";
      const cost = json?.usage?.cost_rub ?? json?.usage?.cost;
      const costRub = !pending && typeof cost === "number" ? cost : null;
      attempts.push({ status: res.status, code: undefined, requestId: requestId ?? null, costRub });
      return {
        data: json as T,
        costRub: totalAttemptCost(attempts),
        requestId,
        attempts,
      };
    } catch (err) {
      if (err instanceof AITunnelError && !err.retryable) throw err;
      if (err instanceof AITunnelError) {
        lastErr = err;
      } else {
        const diagnostics = networkErrorDiagnostics(err, { baseUrl: bases[baseIdx]!, path, timeoutMs: opts.timeoutMs, requestBodyBytes, stage });
        const code = diagnostics.causeCode ?? "network_error";
        attempts.push({ status: responseStatus, code, requestId: responseRequestId ?? null, costRub: null });
        lastErr = new AITunnelError("AITunnel network request failed", 0, code, responseRequestId, true, diagnostics, totalAttemptCost(attempts), [...attempts]);
        baseIdx = (baseIdx + 1) % bases.length;
      }
      if (attempt === maxAttempts) break;
      await sleep(1500 * attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastErr instanceof Error) throw lastErr;
  throw new AITunnelError("AITunnel request failed", 0, undefined, undefined, true);
}

/** Добор отложенной стоимости по X-Request-Id (404, пока не рассчитана). */
export async function fetchSettledCost(requestId: string): Promise<number | null> {
  const e = env();
  const res = await fetch(`${e.AITUNNEL_BASE_URL}/aitunnel/requests/${encodeURIComponent(requestId)}`, {
    headers: { Authorization: `Bearer ${e.AITUNNEL_API_KEY}` },
  });
  if (!res.ok) return null;
  const j = await res.json();
  const cost = j?.cost_rub ?? j?.usage?.cost_rub ?? j?.cost;
  return typeof cost === "number" ? cost : null;
}

// ---------- Текст ----------

export type ChatTextPart = { type: "text"; text: string };
export type ChatImagePart = { type: "image_url"; image_url: { url: string } };
export type ChatContentPart = ChatTextPart | ChatImagePart;

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ChatContentPart[];
};

function serializeMessages(messages: ChatMessage[]) {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

export async function chatJson<T>(
  messages: ChatMessage[],
  opts: { model?: string; temperature?: number; maxAttempts?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<CallResult<T>> {
  const r = await post<{ choices: { message: { content: string }; finish_reason?: string }[] }>(
    "/chat/completions",
    {
      model: opts.model ?? env().AITUNNEL_TEXT_MODEL,
      messages: serializeMessages(messages),
      response_format: { type: "json_object" },
      temperature: opts.temperature ?? 0.8,
      ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    },
    { timeoutMs: opts.timeoutMs ?? 120_000, maxAttempts: opts.maxAttempts ?? 3 },
  );
  const choice = r.data.choices?.[0];
  if (!choice) throw new AITunnelError("Model returned no completion", 200, "empty_response", r.requestId, false, undefined, r.costRub, r.attempts);
  if (choice.finish_reason === "length") throw new AITunnelError("Model returned an incomplete response", 200, "incomplete_response", r.requestId, false, undefined, r.costRub, r.attempts);
  const content = choice.message?.content ?? "";
  let parsed: T;
  try {
    parsed = JSON.parse(content) as T;
  } catch {
    throw new AITunnelError("Model returned invalid JSON", 200, "invalid_json", r.requestId, false, undefined, r.costRub, r.attempts);
  }
  return { ...r, data: parsed };
}

// ---------- Картинки ----------

export type ImageRequest = {
  prompt: string;
  model?: string;
  resolution?: "1K" | "2K" | "4K";
  aspectRatio?: string;
  /** PNG/JPEG/WebP буферы или https-URL — лист персонажа, фото героя, стиль. */
  references?: Array<Buffer | string>;
  seed?: number;
  /** Доп. параметры, только из allowed_passthrough_parameters модели. */
  extra?: Record<string, unknown>;
};

function toDataUrl(buf: Buffer): string {
  // Определяем тип по сигнатуре
  const isPng = buf[0] === 0x89 && buf[1] === 0x50;
  const isWebp = buf.subarray(8, 12).toString("ascii") === "WEBP";
  const mime = isPng ? "image/png" : isWebp ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

export async function generateImage(req: ImageRequest & { maxAttempts?: number; timeoutMs?: number }): Promise<CallResult<Buffer>> {
  const e = env();
  const body: Record<string, unknown> = {
    model: req.model ?? e.AITUNNEL_IMAGE_MODEL,
    prompt: req.prompt,
    n: 1,
    ...(req.extra ?? {}),
  };
  if (req.resolution) body.resolution = req.resolution;
  if (req.aspectRatio) body.aspect_ratio = req.aspectRatio;
  if (req.seed !== undefined) body.seed = req.seed;
  if (req.references?.length) {
    body.input_references = req.references.map((r) => ({
      type: "image_url",
      image_url: { url: typeof r === "string" ? r : toDataUrl(r) },
    }));
  }
  // Провайдер может думать до 9 минут; держим запас.
  const r = await post<{ data: { b64_json?: string }[] }>("/images/generations", body, {
    timeoutMs: req.timeoutMs ?? 10 * 60_000,
    maxAttempts: req.maxAttempts ?? 2,
  });
  const b64 = r.data.data?.[0]?.b64_json;
  if (!b64) throw new AITunnelError("No image in response", 200, "no_image", r.requestId, true, undefined, r.costRub, r.attempts);
  return { ...r, data: Buffer.from(b64, "base64") };
}

/** Одиночный вызов без повторов — для контролируемого платного запуска. */
export async function generateImageOnce(req: ImageRequest, timeoutMs = 8 * 60_000): Promise<CallResult<Buffer>> {
  return generateImage({ ...req, maxAttempts: 1, timeoutMs });
}

/** Общий хвост промпта: модели не должны рисовать текст — всё накладываем сами. */
export const NO_TEXT_SUFFIX =
  "Absolutely no text, no letters, no numbers, no captions, no speech bubbles, no signs with writing, no watermarks, no logos.";
