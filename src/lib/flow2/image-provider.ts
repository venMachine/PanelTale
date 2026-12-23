import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { AITunnelError, generateImage, type AITunnelAttemptReceipt } from "../aitunnel";
import { assertGenerationProviderAllowed } from "../env";
import { sniffImage } from "../image";
import { storage } from "../storage";

/**
 * Image-провайдер для flow2: генерация обложки и страниц комикса.
 *
 * Production: generateImage с explicitStart + AITUNNEL_LIVE=1.
 * Оплаченная полная генерация получает три сетевые попытки, обложка — одну.
 * Fake: детерминированные PNG-заглушки для тестов, без реальных API-вызовов.
 */

export interface Flow2ImageArtifact {
  image: Buffer;
  costRub: number | null;
  requestId: string | null;
  attempts?: AITunnelAttemptReceipt[];
}

export type Flow2ImageQuality = "low" | "medium" | "high";

export interface Flow2ImageGenerateInput {
  prompt: string;
  modelId: string;
  resolution: "1K" | "2K" | "4K";
  aspectRatio: string;
  pageNumber?: number;
  references?: Buffer[];
  quality?: Flow2ImageQuality;
}

export interface Flow2ImageProvider {
  readonly modelId: string;
  generate(input: Flow2ImageGenerateInput): Promise<Flow2ImageArtifact>;
}

export class AitunnelFlow2ImageProvider implements Flow2ImageProvider {
  readonly modelId: string;
  private readonly defaultQuality: Flow2ImageQuality | undefined;
  private readonly maxAttempts: number;

  constructor(modelId: string, options: { explicitStart?: boolean; quality?: Flow2ImageQuality; maxAttempts?: number } = {}) {
    if (!options.explicitStart) {
      throw new AITunnelError("Explicit server start required", 0, "explicit_start_required", undefined, false);
    }
    if (process.env.AITUNNEL_LIVE !== "1") {
      throw new AITunnelError("AITUNNEL_LIVE is not set", 0, "live_disabled", undefined, false);
    }
    this.modelId = modelId;
    // Массовые страницы flux-3-* генерируем в экономичном low, для обложки можно задать high.
    this.defaultQuality = options.quality ?? (modelId.startsWith("flux-") ? "low" : undefined);
    this.maxAttempts = options.maxAttempts ?? 1;
  }

  async generate(input: Flow2ImageGenerateInput): Promise<Flow2ImageArtifact> {
    const quality = input.quality ?? this.defaultQuality;
    const result = await generateImage({
      prompt: input.prompt,
      model: input.modelId,
      resolution: input.resolution,
      aspectRatio: input.aspectRatio,
      references: input.references?.length ? input.references : undefined,
      extra: quality ? { quality } : undefined,
      timeoutMs: 8 * 60_000,
      maxAttempts: this.maxAttempts,
    });
    if (!sniffImage(result.data)) {
      throw new AITunnelError("Response is not a valid image", 200, "invalid_image", result.requestId, false, undefined, result.costRub, result.attempts);
    }
    return {
      image: result.data,
      costRub: result.costRub,
      requestId: result.requestId ?? null,
      attempts: result.attempts,
    };
  }
}

/** Оплаченные страницы: до трёх попыток при сетевых ошибках AITunnel. */
export function createFullJobImageProvider(modelId: string): Flow2ImageProvider {
  return new AitunnelFlow2ImageProvider(modelId, { explicitStart: true, maxAttempts: 3 });
}

const FAKE_FIXTURES_DIR = path.join(process.cwd(), "src/assets/fake-comic");
const fixtureCache = new Map<string, Buffer>();

function loadFakeFixture(name: "cover.png" | "page-1.png"): Buffer {
  let buf = fixtureCache.get(name);
  if (!buf) {
    buf = readFileSync(path.join(FAKE_FIXTURES_DIR, name));
    fixtureCache.set(name, buf);
  }
  return buf;
}

export class FakeFlow2ImageProvider implements Flow2ImageProvider {
  readonly modelId: string;
  calls = 0;
  readonly inputs: Flow2ImageGenerateInput[] = [];
  private failMode: "none" | "unavailable" | "error" = "none";

  constructor(modelId: string, options: { failMode?: "none" | "unavailable" | "error" } = {}) {
    this.modelId = modelId;
    this.failMode = options.failMode ?? "none";
  }

  setFailMode(mode: "none" | "unavailable" | "error") {
    this.failMode = mode;
  }

  async generate(input: Flow2ImageGenerateInput): Promise<Flow2ImageArtifact> {
    this.calls++;
    this.inputs.push(input);

    if (this.failMode === "unavailable") {
      throw new AITunnelError("Model unavailable", 503, "model_unavailable", undefined, false);
    }
    if (this.failMode === "error") {
      throw new Error(`Provider ${this.modelId} failed`);
    }

    const isCover = input.pageNumber === 0;
    const image = loadFakeFixture(isCover ? "cover.png" : "page-1.png");

    return {
      image,
      costRub: null,
      requestId: `fake-${randomUUID()}`,
    };
  }
}

export const FLOW2_IMAGE_MODELS = ["gpt-image-2.6-sunburst", "flux-3-image", "flux-3-1-image"] as const;
export type Flow2ImageModelId = (typeof FLOW2_IMAGE_MODELS)[number];

export async function checkFlow2ImageAvailability(modelId: Flow2ImageModelId) {
  const response = await fetch(`https://api.aitunnel.ru/public/aitunnel/models/images/${modelId}/providers`, { signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return "unavailable" as const;
  if (!response.ok) return "unknown" as const;
  const data = await response.json() as { model?: string; providers?: Array<{ uptime?: { last_5m?: number | null } }> };
  if (data.model !== modelId) return "unknown" as const;
  if (!data.providers?.length || data.providers.every((provider) => provider.uptime?.last_5m === 0)) return "unavailable" as const;
  return "available" as const;
}

export async function loadFlow2ImageReferences(order: { characters: Array<{ photoKeys: string[]; sheetKey: string | null }> }) {
  const references: Buffer[] = [];
  const LIMIT = 4;
  for (const character of order.characters) {
    if (references.length >= LIMIT) break;
    if (character.sheetKey) {
      const image = await storage().get(character.sheetKey);
      if (image) {
        references.push(image);
        continue;
      }
    }
    for (const key of character.photoKeys) {
      if (references.length >= LIMIT) break;
      const image = await storage().get(key);
      if (image) references.push(image);
    }
  }
  return references;
}

export function createFlow2ImageProviders(options: { explicitStart?: boolean; quality?: Flow2ImageQuality } = {}): Flow2ImageProvider[] {
  assertGenerationProviderAllowed();
  if (process.env.GENERATION_PROVIDER === "aitunnel") {
    return FLOW2_IMAGE_MODELS.map((modelId) => new AitunnelFlow2ImageProvider(modelId, options));
  }
  return FLOW2_IMAGE_MODELS.map((modelId) => new FakeFlow2ImageProvider(modelId));
}
