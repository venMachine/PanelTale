import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { storage } from "../storage";
import { createAdminEvent } from "../admin-events";
import { availabilityFromError, MODEL_CANDIDATES, type AvailabilityChecker, type AvailabilityResult } from "./availability";
import { createProductionProfile, productionProfileFromRevision, type ProductionProfile } from "./profile";
import { buildPreviewInput } from "./preview-job";
import type { PreviewInput } from "./provider";
import type { ComicScript } from "./script";
import { scriptWriterInputFromPreview, type ComicScriptWriter } from "./script-writer";
import { assertComicRevisionComplete, isPageResultValid } from "./completeness";

export type GeneratedArtifact = {
  image: Buffer;
  costRub: number | null;
  requestId?: string;
};

export interface FullComicGenerator {
  generatePage(input: {
    orderId: string;
    revision: number;
    pageNumber: number;
    profile: ProductionProfile;
    input: PreviewInput;
  }): Promise<GeneratedArtifact>;
}

type FullComicOptions = {
  availability?: AvailabilityChecker;
  generator: FullComicGenerator;
  scriptWriter?: ComicScriptWriter;
  pageNumbers?: number[];
  revision?: number;
  deferOrderReady?: boolean;
};

function pageKey(orderId: string, revision: number, pageNumber: number) {
  return `orders/${orderId}/full/r${revision}/page-${pageNumber}.png`;
}

function profileJson(profile: ProductionProfile): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(profile)) as Prisma.InputJsonValue;
}

function requestIdOf(error: unknown) {
  return typeof error === "object" && error !== null && "requestId" in error ? (error as { requestId?: string }).requestId : undefined;
}

type ScriptRevisionMetadata = { scriptModelId: string; normalizationVersion: string; scriptHash: string };

async function createScriptRevision(orderId: string, revision: number, script: ComicScript, metadata: ScriptRevisionMetadata) {
  return db.comicRevision.create({
    data: {
      orderId,
      revision,
      modelId: "unassigned",
      profileJson: JSON.parse(JSON.stringify({ version: 1, script, ...metadata })) as Prisma.InputJsonValue,
      status: "script_ready",
    },
  });
}

async function preflight(orderId: string, revision: number, input: PreviewInput, script: ComicScript, metadata: ScriptRevisionMetadata, options: FullComicOptions) {
  let probe: { artifact: GeneratedArtifact; generationId: string; key: string } | null = null;
  for (const [index, modelId] of MODEL_CANDIDATES.entries()) {
    const profile = createProductionProfile({ modelId, ...metadata, script });
    let availability: AvailabilityResult;
    try {
      if (options.availability) {
        availability = await options.availability.check(modelId);
      } else {
        await db.comicRevision.update({
          where: { orderId_revision: { orderId, revision } },
          data: { modelId, profileJson: profileJson(profile), status: "running" },
        });
        const generated = await generateArtifact(orderId, revision, 0, profile, input, options.generator);
        availability = { status: "available" };
        probe = generated;
      }
    } catch (error) {
      availability = availabilityFromError(error);
    }

    if (availability.status === "available") {
      await db.comicRevision.update({
        where: { orderId_revision: { orderId, revision } },
        data: { modelId, profileJson: profileJson(profile), status: "running" },
      });
      if (index === 1) {
        await createAdminEvent({ orderId, revision, eventType: "fallback_model_selected", modelId, reason: "gpt-image-2.6-sunburst is unavailable" });
      } else if (index === 2) {
        await createAdminEvent({ orderId, revision, eventType: "second_fallback_selected", modelId, reason: "gpt-image-2.6-sunburst and flux-3-image are unavailable" });
      }
      return { modelId, profile, probe };
    }

    if (availability.status === "unknown") {
      await db.comicRevision.update({
        where: { orderId_revision: { orderId, revision } },
        data: { modelId: "unassigned", profileJson: JSON.parse(JSON.stringify({ version: 1, script, ...metadata, reason: availability.reason ?? "unknown" })), status: "unknown" },
      });
      await createAdminEvent({ orderId, revision, eventType: "availability_unknown", modelId, reason: availability.reason });
      return null;
    }

    await createAdminEvent({ orderId, revision, eventType: "primary_model_unavailable", modelId, reason: availability.reason });
  }

  await db.comicRevision.update({
    where: { orderId_revision: { orderId, revision } },
    data: { modelId: "unassigned", profileJson: JSON.parse(JSON.stringify({ version: 1, script, ...metadata, reason: "all_models_unavailable" })), status: "failed" },
  });
  await createAdminEvent({ orderId, revision, eventType: "all_models_unavailable", reason: "No candidate model is available" });
  return null;
}

