import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { db } from "../db";
import { storage } from "../storage";
import { parseComicScript, type PanelScript, type PanelRect, type ComicScript } from "./script";
import { productionProfileFromRevision } from "./profile";
import { buildVectorMastheadLine, layoutVectorText } from "./vector-text";

export type Rect = PanelRect;
export class TypesettingError extends Error {
  code = "typesetting_failed";
}
const FONT_FILES = {
  latin: path.resolve("src/assets/fonts/NotoSans-Variable.ttf"),
  cjk: path.resolve("src/assets/fonts/NotoSansSC-Variable.ttf"),
  comic: path.resolve(process.env.COMIC_BODY_FONT_FILE || "src/assets/fonts/RussoOne-Regular.ttf"),
  display: path.resolve(process.env.COMIC_DISPLAY_FONT_FILE || "src/assets/fonts/RussoOne-Regular.ttf"),
};

async function buildComicMasthead(title: string, locale: string, canvasWidth: number): Promise<Buffer | null> {
  const clean = title.trim();
  if (!clean) return null;
  const fontFile = locale === "zh" ? FONT_FILES.cjk : FONT_FILES.display;
  const colonIdx = clean.indexOf(":");
  let line1 = clean;
  let line2 = "";
  if (colonIdx > 0 && colonIdx < clean.length - 1) {
    line1 = clean.slice(0, colonIdx + 1).trim();
    line2 = clean.slice(colonIdx + 1).trim();
  } else {
    const words = clean.split(/\s+/);
    if (words.length >= 3) {
      const mid = Math.ceil(words.length / 2);
      line1 = words.slice(0, mid).join(" ");
      line2 = words.slice(mid).join(" ");
    }
  }
  const upper1 = line1.toLocaleUpperCase(locale);
  const upper2 = line2.toLocaleUpperCase(locale);
  const bottom = buildVectorMastheadLine({
    text: upper2 || upper1,
    fontFile,
    targetWidth: Math.round(canvasWidth * 0.82),
    topColor: "#ff6d84",
    bottomColor: "#ffc9a6",
  });
  if (!line2) return bottom.svg;

  const top = buildVectorMastheadLine({
    text: upper1,
    fontFile,
    targetWidth: Math.min(Math.round(canvasWidth * 0.56), Math.round(bottom.width * 0.86)),
    topColor: "#ffffff",
    bottomColor: "#dbe3f5",
  });
  const gap = Math.max(2, Math.round(canvasWidth * 0.006));
  const width = Math.max(top.width, bottom.width);
  const height = top.height + gap + bottom.height;
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: top.svg, left: Math.round((width - top.width) / 2), top: 0 },
      { input: bottom.svg, left: Math.round((width - bottom.width) / 2), top: top.height + gap },
    ])
    .png()
    .toBuffer();
}

function fontFor(locale: string, role: "display" | "body" = "body") {
  if (locale === "zh") return { fontfile: FONT_FILES.cjk, wrap: "char" as const };
  if (role === "display") return { fontfile: FONT_FILES.display, wrap: "word" as const };
  return { fontfile: FONT_FILES.comic, wrap: "word" as const };
}

function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function insetRect(area: Rect, ratio = 0.22): Rect {
  const dx = Math.round(area.width * ratio);
  const dy = Math.round(area.height * ratio);
  return { x: area.x + dx, y: area.y + dy, width: Math.max(1, area.width - dx * 2), height: Math.max(1, area.height - dy * 2) };
}

function pixelRect(zone: Rect, width: number, height: number): Rect {
  return { x: Math.round(zone.x * width), y: Math.round(zone.y * height), width: Math.round(zone.width * width), height: Math.round(zone.height * height) };
}

