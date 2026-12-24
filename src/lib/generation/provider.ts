import sharp from "sharp";
import { AITunnelError, generateImageOnce, NO_TEXT_SUFFIX } from "../aitunnel";
import { assertGenerationProviderAllowed } from "../env";
import { sniffImage } from "../image";
import { storage } from "../storage";
import { assertProfileForProduct, resolveProductionProfile, type ProductionProfile } from "./profile";
import type { ComicScript } from "./script";
import { buildCoverPrompt, buildPagePrompt } from "./prompt";

/**
 * Generation provider interface для бесплатного предпросмотра (обложка + стр. 1).
 *
 * - test: детерминированные заглушки без AI и без платных запросов.
 *   Результат явно подписан TEST PREVIEW и никогда не выдаётся за работу ИИ.
 * - aitunnel: production-адаптер. Работает ТОЛЬКО при AITUNNEL_LIVE=1 —
 *   конфигурация сама по себе (GENERATION_PROVIDER=aitunnel) не может
 *   привести к платному вызову из worker или автозапуска Preview.
 */
export interface PreviewInput {
  title?: string;
  styleId: string;
  occasion: string;
  heroes: Array<{ name: string; role: string; appearance: string; photoKeys: string[] }>;
  story: { meeting: string; likes: string; funny: string };
  scenes: string[];
  dedication: { to: string; from: string; text: string };
  locale: string;
  productKind?: "DIGITAL" | "PRINT";
  script?: ComicScript;
}

export interface PreviewArtifact {
  image: Buffer;
  costRub: number | null;
  requestId?: string;
}

export interface PreviewProvider {
  readonly profile?: ProductionProfile;
  generateCover(input: PreviewInput): Promise<PreviewArtifact>;
  generatePageOne(input: PreviewInput): Promise<PreviewArtifact>;
}

