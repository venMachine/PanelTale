import type { PanelScript, ComicScript } from "../generation/script";
import type { Flow2ImageProvider, Flow2ImageArtifact } from "./image-provider";
import { FakeFlow2ImageProvider } from "./image-provider";
import type { TextMode } from "./image-prompts";
import { renderPageWithTypeset, storeRawPage } from "./render-page";
import { runVlmQa, annotateSafeZones, buildVlmPanelContext, type VlmReviewer, type VlmQaCostEntry } from "./vlm-qa";
import { storage } from "../storage";
import { createAdminEvent } from "../admin-events";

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
  textMode: TextMode;
  vlmReviewer?: VlmReviewer;
  maxRetries?: number;
  context?: string;
}

export interface GenerateWithVlmResult {
  artifact: Flow2ImageArtifact;
  renderResult: Awaited<ReturnType<typeof renderPageWithTypeset>>;
  vlmCosts: VlmQaCostEntry[];
  retryCount: number;
  warnings: string[];
}

type Candidate = {
  artifact: Flow2ImageArtifact;
  renderResult: Awaited<ReturnType<typeof renderPageWithTypeset>>;
  retryCount: number;
  issueCount: number;
  issues: string[];
};

function getVlmMaxRetries(): number {
  const raw = process.env.FLOW2_VLM_MAX_RETRIES;
  const parsed = raw ? Number.parseInt(raw, 10) : 1;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
}

function retryInstruction(issues: string[]): string {
  const details = issues.slice(0, 3).join("; ") || "quality checks failed";
  return `Previous attempt failed: ${details}. Fix ONLY the listed panel defects while preserving the exact panel grid (region) and keeping every safeZone free of faces, hands and important objects, use calm low-detail backgrounds there, and draw no text anywhere.`;
}

function rectsIntersect(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Приводит типографику VLM к ASCII, чтобы запись в БД не падала на WIN1251 (локальный Postgres на Windows). */
function toSafeDbText(text: string, maxLen = 400): string {
  return text
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "?")
    .slice(0, maxLen);
}

function padArea(area: { x: number; y: number; width: number; height: number }, pad = 0.006) {
  const x = Math.max(0, area.x - pad);
  const y = Math.max(0, area.y - pad);
  return {
    x,
    y,
    width: Math.min(1, area.x + area.width + pad) - x,
    height: Math.min(1, area.y + area.height + pad) - y,
  };
}

function vlmEnabled(options: GenerateWithVlmOptions): boolean {
  if (options.vlmReviewer) return true;
  return !(options.provider instanceof FakeFlow2ImageProvider)
    && process.env.AITUNNEL_LIVE === "1"
    && process.env.GENERATION_PROVIDER === "aitunnel";
}

export async function generateWithVlmAndTypeset(
  options: GenerateWithVlmOptions,
): Promise<GenerateWithVlmResult> {
  const maxRetries = options.maxRetries ?? getVlmMaxRetries();
  const allVlmCosts: VlmQaCostEntry[] = [];
  let best: Candidate | null = null;
  let nextRetryInstruction: string | undefined;
  const shouldRunVlm = vlmEnabled(options) || process.env.VLM_QA_REQUIRED === "1";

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
    const raw = await storeRawPage(options.orderId, options.revision, options.pageNumber, artifact.image);

    const issues: string[] = [];
    let stageAPassed = true;
    let effectivePanels = options.panels;

    if (shouldRunVlm) {
      const annotatedRaw = await annotateSafeZones(raw.image, options.panels);
      const qaContext = buildVlmPanelContext(options.panels, options.context ?? `Page ${options.pageNumber}`);
      const stageA = await runVlmQa(annotatedRaw, "A", qaContext, {
        reviewer: options.vlmReviewer,
        enabled: vlmEnabled(options),
        orderId: options.orderId,
        revision: options.revision,
        pageNumber: options.pageNumber,
      });
      if (stageA) {
        allVlmCosts.push(stageA.cost);
        if (stageA.result.criticalAreas?.length) {
          const detected = stageA.result.criticalAreas.map((area) => padArea(area));
          effectivePanels = options.panels.map((panel) => ({
            ...panel,
            criticalAreas: [
              ...panel.criticalAreas,
              ...detected.filter((area) => {
                const cx = area.x + area.width / 2;
                const cy = area.y + area.height / 2;
                const centerInside = cx >= panel.region.x && cx <= panel.region.x + panel.region.width && cy >= panel.region.y && cy <= panel.region.y + panel.region.height;
                return centerInside || (panel.safeZone ? rectsIntersect(panel.safeZone, area) : false);
              }),
            ],
          }));
        }
        if (!stageA.result.pass) {
          stageAPassed = false;
          issues.push(...(stageA.result.issues.length ? stageA.result.issues : [stageA.result.reason || "raw artwork rejected"]).map((issue) => `A: ${issue}`));
        }
      }
    }

    if (!stageAPassed && attempt < maxRetries) {
      nextRetryInstruction = retryInstruction(issues);
      await createAdminEvent({
        orderId: options.orderId,
        revision: options.revision,
        eventType: "vlm_qa_retry",
        pageNumber: options.pageNumber,
        reason: toSafeDbText(issues.join("; ")),
      });
      continue;
    }

    const renderResult = await renderPageWithTypeset(
      options.orderId,
      options.revision,
      options.pageNumber,
      raw.image,
      effectivePanels,
      options.script.locale,
    );

    if (!renderResult.typesetApplied) {
      issues.push("typesetting failed after safeZone expansion");
    } else if (stageAPassed && shouldRunVlm) {
      const qaContext = buildVlmPanelContext(options.panels, options.context ?? `Page ${options.pageNumber}`);
      const stageB = await runVlmQa(renderResult.pageImage, "B", qaContext, {
        reviewer: options.vlmReviewer,
        enabled: vlmEnabled(options),
        orderId: options.orderId,
        revision: options.revision,
        pageNumber: options.pageNumber,
      });
      if (stageB) {
        allVlmCosts.push(stageB.cost);
        if (!stageB.result.pass) {
          issues.push(...(stageB.result.issues.length ? stageB.result.issues : [stageB.result.reason || "typeset page rejected"]).map((issue) => `B: ${issue}`));
        }
      }
    }

    const candidate: Candidate = {
      artifact,
      renderResult,
      retryCount: attempt,
      issueCount: issues.length,
      issues,
    };

    if (!issues.length) {
      return { artifact, renderResult, vlmCosts: allVlmCosts, retryCount: attempt, warnings: [...renderResult.warnings] };
    }

    if (!best || candidate.issueCount < best.issueCount || (candidate.issueCount === best.issueCount && candidate.renderResult.typesetApplied && !best.renderResult.typesetApplied)) {
      best = candidate;
    }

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

  if (!best) throw new Error("generateWithVlmAndTypeset: no result produced");

  await storage().put(best.renderResult.rawKey, best.renderResult.rawImage, "image/png");
  await storage().put(best.renderResult.renderKey, best.renderResult.pageImage, "image/png");
  const warnings = [...best.renderResult.warnings, `Quality checks did not pass after ${maxRetries + 1} attempts: ${best.issues.join("; ")}`];
  await createAdminEvent({
    orderId: options.orderId,
    revision: options.revision,
    eventType: "vlm_qa_failed",
    pageNumber: options.pageNumber,
    reason: toSafeDbText(best.issues.join("; ")),
  });

  return {
    artifact: best.artifact,
    renderResult: best.renderResult,
    vlmCosts: allVlmCosts,
    retryCount: best.retryCount,
    warnings,
  };
}