async function generateArtifact(orderId: string, revision: number, pageNumber: number, profile: ProductionProfile, input: PreviewInput, generator: FullComicGenerator) {
  const key = pageKey(orderId, revision, pageNumber);
  const previous = await db.generation.findMany({ where: { orderId }, orderBy: { createdAt: "desc" } });
  const existing = previous.find((generation) => {
    const meta = generation.requestMeta as Record<string, unknown> | null;
    return generation.kind === (pageNumber === 0 ? "COVER" : "PANEL") && meta?.revision === revision && meta.pageNumber === pageNumber;
  });
  const generation = existing
    ? await db.generation.update({
        where: { id: existing.id },
        data: {
          model: profile.modelId,
          status: "RUNNING",
          error: null,
          finishedAt: null,
          costRub: null,
          requestMeta: { revision, pageNumber, profile: profileJson(profile) },
        },
      })
    : await db.generation.create({
        data: {
          orderId,
          kind: pageNumber === 0 ? "COVER" : "PANEL",
          model: profile.modelId,
          status: "RUNNING",
          requestMeta: { revision, pageNumber, profile: profileJson(profile) },
        },
      });
  try {
    const artifact = await generator.generatePage({ orderId, revision, pageNumber, profile, input });
    await storage().put(key, artifact.image, "image/png");
    return { artifact, generationId: generation.id, key };
  } catch (error) {
    await db.generation.update({
      where: { id: generation.id },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        error: error instanceof Error ? error.message.slice(0, 500) : "unknown",
        requestMeta: { revision, pageNumber, profile: profileJson(profile), requestId: requestIdOf(error) },
      },
    }).catch(() => {});
    throw error;
  }
}

async function persistPage(orderId: string, revision: number, pageNumber: number, profile: ProductionProfile, generated: { artifact: GeneratedArtifact; generationId: string; key: string }) {
  await db.$transaction([
    db.generation.update({
      where: { id: generated.generationId },
      data: {
        status: "SUCCEEDED",
        finishedAt: new Date(),
        costRub: generated.artifact.costRub,
        requestMeta: { revision, pageNumber, profile: profileJson(profile), requestId: generated.artifact.requestId },
      },
    }),
    db.page.upsert({
      where: { orderId_number: { orderId, number: pageNumber } },
      create: { orderId, number: pageNumber, layoutId: "full-comic", locked: false, renderKey: generated.key },
      update: { layoutId: "full-comic", locked: false, renderKey: generated.key },
    }),
    db.comicRevision.update({
      where: { orderId_revision: { orderId, revision } },
      data: { lastSuccessPage: pageNumber, status: "running" },
    }),
  ]);
}

export async function runFullComicJob(orderId: string, options: FullComicOptions) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { characters: true, consents: true } });
  if (!order) throw new Error("order not found");
  if (!order.pageCount) throw new Error("pageCount is required");
  const input = buildPreviewInput(order);
  const revision = options.revision ?? ((await db.comicRevision.findFirst({ where: { orderId }, orderBy: { revision: "desc" }, select: { revision: true } }))?.revision ?? 0) + 1;
  const existing = options.revision ? await db.comicRevision.findUnique({ where: { orderId_revision: { orderId, revision } } }) : null;

  let modelId: string;
  let profile: ProductionProfile;
  let probe: { artifact: GeneratedArtifact; generationId: string; key: string } | null = null;
  if (existing) {
    modelId = existing.modelId;
    profile = productionProfileFromRevision(existing.profileJson);
    if (!profile.script) throw new Error("Revision has no validated script; template fallback is disabled");
    input.script = profile.script;
  } else {
    if (!options.scriptWriter) throw new Error("ComicScriptWriter is required for a new revision");
    const written = await options.scriptWriter.write(scriptWriterInputFromPreview(input, order.pageCount));
    input.script = written.script;
    const metadata = { scriptModelId: written.modelId, normalizationVersion: written.normalizationVersion, scriptHash: written.scriptHash };
    await createScriptRevision(orderId, revision, written.script, metadata);
    const selected = await preflight(orderId, revision, input, written.script, metadata, options);
    if (!selected) return { status: "stopped" as const, revision };
    modelId = selected.modelId;
    profile = selected.profile;
    probe = selected.probe;
  }

  await db.order.update({ where: { id: orderId }, data: { status: "GENERATING" } });
  const pageNumbers = options.pageNumbers ?? Array.from({ length: order.pageCount + 1 }, (_, index) => index);

  try {
    for (const pageNumber of pageNumbers) {
      if (await isPageResultValid(orderId, revision, pageNumber, modelId)) continue;
      const generated = pageNumber === 0 && probe
        ? probe
        : await generateArtifact(orderId, revision, pageNumber, profile, input, options.generator);
      await persistPage(orderId, revision, pageNumber, profile, generated);
      if (pageNumber === 0) probe = null;
    }

    await assertComicRevisionComplete(orderId, revision);
    await db.$transaction([
      db.comicRevision.update({ where: { orderId_revision: { orderId, revision } }, data: { status: "ready", errorReason: null, errorRequestId: null } }),
      db.order.update({
        where: { id: orderId },
        data: {
          status: options.deferOrderReady ? "GENERATING" : "READY",
          ...(options.deferOrderReady ? {} : {
            readyAt: order.status === "READY" ? order.readyAt ?? new Date() : new Date(),
          }),
        },
      }),
    ]);
    return { status: "ready" as const, revision, modelId };
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 500) : "unknown";
    const pageNumber = (await db.comicRevision.findUniqueOrThrow({ where: { orderId_revision: { orderId, revision } } })).lastSuccessPage + 1;
    await db.$transaction([
      db.comicRevision.update({
        where: { orderId_revision: { orderId, revision } },
        data: { status: "interrupted", errorReason: reason, errorRequestId: requestIdOf(error) },
      }),
      db.order.update({ where: { id: orderId }, data: { status: "GENERATING" } }),
    ]);
    await createAdminEvent({ orderId, revision, eventType: "generation_interrupted", modelId, reason, pageNumber });
    return { status: "interrupted" as const, revision, modelId, pageNumber, reason };
  }
}
