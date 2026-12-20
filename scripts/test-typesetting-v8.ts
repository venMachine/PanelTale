/**
 * Проверка обобщённости вёрстки v8 на кэшированных артах.
 * Использует typesetPageBuffer напрямую, без БД.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, "..");

// Импортируем только typesetPageBuffer
import { typesetPageBuffer } from "../src/lib/generation/typesetting";
import type { PanelScript } from "../src/lib/generation/script";

interface TestCase {
  name: string;
  locale: "ru" | "en" | "zh";
  sourceImage: string;
}

// Кэшированные арты для тестирования
const testCases: TestCase[] = [
  {
    name: "smoke-stage1-ru",
    locale: "ru",
    sourceImage: join(projectRoot, ".data/storage/orders/smoke-stage1/full/r1/raw-page-0.png"),
  },
  {
    name: "smoke-stage1-en",
    locale: "en",
    sourceImage: join(projectRoot, ".data/storage/orders/smoke-stage1/full/r1/raw-page-1.png"),
  },
  {
    name: "verify-yunet-zh",
    locale: "zh",
    sourceImage: join(projectRoot, ".data/storage/orders/verify-yunet/full/r1/raw-page-1.png"),
  },
  {
    name: "font-compare-ru",
    locale: "ru",
    sourceImage: join(projectRoot, ".data/storage/orders/font-compare/full/r1/raw-page-0.png"),
  },
];

// Создаём тестовые панели с текстом
function createTestPanels(locale: "ru" | "en" | "zh"): PanelScript[] {
  const texts = {
    ru: ["Привет, мир!", "Как дела?", "Отлично!"],
    en: ["Hello, World!", "How are you?", "Great!"],
    zh: ["你好，世界！", "你好吗？", "很好！"],
  };

  return [
    {
      panelId: "panel-1",
      pageNumber: 0,
      type: "dialogue",
      text: texts[locale][0],
      region: { x: 0.05, y: 0.05, width: 0.45, height: 0.9 },
      safeZone: { x: 0.1, y: 0.1, width: 0.35, height: 0.3 },
      criticalAreas: [],
    },
    {
      panelId: "panel-2",
      pageNumber: 0,
      type: "dialogue",
      text: texts[locale][1],
      region: { x: 0.5, y: 0.05, width: 0.45, height: 0.9 },
      safeZone: { x: 0.55, y: 0.1, width: 0.35, height: 0.3 },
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

    // Сохраняем результат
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
  console.log("Starting typesetting v8 generalization test...");
  console.log(`Project root: ${projectRoot}`);

  for (const testCase of testCases) {
    await runTest(testCase);
  }

  console.log("\n=== Test complete ===");
  console.log(`Results saved to: ${join(projectRoot, ".data/typesetting-v8-tests")}`);
}

main().catch(console.error);
