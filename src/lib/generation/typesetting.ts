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
};

function fontFor(locale: string) {
  return locale === "zh" ? { fontfile: FONT_FILES.cjk, family: "Noto Sans SC", wrap: "char" as const } : { fontfile: FONT_FILES.latin, family: "Noto Sans", wrap: "word" as const };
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
  const font = fontFor(locale);
  const padding = Math.max(3, Math.min(Math.round(width * 0.012), Math.round(zone.width * 0.045), Math.round(zone.height * 0.08)));
  const coverTitle = panel.pageNumber === 0 && (panel.type === "caption" || panel.type === "cover-title");
  const text = `<span foreground="${foreground}">${escapeMarkup(panel.text)}</span>`;
  const baseSize = coverTitle
    ? Math.min(46, Math.max(10, Math.floor(height * 0.06)))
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
        spacing: Math.round(fontSize * 1.15),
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

function dialogueShape(rect: Rect, target: { x: number; y: number }, background: string, foreground: string) {
  const centerX = rect.x + rect.width / 2;
  const centerY = rect.y + rect.height / 2;
  const dx = target.x - centerX;
  const dy = target.y - centerY;
  const localX = target.x - rect.x;
  const localY = target.y - rect.y;
  const base = Math.max(8, Math.min(20, rect.width * 0.08));
  let triangle: string;
  if (Math.abs(dx) > Math.abs(dy)) {
    const x = dx > 0 ? rect.width - base * 1.5 : base * 0.5;
    const tipX = dx > 0 ? rect.width - 2 : 2;
    const y = Math.max(base, Math.min(rect.height - base, localY));
    triangle = `M${x} ${y - base / 2} L${tipX} ${y} L${x} ${y + base / 2} Z`;
  } else {
    const y = dy > 0 ? rect.height - base * 1.5 : base * 0.5;
    const tipY = dy > 0 ? rect.height - 2 : 2;
    const x = Math.max(base, Math.min(rect.width - base, localX));
    triangle = `M${x - base / 2} ${y} L${x} ${tipY} L${x + base / 2} ${y} Z`;
  }
  return `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" rx="16" fill="${background}" fill-opacity="0.96" stroke="${foreground}" stroke-width="1.5"/><path d="${triangle}" fill="${background}"/>`;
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
    const foreground = panel.type === "narration" || panel.type === "dedication" || panel.pageNumber === 0 ? "#f3eadb" : "#1c1b2e";
    const block = await textBlock(panel, zone, width, height, options.locale ?? "ru", foreground);
    const rect = { x: zone.x, y: zone.y, width: block.blockWidth, height: block.blockHeight };
    const criticalAreas = [...globalCriticalAreas, ...panel.criticalAreas.map((area) => pixelRect(area, width, height))];
    if (criticalAreas.some((area) => intersects(rect, area)) || placedRects.some((area) => intersects(rect, area))) {
      throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
    }
    const background = panel.pageNumber === 0 || panel.type === "narration" ? "#141a30" : panel.type === "caption" ? "#e0522d" : "#f3eadb";
    const shape = panel.type === "dialogue"
      ? dialogueShape(rect, panel.tailTarget ? pixelRect({ ...panel.tailTarget, width: 0.001, height: 0.001 }, width, height) : { x: rect.x, y: rect.y }, background, foreground)
      : panel.pageNumber === 0 && (panel.type === "caption" || panel.type === "cover-title")
        ? `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" fill="${background}" fill-opacity="0.9"/><rect x="0" y="0" width="5" height="${rect.height}" fill="#e0522d"/>`
        : `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" rx="${panel.type === "dedication" ? 4 : 10}" fill="${background}" fill-opacity="0.95" stroke="${foreground}" stroke-width="1"/>`
    const svg = Buffer.from(`<svg width="${rect.width}" height="${rect.height}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`);
    composites.push({ input: svg, left: rect.x, top: rect.y });
    composites.push({ input: block.buffer, left: rect.x + block.padding, top: rect.y + block.padding });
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
