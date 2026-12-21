import sharp from "sharp";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;

function fixed(value: number): string {
  return value.toFixed(2);
}

function streamObject(dictionary: string, stream: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${stream.length} >>\nstream\n`, "ascii"),
    stream,
    Buffer.from("\nendstream\nendobj\n", "ascii"),
  ]);
}

/** Build a simple digital PDF: one supplied image per page, in input order. */
export async function buildFlow2Pdf(images: readonly Buffer[]): Promise<Buffer> {
  if (images.length === 0) throw new Error("PDF requires at least one image");

  const prepared = [] as Array<{ jpeg: Buffer; width: number; height: number }>;
  for (const image of images) {
    const { data, info } = await sharp(image)
      .rotate()
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
      .toBuffer({ resolveWithObject: true });
    prepared.push({ jpeg: data, width: info.width, height: info.height });
  }

  const objects = new Map<number, Buffer>();
  objects.set(1, Buffer.from("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n", "ascii"));
  const kids = prepared.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
  objects.set(2, Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${prepared.length} >>\nendobj\n`, "ascii"));

  prepared.forEach((image, index) => {
    const pageId = 3 + index * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const scale = Math.min(PAGE_WIDTH / image.width, PAGE_HEIGHT / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    const x = (PAGE_WIDTH - width) / 2;
    const y = (PAGE_HEIGHT - height) / 2;
    const content = Buffer.from(`q\n${fixed(width)} 0 0 ${fixed(height)} ${fixed(x)} ${fixed(y)} cm\n/Im0 Do\nQ\n`, "ascii");

    objects.set(pageId, Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
      "ascii",
    ));
    objects.set(contentId, streamObject("", content));
    objects.set(imageId, streamObject(
      `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
      "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
      image.jpeg,
    ));
  });

  const header = Buffer.concat([
    Buffer.from("%PDF-1.4\n%", "ascii"),
    Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0a]),
  ]);
  const chunks: Buffer[] = [header];
  const offsets = [0];
  let offset = header.length;
  const objectCount = 2 + prepared.length * 3;

  for (let id = 1; id <= objectCount; id += 1) {
    const body = objects.get(id);
    if (!body) throw new Error(`PDF object ${id} is missing`);
    const object = Buffer.concat([Buffer.from(`${id} 0 obj\n`, "ascii"), body]);
    offsets[id] = offset;
    chunks.push(object);
    offset += object.length;
  }

  const xref = ["xref", `0 ${objectCount + 1}`, "0000000000 65535 f "];
  for (let id = 1; id <= objectCount; id += 1) {
    xref.push(`${String(offsets[id]).padStart(10, "0")} 00000 n `);
  }
  xref.push(
    "trailer",
    `<< /Size ${objectCount + 1} /Root 1 0 R >>`,
    "startxref",
    String(offset),
    "%%EOF\n",
  );
  chunks.push(Buffer.from(`${xref.join("\n")}`, "ascii"));
  return Buffer.concat(chunks);
}
