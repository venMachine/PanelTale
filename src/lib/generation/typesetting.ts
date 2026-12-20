import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { db } from "../db";
import { storage } from "../storage";
import { parseComicScript, type PanelScript, type PanelRect, type ComicScript } from "./script";
import { productionProfileFromRevision } from "./profile";
import { buildVectorMastheadLine, layoutVectorText, loadVectorFont, measureVectorLine } from "./vector-text";
import { buildCoverFrameSvg, buildStyledCoverMasthead } from "./cover-typography";
import { detectPanelFaceAreas } from "../flow2/face-detection";

export type Rect = PanelRect;
export class TypesettingError extends Error {
  code = "typesetting_failed";
}
const FONT_FILES = {
  latin: path.resolve("src/assets/fonts/NotoSans-Variable.ttf"),
  cjk: path.resolve(process.env.COMIC_CJK_FONT_FILE || "src/assets/fonts/ZCOOLKuaiLe-Regular.ttf"),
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

function intersectionArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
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

function hashSeed(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededUnit(seed: number, salt: number): number {
  const x = Math.sin(seed * 0.0001 + salt * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

type SceneLighting = { r: number; g: number; b: number };

async function sampleLighting(raw: Buffer, rect: Rect, imgW: number, imgH: number): Promise<SceneLighting> {
  const pad = 12;
  const left = Math.max(0, rect.x - pad);
  const top = Math.max(0, rect.y - pad);
  const width = Math.min(imgW - left, rect.width + pad * 2);
  const height = Math.min(imgH - top, rect.height + pad * 2);
  if (width < 4 || height < 4) return { r: 170, g: 175, b: 185 };
  const { data, info } = await sharp(raw)
    .extract({ left, top, width, height })
    .resize(16, 16, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    r += data[i]!;
    g += data[i + 1]!;
    b += data[i + 2]!;
    n += 1;
  }
  return { r: r / n, g: g / n, b: b / n };
}

function mixWithWhite(rgb: { r: number; g: number; b: number }, weight: number) {
  const mix = (channel: number) => Math.round(channel * weight + 255 * (1 - weight));
  return `#${[mix(rgb.r), mix(rgb.g), mix(rgb.b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function scenePalette(light: SceneLighting) {
  const luminance = (0.299 * light.r + 0.587 * light.g + 0.114 * light.b) / 255;
  const avg = (light.r + light.g + light.b) / 3;
  const satBoost = 2.1;
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const accent = {
    r: clamp(avg + (light.r - avg) * satBoost),
    g: clamp(avg + (light.g - avg) * satBoost),
    b: clamp(avg + (light.b - avg) * satBoost),
  };
  const chroma = Math.max(light.r, light.g, light.b) - Math.min(light.r, light.g, light.b);
  const tintStrength = chroma < 16 ? 0.05 : Math.min(0.32, 0.1 + chroma * 0.0035);
  const deep = { r: accent.r * 0.22, g: accent.g * 0.22, b: accent.b * 0.22 };
  return {
    dark: luminance < 0.34,
    fillTop: mixWithWhite(accent, tintStrength * 0.35),
    fillBottom: mixWithWhite(accent, tintStrength),
    highlight: chroma < 16 ? "#ffffff" : mixWithWhite(accent, 0.55),
    highlightOpacity: Math.min(0.55, 0.25 + luminance * 0.3).toFixed(2),
    shadowColor: luminance < 0.34 ? mixWithWhite(deep, 0.55) : mixWithWhite(deep, 0.8),
    shadowOpacity: luminance < 0.34 ? "0.48" : "0.32",
  };
}

async function textBlock(panel: PanelScript & { text: string }, zone: Rect, width: number, height: number, locale: string, foreground: string, wrapScale = 1, maxWidthOverride?: number) {
  const coverTitle = panel.pageNumber === 0 && (panel.type === "caption" || panel.type === "cover-title");
  const font = fontFor(locale, coverTitle ? "display" : "body");
  const availWidth = maxWidthOverride ?? zone.width;
  const basePad = Math.max(5, Math.min(Math.round(width * 0.016), Math.round(availWidth * 0.06), Math.round(zone.height * 0.1)));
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
    const padding = Math.max(basePad, Math.round(fontSize * (panel.type === "dialogue" ? 0.72 : 0.68)));
    const layout = layoutVectorText({
      text: rawText,
      fontFile: font.fontfile,
      fontSize,
      maxWidth: Math.max(1, Math.round((availWidth - padding * 2) * wrapScale)),
      color: foreground,
      align: panel.type === "dialogue" || panel.type === "caption" ? "center" : "left",
      lineHeightRatio: 1.18,
      letterSpacing: 0.02,
      wrap: font.wrap,
      balance: true,
    });
    const blockWidth = layout.width + padding * 2;
    const blockHeight = layout.height + padding * 2;
    if (blockWidth <= availWidth && blockHeight <= zone.height) {
      const opentypeFont = loadVectorFont(font.fontfile);
      const lineWidths = layout.lines.map((line) => (line ? measureVectorLine(opentypeFont, line, fontSize, 0.02) : 0));
      return { buffer: layout.svg, fontSize, blockWidth, blockHeight, padding, lineWidths };
    }
  }
  throw new TypesettingError(`Text does not fit safeZone at ${panel.panelId}`);
}

function bubbleExponent(height: number) {
  return height > 105 ? 3.1 : 2.15;
}

function hasLineClearance(ovalW: number, ovalH: number, lineWidths: number[], fontSize: number, wobbleShrink = 0.05, minClearX = Math.max(20, Math.round(fontSize * 0.75)), minClearY = Math.max(16, Math.round(fontSize * 0.5))): boolean {
  const exponent = bubbleExponent(ovalH);
  const rx = (ovalW / 2 - 4) * (1 - wobbleShrink);
  const ry = (ovalH / 2 - 4) * (1 - wobbleShrink);
  const lineHeight = Math.round(fontSize * 1.18);
  const contentH = Math.max(fontSize, (lineWidths.length - 1) * lineHeight + fontSize);
  if (contentH / 2 > ry - minClearY) return false;
  const top = -((lineWidths.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lineWidths.length; i += 1) {
    const line = lineWidths[i]!;
    if (!line) continue;
    const y = top + i * lineHeight;
    for (const sampleY of [y, y - fontSize * 0.38, y + fontSize * 0.38]) {
      if (Math.abs(sampleY) >= ry) return false;
      const halfW = rx * Math.pow(1 - Math.pow(Math.abs(sampleY) / ry, exponent), 1 / exponent);
      if (halfW < line / 2 + minClearX) return false;
    }
  }
  return true;
}

function growBubbleToClearLines(ovalW: number, ovalH: number, lineWidths: number[], fontSize: number, maxW: number, maxH: number) {
  if (hasLineClearance(ovalW, ovalH, lineWidths, fontSize)) return { width: ovalW, height: ovalH };
  if (maxW > ovalW && hasLineClearance(maxW, ovalH, lineWidths, fontSize)) {
    let lo = ovalW;
    let hi = maxW;
    for (let i = 0; i < 10; i += 1) {
      const mid = (lo + hi) / 2;
      if (hasLineClearance(mid, ovalH, lineWidths, fontSize)) hi = mid;
      else lo = mid;
    }
    return { width: Math.ceil(hi), height: ovalH };
  }
  if (hasLineClearance(maxW, maxH, lineWidths, fontSize)) {
    let loH = Math.min(ovalH, maxH);
    let hiH = maxH;
    for (let i = 0; i < 10; i += 1) {
      const midH = (loH + hiH) / 2;
      if (hasLineClearance(maxW, midH, lineWidths, fontSize)) hiH = midH;
      else loH = midH;
    }
    const finalH = Math.ceil(hiH);
    let loW = Math.min(ovalW, maxW);
    let hiW = maxW;
    for (let i = 0; i < 10; i += 1) {
      const midW = (loW + hiW) / 2;
      if (hasLineClearance(midW, finalH, lineWidths, fontSize)) hiW = midW;
      else loW = midW;
    }
    return { width: Math.ceil(hiW), height: finalH };
  }
  return null;
}

function buildDialogueOverlay(
  rect: Rect,
  target: { x: number; y: number },
  region: Rect,
  obstacles: Rect[],
  background: string,
  foreground: string,
  seedKey: string,
  lighting: SceneLighting,
) {
  const seed = hashSeed(seedKey);
  const palette = scenePalette(lighting);
  const tilt = (seededUnit(seed, 1) - 0.5) * 4.2; // -2.1..+2.1 deg
  const amp1 = 0.016 + seededUnit(seed, 13) * 0.016;
  const amp2 = 0.008 + seededUnit(seed, 14) * 0.008;
  const ph1 = seededUnit(seed, 4) * Math.PI * 2;
  const ph2 = seededUnit(seed, 5) * Math.PI * 2;
  const wobble = (t: number) => 1 + amp1 * Math.sin(3 * t + ph1) + amp2 * Math.cos(5 * t + ph2);

  const strokeW = Math.max(2.5, Math.round(Math.min(rect.width, rect.height) / 42));
  const pad = 10;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const rx = rect.width / 2 - strokeW;
  const ry = rect.height / 2 - strokeW;
  const dx = target.x - cx;
  const dy = target.y - cy;
  const dist = Math.hypot(dx, dy) || 1;
  const baseLen = Math.max(22, Math.min(32, rect.width * 0.15));
  const exponent = bubbleExponent(rect.height);
  const splineExp = 2 / exponent;
  const pointAt = (t: number, inset = 0) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    const w = wobble(t);
    const rX = Math.max(4, rx * w - inset);
    const rY = Math.max(4, ry * w - inset);
    return {
      x: cx + rX * Math.sign(c) * Math.pow(Math.abs(c), splineExp),
      y: cy + rY * Math.sign(s) * Math.pow(Math.abs(s), splineExp),
    };
  };
  const dirAngle = Math.atan2(dy, dx);
  const edge = pointAt(dirAngle);
  const reach = Math.hypot(edge.x - cx, edge.y - cy);

  const defs =
    `<defs>` +
    `<linearGradient id="bf" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${palette.fillTop}"/>` +
    `<stop offset="0.72" stop-color="${palette.fillTop}"/>` +
    `<stop offset="1" stop-color="${palette.fillBottom}"/>` +
    `</linearGradient>` +
    `<filter id="bs" x="-15%" y="-15%" width="130%" height="130%"><feGaussianBlur stdDeviation="2.2"/></filter>` +
    `</defs>`;

  const maxTailLen = Math.max(14, Math.round(Math.hypot(region.width, region.height) * 0.12));
  const firstTailLen = Math.min(28, maxTailLen, dist * 0.22);
  for (const tailLen of [firstTailLen, Math.min(18, firstTailLen * 0.8), 12, 8]) {
    if (tailLen < 6) continue;
    const tip = {
      x: Math.round(Math.max(region.x + 4, Math.min(region.x + region.width - 4, cx + (dx / dist) * (reach + tailLen)))),
      y: Math.round(Math.max(region.y + 4, Math.min(region.y + region.height - 4, cy + (dy / dist) * (reach + tailLen)))),
    };
    const theta = Math.atan2(tip.y - cy, tip.x - cx);
    const spread = Math.min(0.16, Math.atan2(baseLen / 2, Math.max(rx, ry)) + 0.02);
    const p1 = pointAt(theta - spread);
    const p2 = pointAt(theta + spread);
    const c1 = { x: p1.x + (tip.x - p1.x) * 0.22, y: p1.y + (tip.y - p1.y) * 0.22 };
    const c2 = { x: p2.x + (tip.x - p2.x) * 0.32, y: p2.y + (tip.y - p2.y) * 0.32 };

    const minX = Math.floor(Math.min(rect.x, tip.x)) - pad;
    const minY = Math.floor(Math.min(rect.y, tip.y)) - pad;
    const maxX = Math.ceil(Math.max(rect.x + rect.width, tip.x)) + pad;
    const maxY = Math.ceil(Math.max(rect.y + rect.height, tip.y)) + pad;
    if (minX < region.x - 4 || minY < region.y - 4 || maxX > region.x + region.width + 4 || maxY > region.y + region.height + 4) continue;

    const box = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    const tailBox = {
      x: Math.min(p1.x, p2.x, tip.x) - strokeW,
      y: Math.min(p1.y, p2.y, tip.y) - strokeW,
      width: Math.max(p1.x, p2.x, tip.x) - Math.min(p1.x, p2.x, tip.x) + strokeW * 2,
      height: Math.max(p1.y, p2.y, tip.y) - Math.min(p1.y, p2.y, tip.y) + strokeW * 2,
    };
    if (obstacles.some((area) => intersects(tailBox, area) && Math.hypot(tip.x - (area.x + area.width / 2), tip.y - (area.y + area.height / 2)) < Math.max(area.width, area.height) * 0.6)) continue;

    const pt = (p: { x: number; y: number }) => `${(p.x - minX).toFixed(1)} ${(p.y - minY).toFixed(1)}`;
    const steps = 16;
    const pts = [p2];
    for (let i = 1; i < steps; i += 1) pts.push(pointAt(theta + spread + (2 * Math.PI - 2 * spread) * (i / steps)));
    pts.push(p1);
    let arc = "";
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p0 = pts[Math.max(0, i - 1)]!;
      const pa = pts[i]!;
      const pb = pts[i + 1]!;
      const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
      const b1 = { x: pa.x + (pb.x - p0.x) / 6, y: pa.y + (pb.y - p0.y) / 6 };
      const b2 = { x: pb.x - (p3.x - pa.x) / 6, y: pb.y - (p3.y - pa.y) / 6 };
      arc += ` C${pt(b1)} ${pt(b2)} ${pt(pb)}`;
    }
    const d = `M${pt(p1)} Q${pt(c1)} ${pt(tip)} Q${pt(c2)} ${pt(p2)}${arc} Z`;
    const hlInset = strokeW + 2.4;
    let highlightArc = "";
    const hlSteps = 7;
    for (let i = 0; i < hlSteps; i += 1) {
      const hp = pointAt(-2.55 + (1.35 * i) / (hlSteps - 1), hlInset);
      highlightArc += (i === 0 ? `M${pt(hp)}` : ` L${pt(hp)}`);
    }
    const lcx = (cx - minX).toFixed(1);
    const lcy = (cy - minY).toFixed(1);
    const shape =
      `<g transform="rotate(${tilt.toFixed(2)} ${lcx} ${lcy})">` +
      `<path d="${d}" transform="translate(2.5 4.5)" fill="${palette.shadowColor}" fill-opacity="${palette.shadowOpacity}" filter="url(#bs)"/>` +
      `<path d="${d}" fill="url(#bf)" stroke="${foreground}" stroke-width="${strokeW}" stroke-linejoin="round"/>` +
      `<path d="${highlightArc}" fill="none" stroke="${palette.highlight}" stroke-opacity="${palette.highlightOpacity}" stroke-width="1.5" stroke-linecap="round"/>` +
      `</g>`;
    return { svg: Buffer.from(`<svg width="${box.width}" height="${box.height}" xmlns="http://www.w3.org/2000/svg">${defs}${shape}</svg>`), left: minX, top: minY };
  }

  const minX = Math.floor(rect.x) - pad;
  const minY = Math.floor(rect.y) - pad;
  const box = { width: rect.width + pad * 2, height: rect.height + pad * 2 };
  const rx0 = Math.min(rx, ry);
  const shape =
    `<g transform="rotate(${tilt.toFixed(2)} ${(cx - minX).toFixed(1)} ${(cy - minY).toFixed(1)})">` +
    `<rect x="${pad + strokeW / 2 + 2.5}" y="${pad + strokeW / 2 + 4.5}" width="${rect.width - strokeW}" height="${rect.height - strokeW}" rx="${rx0}" fill="${palette.shadowColor}" fill-opacity="${palette.shadowOpacity}" filter="url(#bs)"/>` +
    `<rect x="${pad + strokeW / 2}" y="${pad + strokeW / 2}" width="${rect.width - strokeW}" height="${rect.height - strokeW}" rx="${rx0}" fill="url(#bf)" stroke="${foreground}" stroke-width="${strokeW}"/>` +
    `</g>`;
  return { svg: Buffer.from(`<svg width="${box.width}" height="${box.height}" xmlns="http://www.w3.org/2000/svg">${defs}${shape}</svg>`), left: minX, top: minY };
}

export async function typesetPageBuffer(raw: Buffer, panels: PanelScript[], options: { width?: number; height?: number; criticalAreas?: Rect[]; strictAreasByPanel?: Record<string, Rect[]>; locale?: string; warnings?: string[] } = {}) {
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
    const strictFaces = (options.strictAreasByPanel?.[panel.panelId] ?? []).map((area) => pixelRect(area, width, height));
    const scriptCritical = (panel.criticalAreas ?? []).map((area) => pixelRect(area, width, height));
    const criticalAreas = [...globalCriticalAreas, ...scriptCritical, ...strictFaces];
    if (isDialogue) {
      const zoneCenterX = zone.x + zone.width / 2;
      const zoneCenterY = zone.y + zone.height / 2;
      const blocks: Array<Awaited<ReturnType<typeof textBlock>>> = [];
      let blockError: unknown = null;
      const dialogWrapWidth = Math.max(zone.width, Math.floor(region.width * 0.92));
      for (const wrapScale of [1, 0.85, 0.7, 0.58]) {
        try {
          blocks.push(await textBlock(panel, zone, width, height, options.locale ?? "ru", foreground, wrapScale, dialogWrapWidth));
        } catch (err) {
          blockError ??= err;
        }
      }
      if (!blocks.length) {
        throw blockError instanceof Error ? blockError : new TypesettingError(`Text does not fit safeZone at ${panel.panelId}`);
      }

      type PlacementCandidate = { rect: Rect; block: (typeof blocks)[number]; score: number; faceOverlap: number; scriptOverlap: number; globalOverlap: number };
      const regionArea = Math.max(1, region.width * region.height);
      const regionDiag = Math.hypot(region.width, region.height);
      const isNarrowPanel = region.width < width * 0.56;
      const findPlacement = (obstacles: Rect[], enforceSizeCap: boolean): PlacementCandidate | null => {
        let best: PlacementCandidate | null = null;
        const margin = Math.max(10, Math.round(Math.min(width, height) * 0.009));
        const maxW = Math.min(region.width - margin * 2, enforceSizeCap ? Math.floor(region.width * (isNarrowPanel ? 0.74 : 0.72)) : region.width - margin * 2);
        const maxH = Math.min(region.height - margin * 2, enforceSizeCap ? Math.floor(region.height * 0.42) : region.height - margin * 2);

        for (const block of blocks) {
          const contentW = block.blockWidth - block.padding * 2;
          const contentH = block.blockHeight - block.padding * 2;
          if (contentW > maxW - 4 || contentH > maxH - 4) continue;

          for (const factor of [1, 0.92, 0.84, 0.76, 0.68, 0.58, 0.48, 0.4]) {
            const fitted = growBubbleToClearLines(
              Math.min(maxW, Math.max(contentW + 48, Math.ceil((contentW * 1.55 + 12) * factor))),
              Math.min(maxH, Math.max(contentH + 40, Math.ceil((contentH * 1.55 + 10) * factor))),
              block.lineWidths,
              block.fontSize,
              maxW,
              maxH,
            );
            if (!fitted) continue;
            const { width: ovalW, height: ovalH } = fitted;
            const minX = region.x + margin;
            const minY = region.y + margin;
            const maxX = region.x + region.width - margin - ovalW;
            const maxY = region.y + region.height - margin - ovalH;
            if (maxX < minX || maxY < minY) continue;
            const zoneCandidates = [
              { x: Math.round(zone.x + zone.width / 2 - ovalW / 2), y: Math.round(zone.y + zone.height / 2 - ovalH / 2) },
              { x: zone.x, y: zone.y },
              { x: zone.x + zone.width - ovalW, y: zone.y },
              { x: zone.x, y: zone.y + zone.height - ovalH },
              { x: zone.x + zone.width - ovalW, y: zone.y + zone.height - ovalH },
            ];
            const gridCandidates: Array<{ x: number; y: number }> = [];
            for (let gx = 0; gx <= 10; gx += 1) {
              for (let gy = 0; gy <= 10; gy += 1) {
                gridCandidates.push({ x: Math.round(minX + (gx / 10) * (maxX - minX)), y: Math.round(minY + (gy / 10) * (maxY - minY)) });
              }
            }
            const candidates = [...zoneCandidates, ...gridCandidates];
            for (const c of candidates) {
              const ovalX = Math.max(minX, Math.min(c.x, maxX));
              const ovalY = Math.max(minY, Math.min(c.y, maxY));
              const candidate = { x: ovalX, y: ovalY, width: ovalW, height: ovalH };
              if (candidate.width < contentW + 4 || candidate.height < contentH + 4) continue;
              if (obstacles.some((area) => intersects(candidate, area)) || placedRects.some((area) => intersects(candidate, area))) continue;

              const faceOverlap = strictFaces.reduce((sum, face) => sum + intersectionArea(candidate, face), 0);
              const scriptOverlap = scriptCritical.reduce((sum, area) => sum + intersectionArea(candidate, area), 0);
              const globalOverlap = globalCriticalAreas.reduce((sum, area) => sum + intersectionArea(candidate, area), 0);
              const cx = candidate.x + candidate.width / 2;
              const cy = candidate.y + candidate.height / 2;
              const distRatio = Math.hypot(cx - zoneCenterX, cy - zoneCenterY) / regionDiag;
              const sizeRatio = (candidate.width * candidate.height) / regionArea;
              const fontPenalty = Math.max(0, (22 - block.fontSize) / 22) * 1.4;
              const score =
                (faceOverlap > 0 ? 1000 + (faceOverlap / regionArea) * 1000 : 0) +
                (scriptOverlap / regionArea) * 14 +
                (globalOverlap / regionArea) * 8 +
                sizeRatio * 2.2 +
                fontPenalty +
                distRatio * 1.2;
              if (!best || score < best.score) best = { rect: candidate, block, score, faceOverlap, scriptOverlap, globalOverlap };
            }
          }
        }
        return best;
      };

      let placement = findPlacement([], true);
      if (!placement) placement = findPlacement([], false);
      if (!placement) throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
      if (placement.scriptOverlap > 0 || placement.faceOverlap > 0 || placement.globalOverlap > 0) {
        options.warnings?.push(`best-effort dialogue placement at ${panel.panelId}`);
      }
      const block = placement.block;
      const chosenRect = placement.rect;
      const ovalX = chosenRect.x;
      const ovalY = chosenRect.y;
      const ovalW = chosenRect.width;
      const ovalH = chosenRect.height;
      const contentW = block.blockWidth - block.padding * 2;
      const contentH = block.blockHeight - block.padding * 2;
      const target = (() => {
        if (panel.tailTarget && strictFaces.length > 0) {
          const rawTarget = pixelRect({ ...panel.tailTarget, width: 0.001, height: 0.001 }, width, height);
          let best: { x: number; y: number } | null = null;
          let bestWidth = 0;
          let bestDist = Infinity;
          for (const face of strictFaces) {
            const mouth = { x: face.x + face.width * 0.5, y: face.y + face.height * 0.72 };
            const d = Math.hypot(rawTarget.x - mouth.x, rawTarget.y - mouth.y);
            if (d < bestDist) {
              bestDist = d;
              best = mouth;
              bestWidth = face.width;
            }
          }
          if (best && bestDist > Math.max(36, bestWidth * 0.9)) return best;
        }
        return panel.tailTarget
          ? pixelRect({ ...panel.tailTarget, width: 0.001, height: 0.001 }, width, height)
          : { x: ovalX + ovalW / 2, y: ovalY + ovalH + 20 };
      })();
      const overlay = buildDialogueOverlay(chosenRect, target, region, [...criticalAreas, ...placedRects], "#ffffff", "#141414", panel.panelId, await sampleLighting(source, chosenRect, width, height));
      composites.push({ input: overlay.svg, left: overlay.left, top: overlay.top });
      composites.push({
        input: block.buffer,
        left: ovalX + Math.round((ovalW - contentW) / 2),
        top: ovalY + Math.round((ovalH - contentH) / 2),
      });
      placedRects.push(chosenRect);
      continue;
    }

    if (isCoverTitle) {
      const topY = Math.max(region.y + 4, Math.round(height * 0.014));
      const upperBlockers = criticalAreas
        .filter((area) => area.y < region.y + region.height * 0.42 && area.x < region.x + region.width * 0.85 && area.x + area.width > region.x + region.width * 0.15)
        .sort((a, b) => a.y - b.y);
      const ceilingY = upperBlockers.length > 0 ? upperBlockers[0]!.y : region.y + Math.round(region.height * 0.22);
      const availableHeight = ceilingY - topY - Math.round(height * 0.008);
      const softened = options.criticalAreas ?? [];

      if (availableHeight >= height * 0.04) {
        const rawTitle = panel.text.trim();
        const colonIdx = rawTitle.indexOf(":");
        const mastheadLines = colonIdx > 0 && colonIdx < rawTitle.length - 1
          ? [rawTitle.slice(0, colonIdx).trim(), rawTitle.slice(colonIdx + 1).trim()]
          : [rawTitle];
        const styled = buildStyledCoverMasthead({
          lines: mastheadLines,
          width,
          height,
          centerX: region.x + region.width / 2,
          topY,
          maxWidth: region.width * 0.88,
          maxHeight: availableHeight * 0.92,
          locale: options.locale ?? "ru",
          criticalAreas: softened,
        });
        const styledRect = styled ? pixelRect(styled.box, width, height) : null;
        if (styled && styledRect && !placedRects.some((area) => intersects(styledRect, area))) {
          composites.push({ input: Buffer.from(styled.svg), left: 0, top: 0 });
          const frameSvg = buildCoverFrameSvg({ width, height, criticalAreas: softened });
          if (frameSvg) composites.push({ input: Buffer.from(frameSvg), left: 0, top: 0 });
          placedRects.push(styledRect);
          options.warnings?.push(`cover masthead auto-typeset: font=${styled.fontId}, size=${styled.fontSize}px`);
          continue;
        }
      }

      const fallbackFrameSvg = buildCoverFrameSvg({ width, height, criticalAreas: softened });
      if (fallbackFrameSvg) composites.push({ input: Buffer.from(fallbackFrameSvg), left: 0, top: 0 });

      const masthead = await buildComicMasthead(panel.text, options.locale ?? "ru", width);
      if (masthead) {
        const mm = await sharp(masthead).metadata();
        const mw = mm.width ?? width;
        const mh = mm.height ?? Math.round(height * 0.16);
        const baseTop = Math.max(10, Math.min(zone.y, Math.round(height * 0.035)));
        const minTop = Math.max(region.y + 4, Math.round(height * 0.02));
        const maxTop = region.y + Math.round(region.height * 0.25);
        const step = Math.max(4, Math.round(height * 0.008));
        const tops = [baseTop];
        for (let top = minTop; top <= maxTop; top += step) tops.push(top);
        const softened = criticalAreas.map((area) => area.width * area.height < region.width * region.height * 0.7 ? insetRect(area, 0.22) : area);

        let placed = false;
        for (const scaleFactor of [1, 0.88, 0.76, 0.65]) {
          const mwScaled = Math.round(mw * scaleFactor);
          const mhScaled = Math.round(mh * scaleFactor);
          const left = Math.max(8, Math.round((width - mwScaled) / 2));
          for (const top of tops) {
            if (top < minTop || top + mhScaled > region.y + region.height - 4) continue;
            const candidate = { x: left, y: top, width: mwScaled, height: mhScaled };
            if (softened.some((area) => intersects(candidate, area)) || placedRects.some((area) => intersects(candidate, area))) continue;
            const input = scaleFactor === 1 ? masthead : await sharp(masthead).resize(mwScaled, mhScaled).png().toBuffer();
            composites.push({ input, left, top });
            placedRects.push(candidate);
            if (scaleFactor !== 1 || Math.abs(top - baseTop) > step) {
              options.warnings?.push(`cover masthead repositioned at ${panel.panelId}`);
            }
            placed = true;
            break;
          }
          if (placed) break;
        }
        if (!placed) {
          throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
        }
        continue;
      }
    }
    const block = await textBlock(panel, zone, width, height, options.locale ?? "ru", foreground);
    const rect = {
      x: Math.max(region.x + 4, zone.x),
      y: Math.max(region.y + 4, zone.y),
      width: Math.min(block.blockWidth, region.x + region.width - Math.max(region.x + 4, zone.x) - 4),
      height: Math.min(block.blockHeight, region.y + region.height - Math.max(region.y + 4, zone.y) - 4),
    };
    if (criticalAreas.some((area) => intersects(rect, area)) || placedRects.some((area) => intersects(rect, area))) {
      const softened = criticalAreas.map((area) => area.width * area.height < region.width * region.height * 0.7 ? insetRect(area, 0.22) : area);
      if (softened.some((area) => intersects(rect, area)) || placedRects.some((area) => intersects(rect, area))) {
        throw new TypesettingError(`Text overlaps a critical area at ${panel.panelId}`);
      }
      options.warnings?.push(`softened critical-area check at ${panel.panelId}`);
    }
    const isCaption = panel.pageNumber !== 0 && (panel.type === "caption" || panel.type === "narration");
    const background = panel.pageNumber === 0 && !isDialogue ? "#141a30" : isCaption ? "#f4c542" : "#f6e7b4";
    const textLeft = rect.x + Math.round((rect.width - (block.blockWidth - block.padding * 2)) / 2);
    const textTop = rect.y + Math.round((rect.height - (block.blockHeight - block.padding * 2)) / 2);
    if (isCaption) {
      const captionPalette = scenePalette(await sampleLighting(source, rect, width, height));
      const capSeed = hashSeed(`${panel.panelId}-caption`);
      const tilt = ((seededUnit(capSeed, 7) - 0.5) * 1.6).toFixed(2);
      const sw = Math.max(2, Math.round(width / 340));
      const pad = 6;
      const rw = Math.max(20, rect.width - pad * 2);
      const rh = Math.max(12, rect.height - pad * 2 - 2);
      const jx = () => (seededUnit(capSeed, 10 + Math.round(rw)) - 0.5) * 2.2;
      const jy = () => (seededUnit(capSeed, 20 + Math.round(rh)) - 0.5) * 1.8;
      const d =
        `M${pad + 2 + jx()} ${pad + jy()} ` +
        `L${pad + rw - 3 + jx()} ${pad + 1 + jy()} ` +
        `L${pad + rw + jx()} ${pad + rh - 2 + jy()} ` +
        `L${pad + 1 + jx()} ${pad + rh + jy()} Z`;
      const boxW = rect.width + 4;
      const boxH = rect.height + 4;
      const shape =
        `<defs><filter id="cs" x="-15%" y="-15%" width="130%" height="130%"><feGaussianBlur stdDeviation="1.8"/></filter></defs>` +
        `<g transform="rotate(${tilt} ${(boxW / 2).toFixed(1)} ${(boxH / 2).toFixed(1)})">` +
        `<path d="${d}" transform="translate(2.5 3.5)" fill="${captionPalette.shadowColor}" fill-opacity="${captionPalette.shadowOpacity}" filter="url(#cs)"/>` +
        `<path d="${d}" fill="#f4c542" stroke="#1e1a14" stroke-width="${sw}" stroke-linejoin="round"/>` +
        `<line x1="${pad + 4}" y1="${pad + 2.4}" x2="${pad + rw - 5}" y2="${pad + 2.4}" stroke="#ffe9a3" stroke-opacity="0.75" stroke-width="1.4" stroke-linecap="round"/>` +
        `</g>`;
      const svg = Buffer.from(`<svg width="${boxW}" height="${boxH}" xmlns="http://www.w3.org/2000/svg">${shape}</svg>`);
      composites.push({ input: svg, left: rect.x - 2, top: rect.y - 2 });
      composites.push({ input: block.buffer, left: textLeft, top: textTop });
    } else {
      const shape = panel.pageNumber === 0 && !isCoverTitle
        ? `<rect x="0" y="0" width="${rect.width}" height="${rect.height}" fill="${background}" fill-opacity="0.9"/><rect x="0" y="0" width="5" height="${rect.height}" fill="#e0522d"/>`
        : `<rect x="2" y="3" width="${rect.width - 2}" height="${rect.height - 3}" rx="4" fill="#000000" fill-opacity="0.18"/><rect x="0" y="0" width="${rect.width - 2}" height="${rect.height - 3}" rx="4" fill="${background}" fill-opacity="0.97" stroke="#141414" stroke-width="${Math.max(2, Math.round(width / 340))}"/>`;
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

async function detectStrictAreasSafe(raw: Buffer, panels: PanelScript[]): Promise<Record<string, Rect[]>> {
  try {
    return await detectPanelFaceAreas(raw, panels);
  } catch {
    return {};
  }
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
    const output = await typesetPageBuffer(raw, panels, { locale: script.locale, strictAreasByPanel: await detectStrictAreasSafe(raw, panels) });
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
    const output = await typesetPageBuffer(raw, panels, { locale: script.locale, strictAreasByPanel: await detectStrictAreasSafe(raw, panels) });
    const key = typesetKeyFor(orderId, revision, page.number);
    await storage().put(key, output, "image/png");
    keys.push(key);
  }
  return keys;
}
