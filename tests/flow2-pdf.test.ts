import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { buildFlow2Pdf } from "../src/lib/flow2/pdf";

describe("flow2 PDF", () => {
  it("собирает PDF из обложки и страниц в переданном порядке", async () => {
    const cover = await sharp({
      create: { width: 120, height: 180, channels: 3, background: "#ff0000" },
    }).png().toBuffer();
    const page = await sharp({
      create: { width: 100, height: 100, channels: 3, background: "#0000ff" },
    }).png().toBuffer();

    const pdf = await buildFlow2Pdf([cover, page]);
    const source = pdf.toString("latin1");

    expect(pdf.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
    expect(source).toContain("/Type /Catalog");
    expect(source).toContain("/Count 2");
    expect(source.match(/\/Type \/Page(?!s)/g)).toHaveLength(2);
    expect(source.match(/\/Subtype \/Image/g)).toHaveLength(2);
    expect(source).toContain("startxref");
    expect(pdf.subarray(-6).toString("ascii")).toBe("%%EOF\n");
  });

  it("не создаёт пустой PDF", async () => {
    await expect(buildFlow2Pdf([])).rejects.toThrow("at least one image");
  });
});
