import { randomUUID } from "node:crypto";
import path from "node:path";
import { AITunnelError } from "../aitunnel";
import { assertGenerationProviderAllowed } from "../env";
import { chatJsonStreamOnce } from "../aitunnel-stream";
import { parseComicScript, type ComicScript } from "../generation/script";
import { normalizeComicScript } from "../generation/script-normalize";
import { FakeComicScriptWriter } from "../generation/fake-script-writer";
import { createFileScriptStreamSink } from "../generation/script-stream-store";
import { buildFlow2StoryPrompt, assertPromptIsTextOnly } from "./prompts";
import { FLOW2_STORY_MODELS, type Flow2ModelId, type Flow2StoryInput, type Flow2StoryProvider } from "./types";

/**
 * Документированная доступность провайдеров:
 * - gpt-6.2-sol: primary model, text generation via AITunnel chat API
 * - claude-sonnet-4.6: fallback #1, same API surface
 * - gpt-6.1-sol: fallback #2, same API surface
 *
 * При unavailable или ошибке одной модели — одна попытка следующей, без retry внутри.
 */

export interface Flow2ProviderOptions {
  explicitStart?: boolean;
}

async function checkAvailability(modelId: Flow2ModelId) {
  const response = await fetch(`https://api.aitunnel.ru/public/aitunnel/models/chat/${modelId}/providers`, { signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return "unavailable" as const;
  if (!response.ok) return "unknown" as const;
  const data = await response.json() as { model?: string; providers?: Array<{ uptime?: { last_5m?: number | null } }> };
  if (data.model !== modelId) return "unknown" as const;
  if (!data.providers?.length || data.providers.every((provider) => provider.uptime?.last_5m === 0)) return "unavailable" as const;
  return "available" as const;
}

export class AitunnelFlow2StoryProvider implements Flow2StoryProvider {
  readonly modelId: Flow2ModelId;

  constructor(modelId: Flow2ModelId, options: Flow2ProviderOptions = {}) {
    if (!options.explicitStart) {
      throw new AITunnelError("Explicit server start required", 0, "explicit_start_required", undefined, false);
    }
    if (process.env.AITUNNEL_LIVE !== "1") {
      throw new AITunnelError("AITUNNEL_LIVE is not set", 0, "live_disabled", undefined, false);
    }
    this.modelId = modelId;
  }

  async checkAvailability(): Promise<void> {
    const availability = await checkAvailability(this.modelId);
    if (availability === "unavailable") throw new AITunnelError("Model unavailable", 503, "model_unavailable", undefined, false);
    if (availability === "unknown") throw new AITunnelError("Availability unknown", 503, "availability_unknown", undefined, false);
  }

  async write(input: Flow2StoryInput): Promise<{ script: ComicScript; costRub: number | null; requestId: string | null }> {
    const prompt = buildFlow2StoryPrompt(input);
    assertPromptIsTextOnly(prompt);

    const messages = [
      { role: "system" as const, content: "You are a comic book literary author. Return valid JSON only." },
      { role: "user" as const, content: prompt },
    ];

    const sink = createFileScriptStreamSink(path.resolve(".data/flow2-story", this.modelId, randomUUID()));

    const result = await chatJsonStreamOnce<unknown>(messages, {
      model: this.modelId,
      maxTokens: 65_536,
      timeoutMs: 10 * 60_000,
      sink,
    });

    let script: ComicScript;
    try {
      const normalized = normalizeComicScript(result.data);
      script = parseComicScript(normalized.value, {
        locale: input.locale,
        pageCount: input.pageCount,
        sourceSceneCount: 1,
      });
    } catch (error) {
      if (typeof error === "object" && error !== null) {
        Object.assign(error, { costRub: result.costRub ?? null, requestId: result.requestId ?? null });
      }
      throw error;
    }

    return {
      script,
      costRub: result.costRub ?? null,
      requestId: result.requestId ?? null,
    };
  }
}

/**
 * Fake provider для тестов: детерминированный результат без сетевых вызовов.
 * Использует FakeComicScriptWriter для генерации валидного скрипта.
 */
export class FakeFlow2StoryProvider implements Flow2StoryProvider {
  readonly modelId: Flow2ModelId;
  private failMode: "none" | "unavailable" | "error" = "none";
  calls = 0;

  constructor(modelId: Flow2ModelId, options: { failMode?: "none" | "unavailable" | "error" } = {}) {
    this.modelId = modelId;
    this.failMode = options.failMode ?? "none";
  }

  setFailMode(mode: "none" | "unavailable" | "error") {
    this.failMode = mode;
  }

  async write(input: Flow2StoryInput): Promise<{ script: ComicScript; costRub: number | null; requestId: string | null }> {
    this.calls++;

    if (this.failMode === "unavailable") {
      throw new AITunnelError("Model unavailable", 503, "model_unavailable", undefined, false);
    }
    if (this.failMode === "error") {
      throw new Error(`Provider ${this.modelId} failed`);
    }

    const writer = new FakeComicScriptWriter();
    const result = await writer.write({
      occasion: input.occasion,
      styleId: input.styleId,
      locale: input.locale,
      pageCount: input.pageCount,
      characters: input.heroes.map((h) => ({
        name: h.name,
        role: h.role,
        appearance: h.description,
        hasPhotoReference: false,
      })),
      story: { meeting: input.wishes, likes: input.wishes, funny: input.wishes },
      sourceScenes: [{ index: 0, text: input.wishes }],
      dedication: { to: "", from: "", text: "" },
    });

    return {
      script: result.script,
      costRub: null,
      requestId: `fake-${randomUUID()}`,
    };
  }
}

export function createFlow2Providers(options: Flow2ProviderOptions = {}): Flow2StoryProvider[] {
  assertGenerationProviderAllowed();
  if (process.env.GENERATION_PROVIDER === "aitunnel") {
    return FLOW2_STORY_MODELS.map((modelId) => new AitunnelFlow2StoryProvider(modelId, options));
  }
  return FLOW2_STORY_MODELS.map((modelId) => new FakeFlow2StoryProvider(modelId));
}
