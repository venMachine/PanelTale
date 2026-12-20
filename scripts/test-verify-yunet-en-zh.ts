/**
 * Проверка вёрстки v8 на verify-yunet для EN и ZH локалей.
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

// Только verify-yunet изображение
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

// Создаём тестовые панели с текстом для verify-yunet (5 панелей)
function createTestPanels(locale: "en" | "zh"): PanelScript[] {
  const texts = {
    en: ["Hello, World!", "Are you okay?", "Hang on!", "We're safe!", "All done!"],
    zh: ["你好，世界！", "你还好吗？", "坚持住！", "我们安全了！", "完成了！"],
  };

  return [
    {
      panelId: "panel-1",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale][0],
      region: { x: 0.0, y: 0.0, width: 1.0, height: 0.2 },
      safeZone: { x: 0.05, y: 0.02, width: 0.3, height: 0.08 },
      criticalAreas: [],
    },
    {
      panelId: "panel-2",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale][1],
      region: { x: 0.0, y: 0.2, width: 0.5, height: 0.2 },
      safeZone: { x: 0.05, y: 0.22, width: 0.2, height: 0.08 },
      criticalAreas: [],
    },
    {
      panelId: "panel-3",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale][2],
      region: { x: 0.5, y: 0.2, width: 0.5, height: 0.2 },
      safeZone: { x: 0.55, y: 0.22, width: 0.2, height: 0.08 },
      criticalAreas: [],
    },
    {
      panelId: "panel-4",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale][3],
      region: { x: 0.0, y: 0.4, width: 0.5, height: 0.2 },
      safeZone: { x: 0.05, y: 0.42, width: 0.2, height: 0.08 },
      criticalAreas: [],
    },
    {
      panelId: "panel-5",
      pageNumber: 1,
      type: "dialogue",
      text: texts[locale][4],
      region: { x: 0.0, y: 0.8, width: 1.0, height: 0.2 },
      safeZone: { x: 0.35, y: 0.82, width: 0.3, height: 0.08 },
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
