import path from "node:path";
import sharp from "sharp";
import * as ort from "onnxruntime-node";
import type { PanelRect } from "../generation/script";

/**
 * Локальный детектор лиц YuNet (OpenCV Zoo, Apache-2.0) на onnxruntime-node.
 * Работает на CPU за ~0.2–0.4 с на страницу, без внешних API и расхода баланса.
 * Возвращает нормализованные (0..1) рамки лиц на исходной странице.
 */

const MODEL_PATH = path.resolve("src/assets/models/face_detection_yunet_2023mar.onnx");
const STRIDES = [8, 16, 32] as const;
const IOU_THRESHOLD = 0.3;

type RawBox = { x1: number; y1: number; x2: number; y2: number; score: number };

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(MODEL_PATH, { executionProviders: ["cpu"] }).catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

function iou(a: RawBox, b: RawBox): number {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return union > 0 ? inter / union : 0;
}

function nms(boxes: RawBox[]): RawBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: RawBox[] = [];
  for (const box of sorted) {
    if (kept.every((k) => iou(k, box) <= IOU_THRESHOLD)) kept.push(box);
  }
  return kept;
}

export function resetFaceDetectorForTests(): void {
  sessionPromise = null;
}

export async function detectFaces(normalizedImage: Buffer, options: { scoreThreshold?: number } = {}): Promise<PanelRect[]> {
  const scoreThreshold = options.scoreThreshold ?? 0.5;

  // Экспортированный граф OpenCV Zoo имеет фиксированный вход 640x640.
  const inputW = 640;
  const inputH = 640;

  const { data } = await sharp(normalizedImage)
    .resize(inputW, inputH, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Экспортированный граф OpenCV Zoo ожидает BGR float32, NCHW (0..255).
  const plane = inputW * inputH;
  const chw = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    const r = data[i * 3]!;
    const g = data[i * 3 + 1]!;
    const b = data[i * 3 + 2]!;
    chw[i] = b;
    chw[plane + i] = g;
    chw[plane * 2 + i] = r;
  }

  const session = await getSession();
  const results = await session.run({ input: new ort.Tensor("float32", chw, [1, 3, inputH, inputW]) });

  const candidates: RawBox[] = [];
  for (const stride of STRIDES) {
    const cls = results[`cls_${stride}`]?.data as Float32Array | undefined;
    const obj = results[`obj_${stride}`]?.data as Float32Array | undefined;
    const bbox = results[`bbox_${stride}`]?.data as Float32Array | undefined;
    if (!cls || !obj || !bbox) continue;

    const cols = Math.ceil(inputW / stride);
    const rows = Math.ceil(inputH / stride);
    const count = rows * cols;

    for (let idx = 0; idx < count; idx++) {
      // Как в OpenCV FaceDetectorYNImpl::postProcess — сигмоиды в графе, итоговый score = sqrt(cls * obj).
      const clsScore = Math.min(1, Math.max(0, cls[idx]!));
      const objScore = Math.min(1, Math.max(0, obj[idx]!));
      const score = Math.sqrt(clsScore * objScore);
      if (score < scoreThreshold) continue;
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const cx = (col + bbox[idx * 4]!) * stride;
      const cy = (row + bbox[idx * 4 + 1]!) * stride;
      const bw = Math.exp(bbox[idx * 4 + 2]!) * stride;
      const bh = Math.exp(bbox[idx * 4 + 3]!) * stride;
      candidates.push({
        x1: Math.max(0, cx - bw / 2),
        y1: Math.max(0, cy - bh / 2),
        x2: Math.min(inputW, cx + bw / 2),
        y2: Math.min(inputH, cy + bh / 2),
        score,
      });
    }
  }

  return nms(candidates).map((box) => ({
    x: box.x1 / inputW,
    y: box.y1 / inputH,
    width: (box.x2 - box.x1) / inputW,
    height: (box.y2 - box.y1) / inputH,
  }));
}
