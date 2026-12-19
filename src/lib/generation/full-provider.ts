import { AITunnelError, generateImageOnce } from "../aitunnel";
import { sniffImage } from "../image";
import { storage } from "../storage";
import { assertProfileForProduct } from "./profile";
import type { FullComicGenerator } from "./full-comic";
import type { PreviewInput } from "./provider";
import { buildCoverPrompt, buildPagePrompt } from "./prompt";

async function references(input: PreviewInput) {
  const result: Buffer[] = [];
  for (const hero of input.heroes) {
    for (const key of hero.photoKeys) {
      if (result.length >= 3) return result;
      const image = await storage().get(key);
      if (image) result.push(image);
    }
  }
  return result;
}

function assertImage(image: Buffer) {
  if (!sniffImage(image) || image.length < 10_000) {
    throw new AITunnelError("Invalid or damaged image response", 200, "invalid_image", undefined, false);
  }
}

export class AitunnelFullComicGenerator implements FullComicGenerator {
  constructor(options: { explicitStart?: boolean } = {}) {
    if (process.env.GENERATION_PROVIDER !== "aitunnel") throw new AITunnelError("GENERATION_PROVIDER is not aitunnel", 0, "provider_disabled", undefined, false);
    if (!options.explicitStart) throw new AITunnelError("Explicit server start is required", 0, "explicit_start_required", undefined, false);
    if (process.env.AITUNNEL_LIVE !== "1") throw new AITunnelError("AITUNNEL_LIVE is not set: real generation is disabled", 0, "live_disabled", undefined, false);
  }

  async generatePage({ pageNumber, profile, input }: Parameters<FullComicGenerator["generatePage"]>[0]) {
    assertProfileForProduct(profile, input.productKind ?? "DIGITAL");
    const scriptedInput = { ...input, script: profile.script ?? input.script };
    const prompt = pageNumber === 0 ? buildCoverPrompt(scriptedInput) : buildPagePrompt(scriptedInput, pageNumber);
    const result = await generateImageOnce({
      model: profile.modelId,
      prompt,
      resolution: profile.resolution,
      aspectRatio: profile.aspectRatio,
      extra: profile.extra,
      references: await references(input),
    });
    assertImage(result.data);
    return { image: result.data, costRub: result.costRub, requestId: result.requestId };
  }
}
