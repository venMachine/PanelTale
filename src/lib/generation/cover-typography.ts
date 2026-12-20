import path from "node:path";
import { loadVectorFont } from "./vector-text";

export type CoverFontId = "russo";

export type CoverFontSpec = {
  id: CoverFontId;
  fileName: string;
  priority: number;
  lineJoin: "miter" | "round";
};

export const COVER_FONTS: readonly CoverFontSpec[] = [
  { id: "russo", fileName: "RussoOne-Regular.ttf", priority: 1.0, lineJoin: "miter" },
] as const;

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff]/u;
const MIN_COVER_FONT_SIZE = 14;
const COVER_ASPECT = 0.69; // типичное отношение высоты прописных к fontSize

export type NormalizedRect = { x: number; y: number; width: number; height: number };

export type CoverFontChoice = {
  fontId: CoverFontId | "zcool";
  fontFile: string;
  fontSize: number;
  lineJoin: "miter" | "round";
};

export type MastheadLineStyle = {
  fillTop: string;
  fillBottom: string;
  stroke: string;
  extrusion: string;
};

export const DEFAULT_MASTHEAD_STYLES: readonly MastheadLineStyle[] = [
  { fillTop: "#ffffff", fillBottom: "#ff2f9e", stroke: "#08040f", extrusion: "#14071f" },
  { fillTop: "#ffe45c", fillBottom: "#ff5a1f", stroke: "#08040f", extrusion: "#14071f" },
] as const;

export function resolveCoverFontFile(fileName: string): string {
  return path.resolve("src/assets/fonts", fileName);
}

function measureLine(fontFile: string, text: string, fontSize: number, letterSpacingRatio = 0.02) {
  const font = loadVectorFont(fontFile);
  // В opentype.js letterSpacing задаётся долей от кегля, а не в пикселях.
  const path = font.getPath(text, 0, 0, fontSize, { kerning: true, letterSpacing: letterSpacingRatio });
  const box = path.getBoundingBox();
  return {
    font,
    path,
    tracking: fontSize * letterSpacingRatio,
    x1: box.x1,
    y1: box.y1,
    x2: box.x2,
    y2: box.y2,
    width: Math.max(1, box.x2 - box.x1),
    height: Math.max(1, box.y2 - box.y1),
  };
}

/**
 * Подбирает шрифт мастхеда под реальный текст и свободную полосу над лицами.
 * Использует Russo One для латиницы/кириллицы и ZCOOL KuaiLe для CJK.
 * Возвращает null, если ни один шрифт не вмещает текст в заданные габариты.
 */
export function chooseCoverFont(
  lines: readonly string[],
  options: { maxWidthPx: number; maxHeightPx: number; locale?: string },
): CoverFontChoice | null {
  if (lines.length === 0 || options.maxWidthPx <= 0 || options.maxHeightPx <= 0) return null;
  const isCjk = CJK_RE.test(lines.join(""));
  if (isCjk) {
    const fontFile = resolveCoverFontFile("ZCOOLKuaiLe-Regular.ttf");
    const measured = lines.map((line) => measureLine(fontFile, line, 100, 0).width);
    const widest = Math.max(...measured, 1);
    const fontSize = Math.min(100 * (options.maxWidthPx / widest), options.maxHeightPx / (lines.length * COVER_ASPECT * 1.18));
    return fontSize >= MIN_COVER_FONT_SIZE
      ? { fontId: "zcool", fontFile, fontSize: Math.floor(fontSize), lineJoin: "round" }
      : null;
  }

  const specs = COVER_FONTS;
  let best: { choice: CoverFontChoice; score: number } | null = null;
  for (const spec of specs) {
    const fontFile = resolveCoverFontFile(spec.fileName);
    let fontSize = Infinity;
    for (const line of lines) {
      const probe = measureLine(fontFile, line, 100);
      fontSize = Math.min(
        fontSize,
        options.maxWidthPx / (probe.width / 100),
        options.maxHeightPx / (probe.height / 100),
      );
    }
    if (lines.length > 1) {
      const advanceRatio = 0.70 + 0.14;
      fontSize = Math.min(fontSize, options.maxHeightPx / ((lines.length - 1) * advanceRatio + 0.70));
    }
    fontSize = Math.floor(fontSize);
    if (fontSize < MIN_COVER_FONT_SIZE) continue;
    const score = fontSize * spec.priority;
    if (!best || score > best.score) {
      best = { choice: { fontId: spec.id, fontFile, fontSize, lineJoin: spec.lineJoin }, score };
    }
  }
  return best?.choice ?? null;
}

