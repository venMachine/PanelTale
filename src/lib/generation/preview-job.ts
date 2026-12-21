import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { DraftError, previewInputHashOf, validateConfig } from "../draft";
import { storage } from "../storage";
import { getPreviewProvider, type PreviewInput, type PreviewProvider } from "./provider";
import { classifyGenerationError } from "./errors";
import { FakeComicScriptWriter } from "./fake-script-writer";
import { scriptWriterInputFromPreview, type ComicScriptWriter } from "./script-writer";
import type { ComicScript } from "./script";

/**
 * Задание бесплатного предпросмотра: обложка + первая страница.
 * Вызывается воркером pg-boss и напрямую из тестов.
 * Без автоматических повторов; данные черновика при ошибке не трогаем.
 */

export type PreviewStep = "not_started" | "queued" | "cover" | "page" | "ready" | "error";

export function previewKeys(orderId: string, revision: number) {
  return {
    cover: `orders/${orderId}/preview/cover-v${revision}.png`,
    pageOne: `orders/${orderId}/preview/page1-v${revision}.png`,
  };
}

type OrderWithDraft = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

async function loadOrder(orderId: string) {
  return db.order.findUnique({ where: { id: orderId }, include: { characters: true, consents: true } });
}

export function buildPreviewInput(order: OrderWithDraft): PreviewInput {
  const story = (order.storyAnswers ?? {}) as Record<string, unknown>;
  return {
    title: order.title ?? undefined,
    styleId: order.styleId,
    occasion: order.occasion,
    heroes: order.characters
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((c) => ({
        name: c.name,
        role: c.role ?? "",
        appearance: c.description ?? "",
        photoKeys: c.photoKeys,
      })),
    story: {
      meeting: String(story.meeting ?? ""),
      likes: String(story.likes ?? ""),
      funny: String(story.funny ?? ""),
    },
    scenes: Array.isArray(story.scenes) ? (story.scenes as string[]) : [],
    dedication: {
      to: order.dedicationTo ?? "",
      from: order.dedicationFrom ?? "",
      text: order.dedicationText ?? "",
    },
    locale: order.locale,
    productKind: order.productKind ?? "DIGITAL",
  };
}

/** Проверки перед запуском: данные, согласие, отсутствие активного задания. */
export async function validatePreviewStart(order: OrderWithDraft) {
  validateConfig({
    locale: order.locale,
    occasion: order.occasion,
    styleId: order.styleId,
    pageCount: order.pageCount ?? undefined,
    productKind: order.productKind ?? "DIGITAL",
  });
  if (!order.characters.length) throw new DraftError(400, "hero required");
  for (const hero of order.characters) {
    if (!hero.name.trim()) throw new DraftError(400, "hero name required");
    if (hero.photoKeys.length === 0 && !(hero.description ?? "").trim()) {
      throw new DraftError(400, "hero photo or appearance required");
    }
  }
  const story = (order.storyAnswers ?? {}) as Record<string, unknown>;
  if (!String(story.meeting ?? "").trim() || !String(story.likes ?? "").trim()) {
    throw new DraftError(400, "story answers required");
  }
  if (!order.consents.some((c) => c.kind === "photo_processing")) throw new DraftError(400, "consent required");
  // queued — штатное состояние задания в очереди; cover/page — уже идёт генерация.
  if (["cover", "page"].includes(order.previewStep ?? "")) throw new DraftError(409, "preview already running");
}

function generationMeta(provider: PreviewProvider, extra: Record<string, Prisma.InputJsonValue> = {}, written?: { script: ComicScript; normalizationVersion: string; scriptHash: string }): Prisma.InputJsonValue | undefined {
  const meta: Record<string, Prisma.InputJsonValue> = { ...extra };
  if (provider.profile || written) meta.profile = JSON.parse(JSON.stringify({ ...provider.profile, ...(written ? { script: written.script, normalizationVersion: written.normalizationVersion, scriptHash: written.scriptHash } : {}) })) as Prisma.InputJsonValue;
  return Object.keys(meta).length ? meta : undefined;
}

