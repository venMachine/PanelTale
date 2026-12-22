import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { assertGenerationProviderAllowed } from "../env";
import { keys, storage } from "../storage";
import { buildFlow2PagePrompt, assertImagePromptClean } from "./image-prompts";
import { loadFlow2ImageReferences, createFullJobImageProvider, FakeFlow2ImageProvider, type Flow2ImageProvider } from "./image-provider";
import { productionProfileFromRevision, type ProductionProfile } from "../generation/profile";
import { buildFlow2Pdf } from "./pdf";
import { assertComicRevisionComplete } from "../generation/completeness";
import { runFlow2PhotoCleanup } from "./photo-cleanup";
import { getPagePanels } from "./render-page";
import { generateWithVlm } from "./generate-with-vlm";
import type { VlmReviewer } from "./vlm-qa";

/**
 * runFlow2FullJob — полная генерация комикса flowVersion=2.
 *
 * Требования: order.status=PAID или GENERATING, revision.status=cover_ready или interrupted.
 * Использует существующую обложку (page 0) без повторной генерации.
 * Генерирует страницы 1..pageCount одной моделью revision.
 *
 * Использует generateWithVlm: модель рисует текст внутри страницы, затем VLM проверяет результат.
 *
 * При ошибке: revision → interrupted, order → GENERATING, готовые страницы сохранены.
 * При успехе: assertComicRevisionComplete → photo-cleanup → revision/order READY.
 */

export interface FullGenerationClaim {
  orderId: string;
  revision: number;
  ownerToken: string;
}

export interface RunFlow2FullJobOptions {
  provider?: Flow2ImageProvider;
  vlmReviewer?: VlmReviewer;
  leaseTtlMs?: number;
  onClaim?: (claim: FullGenerationClaim) => void | Promise<void>;
}

export interface Flow2FullJobResult {
  status: "ready" | "interrupted" | "already_running";
  revision: number;
  modelId: string;
  pageNumber?: number;
  reason?: string;
}

function pageKey(orderId: string, revision: number, pageNumber: number): string {
  return `orders/${orderId}/full/r${revision}/page-${pageNumber}.png`;
}

const DEFAULT_FULL_JOB_LEASE_TTL_MS = 60 * 60_000;

class PageAlreadyGeneratedError extends Error {}

function profileJsonOf(profile: ProductionProfile): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(profile)) as Prisma.InputJsonValue;
}

function requestIdOf(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "requestId" in error
    ? (error as { requestId?: string }).requestId
    : undefined;
}

function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : "unknown";
  if (typeof error !== "object" || error === null) return message.slice(0, 500);
  const record = error as { code?: unknown; diagnostics?: unknown };
  const diagnostics = typeof record.diagnostics === "object" && record.diagnostics !== null
    ? record.diagnostics as { stage?: unknown; causeCode?: unknown }
    : {};
  const code = [record.code, diagnostics.causeCode].find((value): value is string => typeof value === "string" && value.length > 0);
  const stage = typeof diagnostics.stage === "string" && diagnostics.stage.length > 0 ? diagnostics.stage : undefined;
  const details = [code ? `code=${code}` : null, stage ? `stage=${stage}` : null].filter(Boolean).join(", ");
  return `${message}${details ? ` (${details})` : ""}`.slice(0, 500);
}

export async function interruptFlow2FullGeneration(
  claim: FullGenerationClaim,
  reason: string,
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const updated = await tx.comicRevision.updateMany({
      where: {
        orderId: claim.orderId,
        revision: claim.revision,
        status: "running",
        lockedBy: claim.ownerToken,
      },
      data: {
        status: "interrupted",
        errorReason: reason.slice(0, 500),
        errorRequestId: null,
        lockedBy: null,
        lockedUntil: null,
      },
    });
    if (updated.count !== 1) return false;
    await tx.order.updateMany({
      where: { id: claim.orderId, status: { in: ["PAID", "GENERATING"] } },
      data: { status: "GENERATING" },
    });
    return true;
  });
}

