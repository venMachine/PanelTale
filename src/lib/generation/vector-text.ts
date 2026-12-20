import fs from "node:fs";
import path from "node:path";
import * as opentype from "opentype.js";

const fontCache = new Map<string, opentype.Font>();

export function loadVectorFont(filePath: string): opentype.Font {
  const resolved = path.resolve(filePath);
  const cached = fontCache.get(resolved);
  if (cached) return cached;
  const buf = fs.readFileSync(resolved);
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  const font = opentype.parse(arrayBuffer);
  fontCache.set(resolved, font);
  return font;
}

export interface VectorLayout {
  svg: Buffer;
  innerSvg: string;
  width: number;
  height: number;
  fontSize: number;
  lines: string[];
}

function escapeXml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function measureVectorLine(font: opentype.Font, text: string, fontSize: number, letterSpacing = 0.02) {
  return font.getAdvanceWidth(text, fontSize, { kerning: true, letterSpacing });
}

// Closing punctuation must stay attached to the preceding character on the previous line.
const NO_LINE_START = /^[，。、；：？！…‰%）】》」』”’.,;:!?)\]}]+$/u;

export function layoutVectorText(options: {
  text: string;
  fontFile: string;
  fontSize: number;
  maxWidth: number;
  color: string;
  align?: "left" | "center";
  lineHeightRatio?: number;
  letterSpacing?: number;
  wrap?: "word" | "char";
  balance?: boolean;
}): VectorLayout {
  const font = loadVectorFont(options.fontFile);
  const {
    fontSize,
    maxWidth,
    color,
    align = "left",
    lineHeightRatio = 1.18,
    letterSpacing = 0.02,
    wrap = "word",
  } = options;
  const lineHeight = Math.max(1, Math.round(fontSize * lineHeightRatio));

  const rawLines = options.text.split(/\r?\n/);
  const lines: string[] = [];
  const spaceW = measureVectorLine(font, " ", fontSize, letterSpacing);
  for (const rawLine of rawLines) {
    const units = wrap === "char" ? Array.from(rawLine.trim()) : rawLine.trim().split(/\s+/).filter(Boolean);
    if (!units.length) {
      lines.push("");
      continue;
    }
    let current = units[0]!;
    for (let i = 1; i < units.length; i += 1) {
      const candidate = wrap === "char" ? current + units[i]! : `${current} ${units[i]!}`;
      if (measureVectorLine(font, candidate, fontSize, letterSpacing) <= maxWidth || !current) {
        current = candidate;
      } else if (wrap === "char" && NO_LINE_START.test(units[i]!) && Array.from(current).length > 1) {
        const chars = Array.from(current);
        const last = chars.pop()!;
        lines.push(chars.join(""));
        current = last + units[i]!;
      } else {
        lines.push(current);
        current = units[i]!;
      }
    }
    lines.push(current);

    if (options.balance && wrap === "word" && lines.length >= 2 && units.length <= 40) {
      const n = units.length;
      const wordW = units.map((u) => measureVectorLine(font, u, fontSize, letterSpacing));
      const lineCount = lines.length;
      const lineWidth = (start: number, end: number) => {
        let sum = spaceW * Math.max(0, end - start - 1);
        for (let k = start; k < end; k += 1) sum += wordW[k]!;
        return sum;
      };
      const dp = Array.from({ length: n + 1 }, () => Array<number>(lineCount + 1).fill(Infinity));
      const prev = Array.from({ length: n + 1 }, () => Array<number>(lineCount + 1).fill(-1));
      dp[0]![0] = 0;
      for (let end = 1; end <= n; end += 1) {
        for (let k = 1; k <= lineCount; k += 1) {
          for (let start = k - 1; start < end; start += 1) {
            if (start === 0 && k > 1) continue;
            const w = lineWidth(start, end);
            if (w > maxWidth) continue;
            const cost = dp[start]![k - 1]! + w * w;
            if (cost < dp[end]![k]!) {
              dp[end]![k] = cost;
              prev[end]![k] = start;
            }
          }
        }
      }
      if (Number.isFinite(dp[n]![lineCount])) {
        const balanced: string[] = [];
        let end = n;
        for (let k = lineCount; k >= 1; k -= 1) {
          const start = prev[end]![k]!;
          balanced.unshift(units.slice(start, end).join(" "));
          end = start;
        }
        const insertAt = lines.length - lineCount;
        lines.splice(insertAt, lineCount, ...balanced);
      }
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxLineWidth = 0;
  const lineWidths = lines.map((line) => (line ? measureVectorLine(font, line, fontSize, letterSpacing) : 0));
  for (const w of lineWidths) maxLineWidth = Math.max(maxLineWidth, w);
  const measured = lines.map((line, index) => {
    if (!line) return null;
    const dx = align === "center" ? (maxLineWidth - lineWidths[index]!) / 2 : 0;
    const p = font.getPath(line, dx, index * lineHeight, fontSize, { kerning: true, letterSpacing });
    const bb = p.getBoundingBox();
    if (Number.isFinite(bb.x1) && Number.isFinite(bb.x2)) {
      minX = Math.min(minX, bb.x1);
      minY = Math.min(minY, bb.y1);
      maxX = Math.max(maxX, bb.x2);
      maxY = Math.max(maxY, bb.y2);
    }
    return p;
  });

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1;
    maxY = fontSize;
  }

  const inkW = Math.max(1, maxX - minX);
  const inkH = Math.max(1, maxY - minY);
  const pad = 2;
  const width = Math.ceil(inkW) + pad * 2;
  const height = Math.ceil(inkH) + pad * 2;
  const innerSvg = `<g transform="translate(${pad - minX} ${pad - minY})">${
    measured.map((p) => (p ? `<path d="${p.toPathData(2)}" fill="${escapeXml(color)}"/>` : "")).join("")
  }</g>`;
  const svg = Buffer.from(
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${innerSvg}</svg>`,
  );
  return { svg, innerSvg, width, height, fontSize, lines };
}

export function buildVectorMastheadLine(options: {
  text: string;
  fontFile: string;
  targetWidth: number;
  topColor: string;
  bottomColor: string;
  skewDeg?: number;
}): { svg: Buffer; width: number; height: number } {
  const baseSize = 100;
  const layout = layoutVectorText({
    text: options.text,
    fontFile: options.fontFile,
    fontSize: baseSize,
    maxWidth: 100000,
    color: "#ffffff",
    letterSpacing: 0.015,
  });
  const skew = ((options.skewDeg ?? 14) * Math.PI) / 180;
  const skewTan = Math.tan(skew);
  const baseW = layout.width;
  const baseH = layout.height;
  const shearedW = baseW + baseH * skewTan;
  const scale = options.targetWidth / shearedW;
  const outW = Math.max(10, Math.round(shearedW * scale));
  const outH = Math.max(10, Math.round(baseH * scale));
  const strokeW = Math.max(2.5, outH * 0.085) / scale;
  const shadowX = Math.round(outH * 0.06);
  const shadowY = Math.round(outH * 0.09);
  const pad = Math.ceil(Math.max(2, outH * 0.085)) + Math.max(shadowX, shadowY);
  const width = outW + pad * 2;
  const height = outH + pad * 2;
  const matrix = `matrix(1 0 ${-skewTan} 1 ${skewTan * baseH} 0)`;
  const inner = layout.innerSvg;
  const svg = Buffer.from(
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">` +
      `<defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${options.topColor}"/><stop offset="100%" stop-color="${options.bottomColor}"/></linearGradient></defs>` +
      `<g transform="translate(${pad} ${pad}) scale(${scale})">` +
      `<g transform="${matrix}">` +
      `<g transform="translate(${shadowX / scale} ${shadowY / scale})" fill="#0b1026">${inner}</g>` +
      `<g fill="#0b1026" stroke="#0b1026" stroke-width="${strokeW}" stroke-linejoin="round">${inner}</g>` +
      `<g>${inner.replaceAll('fill="#ffffff"', 'fill="url(#mg)"')}</g>` +
      `</g></g></svg>`,
  );
  return { svg, width, height };
}
