import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectFaces } from "../src/lib/flow2/face-detection";

describe("local face detection (YuNet)", () => {
  it("returns empty array for a blank page", async () => {
    const blank = await sharp({ create: { width: 800, height: 1200, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const faces = await detectFaces(blank);
    expect(faces).toEqual([]);
  });

  it("returns normalized boxes inside 0..1 on the comic fixture", async () => {
    const fixture = fs.readFileSync(path.resolve("src/assets/fake-comic/page-1.png"));
    const faces = await detectFaces(fixture);
    expect(Array.isArray(faces)).toBe(true);
    for (const face of faces) {
      expect(face.x).toBeGreaterThanOrEqual(0);
      expect(face.y).toBeGreaterThanOrEqual(0);
      expect(face.width).toBeGreaterThan(0);
      expect(face.height).toBeGreaterThan(0);
      expect(face.x + face.width).toBeLessThanOrEqual(1.001);
      expect(face.y + face.height).toBeLessThanOrEqual(1.001);
    }
  });
});
