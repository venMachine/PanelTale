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

  const strictAreasByPanel: Record<string, PanelRect[]> = {};
  try {
    const faces = await detectFaces(normalizedRaw);
    for (const panel of panels) {
      const inPanel = faces
        .filter((face) => {
          const cx = face.x + face.width / 2;
          const cy = face.y + face.height / 2;
          return cx >= panel.region.x && cx <= panel.region.x + panel.region.width && cy >= panel.region.y && cy <= panel.region.y + panel.region.height;
        })
        .map((face) => {
          const pad = 0.004;
          const x1 = Math.max(face.x, panel.region.x) - pad;
          const y1 = Math.max(face.y, panel.region.y) - pad;
          const x2 = Math.min(face.x + face.width, panel.region.x + panel.region.width) + pad;
          const y2 = Math.min(face.y + face.height, panel.region.y + panel.region.height) + pad;
          return {
            x: Math.max(0, x1),
            y: Math.max(0, y1),
            width: Math.min(1, x2) - Math.max(0, x1),
            height: Math.min(1, y2) - Math.max(0, y1),
          };
        });
      if (inPanel.length > 0) strictAreasByPanel[panel.panelId] = inPanel;
    }
  } catch {
    warnings.push("local face detection unavailable; using script criticalAreas only");
  }

  try {
    const typeset = await typesetPageBuffer(normalizedRaw, panels, { locale, warnings, strictAreasByPanel });
    await storage().put(final, typeset, "image/png");
    return { rawKey: raw, renderKey: final, rawImage: normalizedRaw, pageImage: typeset, typesetApplied: true, warnings };
  } catch (err) {
    if (!(err instanceof TypesettingError)) throw err;

    warnings.push(`typesetting failed: ${err.message}`);

    try {
      const expanded = expandSafeZonesIterative(panels);
      const typeset = await typesetPageBuffer(normalizedRaw, expanded, { locale, warnings, strictAreasByPanel });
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
