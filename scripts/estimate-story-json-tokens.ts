import type { Flow2StoryProvider } from "../src/lib/flow2/types";
import { pathToFileURL } from "node:url";
import { FakeFlow2StoryProvider } from "../src/lib/flow2/providers";
import { parseComicScript } from "../src/lib/generation/script";

const TOKEN_ESTIMATE_BYTES_PER_TOKEN = 4;
const STORY_MAX_TOKENS = 65_536;
export const DEFAULT_PAGE_COUNTS = [20, 40, 50, 100, 300] as const;

export async function estimateStoryScript(pageCount: number, provider: Flow2StoryProvider) {
  const { script: generatedScript } = await provider.write({
    occasion: "anniversary",
    styleId: "manga",
    pageCount,
    locale: "ru",
    heroes: [{ name: "Джесика", role: "Главная героиня", description: "Розовые волосы и очки" }],
    wishes: "Детерминированная офлайн-оценка размера сценария без обращения к внешним сервисам",
  });
  const script = parseComicScript(generatedScript, { locale: "ru", pageCount, sourceSceneCount: 1 });
  const jsonBytes = Buffer.byteLength(JSON.stringify(script), "utf8");
  const estimatedTokens = Math.ceil(jsonBytes / TOKEN_ESTIMATE_BYTES_PER_TOKEN);

  return {
    pageCount,
    generatedPages: script.pages.length,
    valid: true as const,
    jsonBytes,
    estimatedTokens,
    maxTokens: STORY_MAX_TOKENS,
    riskOfExceedingMaxTokens: estimatedTokens >= STORY_MAX_TOKENS,
    costRub: 0 as const,
  };
}

export async function estimateStoryScripts(pageCounts: readonly number[] = DEFAULT_PAGE_COUNTS) {
  const results = [];
  for (const pageCount of pageCounts) {
    results.push(await estimateStoryScript(pageCount, new FakeFlow2StoryProvider("gemini-helium")));
  }
  return results;
}

async function main() {
  Object.assign(process.env, {
    NODE_ENV: "test",
    GENERATION_PROVIDER: "fake",
    PAYMENT_PROVIDER: "fake",
    AITUNNEL_LIVE: "0",
  });
  delete process.env.AITUNNEL_API_KEY;
  globalThis.fetch = async () => {
    throw new Error("Network access is forbidden by the offline T-12 estimator");
  };

  const results = await estimateStoryScripts();
  const report = {
    schemaVersion: 1,
    offline: true,
    provider: "FakeFlow2StoryProvider",
    pageCounts: DEFAULT_PAGE_COUNTS,
    maxTokens: STORY_MAX_TOKENS,
    tokenEstimate: {
      method: "ceil(utf8JsonBytes / 4)",
      exact: false,
      note: "Heuristic estimate only, not an exact model-tokenizer count.",
    },
    results,
    totalCostRub: results.reduce((sum, row) => sum + row.costRub, 0),
  };
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
