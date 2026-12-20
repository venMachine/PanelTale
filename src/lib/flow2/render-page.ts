import sharp from "sharp";
import type { PanelScript, PanelRect, ComicScript } from "../generation/script";
import { typesetPageBuffer, TypesettingError } from "../generation/typesetting";
import { detectFaces } from "./face-detection";
import { storage } from "../storage";
import { createAdminEvent } from "../admin-events";

/**
 * Общий render helper для cover/full flow2.
 *
 * После generate:
 * 1. Нормализует raw через sharp().png()
 * 2. Сохраняет raw как orders/{id}/full/r{rev}/raw-page-{n}.png
 * 3. Вызывает typesetPageBuffer(raw, panels, {locale})
 * 4. Сохраняет итог как orders/{id}/full/r{rev}/page-{n}.png
 * 5. При TypesettingError — пытается расширить safeZone итеративно внутри panel.region
 *    с сохранением criticalAreas. Если и это не помогло — возвращает raw с warning/AdminEvent.
 */

export interface RenderPageResult {
  rawKey: string;
  renderKey: string;
  rawImage: Buffer;
  pageImage: Buffer;
  typesetApplied: boolean;
  warnings: string[];
}

function rawKeyFor(orderId: string, revision: number, pageNumber: number): string {
  return `orders/${orderId}/full/r${revision}/raw-page-${pageNumber}.png`;
}

function pageKeyFor(orderId: string, revision: number, pageNumber: number): string {
  return `orders/${orderId}/full/r${revision}/page-${pageNumber}.png`;
}

function clampRectInsideRegion(rect: PanelRect, region: PanelRect, pad: number): PanelRect | null {
  const regionPadding = 0.005;
  const x = Math.max(rect.x - pad, region.x + regionPadding);
  const y = Math.max(rect.y - pad, region.y + regionPadding);
  const x2 = Math.min(rect.x + rect.width + pad, region.x + region.width - regionPadding);
  const y2 = Math.min(rect.y + rect.height + pad, region.y + region.height - regionPadding);

  if (x2 <= x || y2 <= y) return null;
  return { x, y, width: x2 - x, height: y2 - y };
}

function rectIntersects(a: PanelRect, b: PanelRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function expandSafeZonesIterative(panels: PanelScript[]): PanelScript[] {
  const expandedPanels: PanelScript[] = [];

  for (const panel of panels) {
    if (!panel.safeZone) {
      expandedPanels.push(panel);
      continue;
    }

    let expanded: PanelRect | null = null;
    for (let pad = 0.01; pad <= 0.05; pad += 0.01) {
      const candidate = clampRectInsideRegion(panel.safeZone, panel.region, pad);
      if (!candidate) continue;

      const intersectsCritical = (panel.criticalAreas ?? []).some((area) => rectIntersects(candidate, area));
      const intersectsOther = expandedPanels.some((other) => other.safeZone && rectIntersects(candidate, other.safeZone));

      if (!intersectsCritical && !intersectsOther) {
        expanded = candidate;
        break;
      }
    }

    if (expanded) {
      expandedPanels.push({ ...panel, safeZone: expanded });
    } else {
      expandedPanels.push(panel);
    }
  }

  return expandedPanels;
}

export async function storeRawPage(orderId: string, revision: number, pageNumber: number, rawImage: Buffer) {
  const image = await sharp(rawImage).png().toBuffer();
  const rawKey = rawKeyFor(orderId, revision, pageNumber);
  await storage().put(rawKey, image, "image/png");
  return { rawKey, image };
}

export async function renderPageWithTypeset(
  orderId: string,
  revision: number,
  pageNumber: number,
  rawImage: Buffer,
  panels: PanelScript[],
  locale: string,
): Promise<RenderPageResult> {
  const final = pageKeyFor(orderId, revision, pageNumber);
  const warnings: string[] = [];

  const { rawKey: raw, image: normalizedRaw } = await storeRawPage(orderId, revision, pageNumber, rawImage);

  let protectedPanels = panels;
  try {
    const faces = await detectFaces(normalizedRaw);
    if (faces.length > 0) {
      const pad = 0.004;
      protectedPanels = panels.map((panel) => {
        const inPanel = faces
          .filter((face) => rectIntersects(face, panel.region))
          .map((face) => ({
            x: Math.max(0, face.x - pad),
            y: Math.max(0, face.y - pad),
            width: Math.min(1 - Math.max(0, face.x - pad), face.width + pad * 2),
            height: Math.min(1 - Math.max(0, face.y - pad), face.height + pad * 2),
          }));
        if (inPanel.length === 0) return panel;
        return { ...panel, criticalAreas: [...(panel.criticalAreas ?? []), ...inPanel] };
      });
    }
  } catch {
    warnings.push("local face detection unavailable; using script criticalAreas only");
  }

  try {
    const typeset = await typesetPageBuffer(normalizedRaw, protectedPanels, { locale, warnings });
    await storage().put(final, typeset, "image/png");
    return { rawKey: raw, renderKey: final, rawImage: normalizedRaw, pageImage: typeset, typesetApplied: true, warnings };
  } catch (err) {
    if (!(err instanceof TypesettingError)) throw err;

    warnings.push(`typesetting failed: ${err.message}`);

    try {
      const expanded = expandSafeZonesIterative(protectedPanels);
      const typeset = await typesetPageBuffer(normalizedRaw, expanded, { locale, warnings });
      await storage().put(final, typeset, "image/png");
      await createAdminEvent({
        orderId,
        revision,
        eventType: "typesetting_fallback_expanded",
        pageNumber,
        reason: err.message.slice(0, 200),
      });
      return { rawKey: raw, renderKey: final, rawImage: normalizedRaw, pageImage: typeset, typesetApplied: true, warnings };
    } catch (err2) {
      if (!(err2 instanceof TypesettingError)) throw err2;
      warnings.push(`expanded typesetting also failed: ${err2.message}`);

      await storage().put(final, normalizedRaw, "image/png");
      await createAdminEvent({
        orderId,
        revision,
        eventType: "typesetting_all_failed",
        pageNumber,
        reason: `${err.message}; ${err2.message}`.slice(0, 400),
      });
      return { rawKey: raw, renderKey: final, rawImage: normalizedRaw, pageImage: normalizedRaw, typesetApplied: false, warnings };
    }
  }
}

export function getPagePanels(script: ComicScript, pageNumber: number): PanelScript[] {
  if (pageNumber === 0) return script.cover.panels;
  return script.pages[pageNumber - 1]?.panels ?? [];
}
