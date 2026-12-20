import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

process.loadEnvFile("C:/work/proekt4/comicforge-front/.env");
process.env.STORAGE_LOCAL_DIR = "C:/work/proekt4/comicforge-front/.data/storage";

const FRONT = "C:/work/proekt4/comicforge-front";
const load = (rel: string) => import(pathToFileURL(`${FRONT}/${rel}`).href);

async function main() {
  const { db } = await load("src/lib/db.ts");
  const { storage } = await load("src/lib/storage.ts");
  const { typesetComicRevision, typesetKeyFor } = await load("src/lib/generation/typesetting.ts");
  const { parseComicScript } = await load("src/lib/generation/script.ts");

  const scriptSource = (await fs.readFile("C:/work/proekt4/comicforge/scripts/test-live-aurora-metro.ts", "utf8")).replace(/\r/g, "");
  const start = scriptSource.indexOf("parseComicScript({") + "parseComicScript(".length;
  const end = scriptSource.indexOf("\n  });", start) + 4;
  const script = parseComicScript(new Function(`return (${scriptSource.slice(start, end)});`)());

  const guestToken = `test-aurora-api-${Date.now()}`;
  const order = await db.order.create({
    data: {
      guestToken,
      status: "DRAFT",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "superhero",
      styleId: "superhero",
      pageCount: 6,
      title: "Аврора в метро (тест API)",
    },
  });

  const rawKey = `orders/${order.id}/full/r1/raw-page-1.png`;
  const raw = await fs.readFile("C:/work/proekt4/comicforge/.data/storage/test-aurora-metro/raw.png");
  await storage().put(rawKey, raw, "image/png");

  await db.page.create({
    data: { orderId: order.id, number: 1, layoutId: "aurora-6", locked: false, renderKey: rawKey },
  });
  await db.comicRevision.create({
    data: {
      orderId: order.id,
      revision: 1,
      modelId: "gpt-image-2.6-sunburst",
      status: "ready",
      profileJson: {
        version: 1,
        modelId: "gpt-image-2.6-sunburst",
        resolution: "2K",
        script,
      },
    },
  });

  const keys = await typesetComicRevision(order.id, 1);
  const finalKey = typesetKeyFor(order.id, 1, 1);
  const output = await storage().get(finalKey);
  if (!output) throw new Error(`Missing typeset output at ${finalKey}`);

  const dest = "C:/work/proekt4/comicforge-front/.data/storage/test-aurora-metro/api-page.png";
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, output);
  console.log(JSON.stringify({ ok: true, orderId: order.id, keys, bytes: output.length, savedTo: dest }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