export async function runFlow2FullJob(
  orderId: string,
  revision: number,
  options: RunFlow2FullJobOptions = {},
): Promise<Flow2FullJobResult> {
  assertGenerationProviderAllowed();
  if (process.env.NODE_ENV === "production" && options.provider instanceof FakeFlow2ImageProvider) {
    throw new Error("Fake generation is forbidden in production");
  }
  const [order, revisionRow] = await Promise.all([
    db.order.findUniqueOrThrow({ where: { id: orderId }, include: { characters: true } }),
    db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId, revision } } }),
  ]);

  if (!["PAID", "GENERATING"].includes(order.status)) {
    throw new Error(`Order must be PAID or GENERATING, got ${order.status}`);
  }
  if (!["cover_ready", "interrupted", "running"].includes(revisionRow.status)) {
    throw new Error(`Revision must be cover_ready, interrupted, or running with an expired lease, got ${revisionRow.status}`);
  }
  if (!order.pageCount) {
    throw new Error("pageCount is required");
  }

  const profile = productionProfileFromRevision(revisionRow.profileJson);
  if (!profile.script) {
    throw new Error("Revision profile has no validated script");
  }

  const modelId = revisionRow.modelId;
  const ownerToken = randomUUID();
  const leaseTtlMs = options.leaseTtlMs ?? DEFAULT_FULL_JOB_LEASE_TTL_MS;
  const now = new Date();
  const claimed = await db.comicRevision.updateMany({
    where: {
      orderId,
      revision,
      OR: [
        { status: { in: ["cover_ready", "interrupted"] } },
        { status: "running", lockedUntil: { lte: now } },
      ],
    },
    data: {
      status: "running",
      lockedBy: ownerToken,
      lockedUntil: new Date(now.getTime() + leaseTtlMs),
      errorReason: null,
      errorRequestId: null,
    },
  });
  if (claimed.count === 0) {
    return { status: "already_running", revision, modelId };
  }

  let postProcessingStage: "pdf" | "cleanup" | "finalize" | null = null;
  try {
    await options.onClaim?.({ orderId, revision, ownerToken });
    const provider = options.provider ?? createDefaultProvider(modelId);
    const leasedProvider: Flow2ImageProvider = {
      modelId: provider.modelId,
      generate: async (input) => {
        if (input.pageNumber !== undefined) {
          const currentPage = await db.page.findUnique({
            where: { orderId_number: { orderId, number: input.pageNumber } },
          });
          if (currentPage?.renderKey === pageKey(orderId, revision, input.pageNumber)) {
            throw new PageAlreadyGeneratedError(`Page ${input.pageNumber} was generated concurrently`);
          }
        }
        const heartbeatAt = new Date();
        const heartbeat = await db.comicRevision.updateMany({
          where: {
            orderId,
            revision,
            status: "running",
            lockedBy: ownerToken,
            lockedUntil: { gt: heartbeatAt },
          },
          data: { lockedUntil: new Date(heartbeatAt.getTime() + leaseTtlMs) },
        });
        if (heartbeat.count !== 1) {
          throw new Error("Full-generation lease lost before paid provider call");
        }
        return provider.generate(input);
      },
    };
    const references = await loadFlow2ImageReferences(order);

    await db.order.update({ where: { id: orderId }, data: { status: "GENERATING" } });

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
        textMode: "in-image",
      });
      assertImagePromptClean(prompt);

      const panels = getPagePanels(profile.script, pageNumber);

      let result: Awaited<ReturnType<typeof generateWithVlm>>;
      try {
        result = await generateWithVlm({
          provider: leasedProvider,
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
          vlmReviewer: options.vlmReviewer,
          context: `Page ${pageNumber}/${order.pageCount}, style=${order.styleId}`,
        });
      } catch (error) {
        if (error instanceof PageAlreadyGeneratedError) continue;
        throw error;
      }

      const key = result.pageKey;

      const requestMeta: Record<string, unknown> = {
        revision,
        pageNumber,
        requestId: result.artifact.requestId,
        profile: profileJsonOf(profile),
      };
      if (result.vlmCosts.length) {
        requestMeta.vlm = result.vlmCosts;
      }
      if (result.retryCount > 0) {
        requestMeta.retryCount = result.retryCount;
      }
      if (result.warnings.length) {
        requestMeta.renderWarnings = result.warnings;
      }

      await db.$transaction(async (tx) => {
        const owned = await tx.comicRevision.updateMany({
          where: {
            orderId,
            revision,
            status: "running",
            lockedBy: ownerToken,
            lockedUntil: { gt: new Date() },
          },
          data: { lastSuccessPage: pageNumber, status: "running" },
        });
        if (owned.count !== 1) {
          throw new Error("Full-generation lease lost before saving provider result");
        }
        await tx.generation.create({
          data: {
            orderId,
            kind: "PANEL",
            model: modelId,
            status: "SUCCEEDED",
            finishedAt: new Date(),
            costRub: result.artifact.costRub,
            requestMeta: requestMeta as Prisma.InputJsonValue,
          },
        });
        await tx.page.upsert({
          where: { orderId_number: { orderId, number: pageNumber } },
          create: { orderId, number: pageNumber, layoutId: "flow2", locked: false, renderKey: key },
          update: { layoutId: "flow2", locked: false, renderKey: key },
        });
      });
    }

    await assertComicRevisionComplete(orderId, revision);

    postProcessingStage = "pdf";
    const pdfKey = keys.pdf(orderId, "digital");
    const store = storage();
    if (!(await store.get(pdfKey))) {
      const completedPages = await db.page.findMany({
        where: { orderId },
        orderBy: { number: "asc" },
      });
      const images = [] as Buffer[];
      for (const page of completedPages) {
        if (!page.renderKey) throw new Error(`Page ${page.number} has no renderKey`);
        const image = await store.get(page.renderKey);
        if (!image) throw new Error(`Page ${page.number} image is missing from storage`);
        images.push(image);
      }
      const pdf = await buildFlow2Pdf(images);
      await store.put(pdfKey, pdf, "application/pdf");
    }

    postProcessingStage = "cleanup";
    await runFlow2PhotoCleanup(orderId);

    postProcessingStage = "finalize";
    await db.$transaction(async (tx) => {
      const completed = await tx.comicRevision.updateMany({
        where: { orderId, revision, status: "running", lockedBy: ownerToken, lockedUntil: { gt: new Date() } },
        data: { status: "ready", errorReason: null, errorRequestId: null, lockedBy: null, lockedUntil: null },
      });
      if (completed.count !== 1) {
        throw new Error("Full-generation lease lost before ready completion");
      }
      await tx.order.update({
        where: { id: orderId },
        data: { status: "READY", pdfKey },
      });
    });

    return { status: "ready", revision, modelId };
  } catch (error) {
    const baseReason = reasonOf(error);
    const reason = postProcessingStage && !baseReason.includes(`stage=${postProcessingStage}`)
      ? `${baseReason} (stage=${postProcessingStage})`.slice(0, 500)
      : baseReason;
    let failedPage: number | undefined;
    try {
      const lastSuccessPage = (
        await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId, revision } } })
      ).lastSuccessPage;
      failedPage = postProcessingStage ? undefined : lastSuccessPage + 1;

      await db.$transaction(async (tx) => {
        const updated = await tx.comicRevision.updateMany({
          where: { orderId, revision, lockedBy: ownerToken },
          data: {
            status: "interrupted",
            errorReason: reason,
            errorRequestId: requestIdOf(error),
            lockedBy: null,
            lockedUntil: null,
          },
        });
        if (updated.count === 1) {
          await tx.order.update({
            where: { id: orderId },
            data: { status: "GENERATING" },
          });
        }
      });
    } catch (persistenceError) {
      throw new AggregateError(
        [error, persistenceError],
        `${reason}; interrupted-state persistence failed: ${persistenceError instanceof Error ? persistenceError.message : "unknown"}`,
      );
    }

    return { status: "interrupted", revision, modelId, pageNumber: failedPage, reason };
  }
}

function createDefaultProvider(modelId: string): Flow2ImageProvider {
  if (process.env.GENERATION_PROVIDER === "aitunnel") {
    return createFullJobImageProvider(modelId);
  }
  return new FakeFlow2ImageProvider(modelId);
}
