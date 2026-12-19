import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { db } from "../db";
import { storage } from "../storage";
import { parseComicScript, type PanelScript, type PanelRect, type ComicScript } from "./script";
import { productionProfileFromRevision } from "./profile";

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
const DISPLAY_FAMILY = process.env.COMIC_DISPLAY_FONT_FAMILY || "Russo One";
const BODY_FAMILY = process.env.COMIC_BODY_FONT_FAMILY || "Russo One";

async function renderMastheadLine(
  line: string,
  targetWidth: number,
  colors: [string, string],
  locale: string,
): Promise<Buffer> {
  const font = fontFor(locale, "display");
  const rendered = await sharp({
    text: {
      text: `<span font-weight="bold" foreground="#ffffff">${escapeMarkup(line.toLocaleUpperCase(locale))}</span>`,
      font: font.family,
      fontfile: font.fontfile,
      dpi: 480,
      rgba: true,
      spacing: 2,
    },
  }).png().toBuffer();
  const trimmed = await sharp(rendered).trim({ threshold: 1 }).png().toBuffer();
  const sheared = await sharp(trimmed)
    .affine([[1, -0.28], [0, 1]], { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .trim({ threshold: 1 })
    .png()
    .toBuffer();
  const meta = await sharp(sheared).metadata();
  const srcW = meta.width ?? 1;
  const srcH = meta.height ?? 1;
  const outW = Math.max(10, targetWidth);
  const outH = Math.max(10, Math.round((srcH / srcW) * outW));
  const slanted = await sharp(sheared).resize(outW, outH, { fit: "fill", kernel: sharp.kernel.lanczos3 }).png().toBuffer();

  const strokeRadius = Math.max(3, Math.round(outH * 0.08));
  const pad = strokeRadius + 8;
  const canvasW = outW + pad * 2;
  const canvasH = outH + pad * 2;
  const gradientSvg = Buffer.from(
    `<svg width="${outW}" height="${outH}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${colors[0]}"/><stop offset="100%" stop-color="${colors[1]}"/></linearGradient></defs><rect width="${outW}" height="${outH}" fill="url(#g)"/></svg>`,
  );
  const filled = await sharp(slanted).composite([{ input: gradientSvg, blend: "in" }]).png().toBuffer();
  const silhouette = await sharp(slanted).tint({ r: 11, g: 16, b: 38 }).png().toBuffer();

  const composites: OverlayOptions[] = [
    { input: silhouette, left: pad + 4, top: pad + 6, blend: "over" },
  ];
  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI * 2 * i) / 12;
    composites.push({
      input: silhouette,
      left: Math.round(pad + Math.cos(angle) * strokeRadius),
      top: Math.round(pad + Math.sin(angle) * strokeRadius),
      blend: "over",
    });
  }
  composites.push({ input: filled, left: pad, top: pad });
  return sharp({ create: { width: canvasW, height: canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(composites)
    .png()
    .toBuffer();
}

async function buildComicMasthead(title: string, locale: string, canvasWidth: number): Promise<Buffer | null> {
  const clean = title.trim();
  if (!clean) return null;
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
  const line2Width = Math.round(canvasWidth * 0.84);
  const bottom = await renderMastheadLine(line2 || line1, line2Width, ["#ff5f7e", "#ffc4a8"], locale);
  const bottomMeta = await sharp(bottom).metadata();
  const bottomH = bottomMeta.height ?? 1;
  if (!line2) return bottom;

  const font = fontFor(locale, "display");
  const rawTop = await sharp({
    text: { text: `<span font-weight="bold" foreground="#ffffff">${escapeMarkup(line1.toLocaleUpperCase(locale))}</span>`, font: font.family, fontfile: font.fontfile, dpi: 480, rgba: true, spacing: 2 },
  }).png().toBuffer();
  const rawTopMeta = await sharp(await sharp(rawTop).trim({ threshold: 1 }).png().toBuffer()).metadata();
  const aspect = (rawTopMeta.width ?? 1) / (rawTopMeta.height ?? 1);
  const bottomAspect = (bottomMeta.width ?? 1) / bottomH;
  const desiredTopWidth = aspect >= bottomAspect
    ? Math.round((bottomMeta.width ?? line2Width) * 0.96)
    : Math.min(Math.round(canvasWidth * 0.78), Math.round((bottomMeta.width ?? line2Width) * 0.9));
  const top = await renderMastheadLine(line1, Math.max(40, desiredTopWidth), ["#ffffff", "#dfe3f5"], locale);
  const topMeta = await sharp(top).metadata();
  const topW = topMeta.width ?? 1;
  const topH = topMeta.height ?? 1;

  const gap = 2;
  const width = Math.max(topW, bottomMeta.width ?? line2Width);
  const height = topH + gap + bottomH;
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: top, left: Math.round((width - topW) / 2), top: 0 },
      { input: bottom, left: Math.round((width - (bottomMeta.width ?? line2Width)) / 2), top: topH + gap },
    ])
    .png()
    .toBuffer();
}

