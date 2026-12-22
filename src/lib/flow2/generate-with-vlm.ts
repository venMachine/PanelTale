import type { PanelScript, ComicScript } from "../generation/script";
import type { Flow2ImageProvider, Flow2ImageArtifact } from "./image-provider";
import { FakeFlow2ImageProvider } from "./image-provider";
import { storeGeneratedPage, type StoredGeneratedPage } from "./render-page";
import { runVlmQa, buildVlmPanelContext, type VlmReviewer, type VlmQaCostEntry } from "./vlm-qa";
import { createAdminEvent } from "../admin-events";
import { envFlagEnabled } from "../env";

export type { VlmQaCostEntry } from "./vlm-qa";

export interface GenerateWithVlmOptions {
  provider: Flow2ImageProvider;
  modelId: string;
  prompt: string;
  resolution: "1K" | "2K" | "4K";
  aspectRatio: string;
  pageNumber: number;
  references: Buffer[];
  panels: PanelScript[];
  script: ComicScript;
  orderId: string;
  revision: number;
  vlmReviewer?: VlmReviewer;
  maxRetries?: number;
  context?: string;
}

export interface GenerateWithVlmResult {
  artifact: Flow2ImageArtifact;
  renderResult: StoredGeneratedPage & { warnings: string[] };
  pageKey: string;
  vlmCosts: VlmQaCostEntry[];
  retryCount: number;
  warnings: string[];
}

type Candidate = {
  artifact: Flow2ImageArtifact;
  stored: StoredGeneratedPage;
  retryCount: number;
  issues: string[];
};

function getVlmMaxRetries(): number {
  const raw = process.env.FLOW2_VLM_MAX_RETRIES;
  const parsed = raw ? Number.parseInt(raw, 10) : 1;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
}

function vlmEnabled(options: GenerateWithVlmOptions): boolean {
  if (options.vlmReviewer) return true;
  return !(options.provider instanceof FakeFlow2ImageProvider)
    && process.env.AITUNNEL_LIVE === "1"
    && process.env.GENERATION_PROVIDER === "aitunnel";
}

function retryInstruction(issues: string[]): string {
  const details = issues.slice(0, 3).join("; ") || "quality checks failed";
  return `Previous attempt failed: ${details}. Fix ONLY the listed panel defects. The model must draw all lettering, captions and speech bubbles directly inside the image; keep text readable, bubbles inside their panels, and faces uncovered.`;
}

function toSafeDbText(text: string, maxLen = 400): string {
  return text
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "?")
    .slice(0, maxLen);
}

/**
 * generate → сохранить PNG → VLM Stage B проверка текста и облачков.
 * Никакой программной вёрстки: при успехе сохранённая моделью страница не меняется.
 */
export async function generateWithVlm(options: GenerateWithVlmOptions): Promise<GenerateWithVlmResult> {
  const maxRetries = options.maxRetries ?? getVlmMaxRetries();
  const allVlmCosts: VlmQaCostEntry[] = [];
  let best: Candidate | null = null;
  let nextRetryInstruction: string | undefined;
  const shouldRunVlm = vlmEnabled(options) || envFlagEnabled(process.env.VLM_QA_REQUIRED);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const prompt = nextRetryInstruction
      ? `${options.prompt}\n\nRETRY INSTRUCTION: ${nextRetryInstruction}`
      : options.prompt;
    const artifact = await options.provider.generate({
      prompt,
      modelId: options.modelId,
      resolution: options.resolution,
      aspectRatio: options.aspectRatio,
      pageNumber: options.pageNumber,
      references: options.references,
    });
    const stored = await storeGeneratedPage(artifact.image, {
      orderId: options.orderId,
      revision: options.revision,
      pageNumber: options.pageNumber,
    });

    const issues: string[] = [];
    if (shouldRunVlm) {
      const qaContext = buildVlmPanelContext(options.panels, options.context ?? `Page ${options.pageNumber}`);
      const stageB = await runVlmQa(stored.pageImage, "B", qaContext, {
        reviewer: options.vlmReviewer,
        enabled: vlmEnabled(options),
        orderId: options.orderId,
        revision: options.revision,
        pageNumber: options.pageNumber,
      });
      if (stageB) {
        allVlmCosts.push(stageB.cost);
        if (!stageB.result.pass) {
          issues.push(...(stageB.result.issues.length
            ? stageB.result.issues
            : [stageB.result.reason || "generated page rejected"]));
        }
      }
    }

    const candidate: Candidate = { artifact, stored, retryCount: attempt, issues };
    if (!issues.length) {
      return {
        artifact,
        renderResult: { ...stored, warnings: [] },
        pageKey: stored.renderKey,
        vlmCosts: allVlmCosts,
        retryCount: attempt,
        warnings: [],
      };
    }

    if (!best || candidate.issues.length < best.issues.length) best = candidate;
    if (attempt < maxRetries) {
      nextRetryInstruction = retryInstruction(issues);
      await createAdminEvent({
        orderId: options.orderId,
        revision: options.revision,
        eventType: "vlm_qa_retry",
        pageNumber: options.pageNumber,
        reason: toSafeDbText(issues.join("; ")),
      });
    }
  }

  if (!best) throw new Error("generateWithVlm: no result produced");
  const warnings = [`Quality checks did not pass after ${maxRetries + 1} attempts: ${best.issues.join("; ")}`];
  await createAdminEvent({
    orderId: options.orderId,
    revision: options.revision,
    eventType: "vlm_qa_failed",
    pageNumber: options.pageNumber,
    reason: toSafeDbText(best.issues.join("; ")),
  });
  return {
    artifact: best.artifact,
    renderResult: { ...best.stored, warnings },
    pageKey: best.stored.renderKey,
    vlmCosts: allVlmCosts,
    retryCount: best.retryCount,
    warnings,
  };
}