export async function runPreviewJob(orderId: string, options: { provider?: PreviewProvider; scriptWriter?: ComicScriptWriter } = {}) {
  const order = await loadOrder(orderId);
  if (!order) throw new DraftError(404, "draft not found");
  await validatePreviewStart(order);

  const provider = options.provider ?? getPreviewProvider({ explicitStart: true });
  const input = buildPreviewInput(order);
  if (!options.provider && !options.scriptWriter && process.env.GENERATION_PROVIDER === "aitunnel") {
    throw new Error("ComicScriptWriter is required for a real preview");
  }
  const scriptWriter = options.scriptWriter ?? new FakeComicScriptWriter();
  const written = await scriptWriter.write(scriptWriterInputFromPreview(input, order.pageCount ?? 1));
  input.script = written.script;
  const revision = order.previewRevision + 1;
  const keys = previewKeys(orderId, revision);

  let coverGeneration: { id: string } | null = null;
  let pageGeneration: { id: string } | null = null;
  let completedArtifacts = 0;

  try {
    await db.order.update({ where: { id: orderId }, data: { previewStep: "cover", status: "PREVIEW_QUEUED" } });
    coverGeneration = await db.generation.create({
      data: { orderId, kind: "COVER", model: provider.profile?.modelId ?? provider.constructor.name, status: "RUNNING", requestMeta: generationMeta(provider, {}, written) },
    });
    const cover = await provider.generateCover(input);
    await storage().put(keys.cover, cover.image, "image/png");
    await db.generation.update({
      where: { id: coverGeneration.id },
      data: {
        status: "SUCCEEDED",
        finishedAt: new Date(),
        costRub: cover.costRub,
        requestMeta: generationMeta(provider, cover.requestId ? { requestId: cover.requestId } : {}, written),
      },
    });

    completedArtifacts += 1;
    await db.order.update({ where: { id: orderId }, data: { previewStep: "page" } });
    pageGeneration = await db.generation.create({
      data: { orderId, kind: "PANEL", model: provider.profile?.modelId ?? provider.constructor.name, status: "RUNNING", requestMeta: generationMeta(provider, {}, written) },
    });
    const pageOne = await provider.generatePageOne(input);
    await storage().put(keys.pageOne, pageOne.image, "image/png");
    await db.generation.update({
      where: { id: pageGeneration.id },
      data: {
        status: "SUCCEEDED",
        finishedAt: new Date(),
        costRub: pageOne.costRub,
        requestMeta: generationMeta(provider, pageOne.requestId ? { requestId: pageOne.requestId } : {}, written),
      },
    });

    await db.$transaction([
      db.page.upsert({
        where: { orderId_number: { orderId, number: 0 } },
        create: { orderId, number: 0, layoutId: "free-preview", locked: false, renderKey: keys.cover },
        update: { locked: false, renderKey: keys.cover },
      }),
      db.page.upsert({
        where: { orderId_number: { orderId, number: 1 } },
        create: { orderId, number: 1, layoutId: "free-preview", locked: false, renderKey: keys.pageOne },
        update: { locked: false, renderKey: keys.pageOne },
      }),
      db.order.update({
        where: { id: orderId },
        data: {
          coverKey: keys.cover,
          previewStep: "ready",
          previewRevision: revision,
          previewInputHash: previewInputHashOf(order),
          status: "PREVIEW_READY",
        },
      }),
    ]);
    return { revision, keys };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    const errorCode = classifyGenerationError(err, completedArtifacts > 0);
    const errorRequestId = typeof err === "object" && err !== null && "requestId" in err ? (err as { requestId?: string }).requestId : undefined;
    await db.order.update({
      where: { id: orderId },
      data: {
        previewStep: "error",
        status: order.status === "DRAFT" || order.status === "PREVIEW_READY" ? "PREVIEW_QUEUED" : order.status,
      },
    }).catch(() => {});
    for (const generation of [coverGeneration, pageGeneration]) {
      if (generation) {
        await db.generation
          .update({
            where: { id: generation.id },
            data: {
              status: "FAILED",
              finishedAt: new Date(),
              error: message,
              requestMeta: generationMeta(provider, { errorCode, partialResult: completedArtifacts > 0, ...(errorRequestId ? { requestId: errorRequestId } : {}) }, written),
            },
          })
          .catch(() => {});
      }
    }
    throw err;
  }
}
