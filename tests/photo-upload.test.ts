import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  MAX_PHOTO_BYTES,
  MAX_PHOTO_PIXELS,
  normalizePhoto,
  readBodyWithLimit,
} from "../src/lib/photo-upload";

function streamRequest(chunks: Uint8Array[], contentLength?: string): Request {
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
  });
  return new Request("http://test.local/photos", {
    method: "POST",
    headers: contentLength ? { "content-length": contentLength } : undefined,
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}

describe("photo upload body limit", () => {
  it("streams and accepts a body exactly at the byte limit", async () => {
    const body = Buffer.alloc(128, 7);
    const result = await readBodyWithLimit(streamRequest([body]), 128);
    expect(result).toEqual(body);
  });

  it("rejects content-length over the limit before reading the stream", async () => {
    let reads = 0;
    const request = {
      headers: new Headers({ "content-length": String(MAX_PHOTO_BYTES + 1) }),
      body: { getReader() { reads += 1; throw new Error("body must not be read"); } },
    } as unknown as Request;
    await expect(readBodyWithLimit(request, MAX_PHOTO_BYTES)).rejects.toMatchObject({
      status: 413,
      message: "file too large",
    });
    expect(reads).toBe(0);
  });

  it("stops reading and cancels a chunked body as soon as it crosses the limit", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(64));
        controller.enqueue(new Uint8Array(65));
        controller.enqueue(new Uint8Array(64));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("http://test.local/photos", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    await expect(readBodyWithLimit(request, 128)).rejects.toMatchObject({
      status: 413,
      message: "file too large",
    });
    expect(cancelled).toBe(true);
  });
});

describe("photo normalization", () => {
  it("auto-orients and strips EXIF/metadata before storage", async () => {
    const input = await sharp({
      create: { width: 2, height: 1, channels: 3, background: { r: 20, g: 40, b: 60 } },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExif({ IFD0: { Copyright: "t17-private-location" } })
      .toBuffer();

    const output = await normalizePhoto(input);
    const metadata = await sharp(output.buffer).metadata();
    expect(metadata.format).toBe("jpeg");
    expect([output.width, output.height]).toEqual([1, 2]);
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(output.buffer.includes(Buffer.from("t17-private-location"))).toBe(false);
  });

  it("rejects images over 20 megapixels before full decode", async () => {
    const input = await sharp({
      create: { width: 5000, height: 4001, channels: 3, background: { r: 1, g: 2, b: 3 } },
    }).jpeg({ quality: 60 }).toBuffer();
    expect(5000 * 4001).toBeGreaterThan(MAX_PHOTO_PIXELS);
    await expect(normalizePhoto(input)).rejects.toMatchObject({
      status: 400,
      message: "image exceeds 20 megapixels",
    });
  }, 20_000);

  it("maps malformed image data to a client error", async () => {
    await expect(normalizePhoto(Buffer.from("not an image"))).rejects.toMatchObject({
      status: 415,
      message: "unsupported or corrupted image",
    });
  });
});
