import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { storage } from "../storage";
import { buildFlow2PagePrompt, assertImagePromptClean } from "./image-prompts";
import { loadFlow2ImageReferences, AitunnelFlow2ImageProvider, FakeFlow2ImageProvider, type Flow2ImageProvider } from "./image-provider";
import { productionProfileFromRevision, type ProductionProfile } from "../generation/profile";
import { assertComicRevisionComplete } from "../generation/completeness";
import { runFlow2PhotoCleanup } from "./photo-cleanup";

/**
 * runFlow2FullJob — полная генерация комикса flowVersion=2.
 *
 * Требования: order.status=PAID или GENERATING, revision.status=cover_ready или interrupted.
 * Использует существующую обложку (page 0) без повторной генерации.
 * Генерирует страницы 1..pageCount одной моделью revision.
 * Никакого fallback посреди комикса.
 *
 * При ошибке: revision → interrupted, order → GENERATING, готовые страницы сохранены.
 * При успехе: assertComicRevisionComplete → photo-cleanup → revision/order READY.
 * Не вызывает текстовую вёрстку, ревью и PDF.
 */

export interface RunFlow2FullJobOptions {
  provider?: Flow2ImageProvider;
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
      });
      assertImagePromptClean(prompt);

      const artifact = await provider.generate({
        prompt,
        modelId,
        resolution: profile.resolution,
        aspectRatio: profile.aspectRatio,
        pageNumber,
        references,
      });

      const key = pageKey(orderId, revision, pageNumber);
      await storage().put(key, artifact.image, "image/png");

      await db.$transaction([
        db.generation.create({
          data: {
            orderId,
            kind: "PANEL",
            model: modelId,
            status: "SUCCEEDED",
            finishedAt: new Date(),
            costRub: artifact.costRub,
            requestMeta: {
              revision,
              pageNumber,
              requestId: artifact.requestId,
              profile: profileJsonOf(profile),
            },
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
