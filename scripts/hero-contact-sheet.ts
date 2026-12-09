/**
 * Контакт-лист hero: 4 композиции × 2 модели = 8 вариантов.
 * Запуск: npm run visuals:hero  (нужен AITUNNEL_API_KEY в .env и запущенная БД)
 * Бюджет: стоп, если расход достигнет HERO_BUDGET_RUB (по умолчанию 300 ₽).
 * Результат: .data/visuals/hero/*.png и contact-sheet.jpg
 */
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { generateImage, NO_TEXT_SUFFIX } from "../src/lib/aitunnel";
import { tracked } from "../src/lib/cost";
import { db } from "../src/lib/db";

const BUDGET_RUB = Number(process.env.HERO_BUDGET_RUB ?? 300);
const OUT = path.resolve(".data/visuals/hero");

const BASE =
  "Premium editorial photograph for a gift brand. Human hands in a warm knit sweater holding an open hardcover comic book; " +
  "illustrated characters step out of the pages into real space — one drawn in Japanese manga black ink with screentone, " +
  "one in American comic style with bold halftone colours — the drawings become three-dimensional as they leave the paper. " +
  "Warm evening home light, shallow depth of field, photoreal paper texture and book spine. " +
  "Palette: deep ink-navy background #1C1B2E, cream paper #F3EADB, vermilion accent #E2492F, halftone blue #3358A6. " +
  "Large calm empty dark area on the left third for a headline. The face of the person holding the book is out of frame. " +
  "No existing franchise characters, no neon, no robots.";

const COMPOSITIONS = [
  {
    id: "A",
    name: "over-shoulder",
    text: "Over-the-shoulder view, book held at chest height on the right side of the frame, the two heroes rising up out of the spread.",
  },
  {
    id: "B",
    name: "top-down",
    text: "Top-down view, the open book lies on a soft knitted blanket with torn gift wrapping paper and a vermilion ribbon; small heroes climb out of the panels onto the blanket.",
  },
  {
    id: "C",
    name: "low-side",
    text: "Low side angle close-up, a page curls up and a hero leaps over the panel border into the room, halftone dots dissolving into warm light particles.",
  },
  {
    id: "D",
    name: "handover",
    text: "The gift moment: one pair of hands passes the open book to another pair of hands, both on the right side; the heroes peek out of the pages and look at the receiver.",
  },
];

const MODELS = [
  { id: "gemini-nano-banana-2.1", params: { resolution: "2K" as const, aspectRatio: "16:9" } },
  { id: "gpt-image-2.6-sunburst", params: { extra: { size: "2048x1152", quality: "high" } } },
];

async function spent(): Promise<number> {
  const r = await db.generation.aggregate({
    where: { kind: "SITE_VISUAL", requestMeta: { path: ["batch"], equals: "hero-v1" } },
    _sum: { costRub: true },
  });
  return Number(r._sum.costRub ?? 0);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const results: { n: number; label: string; file: string }[] = [];
  let n = 0;
  for (const model of MODELS) {
    for (const comp of COMPOSITIONS) {
      n++;
      const already = await spent();
      if (already >= BUDGET_RUB) {
        console.log(`Бюджет ${BUDGET_RUB} ₽ исчерпан (${already.toFixed(2)} ₽). Стоп.`);
        break;
      }
      const file = path.join(OUT, `${n}-${comp.id}-${model.id}.png`);
      console.log(`[${n}/8] ${comp.id} ${comp.name} × ${model.id}…`);
      try {
        const img = await tracked(
          {
            kind: "SITE_VISUAL",
            model: model.id,
            requestMeta: { batch: "hero-v1", composition: comp.id },
          },
          () =>
            generateImage({
              model: model.id,
              prompt: `${BASE} ${comp.text} ${NO_TEXT_SUFFIX}`,
              ...model.params,
            }),
        );
        await writeFile(file, img);
        results.push({ n, label: `${n} · ${comp.id} · ${model.id}`, file });
      } catch (e) {
        console.error(`  ошибка: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  // Контакт-лист 2 ряда × 4 (ряд = модель)
  const W = 720;
  const H = 405;
  const PAD = 16;
  const LABEL = 40;
  const sheetW = PAD + 4 * (W + PAD);
  const sheetH = PAD + 2 * (H + LABEL + PAD);
  const tiles = await Promise.all(
    results.map(async (r) => {
      const i = r.n - 1;
      const x = PAD + (i % 4) * (W + PAD);
      const y = PAD + Math.floor(i / 4) * (H + LABEL + PAD);
      const img = await sharp(r.file).resize(W, H, { fit: "cover" }).toBuffer();
      const label = Buffer.from(
        `<svg width="${W}" height="${LABEL}"><text x="4" y="28" font-family="Arial" font-size="22" fill="#F3EADB">${r.label}</text></svg>`,
      );
      return [
        { input: img, left: x, top: y },
        { input: label, left: x, top: y + H },
      ];
    }),
  );
  await sharp({ create: { width: sheetW, height: sheetH, channels: 3, background: "#1C1B2E" } })
    .composite(tiles.flat())
    .jpeg({ quality: 86 })
    .toFile(path.join(OUT, "contact-sheet.jpg"));

  console.log(`Готово: ${results.length}/8. Расход: ${(await spent()).toFixed(2)} ₽. Лист: ${path.join(OUT, "contact-sheet.jpg")}`);
  await db.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
