import { env } from "./env";

/**
 * Клиент AITunnel (OpenAI-совместимый). Единственная точка выхода к моделям.
 * Ретраи на сетевые/5xx/429, переключение на зеркало ru-api при сетевой ошибке,
 * стоимость из usage.cost_rub (или «отложенная» — тогда добираем по X-Request-Id).
 */

export class AITunnelError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string | undefined,
    public requestId: string | undefined,
    public retryable: boolean,
  ) {
    super(message);
    this.name = "AITunnelError";
  }
}

export type CallResult<T> = {
  data: T;
  costRub: number | null; // null — стоимость ещё не рассчитана (cost pending)
  requestId?: string;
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
  let baseIdx = 0;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    try {
      const res = await fetch(`${bases[baseIdx]}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${e.AITUNNEL_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const requestId = res.headers.get("x-request-id") ?? undefined;
      const text = await res.text();
      if (!res.ok) {
        let code: string | undefined;
        let msg = text.slice(0, 500);
        try {
          const j = JSON.parse(text);
          code = j?.error?.type ?? j?.error?.code;
          msg = j?.error?.message ?? msg;
        } catch {}
        const retryable = RETRYABLE_STATUS.has(res.status) && code !== "provider_error";
        const err = new AITunnelError(msg, res.status, code, requestId, retryable);
        if (!retryable || attempt === maxAttempts) throw err;
        lastErr = err;
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * attempt);
        continue;
      }
      const json = JSON.parse(text);
      const pending = res.headers.get("x-aitunnel-cost-pending") === "true";
      const cost = json?.usage?.cost_rub ?? json?.usage?.cost;
      return {
        data: json as T,
        costRub: !pending && typeof cost === "number" ? cost : null,
        requestId,
      };
    } catch (err) {
      if (err instanceof AITunnelError && !err.retryable) throw err;
      lastErr = err;
      // Сетевая ошибка / таймаут — пробуем зеркало
      if (!(err instanceof AITunnelError)) baseIdx = (baseIdx + 1) % bases.length;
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

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function chatJson<T>(
  messages: ChatMessage[],
  opts: { model?: string; temperature?: number } = {},
): Promise<CallResult<T>> {
  const r = await post<{ choices: { message: { content: string } }[] }>(
    "/chat/completions",
    {
      model: opts.model ?? env().AITUNNEL_TEXT_MODEL,
      messages,
      response_format: { type: "json_object" },
      temperature: opts.temperature ?? 0.8,
    },
    { timeoutMs: 120_000 },
  );
  const content = r.data.choices?.[0]?.message?.content ?? "";
  let parsed: T;
  try {
    parsed = JSON.parse(content) as T;
  } catch {
    throw new AITunnelError("Model returned invalid JSON", 200, "invalid_json", r.requestId, true);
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

export async function generateImage(req: ImageRequest): Promise<CallResult<Buffer>> {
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
    timeoutMs: 10 * 60_000,
    maxAttempts: 2,
  });
  const b64 = r.data.data?.[0]?.b64_json;
  if (!b64) throw new AITunnelError("No image in response", 200, "no_image", r.requestId, true);
  return { ...r, data: Buffer.from(b64, "base64") };
}

/** Общий хвост промпта: модели не должны рисовать текст — всё накладываем сами. */
export const NO_TEXT_SUFFIX =
  "Absolutely no text, no letters, no numbers, no captions, no speech bubbles, no signs with writing, no watermarks, no logos.";
