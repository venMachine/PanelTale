import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { buildFlow2PagePrompt, assertImagePromptClean, type TextMode } from "./image-prompts";
import { loadFlow2ImageReferences, AitunnelFlow2ImageProvider, FakeFlow2ImageProvider, type Flow2ImageProvider } from "./image-provider";
import { productionProfileFromRevision, type ProductionProfile } from "../generation/profile";
import { assertComicRevisionComplete } from "../generation/completeness";
import { runFlow2PhotoCleanup } from "./photo-cleanup";
import { getPagePanels } from "./render-page";
import { generateWithVlmAndTypeset } from "./generate-with-vlm";
import type { VlmReviewer } from "./vlm-qa";

/**
 * runFlow2FullJob — полная генерация комикса flowVersion=2.
 *
 * Требования: order.status=PAID или GENERATING, revision.status=cover_ready или interrupted.
 * Использует существующую обложку (page 0) без повторной генерации.
 * Генерирует страницы 1..pageCount одной моделью revision.
 *
 * Использует generateWithVlmAndTypeset для оркестрации generate→VLM→typeset с retry.
 *
 * При ошибке: revision → interrupted, order → GENERATING, готовые страницы сохранены.
 * При успехе: assertComicRevisionComplete → photo-cleanup → revision/order READY.
 */

export interface RunFlow2FullJobOptions {
  provider?: Flow2ImageProvider;
  textMode?: TextMode;
  vlmReviewer?: VlmReviewer;
}

export interface Flow2FullJobResult {
  status: "ready" | "interrupted";
  revision: number;
  modelId: string;
  pageNumber?: number;
  reason?: string;
}

function pageKey(orderId: string, revision: number, pageNumber: number): string {
  return `orders/${orderId}/full/r${revision}/page-${pageNumber}.png`;
}

function profileJsonOf(profile: ProductionProfile): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(profile)) as Prisma.InputJsonValue;
}

function requestIdOf(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "requestId" in error
    ? (error as { requestId?: string }).requestId
    : undefined;
}

export async function runFlow2FullJob(
  orderId: string,
  revision: number,
  options: RunFlow2FullJobOptions = {},
): Promise<Flow2FullJobResult> {
  const [order, revisionRow] = await Promise.all([
    db.order.findUniqueOrThrow({ where: { id: orderId }, include: { characters: true } }),
    db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId, revision } } }),
  ]);

  if (!["PAID", "GENERATING"].includes(order.status)) {
    throw new Error(`Order must be PAID or GENERATING, got ${order.status}`);
  }
  if (!["cover_ready", "interrupted"].includes(revisionRow.status)) {
    throw new Error(`Revision must be cover_ready or interrupted, got ${revisionRow.status}`);
  }
  if (!order.pageCount) {
    throw new Error("pageCount is required");
  }

  const profile = productionProfileFromRevision(revisionRow.profileJson);
  if (!profile.script) {
    throw new Error("Revision profile has no validated script");
  }

  const modelId = revisionRow.modelId;
  const provider = options.provider ?? createDefaultProvider(modelId);
  const references = await loadFlow2ImageReferences(order);

  await db.order.update({ where: { id: orderId }, data: { status: "GENERATING" } });

  const textMode = options.textMode ?? "art-only";

  try {
    for (let pageNumber = 1; pageNumber <= order.pageCount; pageNumber++) {
      const existingPage = await db.page.findUnique({
        where: { orderId_number: { orderId, number: pageNumber } },
      });
      const expectedKey = pageKey(orderId, revision, pageNumber);
      if (existingPage?.renderKey === expectedKey) continue;

      const prompt = buildFlow2PagePrompt({
        script: profile.script,
        styleId: order.styleId,
        pageNumber,
        textMode,
      });
      assertImagePromptClean(prompt);

      const panels = getPagePanels(profile.script, pageNumber);

      const result = await generateWithVlmAndTypeset({
        provider,
        modelId,
        prompt,
        resolution: profile.resolution,
        aspectRatio: profile.aspectRatio,
        pageNumber,
        references,
        panels,
        script: profile.script,
        orderId,
        revision,
        textMode,
        vlmReviewer: options.vlmReviewer,
        context: `Page ${pageNumber}/${order.pageCount}, style=${order.styleId}`,
      });

      const key = result.renderResult.renderKey;

      const requestMeta: Record<string, unknown> = {
        revision,
        pageNumber,
        requestId: result.artifact.requestId,
        profile: profileJsonOf(profile),
      };
      if (result.vlmCosts.length) {
        requestMeta.vlm = result.vlmCosts;
      }
      if (result.warnings.length) {
        requestMeta.renderWarnings = result.warnings;
      }
      if (result.retryCount > 0) {
        requestMeta.retryCount = result.retryCount;
      }

      await db.$transaction([
        db.generation.create({
          data: {
            orderId,
            kind: "PANEL",
            model: modelId,
            status: "SUCCEEDED",
            finishedAt: new Date(),
            costRub: result.artifact.costRub,
            requestMeta: requestMeta as Prisma.InputJsonValue,
          },
        }),
        db.page.upsert({
          where: { orderId_number: { orderId, number: pageNumber } },
          create: { orderId, number: pageNumber, layoutId: "flow2", locked: false, renderKey: key },
          update: { layoutId: "flow2", locked: false, renderKey: key },
        }),
        db.comicRevision.update({
          where: { orderId_revision: { orderId, revision } },
          data: { lastSuccessPage: pageNumber, status: "running" },
        }),
      ]);
    }

    await assertComicRevisionComplete(orderId, revision);

    await runFlow2PhotoCleanup(orderId);

    await db.$transaction([
      db.comicRevision.update({
        where: { orderId_revision: { orderId, revision } },
        data: { status: "ready", errorReason: null, errorRequestId: null },
      }),
      db.order.update({
        where: { id: orderId },
        data: { status: "READY" },
      }),
    ]);

    return { status: "ready", revision, modelId };
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 500) : "unknown";
    const lastSuccessPage = (
      await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId, revision } } })
    ).lastSuccessPage;
    const failedPage = lastSuccessPage + 1;

    await db.$transaction([
      db.comicRevision.update({
        where: { orderId_revision: { orderId, revision } },
        data: {
          status: "interrupted",
          errorReason: reason,
          errorRequestId: requestIdOf(error),
        },
      }),
      db.order.update({
        where: { id: orderId },
        data: { status: "GENERATING" },
      }),
    ]);

    return { status: "interrupted", revision, modelId, pageNumber: failedPage, reason };
  }
}

function createDefaultProvider(modelId: string): Flow2ImageProvider {
  if (process.env.GENERATION_PROVIDER === "aitunnel") {
    return new AitunnelFlow2ImageProvider(modelId, { explicitStart: true });
  }
  return new FakeFlow2ImageProvider(modelId);
}
