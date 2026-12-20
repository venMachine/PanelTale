import "dotenv/config";
import { db } from "../src/lib/db";
import { storage } from "../src/lib/storage";
import { fileUrl } from "../src/lib/filetoken";
import { detectPanelFaceAreas } from "../src/lib/flow2/face-detection";
import { parseComicScript } from "../src/lib/generation/script";
import { productionProfileFromRevision } from "../src/lib/generation/profile";
import { typesetKeyFor, typesetPageBuffer } from "../src/lib/generation/typesetting";

async function main() {
  const orderId = process.argv[2];
  if (!orderId) throw new Error("Usage: tsx scripts/retypeset-order.ts <orderId>");
  const rev = await db.comicRevision.findFirstOrThrow({ where: { orderId }, orderBy: { revision: "desc" } });
  const script = parseComicScript(productionProfileFromRevision(rev.profileJson).script);
  const pages = await db.page.findMany({ where: { orderId }, orderBy: { number: "asc" } });
  const keys: string[] = [];
  for (const page of pages) {
    if (!page.renderKey) throw new Error(`Page ${page.number} has no renderKey`);
    const rawKey = page.renderKey.replace(/\/page-(\d+)\.png$/, "/raw-page-$1.png");
    const raw = (await storage().get(rawKey)) ?? (await storage().get(page.renderKey));
    if (!raw) throw new Error(`Missing raw page ${page.number}`);
    const panels = page.number === 0 ? script.cover.panels : script.pages[page.number - 1]?.panels ?? [];
    const output = await typesetPageBuffer(raw, panels, {
      locale: script.locale,
      strictAreasByPanel: await detectPanelFaceAreas(raw, panels),
    });
    const key = typesetKeyFor(orderId, rev.revision, page.number);
    await storage().put(key, output, "image/png");
    keys.push(key);
  }
  console.log(JSON.stringify({ orderId, revision: rev.revision, keys, url: keys[0] ? fileUrl(orderId, keys[0]) : null }, null, 2));
  await db.$disconnect();
}

main().catch((error) => { console.error(error); process.exit(1); });
