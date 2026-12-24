import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { chatJson, type AITunnelAttemptReceipt, type ChatMessage } from "../aitunnel";
import { createAdminEvent } from "../admin-events";
import { envFlagEnabled } from "../env";
import { isGenerationLedgerPersistenceError, isOrderSpendLimitError, runOrderGenerationAttempt } from "../generation/generation-ledger";
import type { PanelRect, PanelScript } from "../generation/script";

/**
 * Формирует контекст с планом панелей для VLM Stage A/B,
 * чтобы проверка могла сверить позу, видимость лица и действие в каждом кадре.
 */
export function buildVlmPanelContext(panels: PanelScript[], baseContext: string): string {
  const plan = panels
    .map((p) => {
      const r = p.region;
      return `- ${p.panelId} [region x=${r.x}, y=${r.y}, w=${r.width}, h=${r.height}], type=${p.type}, speaker=${p.speaker ?? "none"}, shot=${p.shot}: ${p.visual}`;
    })
    .join("\n");
  return `${baseContext}\n\nScript panel plan (verify each panel region against this plan):\n${plan}`;
}

/**
 * VLM QA — визуальная проверка сгенерированных страниц комикса.
 *
 * Stage A: проверяет raw-арт с аннотированными safeZone рамками (P1, P2...) —
 *   нет ли перекрытия лиц/рук/предметов текстовыми зонами и нет ли самостоятельного текста.
 * Stage B: проверяет готовую typeset-страницу — читаемость, обрезка, лица.
 *
 * Модель: gpt-5-mini через AITunnel chat/completions (vision).
 *
 * runVlmQa делает ОДНУ проверку одного изображения.
 * Retries находятся снаружи (в generate-with-vlm helper).
 *
 * Fail-open: при ошибке VLM — AdminEvent vlm_qa_unavailable, заказ не блокируется.
 * VLM_QA_REQUIRED=1 — strict mode: unavailable блокирует.
 */

export type VlmStage = "A" | "B";

export interface VlmQaResult {
  pass: boolean;
  issues: string[];
  reason: string;
  /** Normalized (0..1) bounding boxes of faces, hands and key objects detected on the artwork. */
  criticalAreas?: PanelRect[];
}

/**
 * Валидирует и нормализует рамки лиц/рук, возвращённые VLM.
 * Отбрасывает мусор и слишком мелкие (<1% страницы) боксы.
 */
export function sanitizeCriticalAreas(raw: unknown): PanelRect[] {
  if (!Array.isArray(raw)) return [];
  const result: PanelRect[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { x, y, width, height } = item as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") continue;
    if (![x, y, width, height].every((v) => Number.isFinite(v))) continue;
    const cx = Math.max(0, Math.min(1, x));
    const cy = Math.max(0, Math.min(1, y));
    const cw = Math.max(0, Math.min(1 - cx, width));
    const ch = Math.max(0, Math.min(1 - cy, height));
    if (cw < 0.01 || ch < 0.01) continue;
    result.push({ x: cx, y: cy, width: cw, height: ch });
  }
  return result;
}

export interface VlmQaCostEntry {
  stage: VlmStage;
  requestId: string;
  costRub: number | null;
  pass?: boolean;
  issues?: string[];
  reason?: string;
}

export interface VlmReviewer {
  review(imageBase64: string, stage: VlmStage, context: string): Promise<{
    result: VlmQaResult;
    requestId: string;
    costRub: number | null;
    attempts?: AITunnelAttemptReceipt[];
  }>;
}

export interface VlmQaOptions {
  reviewer?: VlmReviewer;
  enabled?: boolean;
  required?: boolean;
  orderId: string;
  revision: number;
  pageNumber: number;
}

function isVlmEnabled(hasMockReviewer: boolean): boolean {
  if (hasMockReviewer) return true;
  if (process.env.AITUNNEL_LIVE !== "1") return false;
  if (process.env.GENERATION_PROVIDER !== "aitunnel") return false;
  return true;
}

function isVlmRequired(): boolean {
  return envFlagEnabled(process.env.VLM_QA_REQUIRED);
}