function star4Path(cx: number, cy: number, outer: number, inner: number, rotateDeg = 0): string {
  const points: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (-Math.PI / 2 + (i * Math.PI) / 4) + (rotateDeg * Math.PI) / 180;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return `M${points.join("L")}Z`;
}

function rectsOverlap(a: NormalizedRect, b: NormalizedRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Векторный мастхед обложки: твёрдая 3D-экструзия, толстый контур, двухцветная заливка,
 * блик по верхней кромке букв и 4-лучевые звёзды, не пересекающие критические зоны.
 */
export function buildStyledCoverMasthead(options: {
  lines: readonly string[];
  width: number;
  height: number;
  centerX: number;
  topY: number;
  maxWidth: number;
  maxHeight: number;
  locale?: string;
  criticalAreas?: readonly NormalizedRect[];
  styles?: readonly MastheadLineStyle[];
  choice?: CoverFontChoice;
}): { fontId: CoverFontChoice["fontId"]; fontSize: number; svg: string; bottomY: number; box: NormalizedRect } | null {
  const choice = options.choice ?? chooseCoverFont(options.lines, {
    maxWidthPx: options.maxWidth,
    maxHeightPx: options.maxHeight,
    locale: options.locale,
  });
  if (!choice || options.lines.length === 0) return null;

  const styles = options.styles ?? DEFAULT_MASTHEAD_STYLES;
  const { fontSize } = choice;
  const strokeWidth = Math.max(2, Math.round(fontSize * 0.075));
  const extrude = Math.max(2, Math.round(fontSize * 0.065));
  const stepY = fontSize * 0.14;

  let cursorY = options.topY;
  const measured = options.lines.map((text, index) => {
    const line = measureLine(choice.fontFile, text, fontSize);
    if (index > 0) cursorY += stepY;
    const baseline = cursorY - line.y1;
    cursorY += line.height;
    return { index, text, ...line, originX: options.centerX - line.width / 2 - line.x1, baseline };
  });

  const minY = Math.min(...measured.map((line) => line.baseline + line.y1)) - strokeWidth;
  const maxY = Math.max(...measured.map((line) => line.baseline + line.y2)) + extrude + strokeWidth;
  const minX = Math.max(0, Math.min(...measured.map((line) => options.centerX - line.width / 2)) - strokeWidth - extrude);
  const maxX = Math.min(options.width, Math.max(...measured.map((line) => options.centerX + line.width / 2)) + strokeWidth + extrude);
  const box: NormalizedRect = {
    x: minX / options.width,
    y: minY / options.height,
    width: (maxX - minX) / options.width,
    height: (maxY - minY) / options.height,
  };

  const defs: string[] = [];
  const body: string[] = [];
  const critical = options.criticalAreas ?? [];

  measured.forEach((line, index) => {
    const style = styles[Math.min(index, styles.length - 1)]!;
    const lineMinY = line.baseline + line.y1 - strokeWidth;
    const lineMaxY = line.baseline + line.y2 + strokeWidth;
    const lineMinX = line.originX + line.x1 - strokeWidth;
    const lineMaxX = line.originX + line.x2 + strokeWidth;
    const gradId = `mast-grad-${choice.fontId}-${index}`;
    const shineId = `mast-shine-${choice.fontId}-${index}`;
    const clipId = `mast-clip-${choice.fontId}-${index}`;

    defs.push(`<linearGradient id="${gradId}" x1="0" y1="${lineMinY.toFixed(2)}" x2="0" y2="${lineMaxY.toFixed(2)}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${style.fillTop}"/>
      <stop offset="46%" stop-color="${style.fillTop}"/>
      <stop offset="54%" stop-color="${style.fillBottom}"/>
      <stop offset="100%" stop-color="${style.fillBottom}"/>
    </linearGradient>`);
    defs.push(`<linearGradient id="${shineId}" x1="0" y1="${lineMinY.toFixed(2)}" x2="0" y2="${lineMinY + line.height * 0.38}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.42"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>`);
    defs.push(`<clipPath id="${clipId}"><path d="${line.path.toPathData(2)}" transform="translate(${line.originX.toFixed(2)} ${line.baseline.toFixed(2)})"/></clipPath>`);

    // Твёрдая объёмная экструзия вниз-вправо.
    for (let depth = extrude; depth >= 1; depth -= 1) {
      body.push(`<path d="${line.path.toPathData(2)}" transform="translate(${(line.originX + depth).toFixed(2)} ${(line.baseline + depth).toFixed(2)})" fill="${style.extrusion}" stroke="${style.extrusion}" stroke-width="${strokeWidth}" stroke-linejoin="${choice.lineJoin}"/>`);
    }
    // Толстый тёмный контур отдельным слоем под заливкой, затем двухцветная заливка.
    body.push(`<path d="${line.path.toPathData(2)}" transform="translate(${line.originX.toFixed(2)} ${line.baseline.toFixed(2)})" fill="${style.stroke}" stroke="${style.stroke}" stroke-width="${strokeWidth}" stroke-linejoin="${choice.lineJoin}"/>`);
    body.push(`<path d="${line.path.toPathData(2)}" transform="translate(${line.originX.toFixed(2)} ${line.baseline.toFixed(2)})" fill="url(#${gradId})"/>`);
    // Верхний блик по буквам.
    body.push(`<rect x="${lineMinX.toFixed(2)}" y="${lineMinY.toFixed(2)}" width="${(lineMaxX - lineMinX).toFixed(2)}" height="${(line.height * 0.38).toFixed(2)}" fill="url(#${shineId})" clip-path="url(#${clipId})"/>`);
  });

  // Декоративные звёзды рядом с мастхедом: только в пустых местах, без пересечения с лицами.
  if (choice.fontId !== "zcool") {
    const radius = clamp(fontSize * 0.2, 12, 42);
    const candidates = [
      { x: minX - radius * 1.15, y: minY + radius * 1.1, r: radius, rot: 0 },
      { x: maxX + radius * 1.15, y: minY + radius * 1.4, r: radius * 0.78, rot: 15 },
      { x: maxX + radius * 1.1, y: maxY - radius * 0.6, r: radius * 0.55, rot: 8 },
      { x: minX - radius * 1.1, y: maxY - radius * 0.4, r: radius * 0.6, rot: 5 },
    ];
    for (const star of candidates) {
      const edgeX = Math.max(options.width * 0.03, 18);
      const edgeY = Math.max(options.height * 0.02, 18);
      if (star.x - star.r < edgeX || star.x + star.r > options.width - edgeX || star.y - star.r < edgeY || star.y + star.r > options.height - edgeY) continue;
      const starRect: NormalizedRect = {
        x: (star.x - star.r) / options.width,
        y: (star.y - star.r) / options.height,
        width: (star.r * 2) / options.width,
        height: (star.r * 2) / options.height,
      };
      if (rectsOverlap(starRect, box)) continue;
      if (critical.some((area) => rectsOverlap(starRect, area))) continue;
      body.push(`<path d="${star4Path(star.x, star.y, star.r, star.r * 0.22, star.rot)}" fill="#fff6b0" stroke="#08040f" stroke-width="${Math.max(1.5, strokeWidth * 0.35).toFixed(2)}" stroke-linejoin="round"/>`);
    }
  }

  return {
    fontId: choice.fontId,
    fontSize: choice.fontSize,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width}" height="${options.height}" viewBox="0 0 ${options.width} ${options.height}"><defs>${defs.join("")}</defs>${body.join("")}</svg>`,
    bottomY: maxY,
    box,
  };
}