function escapeMarkup(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function textBlock(panel: PanelScript & { text: string }, zone: Rect, width: number, height: number, locale: string, foreground: string, wrapScale = 1) {
  const coverTitle = panel.pageNumber === 0 && (panel.type === "caption" || panel.type === "cover-title");
  const font = fontFor(locale, coverTitle ? "display" : "body");
  const padding = Math.max(5, Math.min(Math.round(width * 0.016), Math.round(zone.width * 0.06), Math.round(zone.height * 0.1)));
  const boldCaps = panel.type === "narration" || panel.type === "caption" || coverTitle || (panel.type === "dialogue" && panel.text.length <= 60);
  const rawText = boldCaps ? panel.text.toLocaleUpperCase(locale) : panel.text;
  const baseSize = coverTitle
    ? Math.min(140, Math.max(28, Math.floor(width * 0.16)))
    : panel.type === "caption"
      ? Math.min(30, Math.max(10, Math.floor(height * 0.04)))
      : panel.type === "dedication"
        ? Math.min(28, Math.max(10, Math.floor(height * 0.038)))
        : Math.min(30, Math.max(10, Math.floor(height * 0.036)));
  for (let fontSize = baseSize; fontSize >= 9; fontSize -= 1) {
    const layout = layoutVectorText({
      text: rawText,
      fontFile: font.fontfile,
      fontSize,
      maxWidth: Math.max(1, Math.round((zone.width - padding * 2) * wrapScale)),
      color: foreground,
      align: panel.type === "dialogue" || panel.type === "caption" ? "center" : "left",
      lineHeightRatio: 1.18,
      letterSpacing: 0.02,
      wrap: font.wrap,
    });
    const blockWidth = layout.width + padding * 2;
    const blockHeight = layout.height + padding * 2;
    if (blockWidth <= zone.width && blockHeight <= zone.height) return { buffer: layout.svg, fontSize, blockWidth, blockHeight, padding };
  }
  throw new TypesettingError(`Text does not fit safeZone at ${panel.panelId}`);
}

function buildDialogueOverlay(
  rect: Rect,
  target: { x: number; y: number },
  region: Rect,
  obstacles: Rect[],
  background: string,
  foreground: string,
) {
  const centerX = rect.x + rect.width / 2;
  const centerY = rect.y + rect.height / 2;
  const dx = target.x - centerX;
  const dy = target.y - centerY;
  const strokeW = Math.max(2, Math.round(Math.min(rect.width, rect.height) / 22));
  const base = Math.max(18, Math.min(32, rect.width * 0.14));

  for (const tailLen of [44, 28, 14]) {
    let tipX = centerX;
    let tipY = centerY;
    let tri = "";
    if (Math.abs(dx) >= Math.abs(dy)) {
      const sign = dx >= 0 ? 1 : -1;
      const edgeX = sign > 0 ? rect.x + rect.width : rect.x;
      tipX = Math.round(Math.max(region.x + 1, Math.min(region.x + region.width - 1, edgeX + sign * Math.min(tailLen, Math.abs(dx) * 0.6))));
      tipY = Math.round(Math.max(rect.y + base, Math.min(rect.y + rect.height - base, target.y)));
      const half = Math.round(base / 2);
      const midX = edgeX + (tipX - edgeX) * 0.55;
      tri = `M${edgeX - rect.x} ${tipY - rect.y - half} Q${midX - rect.x} ${tipY - rect.y - half * 0.5} ${tipX - rect.x} ${tipY - rect.y} Q${midX - rect.x} ${tipY - rect.y + half * 0.5} ${edgeX - rect.x} ${tipY - rect.y + half} Z`;
    } else {
      const sign = dy >= 0 ? 1 : -1;
      const edgeY = sign > 0 ? rect.y + rect.height : rect.y;
      tipY = Math.round(Math.max(region.y + 1, Math.min(region.y + region.height - 1, edgeY + sign * Math.min(tailLen, Math.abs(dy) * 0.6))));
      tipX = Math.round(Math.max(rect.x + base, Math.min(rect.x + rect.width - base, target.x)));
      const half = Math.round(base / 2);
      const midY = edgeY + (tipY - edgeY) * 0.55;
      tri = `M${tipX - rect.x - half} ${edgeY - rect.y} Q${tipX - rect.x - half * 0.5} ${midY - rect.y} ${tipX - rect.x} ${tipY - rect.y} Q${tipX - rect.x + half * 0.5} ${midY - rect.y} ${tipX - rect.x + half} ${edgeY - rect.y} Z`;
    }

    const minX = Math.min(rect.x, tipX);
    const minY = Math.min(rect.y, tipY);
    const maxX = Math.max(rect.x + rect.width, tipX);
    const maxY = Math.max(rect.y + rect.height, tipY);
    const canvasW = maxX - minX + 6;
    const canvasH = maxY - minY + 6;
    if (minX < region.x || minY < region.y || maxX > region.x + region.width || maxY > region.y + region.height) continue;
    const box = { x: minX, y: minY, width: canvasW, height: canvasH };
    if (obstacles.some((area) => intersects(box, area))) continue;

    const ox = 3 - minX + rect.x;
    const oy = 3 - minY + rect.y;
    const shape = `<path d="${tri}" transform="translate(3 3)" fill="${background}" stroke="${foreground}" stroke-width="${strokeW}" stroke-linejoin="round"/><ellipse cx="${ox + rect.width / 2}" cy="${oy + rect.height / 2}" rx="${rect.width / 2 - 1}" ry="${rect.height / 2 - 1}" fill="${background}" stroke="${foreground}" stroke-width="${strokeW}"/>`;
    return { svg: Buffer.from(`<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`), left: minX - 3, top: minY - 3 };
  }

  const shape = `<ellipse cx="${rect.width / 2}" cy="${rect.height / 2}" rx="${rect.width / 2 - 1}" ry="${rect.height / 2 - 1}" fill="${background}" stroke="${foreground}" stroke-width="${strokeW}"/>`;
  return { svg: Buffer.from(`<svg width="${rect.width}" height="${rect.height}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`), left: rect.x, top: rect.y };
}

export async function typesetPageBuffer(raw: Buffer, panels: PanelScript[], options: { width?: number; height?: number; criticalAreas?: Rect[]; locale?: string; warnings?: string[] } = {}) {
  const initialMetadata = await sharp(raw).metadata();
  const source = (initialMetadata.width ?? 800) < 800 ? await sharp(raw).resize({ width: 800 }).png().toBuffer() : Buffer.from(raw);
  const metadata = await sharp(source).metadata();
  const width = options.width ?? metadata.width ?? 1024;
  const height = options.height ?? metadata.height ?? 1024;
  const textPanels = panels.filter((panel): panel is PanelScript & { text: string } => panel.type !== "silent" && typeof panel.text === "string" && panel.text.length > 0);
  if (!textPanels.length) return source;
  const globalCriticalAreas = (options.criticalAreas ?? []).map((area) => pixelRect(area, width, height));
  const composites: OverlayOptions[] = [];
  const placedRects: Rect[] = [];
  for (const panel of textPanels) {
    if (!panel.safeZone) throw new TypesettingError(`Text panel has no safeZone at ${panel.panelId}`);
    const region = pixelRect(panel.region, width, height);
    const zone = pixelRect(panel.safeZone, width, height);
    if (zone.x < region.x || zone.y < region.y || zone.x + zone.width > region.x + region.width + 1 || zone.y + zone.height > region.y + region.height + 1) {
      throw new TypesettingError(`safeZone escapes panel at ${panel.panelId}`);
    }
    const isDialogue = panel.type === "dialogue";
    const isCoverTitle = panel.pageNumber === 0 && (panel.type === "caption" || panel.type === "cover-title");
    const foreground = panel.pageNumber === 0 || isDialogue ? (isDialogue ? "#141414" : "#f3eadb") : "#141414";
    const criticalAreas = [...globalCriticalAreas, ...(panel.criticalAreas ?? []).map((area) => pixelRect(area, width, height))];
    if (isDialogue) {
      const zoneCenterX = zone.x + zone.width / 2;
      const zoneCenterY = zone.y + zone.height / 2;
      const blocks: Array<Awaited<ReturnType<typeof textBlock>>> = [];
      let blockError: unknown = null;
      for (const wrapScale of [1, 0.82, 0.68, 0.55]) {
        try {
          blocks.push(await textBlock(panel, zone, width, height, options.locale ?? "ru", foreground, wrapScale));
        } catch (err) {
          blockError ??= err;
        }
      }
      if (!blocks.length) {
        throw blockError instanceof Error ? blockError : new TypesettingError(`Text does not fit safeZone at ${panel.panelId}`);
      }

      const findPlacement = async (obstacles: Rect[]) => {
        for (const block of blocks) {
          const contentW = block.blockWidth - block.padding * 2;
          const contentH = block.blockHeight - block.padding * 2;

          for (const factor of [1, 0.92, 0.84, 0.76, 0.68, 0.58, 0.48, 0.4]) {
            const ovalW = Math.min(region.width, Math.max(contentW + 48, Math.ceil((contentW * 1.55 + 12) * factor)));
            const ovalH = Math.min(region.height, Math.max(contentH + 40, Math.ceil((contentH * 1.55 + 10) * factor)));
            const zoneCandidates = [
              { x: Math.round(zone.x + zone.width / 2 - ovalW / 2), y: Math.round(zone.y + zone.height / 2 - ovalH / 2) },
              { x: zone.x, y: zone.y },
              { x: zone.x + zone.width - ovalW, y: zone.y },
              { x: zone.x, y: zone.y + zone.height - ovalH },
              { x: zone.x + zone.width - ovalW, y: zone.y + zone.height - ovalH },
            ];
            const gridCandidates: Array<{ x: number; y: number; dist: number }> = [];
            for (const ax of [0, 0.25, 0.5, 0.75, 1].map((t) => region.x + t * (region.width - ovalW))) {
              for (const ay of [0, 0.25, 0.5, 0.75, 1].map((t) => region.y + t * (region.height - ovalH))) {
                const cx = ax + ovalW / 2;
                const cy = ay + ovalH / 2;
                gridCandidates.push({ x: Math.round(ax), y: Math.round(ay), dist: Math.hypot(cx - zoneCenterX, cy - zoneCenterY) });
              }
            }
            gridCandidates.sort((a, b) => a.dist - b.dist);
            const candidates = [...zoneCandidates, ...gridCandidates];
            for (const c of candidates) {
              const ovalX = Math.max(region.x, Math.min(c.x, region.x + region.width - ovalW));
              const ovalY = Math.max(region.y, Math.min(c.y, region.y + region.height - ovalH));
              const candidate = { x: ovalX, y: ovalY, width: ovalW, height: ovalH };
              if (candidate.width < contentW + 4 || candidate.height < contentH + 4) continue;
              if (!obstacles.some((area) => intersects(candidate, area)) && !placedRects.some((area) => intersects(candidate, area))) {
                return { rect: candidate, block };
              }
            }
          }
        }
        return null;
      };

      let placement = await findPlacement(criticalAreas);
      if (!placement) {
        const softened = criticalAreas.map((area) => area.width * area.height < region.width * region.height * 0.7 ? insetRect(area, 0.22) : area);
        placement = await findPlacement(softened);
      }
      if (!placement) {
        options.warnings?.push(`best-effort dialogue placement at ${panel.panelId}`);
        placement = await findPlacement([]);
      }
      if (!placement) throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
      const block = placement.block;
      const chosenRect = placement.rect;
      const ovalX = chosenRect.x;
      const ovalY = chosenRect.y;
      const ovalW = chosenRect.width;
      const ovalH = chosenRect.height;
      const contentW = block.blockWidth - block.padding * 2;
      const contentH = block.blockHeight - block.padding * 2;
      const target = panel.tailTarget ? pixelRect({ ...panel.tailTarget, width: 0.001, height: 0.001 }, width, height) : { x: ovalX + ovalW / 2, y: ovalY + ovalH + 20 };
      const overlay = buildDialogueOverlay(chosenRect, target, region, [...criticalAreas, ...placedRects], "#ffffff", "#141414");
      composites.push({ input: overlay.svg, left: overlay.left, top: overlay.top });
      composites.push({
        input: block.buffer,
        left: ovalX + Math.round((ovalW - contentW) / 2),
        top: ovalY + Math.round((ovalH - contentH) / 2),
      });
      placedRects.push(chosenRect);
      continue;
    }

    const block = await textBlock(panel, zone, width, height, options.locale ?? "ru", foreground);
    const rect = {
      x: Math.max(region.x, zone.x - 0),
      y: Math.max(region.y, zone.y - 0),
      width: Math.min(region.x + region.width, zone.x + block.blockWidth),
      height: Math.min(region.y + region.height, zone.y + block.blockHeight),
    };
    if (criticalAreas.some((area) => intersects(rect, area)) || placedRects.some((area) => intersects(rect, area))) {
      const softened = criticalAreas.map((area) => area.width * area.height < region.width * region.height * 0.7 ? insetRect(area, 0.22) : area);
      if (softened.some((area) => intersects(rect, area)) || placedRects.some((area) => intersects(rect, area))) {
        throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
      }
      options.warnings?.push(`softened critical-area check at ${panel.panelId}`);
    }
    const background = panel.pageNumber === 0 && !isDialogue ? "#141a30" : panel.type === "caption" ? "#e0522d" : "#f6e7b4";
    const textLeft = rect.x + Math.round((rect.width - (block.blockWidth - block.padding * 2)) / 2);
    const textTop = rect.y + Math.round((rect.height - (block.blockHeight - block.padding * 2)) / 2);
    if (isCoverTitle) {
      const masthead = await buildComicMasthead(panel.text, options.locale ?? "ru", width);
      if (masthead) {
        const mm = await sharp(masthead).metadata();
        const mw = mm.width ?? width;
        const mh = mm.height ?? Math.round(height * 0.16);
        const left = Math.max(8, Math.round((width - mw) / 2));
        const top = Math.max(10, Math.min(zone.y, Math.round(height * 0.035)));
        composites.push({ input: masthead, left, top });
        placedRects.push({ x: left, y: top, width: mw, height: mh });
        continue;
      }
    } else {
      const shape = panel.pageNumber === 0 && !isCoverTitle
        ? `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" fill="${background}" fill-opacity="0.9"/><rect x="0" y="0" width="5" height="${rect.height}" fill="#e0522d"/>`
        : `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" rx="${panel.type === "dedication" ? 4 : 2}" fill="${background}" fill-opacity="0.97" stroke="#141414" stroke-width="${Math.max(2, Math.round(width / 340))}"/>`;
      const svg = Buffer.from(`<svg width="${rect.width}" height="${rect.height}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`);
      composites.push({ input: svg, left: rect.x, top: rect.y });
      composites.push({ input: block.buffer, left: textLeft, top: textTop });
    }
    placedRects.push(rect);
  }
  return sharp(source).composite(composites).png().toBuffer();
}

export function typesetKeyFor(orderId: string, revision: number, pageNumber: number) {
  return `orders/${orderId}/typesetting/r${revision}/page-${pageNumber}.png`;
}

export async function typesetComicRevision(orderId: string, revision: number) {
  const [revisionRow, pages] = await Promise.all([
    db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId, revision } } }),
    db.page.findMany({ where: { orderId }, orderBy: { number: "asc" } }),
  ]);
  const storedScript = productionProfileFromRevision(revisionRow.profileJson).script;
  if (!storedScript) throw new Error("Revision has no validated script; typesetting cannot invent text");
  const script = parseComicScript(storedScript);
  const keys: string[] = [];
  for (const page of pages) {
    const raw = await storage().get(page.renderKey!);
    if (!raw) throw new Error(`Missing raw page ${page.number}`);
    const panels = page.number === 0 ? script.cover.panels : script.pages[page.number - 1]?.panels ?? [];
    const output = await typesetPageBuffer(raw, panels, { locale: script.locale });
    const key = typesetKeyFor(orderId, revision, page.number);
    await storage().put(key, output, "image/png");
    keys.push(key);
  }
  return keys;
}

