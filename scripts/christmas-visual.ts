import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { generateImage, NO_TEXT_SUFFIX } from "../src/lib/aitunnel";

const OUT = path.resolve(".data/visuals/christmas");
const SOURCE = path.join(OUT, "source.png");
const PROMPT =
  "Original watercolour children's book illustration matching the supplied reference style: delicate pencil outlines, soft translucent watercolour washes, warm ivory paper texture, gentle rounded faces, cosy cinematic light. " +
  "Christmas Eve in a snowy forest clearing. A joyful family of three in winter coats decorates a tall fir tree with handmade paper garlands and warm golden ornaments. One parent lifts the child to place a star, the other parent holds a small gift wrapped in muted vermilion paper. A friendly fox watches nearby. A small wooden cottage with glowing windows stands in the distance, gentle falling snow. " +
  "Muted evergreen, warm cream, soft vermilion and golden yellow with subtle ink-navy shadows. Portrait cover composition. The upper 30 percent is calm snowy sky with open space for an HTML title. Main characters and tree are centred in the lower two-thirds, faces fully visible, no cropped figures, no border, no existing franchise characters. " +
  NO_TEXT_SUFFIX;

async function main() {
  await mkdir(OUT, { recursive: true });
  const existing = await readFile(SOURCE).catch(() => null);
  if (existing) {
    console.log(`Обложка уже существует, новый платный запрос не нужен: ${SOURCE}`);
    return;
  }

  const reference = await readFile("apps/web/public/img/style-fairytale-640.webp");
  const result = await generateImage({
    model: "seedream-5-0-flash",
    resolution: "2K",
    aspectRatio: "2:3",
    prompt: PROMPT,
    references: [reference],
  });

  await writeFile(SOURCE, result.data);
  await writeFile(
    path.join(OUT, "generation.json"),
    JSON.stringify(
      {
        model: "seedream-5-0-flash",
        resolution: "2K",
        aspectRatio: "2:3",
        requestId: result.requestId ?? null,
        costRub: result.costRub,
        reference: "apps/web/public/img/style-fairytale-640.webp",
        prompt: PROMPT,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ file: SOURCE, requestId: result.requestId, costRub: result.costRub }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