function fontFor(locale: string, role: "display" | "body" = "body") {
  if (locale === "zh") return { fontfile: FONT_FILES.cjk, family: "Noto Sans SC", wrap: "char" as const };
  if (role === "display") return { fontfile: FONT_FILES.display, family: DISPLAY_FAMILY, wrap: "word" as const };
  return { fontfile: FONT_FILES.comic, family: BODY_FAMILY, wrap: "word" as const };
}

function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function pixelRect(zone: Rect, width: number, height: number): Rect {
  return { x: Math.round(zone.x * width), y: Math.round(zone.y * height), width: Math.round(zone.width * width), height: Math.round(zone.height * height) };
}

function escapeMarkup(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function textBlock(panel: PanelScript & { text: string }, zone: Rect, width: number, height: number, locale: string, foreground: string) {
  const coverTitle = panel.pageNumber === 0 && (panel.type === "caption" || panel.type === "cover-title");
  const font = fontFor(locale, coverTitle ? "display" : "body");
  const padding = Math.max(5, Math.min(Math.round(width * 0.016), Math.round(zone.width * 0.06), Math.round(zone.height * 0.1)));
  const boldCaps = panel.type === "narration" || panel.type === "caption" || coverTitle || (panel.type === "dialogue" && panel.text.length <= 60);
  const rawText = boldCaps ? panel.text.toLocaleUpperCase(locale) : panel.text;
  const text = `<span${boldCaps ? ' font-weight="bold"' : ""} foreground="${foreground}">${escapeMarkup(rawText)}</span>`;
  const baseSize = coverTitle
    ? Math.min(140, Math.max(28, Math.floor(width * 0.16)))
    : panel.type === "caption"
      ? Math.min(34, Math.max(10, Math.floor(height * 0.045)))
      : panel.type === "dedication"
        ? Math.min(28, Math.max(10, Math.floor(height * 0.038)))
        : Math.min(30, Math.max(10, Math.floor(height * 0.036)));
  for (let fontSize = baseSize; fontSize >= 10; fontSize -= 1) {
    const input = sharp({
      text: {
        text,
        font: font.family,
        fontfile: font.fontfile,
        width: Math.max(1, zone.width - padding * 2),
        dpi: fontSize * 4,
        align: panel.type === "dialogue" ? "left" : "center",
        rgba: true,
        spacing: Math.max(0, Math.round(fontSize * 0.15)),
        wrap: font.wrap,
      },
    });
    const rendered = await input.png().toBuffer();
    const buffer = await sharp(rendered).trim({ threshold: 1 }).png().toBuffer();
    const metadata = await sharp(buffer).metadata();
    const blockWidth = (metadata.width ?? 0) + padding * 2;
    const blockHeight = (metadata.height ?? 0) + padding * 2;
    if (blockWidth <= zone.width && blockHeight <= zone.height) return { buffer, fontSize, blockWidth, blockHeight, padding };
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
  const base = Math.max(12, Math.min(24, rect.width * 0.1));

  for (const tailLen of [42, 26, 14]) {
    let tipX = centerX;
    let tipY = centerY;
    let tri = "";
    if (Math.abs(dx) >= Math.abs(dy)) {
      const sign = dx >= 0 ? 1 : -1;
      const edgeX = sign > 0 ? rect.x + rect.width : rect.x;
      tipX = Math.round(Math.max(region.x + 1, Math.min(region.x + region.width - 1, edgeX + sign * Math.min(tailLen, Math.abs(dx) * 0.6))));
      tipY = Math.round(Math.max(rect.y + base, Math.min(rect.y + rect.height - base, target.y)));
      const half = Math.round(base / 2);
      tri = `M${edgeX - rect.x} ${tipY - rect.y - half} L${tipX - rect.x} ${tipY - rect.y} L${edgeX - rect.x} ${tipY - rect.y + half} Z`;
    } else {
      const sign = dy >= 0 ? 1 : -1;
      const edgeY = sign > 0 ? rect.y + rect.height : rect.y;
      tipY = Math.round(Math.max(region.y + 1, Math.min(region.y + region.height - 1, edgeY + sign * Math.min(tailLen, Math.abs(dy) * 0.6))));
      tipX = Math.round(Math.max(rect.x + base, Math.min(rect.x + rect.width - base, target.x)));
      const half = Math.round(base / 2);
      tri = `M${tipX - rect.x - half} ${edgeY - rect.y} L${tipX - rect.x} ${tipY - rect.y} L${tipX - rect.x + half} ${edgeY - rect.y} Z`;
    }

    const minX = Math.min(rect.x, tipX);
    const minY = Math.min(rect.y, tipY);
    const maxX = Math.max(rect.x + rect.width, tipX);
    const maxY = Math.max(rect.y + rect.height, tipY);
    const canvasW = maxX - minX + 4;
    const canvasH = maxY - minY + 4;
    if (minX < region.x || minY < region.y || maxX > region.x + region.width || maxY > region.y + region.height) continue;
    const box = { x: minX, y: minY, width: canvasW, height: canvasH };
    if (obstacles.some((area) => intersects(box, area))) continue;

    const ox = 2 - minX + rect.x;
    const oy = 2 - minY + rect.y;
    const shape = `<path d="${tri}" transform="translate(2 2)" fill="#ffffff" stroke="#141414" stroke-width="1.5" stroke-linejoin="round"/><ellipse cx="${ox + rect.width / 2}" cy="${oy + rect.height / 2}" rx="${rect.width / 2 - 1}" ry="${rect.height / 2 - 1}" fill="#ffffff" stroke="#141414" stroke-width="1.5"/>`;
    return { svg: Buffer.from(`<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`), left: minX - 2, top: minY - 2 };
  }

  const shape = `<ellipse cx="${rect.width / 2}" cy="${rect.height / 2}" rx="${rect.width / 2 - 1}" ry="${rect.height / 2 - 1}" fill="#ffffff" stroke="#141414" stroke-width="1.5"/>`;
  return { svg: Buffer.from(`<svg width="${rect.width}" height="${rect.height}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`), left: rect.x, top: rect.y };
}

export async function typesetPageBuffer(raw: Buffer, panels: PanelScript[], options: { width?: number; height?: number; criticalAreas?: Rect[]; locale?: string } = {}) {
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
    const block = await textBlock(panel, zone, width, height, options.locale ?? "ru", foreground);
    const padX = isDialogue ? Math.round(block.blockHeight * 0.22) : 0;
    const padY = isDialogue ? Math.round(block.blockHeight * 0.14) : 0;
    const rect = {
      x: Math.max(region.x, zone.x - padX),
      y: Math.max(region.y, zone.y - padY),
      width: Math.min(region.x + region.width, zone.x + block.blockWidth + padX) - Math.max(region.x, zone.x - padX),
      height: Math.min(region.y + region.height, zone.y + block.blockHeight + padY) - Math.max(region.y, zone.y - padY),
    };
    const criticalAreas = [...globalCriticalAreas, ...panel.criticalAreas.map((area) => pixelRect(area, width, height))];
    if (!isDialogue && (criticalAreas.some((area) => intersects(rect, area)) || placedRects.some((area) => intersects(rect, area)))) {
      throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
    }
    const background = panel.pageNumber === 0 && !isDialogue ? "#141a30" : panel.type === "caption" ? "#e0522d" : "#f6e7b4";
    const textLeft = rect.x + Math.round((rect.width - (block.blockWidth - block.padding * 2)) / 2);
    const textTop = rect.y + Math.round((rect.height - (block.blockHeight - block.padding * 2)) / 2);
    if (isDialogue) {
      const contentW = block.blockWidth - block.padding * 2;
      const contentH = block.blockHeight - block.padding * 2;
      let chosenRect = rect;
      let foundOval = false;
      for (const factor of [1, 0.92, 0.84, 0.76, 0.68, 0.58, 0.48, 0.4]) {
        const ovalW = Math.min(region.width, Math.max(contentW + 8, Math.ceil((contentW * 1.26 + 14) * factor)));
        const ovalH = Math.min(region.height, Math.max(contentH + 6, Math.ceil((contentH * 1.36 + 12) * factor)));
        const candidates = [
          { x: Math.round(zone.x + zone.width / 2 - ovalW / 2), y: Math.round(zone.y + zone.height / 2 - ovalH / 2) },
          { x: zone.x, y: zone.y },
          { x: zone.x + zone.width - ovalW, y: zone.y },
          { x: zone.x, y: zone.y + zone.height - ovalH },
        ];
        let found = false;
        for (const c of candidates) {
          const ovalX = Math.max(region.x, Math.min(c.x, region.x + region.width - ovalW));
          const ovalY = Math.max(region.y, Math.min(c.y, region.y + region.height - ovalH));
          const candidate = { x: ovalX, y: ovalY, width: ovalW, height: ovalH };
          if (candidate.width < contentW + 4 || candidate.height < contentH + 4) continue;
          if (!criticalAreas.some((area) => intersects(candidate, area)) && !placedRects.some((area) => intersects(candidate, area))) {
            chosenRect = candidate;
            found = true;
            foundOval = true;
            break;
          }
        }
        if (found) break;
      }
      if (!foundOval) throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
      const ovalX = chosenRect.x;
      const ovalY = chosenRect.y;
      const ovalW = chosenRect.width;
      const ovalH = chosenRect.height;
      const target = panel.tailTarget ? pixelRect({ ...panel.tailTarget, width: 0.001, height: 0.001 }, width, height) : { x: ovalX + ovalW / 2, y: ovalY + ovalH + 20 };
      const overlay = buildDialogueOverlay(chosenRect, target, region, [...criticalAreas, ...placedRects], "#ffffff", "#141414");
      composites.push({ input: overlay.svg, left: overlay.left, top: overlay.top });
      composites.push({
        input: block.buffer,
        left: ovalX + Math.round((ovalW - contentW) / 2),
        top: ovalY + Math.round((ovalH - contentH) / 2),
      });
    } else if (isCoverTitle) {
      const masthead = await buildComicMasthead(panel.text, options.locale ?? "ru", width);
      if (masthead) {
        const mm = await sharp(masthead).metadata();
        const mw = mm.width ?? width;
        const mh = mm.height ?? Math.round(height * 0.16);
        const left = Math.max(8, Math.round((width - mw) / 2));
        const top = Math.max(Math.round(height * 0.03), Math.min(zone.y, Math.round(height * 0.06)));
        composites.push({ input: masthead, left, top });
        placedRects.push({ x: left, y: top, width: mw, height: mh });
        continue;
      }
    } else {
      const shape = panel.pageNumber === 0 && !isCoverTitle
        ? `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" fill="${background}" fill-opacity="0.9"/><rect x="0" y="0" width="5" height="${rect.height}" fill="#e0522d"/>`
        : isCoverTitle
          ? `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" fill="#0b1026" fill-opacity="0.0"/>`
          : `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" rx="${panel.type === "dedication" ? 4 : 2}" fill="${background}" fill-opacity="0.97" stroke="#141414" stroke-width="1.5"/>`;
      if (!isCoverTitle) {
        const svg = Buffer.from(`<svg width="${rect.width}" height="${rect.height}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`);
        composites.push({ input: svg, left: rect.x, top: rect.y });
      }
      if (isCoverTitle) {
        const navyShadow = await sharp(block.buffer).tint({ r: 11, g: 16, b: 38 }).png().toBuffer();
        const coralShadow = await sharp(block.buffer).tint({ r: 224, g: 82, b: 45 }).png().toBuffer();
        composites.push({ input: navyShadow, left: textLeft - 2, top: textTop + 4 });
        composites.push({ input: coralShadow, left: textLeft + 3, top: textTop + 2 });
      }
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
