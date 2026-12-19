import { env } from "../env";
import { parseComicScript, type ComicScript } from "./script";

export type ProductionProfile = {
  version: 1;
  modelId: string;
  resolution: "1K" | "2K" | "4K";
  quality: string;
  aspectRatio: string;
  extra: Record<string, unknown>;
  printApproved: boolean;
  fallbackModelIds: readonly string[];
  scriptModelId?: string;
  normalizationVersion?: string;
  scriptHash?: string;
  script?: ComicScript;
};

export class GenerationProfileError extends Error {
  code = "unsupported_profile";

  constructor(message: string) {
    super(message);
    this.name = "GenerationProfileError";
  }
}

export function assertExactModelId(modelId: string) {
  const normalized = modelId.trim();
  if (!normalized || /^(latest|auto|automatic|default|\*)$/i.test(normalized)) {
    throw new GenerationProfileError("Exact production model ID is required");
  }
  return normalized;
}

export function createProductionProfile(input: {
  modelId: string;
  resolution?: "1K" | "2K" | "4K";
  quality?: string;
  aspectRatio?: string;
  extra?: Record<string, unknown>;
  printApproved?: boolean;
  scriptModelId?: string;
  normalizationVersion?: string;
  scriptHash?: string;
  script?: ComicScript;
}): ProductionProfile {
  return Object.freeze({
    version: 1 as const,
    modelId: assertExactModelId(input.modelId),
    resolution: input.resolution ?? "2K",
    quality: input.quality ?? "provider_default",
    aspectRatio: input.aspectRatio ?? "2:3",
    extra: Object.freeze({ ...(input.extra ?? {}) }),
    printApproved: input.printApproved ?? false,
    fallbackModelIds: Object.freeze([]),
    ...(input.scriptModelId ? { scriptModelId: assertExactModelId(input.scriptModelId) } : {}),
    ...(input.normalizationVersion ? { normalizationVersion: input.normalizationVersion } : {}),
    ...(input.scriptHash ? { scriptHash: input.scriptHash } : {}),
    ...(input.script ? { script: parseComicScript(input.script) } : {}),
  });
}

export function resolveProductionProfile() {
  const e = env();
  return createProductionProfile({ modelId: e.AITUNNEL_IMAGE_MODEL, resolution: e.AITUNNEL_IMAGE_RESOLUTION });
}

export function productionProfileFromRevision(value: unknown): ProductionProfile {
  if (!value || typeof value !== "object") throw new GenerationProfileError("Revision profile is missing");
  const stored = value as Record<string, unknown>;
  if (stored.version !== 1) throw new GenerationProfileError("Unsupported revision profile version");
  if (Array.isArray(stored.fallbackModelIds) && stored.fallbackModelIds.length > 0) {
    throw new GenerationProfileError("Automatic model fallback is disabled");
  }
  return createProductionProfile({
    modelId: String(stored.modelId ?? ""),
    resolution: stored.resolution as "1K" | "2K" | "4K",
    quality: typeof stored.quality === "string" ? stored.quality : undefined,
    aspectRatio: typeof stored.aspectRatio === "string" ? stored.aspectRatio : undefined,
    extra: stored.extra && typeof stored.extra === "object" ? stored.extra as Record<string, unknown> : {},
    printApproved: stored.printApproved === true,
    scriptModelId: typeof stored.scriptModelId === "string" ? stored.scriptModelId : undefined,
    normalizationVersion: typeof stored.normalizationVersion === "string" ? stored.normalizationVersion : undefined,
    scriptHash: typeof stored.scriptHash === "string" ? stored.scriptHash : undefined,
    script: stored.script as ComicScript | undefined,
  });
}

export function inheritProductionProfile(revisionProfile: unknown, currentProfile: ProductionProfile) {
  return revisionProfile ? productionProfileFromRevision(revisionProfile) : currentProfile;
}

export function assertProfileForProduct(profile: ProductionProfile, productKind: "DIGITAL" | "PRINT") {
  if (productKind === "PRINT" && !profile.printApproved) {
    throw new GenerationProfileError("Digital profile is not approved for print");
  }
}
