import fs from "node:fs/promises";
import path from "node:path";

process.loadEnvFile("C:/work/proekt4/comicforge/.env");

async function main() {
  const { db } = await import("../src/lib/db");
  const { storage } = await import("../src/lib/storage");
  const { typesetComicRevision, typesetKeyFor } = await import("../src/lib/generation/typesetting");
  const { parseComicScript } = await import("../src/lib/generation/script");
  const { fileUrl } = await import("../src/lib/filetoken");

  const scriptSource = (await fs.readFile("C:/work/proekt4/comicforge/scripts/test-live-aurora-metro.ts", "utf8")).replace(/\r/g, "");
  const start = scriptSource.indexOf("parseComicScript({") + "parseComicScript(".length;
  const end = scriptSource.indexOf("\n  });", start) + 4;
  const script = parseComicScript(new Function(`return (${scriptSource.slice(start, end)});`)());

  const order = await db.order.create({
    data: {
      guestToken: `raw-typeset-api-${Date.now()}`,
      status: "READY",
      locale: "ru",
      dialogLocale: "ru",
      occasion: "superhero",
      styleId: "superhero",
      pageCount: 1,
      title: "Аврора в метро — наложение текста через API",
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
  await db.page.update({
    where: { orderId_number: { orderId: order.id, number: 1 } },
    data: { renderKey: finalKey },
  });

  const output = await storage().get(finalKey);
  if (!output) throw new Error(`Missing typeset output at ${finalKey}`);

  const dest = `C:/work/proekt4/comicforge/.data/storage/test-aurora-metro/api-typeset-${order.id}.png`;
  await fs.writeFile(dest, output);

  console.log(JSON.stringify({
    ok: true,
    orderId: order.id,
    key: finalKey,
    bytes: output.length,
    url: fileUrl(order.id, finalKey),
    savedTo: dest,
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