/**
 * Печатная двойная рамка по периметру и нижняя виньетка под подзаголовок.
 * Сторона рамки опускается, если она пересекает критическую область (лицо/руки).
 */
export function buildCoverFrameSvg(options: {
  width: number;
  height: number;
  accentColor?: string;
  criticalAreas?: readonly NormalizedRect[];
}): string | null {
  const { width: w, height: h } = options;
  const inset = Math.max(8, Math.round(Math.min(w, h) * 0.012));
  const band = Math.max(3, Math.round(Math.min(w, h) * 0.0022));
  const critical = options.criticalAreas ?? [];
  const accent = options.accentColor ?? "#ff2f9e";
  const strokeW = Math.max(2, Math.round(Math.min(w, h) * 0.0028));
  const parts: string[] = [];

  const sides: Array<{ name: string; rect: NormalizedRect; outer: string; inner: string }> = [
    {
      name: "top",
      rect: { x: 0, y: 0, width: 1, height: (inset + band) / h },
      outer: `M${inset} ${inset + band} V${inset} H${w - inset} V${inset + band}`,
      inner: `M${inset + strokeW * 3} ${inset + band * 2.4} H${w - inset - strokeW * 3}`,
    },
    {
      name: "bottom",
      rect: { x: 0, y: 1 - (inset + band) / h, width: 1, height: (inset + band) / h },
      outer: `M${inset} ${h - inset - band} V${h - inset} H${w - inset} V${h - inset - band}`,
      inner: `M${inset + strokeW * 3} ${h - inset - band * 2.4} H${w - inset - strokeW * 3}`,
    },
    {
      name: "left",
      rect: { x: 0, y: 0, width: (inset + band) / w, height: 1 },
      outer: `M${inset + band} ${inset} H${inset} V${h - inset} H${inset + band}`,
      inner: `M${inset + band * 2.4} ${inset + strokeW * 3} V${h - inset - strokeW * 3}`,
    },
    {
      name: "right",
      rect: { x: 1 - (inset + band) / w, y: 0, width: (inset + band) / w, height: 1 },
      outer: `M${w - inset - band} ${inset} H${w - inset} V${h - inset} H${w - inset - band}`,
      inner: `M${w - inset - band * 2.4} ${inset + strokeW * 3} V${h - inset - strokeW * 3}`,
    },
  ];

  for (const side of sides) {
    if (critical.some((area) => rectsOverlap(side.rect, area))) continue;
    parts.push(`<path d="${side.outer}" fill="none" stroke="#08040f" stroke-width="${strokeW * 2.4}" stroke-linecap="square"/>`);
    parts.push(`<path d="${side.outer}" fill="none" stroke="${accent}" stroke-width="${strokeW}" stroke-linecap="square"/>`);
    parts.push(`<path d="${side.inner}" fill="none" stroke="#ffe45c" stroke-width="${Math.max(1, strokeW * 0.55)}" opacity="0.85"/>`);
  }

  // Виньетка внизу нужна только если там нет лица и есть место под подзаголовок.
  const bottomZone: NormalizedRect = { x: 0, y: 0.86, width: 1, height: 0.14 };
  if (!critical.some((area) => rectsOverlap(bottomZone, area))) {
    parts.push(`<defs><linearGradient id="cover-bottom-shade" x1="0" y1="${Math.round(h * 0.82)}" x2="0" y2="${h}" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#08040f" stop-opacity="0"/><stop offset="100%" stop-color="#08040f" stop-opacity="0.55"/></linearGradient></defs>`);
    parts.push(`<rect x="0" y="${Math.round(h * 0.82)}" width="${w}" height="${Math.round(h * 0.18)}" fill="url(#cover-bottom-shade)"/>`);
  }

  return parts.length > 0
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join("")}</svg>`
    : null;
}