function toBase64DataUri(buffer: Buffer): string {
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50;
  const mime = isPng ? "image/png" : "image/jpeg";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

class AitunnelVlmReviewer implements VlmReviewer {
  async review(imageBase64: string, stage: VlmStage, context: string) {
    const systemPrompt = stage === "A"
      ? "You are a visual QA reviewer for comic book artwork. Our QA tool has overlaid thin colored rectangles and small P1/P2 labels onto the image to mark where text will later be placed — those rectangles and P1/P2 labels are OUR debug overlays, NOT part of the artwork, so NEVER report them as unwanted text or drawing defects. Check three things: (1) whether the marked safeZone rectangles overlap character faces, (2) whether the underlying artwork itself contains painted letters, words, speech bubbles, or watermarks drawn by the artist, and (3) whether each panel region matches the Script panel plan from the user context. For (3), verify that the described action and featured character are actually drawn in that region, and that in medium/medium-close/dialogue panels the featured or speaking character is NOT facing away from the viewer (back view) and their face (eyes, nose, mouth) is NOT hidden behind another character, their own shoulder, or hair — unless the plan explicitly requests a back view or silhouette. Do NOT fail extreme wide establishing/final panels solely because background or balcony figures are tiny silhouettes. Hands or background story objects (ropes, vehicles, props) near a safeZone are acceptable and must NOT cause a failure. When reporting an issue, always prefix it with the exact panelId (e.g. \"p1-5: girl facing away from viewer, face hidden behind robot; redraw her in three-quarter view with face clearly visible\"). Also in criticalAreas return bounding boxes (normalized 0..1 relative to the full image: x, y, width, height) of every character face inside or near any marked safeZone rectangle, so our typesetter can place speech balloons around them. Respond with JSON."
      : "You are a visual QA reviewer for a finished comic book page with typeset text. Check readability of text, whether any content is cropped/cut off, whether text or balloons stay inside their own panels and overlap faces, and whether featured characters match the panel plan (not facing away with hidden faces in medium/dialogue shots). Prefix every issue with the panelId if known. Respond with JSON.";

    const format = stage === "A"
      ? '{"pass": boolean, "issues": string[], "reason": string, "criticalAreas": [{"x": number, "y": number, "width": number, "height": number}]}'
      : '{"pass": boolean, "issues": string[], "reason": string}';

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: `Context: ${context}\n\nReview this image and respond with JSON: ${format}` },
          { type: "image_url", image_url: { url: imageBase64 } },
        ],
      },
    ];

    const result = await chatJson<{ pass: boolean; issues: string[]; reason: string; criticalAreas?: unknown }>(messages, {
      model: "gpt-5-mini",
      temperature: 0.2,
      maxAttempts: 2,
      timeoutMs: 60_000,
    });

    return {
      result: {
        pass: result.data.pass === true,
        issues: Array.isArray(result.data.issues) ? result.data.issues.filter((issue): issue is string => typeof issue === "string") : [],
        reason: typeof result.data.reason === "string" ? result.data.reason : "",
        ...(stage === "A" ? { criticalAreas: sanitizeCriticalAreas(result.data.criticalAreas) } : {}),
      },
      requestId: result.requestId ?? `vlm-${randomUUID()}`,
      costRub: result.costRub,
      attempts: result.attempts,
    };
  }
}

/**
 * Аннотирует raw изображение полупрозрачными рамками safeZone с подписями P1, P2...
 * Используется для Stage A VLM проверки.
 */
export async function annotateSafeZones(
  rawImage: Buffer,
  panels: Array<{ panelId: string; safeZone: PanelRect | null }>,
): Promise<Buffer> {
  const metadata = await sharp(rawImage).metadata();
  const width = metadata.width ?? 1024;
  const height = metadata.height ?? 1024;

  const textPanels = panels.filter((p): p is { panelId: string; safeZone: PanelRect } => p.safeZone !== null);

  if (!textPanels.length) return rawImage;

  const colors = ["#ff000080", "#00ff0080", "#0000ff80", "#ffff0080", "#ff00ff80", "#00ffff80"];
  const svgParts: string[] = [];

  textPanels.forEach((panel, index) => {
    const zone = panel.safeZone;
    const x = Math.round(zone.x * width);
    const y = Math.round(zone.y * height);
    const w = Math.round(zone.width * width);
    const h = Math.round(zone.height * height);
    const color = colors[index % colors.length];
    const label = `P${index + 1}`;

    svgParts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${color}" stroke-width="3"/>`);
    svgParts.push(`<text x="${x + 4}" y="${y + 16}" fill="${color}" font-size="14" font-weight="bold">${label}</text>`);
  });

  const svg = Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${svgParts.join("")}</svg>`);

  return sharp(rawImage)
    .composite([{ input: svg, top: 0, left: 0 }])
    .png()
    .toBuffer();
}

/**
 * Выполняет ОДНУ VLM проверку изображения.
 * Возвращает null если VLM disabled (fail-open).
 * Бросает ошибку если VLM required но недоступен.
 */
export async function runVlmQa(
  imageBuffer: Buffer,
  stage: VlmStage,
  context: string,
  options: VlmQaOptions,
): Promise<{ result: VlmQaResult; cost: VlmQaCostEntry } | null> {
  const hasMockReviewer = !!options.reviewer;
  const enabled = options.enabled ?? isVlmEnabled(hasMockReviewer);
  const required = options.required ?? isVlmRequired();

  if (!enabled) {
    if (required) {
      throw new Error("VLM QA is required but not available (AITUNNEL_LIVE!=1 or non-aitunnel provider)");
    }
    return null;
  }

  const reviewer = options.reviewer ?? new AitunnelVlmReviewer();
  const dataUri = toBase64DataUri(imageBuffer);

  try {
    const review = await runOrderGenerationAttempt({
      orderId: options.orderId,
      kind: "VLM_QA",
      model: "gpt-5-mini",
      revision: options.revision,
      pageNumber: options.pageNumber,
    }, () => reviewer.review(dataUri, stage, context));
    return {
      result: review.result,
      cost: {
        stage,
        requestId: review.requestId,
        costRub: review.costRub,
        pass: review.result.pass,
        issues: review.result.issues,
        reason: review.result.reason,
      },
    };
  } catch (error) {
    if (required || isOrderSpendLimitError(error) || isGenerationLedgerPersistenceError(error)) throw error;

    const reason = error instanceof Error ? error.message.slice(0, 200) : "unknown VLM error";
    await createAdminEvent({
      orderId: options.orderId,
      revision: options.revision,
      eventType: "vlm_qa_unavailable",
      pageNumber: options.pageNumber,
      reason: `Stage ${stage}: ${reason}`,
    });
    return null;
  }
}

export { AitunnelVlmReviewer };
