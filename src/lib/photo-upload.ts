import sharp from "sharp";
import { DraftError } from "./draft";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTO_PIXELS = 20_000_000;

/** Read a request body incrementally and stop at the byte limit. */
export async function readBodyWithLimit(
  req: Request,
  limit = MAX_PHOTO_BYTES,
): Promise<Buffer> {
  const contentLength = req.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > limit) {
    throw new DraftError(413, "file too large");
  }
  if (!req.body) return Buffer.alloc(0);

  const reader = req.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel("file too large");
        throw new DraftError(413, "file too large");
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/**
 * Decode with a pixel-bomb guard, apply EXIF orientation and encode a fresh
 * JPEG. Sharp omits EXIF/GPS/XMP/IPTC/ICC unless explicitly preserved.
 */
export async function normalizePhoto(input: Buffer): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
}> {
  const image = sharp(input, {
    limitInputPixels: MAX_PHOTO_PIXELS,
    failOn: "error",
    sequentialRead: true,
  });

  try {
    const metadata = await image.metadata();
    const pixels = (metadata.width ?? 0) * (metadata.height ?? 0);
    if (!metadata.width || !metadata.height || pixels <= 0) {
      throw new DraftError(415, "unsupported or corrupted image");
    }
    if (pixels > MAX_PHOTO_PIXELS) {
      throw new DraftError(400, "image exceeds 20 megapixels");
    }
    const { data, info } = await image
      .rotate()
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof DraftError) throw error;
    if (error instanceof Error && /pixel limit/i.test(error.message)) {
      throw new DraftError(400, "image exceeds 20 megapixels");
    }
    throw new DraftError(415, "unsupported or corrupted image");
  }
}
