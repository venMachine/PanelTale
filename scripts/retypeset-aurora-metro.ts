import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { parseComicScript } from "../src/lib/generation/script";
import { typesetPageBuffer } from "../src/lib/generation/typesetting";

async function main() {
  const outDir = path.join(process.cwd(), ".data", "storage", "test-aurora-metro");
  const source = (await fs.readFile(path.join(process.cwd(), "scripts", "test-live-aurora-metro.ts"), "utf8")).replace(/\r/g, "");
  const start = source.indexOf("parseComicScript({") + "parseComicScript(".length;
  const end = source.indexOf("\n  });", start) + 4;
  const literal = source.slice(start, end);
  const script = parseComicScript(new Function(`return (${literal});`)());
  const page = script.pages[0]!;
  const raw = await fs.readFile(path.join(outDir, "raw.png"));
  const meta = await sharp(raw).metadata();
  const output = await typesetPageBuffer(raw, page.panels, { locale: "ru" });
  await fs.writeFile(path.join(outDir, "page-v2.png"), output);
  for (const n of [2, 3, 5, 6]) {
    const panel = page.panels.find((p) => p.panelNumber === n)!;
    await sharp(output)
      .extract({
        left: Math.round(panel.region.x * meta.width!),
        top: Math.round(panel.region.y * meta.height!),
        width: Math.round(panel.region.width * meta.width!),
        height: Math.round(panel.region.height * meta.height!),
      })
      .png()
      .toFile(path.join(outDir, `crop-v2-${n}.png`));
  }
  console.log("RETYPESET_OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
