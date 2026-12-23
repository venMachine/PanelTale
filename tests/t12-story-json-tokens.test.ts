import { it } from "vitest";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { FakeFlow2StoryProvider } from "../src/lib/flow2/providers";
import type { ComicScript } from "../src/lib/generation/script";
import type { Flow2StoryProvider } from "../src/lib/flow2/types";
import {
  DEFAULT_PAGE_COUNTS,
  estimateStoryScript,
  estimateStoryScripts,
} from "../scripts/estimate-story-json-tokens";

const execFileAsync = promisify(execFile);

it("T-12 measures a 20-page fake script as UTF-8 JSON", async () => {
  const result = await estimateStoryScript(20, new FakeFlow2StoryProvider("gemini-helium"));

  assert.equal(result.pageCount, 20);
  assert.ok(result.jsonBytes > 1_000);
  assert.equal(result.estimatedTokens, Math.ceil(result.jsonBytes / 4));
});

it("T-12 rejects a script that fails the production ComicScript contract", async () => {
  const invalidProvider: Flow2StoryProvider = {
    modelId: "gemini-helium",
    async write() {
      return {
        script: { pageCount: 20, pages: [] } as unknown as ComicScript,
        costRub: null,
        requestId: null,
      };
    },
  };

  await assert.rejects(() => estimateStoryScript(20, invalidProvider));
});

it("T-12 marks estimated max_tokens risk against the unchanged 65536 limit", async () => {
  const small = await estimateStoryScript(20, new FakeFlow2StoryProvider("gemini-helium"));
  const large = await estimateStoryScript(300, new FakeFlow2StoryProvider("gemini-helium"));

  assert.equal(small.maxTokens, 65_536);
  assert.equal(small.riskOfExceedingMaxTokens, false);
  assert.equal(large.riskOfExceedingMaxTokens, true);
  assert.equal(large.riskOfExceedingMaxTokens, large.estimatedTokens >= large.maxTokens);
});

it("T-12 repeats exactly the five required page counts deterministically at zero cost", async () => {
  assert.deepEqual(DEFAULT_PAGE_COUNTS, [20, 40, 50, 100, 300]);

  const first = await estimateStoryScripts();
  const second = await estimateStoryScripts();

  assert.deepEqual(first.map((row) => row.pageCount), [20, 40, 50, 100, 300]);
  assert.deepEqual(first, second);
  for (const row of first) {
    assert.equal(row.valid, true);
    assert.equal(row.generatedPages, row.pageCount);
    assert.equal(row.costRub, 0);
  }
});

it("T-12 CLI emits machine-readable JSON without using inherited live provider settings", async () => {
  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    ["--import", "tsx", "scripts/estimate-story-json-tokens.ts"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "production",
        GENERATION_PROVIDER: "aitunnel",
        AITUNNEL_LIVE: "1",
        AITUNNEL_API_KEY: "offline-test-must-not-be-used",
        PAYMENT_PROVIDER: "yookassa",
      },
    },
  );

  assert.equal(stderr, "");
  const report = JSON.parse(stdout);
  assert.equal(report.offline, true);
  assert.equal(report.provider, "FakeFlow2StoryProvider");
  assert.equal(report.tokenEstimate.method, "ceil(utf8JsonBytes / 4)");
  assert.equal(report.tokenEstimate.exact, false);
  assert.equal(report.totalCostRub, 0);
  assert.deepEqual(report.results.map((row: { pageCount: number }) => row.pageCount), [20, 40, 50, 100, 300]);
  assert.equal(stdout.includes("offline-test-must-not-be-used"), false);
});
