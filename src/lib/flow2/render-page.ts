import { storage } from "../storage";
import type { ComicScript, PanelScript } from "../generation/script";

export interface StoredGeneratedPage {
  rawKey: string;
  renderKey: string;
  rawImage: Buffer;
  pageImage: Buffer;
}

/** Возвращает панели конкретной страницы из валидированного сценария. */
export function getPagePanels(script: ComicScript | null | undefined, pageNumber: number): PanelScript[] {
  if (!script) throw new Error("Validated script is required");
  const page = pageNumber === 0
    ? script.cover
    : script.pages.find((item) => item.pageNumber === pageNumber);
  if (!page) throw new Error(`Page ${pageNumber} not found in validated script`);
  return page.panels;
}

/**
 * Сохраняет готовую страницу. Текст, подписи и облачка уже нарисованы моделью;
 * никакой программной вёрстки или дорисовки поверх изображения нет.
 */
export async function storeGeneratedPage(
  rawImage: Buffer,
  target: { orderId: string; revision: number; pageNumber: number },
): Promise<StoredGeneratedPage> {
  const sharp = (await import("sharp")).default;
  const metadata = await sharp(rawImage).metadata();
  if (metadata.format !== "png") {
    throw new Error(`Provider image must be PNG, got ${metadata.format ?? "unknown"}`);
  }
  const normalized = await sharp(rawImage).rotate().png().toBuffer();
  const base = `orders/${target.orderId}/full/r${target.revision}`;
  const rawKey = `${base}/raw/page-${target.pageNumber}.png`;
  const renderKey = `${base}/page-${target.pageNumber}.png`;
  await storage().put(rawKey, normalized, "image/png");
  await storage().put(renderKey, normalized, "image/png");
  return { rawKey, renderKey, rawImage: normalized, pageImage: normalized };
}
