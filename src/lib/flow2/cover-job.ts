import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { db } from "../db";
import { storage } from "../storage";
import { createAdminEvent } from "../admin-events";
import { previewInputHashOf } from "../draft";
import { readFlow2StoryScript } from "./runner";
import { buildFlow2CoverPrompt, assertImagePromptClean } from "./image-prompts";
import { checkFlow2ImageAvailability, createFlow2ImageProviders, loadFlow2ImageReferences, type Flow2ImageModelId, type Flow2ImageProvider } from "./image-provider";
import { availabilityFromError } from "../generation/availability";
import { createProductionProfile, type ProductionProfile } from "../generation/profile";
import { hashComicScript } from "../generation/script-normalize";
import type { ComicScript } from "../generation/script";

/**
 * runFlow2CoverJob — генерация только обложки для flowVersion=2.
 *
 * Последовательность моделей: gpt-image-2.6-sunburst → flux-3-image → flux-3-1-image.
 * Одна попытка на модель; при unavailable/error — переход к следующей.
 * Production profile: resolution2K, quality provider_default, aspectRatio 2:3.
 *
 * Результат: ComicRevision (status=cover_ready), Page 0 (raw), Generation COVER.
 * Order → PREVIEW_READY, previewStep=ready, previewRevision/revision, previewInputHash.
 */

export interface RunFlow2CoverJobOptions {
  providers?: Flow2ImageProvider[];
}

export interface Flow2CoverJobResult {
  status: "cover_ready" | "cover_error";
  revision: number;
  modelId: string | null;
  error?: string;
}

function coverKey(orderId: string, revision: number): string {
  return `orders/${orderId}/full/r${revision}/page-0.png`;
}

function profileJsonForCover(
  profile: ProductionProfile,
  script: ComicScript,
  scriptHash: string,
  fallbacks: readonly string[],
): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify({
    version: 1,
    modelId: profile.modelId,
    resolution: profile.resolution,
    quality: profile.quality,
    aspectRatio: profile.aspectRatio,
    extra: profile.extra,
    printApproved: profile.printApproved,
    script,
    scriptHash,
    fallbackModelIds: [...fallbacks],
  })) as Prisma.InputJsonValue;
}

export async function runFlow2CoverJob(
  orderId: string,
  options: RunFlow2CoverJobOptions = {},
): Promise<Flow2CoverJobResult> {
  const script = await readFlow2StoryScript(orderId);
  if (!script) throw new Error("No validated script found for order");

  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { characters: true },
  });

  const revision = ((await db.comicRevision.findFirst({
    where: { orderId },
    orderBy: { revision: "desc" },
    select: { revision: true },
  }))?.revision ?? 0) + 1;

  const scriptHash = hashComicScript(script);
  const providers = options.providers ?? createFlow2ImageProviders({ explicitStart: true });
  const references = await loadFlow2ImageReferences(order);

  for (const [index, provider] of providers.entries()) {
    const modelId = provider.modelId as Flow2ImageModelId;
    const profile = createProductionProfile({
      modelId,
      resolution: "2K",
      quality: "provider_default",
      aspectRatio: "2:3",
      script,
      scriptHash,
    });
    const fallbackModelIds: readonly string[] = [];

    try {
      if (!options.providers && process.env.GENERATION_PROVIDER === "aitunnel") {
        const availability = await checkFlow2ImageAvailability(modelId);
        if (availability === "unavailable") {
          await createAdminEvent({ orderId, revision, eventType: "primary_model_unavailable", modelId, reason: "Public providers catalog reports unavailable" });
          continue;
        }
        if (availability === "unknown") {
          await createAdminEvent({ orderId, revision, eventType: "availability_unknown", modelId, reason: "Availability check failed" });
          continue;
        }
      }
      const prompt = buildFlow2CoverPrompt({
        script,
        styleId: order.styleId,
        occasion: order.occasion,
      });
      assertImagePromptClean(prompt);

      const artifact = await provider.generate({
        prompt,
        modelId,
        resolution: "2K",
        aspectRatio: "2:3",
        pageNumber: 0,
        references,
      });

      const key = coverKey(orderId, revision);
      await storage().put(key, artifact.image, "image/png");

      await db.$transaction([
        db.comicRevision.create({
          data: {
            orderId,
            revision,
            modelId,
            profileJson: profileJsonForCover(profile, script, scriptHash, fallbackModelIds),
            status: "cover_ready",
            lastSuccessPage: 0,
          },
        }),
        db.generation.create({
          data: {
            orderId,
            kind: "COVER",
            model: modelId,
            status: "SUCCEEDED",
            finishedAt: new Date(),
            costRub: artifact.costRub,
            requestMeta: {
              revision,
              pageNumber: 0,
              requestId: artifact.requestId,
              profile: profileJsonForCover(profile, script, scriptHash, fallbackModelIds),
            },
          },
        }),
        db.page.upsert({
          where: { orderId_number: { orderId, number: 0 } },
          create: { orderId, number: 0, layoutId: "flow2", locked: false, renderKey: key },
          update: { layoutId: "flow2", locked: false, renderKey: key },
        }),
        db.order.update({
          where: { id: orderId },
          data: {
            status: "PREVIEW_READY",
            previewStep: "ready",
            previewRevision: revision,
            previewDisplayRevision: revision,
            previewInputHash: previewInputHashOf(order),
            coverKey: key,
          },
        }),
      ]);

      return { status: "cover_ready", revision, modelId };
    } catch (err) {
      const availability = availabilityFromError(err);
      if (availability.status === "unavailable" || index < providers.length - 1) {
        await createAdminEvent({ orderId, revision, eventType: "primary_model_unavailable", modelId, reason: availability.reason ?? "Image model failed" });
        await db.generation.create({
          data: {
            orderId,
            kind: "COVER",
            model: modelId,
            status: "FAILED",
            finishedAt: new Date(),
            error: err instanceof Error ? err.message.slice(0, 500) : "unknown",
            requestMeta: { revision, pageNumber: 0, fallback: true },
          },
        }).catch(() => {});
        continue;
      }

      const errorMessage = err instanceof Error ? err.message.slice(0, 500) : "unknown";
      await db.comicRevision.create({
        data: {
          orderId,
          revision,
          modelId: "unassigned",
          profileJson: JSON.parse(JSON.stringify({
            version: 1,
            script,
            scriptHash,
            fallbackModelIds,
            reason: errorMessage,
          })) as Prisma.InputJsonValue,
          status: "failed",
          errorReason: errorMessage,
        },
      });
      await db.order.update({
        where: { id: orderId },
        data: { previewStep: "error" },
      }).catch(() => {});
      return { status: "cover_error", revision, modelId: null, error: errorMessage };
    }
  }

  return { status: "cover_error", revision, modelId: null, error: "all_models_unavailable" };
}

