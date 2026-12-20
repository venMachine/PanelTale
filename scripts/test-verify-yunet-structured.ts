/**
 * Проверка вёрстки v8 на verify-yunet для EN и ZH локалей.
 * Использует ту же структуру панелей, что и русский вариант.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, "..");

import { typesetPageBuffer } from "../src/lib/generation/typesetting";
import type { PanelScript } from "../src/lib/generation/script";

interface TestCase {
  name: string;
  locale: "en" | "zh";
  sourceImage: string;
}

const testCases: TestCase[] = [
  {
    name: "verify-yunet-en",
    locale: "en",
    sourceImage: join(projectRoot, ".data/storage/orders/verify-yunet/full/r1/raw-page-1.png"),
  },
  {
    name: "verify-yunet-zh",
    locale: "zh",
    sourceImage: join(projectRoot, ".data/storage/orders/verify-yunet/full/r1/raw-page-1.png"),
  },
];

// Структура панелей из русского варианта
function createTestPanels(locale: "en" | "zh"): PanelScript[] {
  const texts = {
    en: {
      caption1: "FEBRUARY 14. THE CITY AWAITS MIRACLES.",
      dialogue1: "HOLD ON!",
      dialogue2: "MOM, WE'RE GOING TO FALL!",
      thought1: "I must stop this cable car before it crashes!",
      caption2: "BUT ON HER BIRTHDAY, MASHA IS LATE ANYWAY.",
    },
    zh: {
      caption1: "2月14日。城市等待着奇迹。",
      dialogue1: "坚持住！",
      dialogue2: "妈妈，我们要掉下去了！",
      thought1: "我必须赶紧让缆车停下来，在它坠毁之前！",
      caption2: "但在自己的生日，玛莎还是迟到了。",
    },
  };

  return [
    // Панель 1: верхняя, широкая (narration — кремовая плашка, как в RU)
    {
      panelId: "panel-1",
      pageNumber: 1,
      type: "narration",
      text: texts[locale].caption1,
      region: { x: 0.0, y: 0.0, width: 1.0, height: 0.28 },
      safeZone: { x: 0.035, y: 0.035, width: 0.4, height: 0.08 },
      criticalAreas: [],
    },
    // Панель 2: средняя, левая (dialogue)
    {
      panelId: "panel-2",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale].dialogue1,
      region: { x: 0.0, y: 0.28, width: 0.5, height: 0.25 },
      safeZone: { x: 0.04, y: 0.35, width: 0.32, height: 0.08 },
      tailTarget: { x: 0.415, y: 0.355 },
      criticalAreas: [{ x: 0.368, y: 0.307, width: 0.083, height: 0.088 }],
    },
    // Панель 3: средняя, правая (dialogue)
    {
      panelId: "panel-3",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale].dialogue2,
      region: { x: 0.5, y: 0.28, width: 0.5, height: 0.25 },
      safeZone: { x: 0.515, y: 0.285, width: 0.2, height: 0.1 },
      tailTarget: { x: 0.845, y: 0.486 },
      criticalAreas: [
        { x: 0.73, y: 0.338, width: 0.094, height: 0.11 },
        { x: 0.791, y: 0.408, width: 0.107, height: 0.109 },
      ],
    },
    // Панель 4: нижняя средняя, левая (thought/dialogue — строго слева, не закрывая лицо)
    {
      panelId: "panel-4",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale].thought1,
      region: { x: 0.0, y: 0.53, width: 0.5, height: 0.25 },
      safeZone: { x: 0.03, y: 0.58, width: 0.27, height: 0.17 },
      tailTarget: { x: 0.382, y: 0.69 },
      criticalAreas: [{ x: 0.309, y: 0.585, width: 0.133, height: 0.146 }],
    },
    // Панель 5: нижняя средняя, правая (без текста)
    {
      panelId: "panel-5",
      pageNumber: 1,
      type: "silent",
      text: "",
      region: { x: 0.5, y: 0.53, width: 0.5, height: 0.25 },
      safeZone: { x: 0.5, y: 0.53, width: 0.5, height: 0.25 },
      criticalAreas: [],
    },
    // Панель 6: нижняя, широкая (narration — кремовая плашка, как в RU)
    {
      panelId: "panel-6",
      pageNumber: 1,
      type: "narration",
      text: texts[locale].caption2,
      region: { x: 0.0, y: 0.78, width: 1.0, height: 0.22 },
      safeZone: { x: 0.035, y: 0.815, width: 0.58, height: 0.08 },
      criticalAreas: [],
    },
  ] as unknown as PanelScript[];
}

async function runTest(testCase: TestCase): Promise<void> {
  console.log(`\n=== Testing: ${testCase.name} (locale: ${testCase.locale}) ===`);

  if (!existsSync(testCase.sourceImage)) {
    console.log(`⚠️  Source image not found: ${testCase.sourceImage}`);
    return;
  }

  const sourceImage = readFileSync(testCase.sourceImage);
  const panels = createTestPanels(testCase.locale);

  try {
    const result = await typesetPageBuffer(sourceImage, panels, { locale: testCase.locale });

    console.log(`✓ Typesetting applied successfully`);
    console.log(`  Output size: ${result.length} bytes`);

    const outputDir = join(projectRoot, ".data/typesetting-v8-tests");
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    const outputPath = join(outputDir, `${testCase.name}.png`);
    writeFileSync(outputPath, result);
    console.log(`  Saved to: ${outputPath}`);
  } catch (error) {
    console.error(`✗ Error: ${error}`);
  }
}

async function main(): Promise<void> {
  console.log("Starting typesetting v8 test for verify-yunet (EN + ZH)...");
  console.log(`Project root: ${projectRoot}`);

  for (const testCase of testCases) {
    await runTest(testCase);
  }

  console.log("\n=== Test complete ===");
  console.log(`Results saved to: ${join(projectRoot, ".data/typesetting-v8-tests")}`);
}

main().catch(console.error);