function labelSvg(styleId: string, kind: string, width: number, height: number) {
  const text = `TEST PREVIEW — NOT AI`;
  const sub = `${styleId} · ${kind}`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect width="100%" height="100%" fill="#1c1b2e"/>
      <rect x="24" y="24" width="${width - 48}" height="${height - 48}" fill="none" stroke="#f3eadb" stroke-width="2"/>
      <text x="50%" y="48%" fill="#f3eadb" font-family="sans-serif" font-size="${Math.round(width / 14)}" text-anchor="middle">${text}</text>
      <text x="50%" y="56%" fill="#f3eadb" opacity="0.7" font-family="sans-serif" font-size="${Math.round(width / 22)}" text-anchor="middle">${sub}</text>
    </svg>`,
  );
}

class TestPreviewProvider implements PreviewProvider {
  async generateCover(input: PreviewInput) {
    return { image: await sharp(labelSvg(input.styleId, "cover", 640, 960)).png().toBuffer(), costRub: null };
  }
  async generatePageOne(input: PreviewInput) {
    return { image: await sharp(labelSvg(input.styleId, "page 1", 960, 640)).png().toBuffer(), costRub: null };
  }
}

class FailingPreviewProvider implements PreviewProvider {
  async generateCover(): Promise<PreviewArtifact> {
    throw new Error("provider down");
  }
  async generatePageOne(): Promise<PreviewArtifact> {
    throw new Error("provider down");
  }
}

// ---------- Production-адаптер AITunnel ----------

const STYLE_PRESETS: Record<string, string> = {
  manga: "black-and-white manga illustration, ink linework, screentone shading, expressive emotions",
  superhero: "dynamic superhero comic art, bold colors, heavy shadows, heroic low-angle composition, american comic style",
  fairytale: "soft watercolor children's book illustration, warm gentle light, cozy storybook feeling",
  webtoon: "colorful webtoon comic style, soft lighting, modern korean webcomic aesthetic",
};

const OCCASION_HINTS: Record<string, string> = {
  birthday: "birthday celebration mood",
  anniversary: "romantic anniversary mood",
  newyear: "new year winter celebration mood",
  christmas: "cozy christmas mood",
  valentines: "romantic valentine mood",
  feb23: "heroic defender mood",
  march8: "gentle spring mood",
  kids: "kind fairy-tale mood for a child",
  other: "warm personal story mood",
};

function heroDescriptions(input: PreviewInput) {
  return input.heroes
    .map((hero, index) => {
      const parts = [`character ${index + 1}: ${hero.name}`];
      if (hero.role) parts.push(hero.role);
      if (hero.appearance) parts.push(hero.appearance);
      if (hero.photoKeys.length) parts.push("use the attached photo reference for the face");
      return parts.join(", ");
    })
    .join("; ");
}

async function loadReferences(input: PreviewInput, limit = 3): Promise<Buffer[]> {
  const refs: Buffer[] = [];
  for (const hero of input.heroes) {
    for (const key of hero.photoKeys) {
      if (refs.length >= limit) return refs;
      const buf = await storage().get(key);
      if (buf) refs.push(buf);
    }
  }
  return refs;
}

function assertImage(buf: Buffer, what: string) {
  if (!sniffImage(buf)) throw new AITunnelError(`${what}: response is not a valid image`, 200, "invalid_image", undefined, false);
  if (buf.length < 10_000) throw new AITunnelError(`${what}: suspiciously small image`, 200, "invalid_image", undefined, false);
}

export class AitunnelPreviewProvider implements PreviewProvider {
  readonly profile: ProductionProfile;

  constructor(options: { profile?: ProductionProfile; explicitStart?: boolean } = {}) {
    if (!options.explicitStart) {
      throw new AITunnelError("Explicit server start is required", 0, "explicit_start_required", undefined, false);
    }
    if (process.env.AITUNNEL_LIVE !== "1") {
      throw new AITunnelError("AITUNNEL_LIVE is not set: real generation is disabled", 0, "live_disabled", undefined, false);
    }
    this.profile = options.profile ?? resolveProductionProfile();
  }

  async generateCover(input: PreviewInput): Promise<PreviewArtifact> {
    assertProfileForProduct(this.profile, input.productKind ?? "DIGITAL");
    const prompt = input.script ? buildCoverPrompt(input) : [
      `Raw book cover artwork for a personal comic book, ${STYLE_PRESETS[input.styleId] ?? STYLE_PRESETS.manga}.`,
      `Scene: ${OCCASION_HINTS[input.occasion] ?? OCCASION_HINTS.other}.`,
      `Characters: ${heroDescriptions(input)}.`,
      "Warm emotional composition, clear space for deterministic title typesetting, no background clutter.",
      NO_TEXT_SUFFIX,
    ].join(" ");
    const references = await loadReferences(input);
    const result = await generateImageOnce({
      prompt,
      model: this.profile.modelId,
      resolution: this.profile.resolution,
      aspectRatio: this.profile.aspectRatio,
      extra: this.profile.extra,
      references: references.length ? references : undefined,
    });
    assertImage(result.data, "cover");
    return { image: result.data, costRub: result.costRub, requestId: result.requestId };
  }

  async generatePageOne(input: PreviewInput): Promise<PreviewArtifact> {
    assertProfileForProduct(this.profile, input.productKind ?? "DIGITAL");
    const scene = input.scenes.find((s) => s.trim()) || input.story.meeting;
    const prompt = input.script ? buildPagePrompt(input, 1) : [
      `One raw comic book page, single wide panel, ${STYLE_PRESETS[input.styleId] ?? STYLE_PRESETS.manga}.`,
      `Scene: ${scene}.`,
      `Characters: ${heroDescriptions(input)}.`,
      "Clear storytelling composition, emotional moment.",
      NO_TEXT_SUFFIX,
    ].join(" ");
    const references = await loadReferences(input);
    const result = await generateImageOnce({
      prompt,
      model: this.profile.modelId,
      resolution: this.profile.resolution,
      aspectRatio: this.profile.aspectRatio,
      extra: this.profile.extra,
      references: references.length ? references : undefined,
    });
    assertImage(result.data, "page one");
    return { image: result.data, costRub: result.costRub, requestId: result.requestId };
  }
}

export function getPreviewProvider(options: { profile?: ProductionProfile; explicitStart?: boolean } = {}): PreviewProvider {
  assertGenerationProviderAllowed();
  // В этапе реальных платных запросов нет: aitunnel-адаптер объявлен, но не вызывается.
  if (process.env.GENERATION_PROVIDER === "aitunnel") return new AitunnelPreviewProvider(options);
  // Тестовый рычаг для проверки обработки ошибок без платных запросов.
  if (process.env.GENERATION_PROVIDER === "failing") return new FailingPreviewProvider();
  return new TestPreviewProvider();
}