function scriptFromGenerationMeta(value: unknown): ComicScript | null {
  if (!value || typeof value !== "object") return null;
  const profile = (value as { profile?: unknown }).profile;
  if (!profile || typeof profile !== "object") return null;
  const script = (profile as { script?: unknown }).script;
  return script ? parseComicScript(script) : null;
}

export async function typesetPreviewOrder(orderId: string, revision: number) {
  const [pages, generations] = await Promise.all([
    db.page.findMany({ where: { orderId, number: { in: [0, 1] } }, orderBy: { number: "asc" } }),
    db.generation.findMany({ where: { orderId }, orderBy: { createdAt: "desc" } }),
  ]);
  const script = generations.map((generation) => scriptFromGenerationMeta(generation.requestMeta)).find(Boolean);
  if (!script) throw new Error("Preview has no validated script; typesetting cannot invent text");
  const keys: string[] = [];
  for (const page of pages) {
    const raw = await storage().get(page.renderKey!);
    if (!raw) throw new Error(`Missing preview page ${page.number}`);
    const panels = page.number === 0 ? script.cover.panels : script.pages[0]?.panels ?? [];
    const output = await typesetPageBuffer(raw, panels, { locale: script.locale });
    const key = typesetKeyFor(orderId, revision, page.number);
    await storage().put(key, output, "image/png");
    keys.push(key);
  }
  return keys;
}
