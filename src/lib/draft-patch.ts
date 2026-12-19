import { z } from "zod";
import { db } from "./db";
import { corsHeaders, DraftError, EDITABLE_STATUSES, json, previewInputHashOf, requireDraft, serializeDraft, validateConfig, type DraftPatch } from "./draft";

type DraftWithRelations = Awaited<ReturnType<typeof requireDraft>>;

export async function applyDraftPatch(order: DraftWithRelations, req: Request, patch: DraftPatch) {
  try {
    if (!EDITABLE_STATUSES.has(order.status)) throw new DraftError(409, "order is no longer editable");
    if (patch.ifMatchUpdatedAt && new Date(patch.ifMatchUpdatedAt).getTime() !== order.updatedAt.getTime()) {
      throw new DraftError(409, "order changed concurrently");
    }

    const locale = patch.locale ?? order.locale;
    const occasion = patch.occasion ?? order.occasion;
    const styleId = patch.styleId ?? order.styleId;
    const productKind = patch.productKind ?? order.productKind ?? undefined;
    const pageCount = patch.pageCount ?? order.pageCount ?? undefined;
    validateConfig({ locale, occasion, styleId, pageCount, productKind });

    const storyAnswers = {
      ...(typeof order.storyAnswers === "object" && order.storyAnswers !== null ? (order.storyAnswers as Record<string, unknown>) : {}),
      ...(patch.storyAnswers ?? {}),
      ...(patch.scenes !== undefined ? { scenes: patch.scenes } : {}),
    };

    const previousInputHash = previewInputHashOf(order);
    await db.$transaction(async (tx) => {
      const locked = await tx.order.updateMany({
        where: { id: order.id, updatedAt: order.updatedAt },
        data: {
          title: patch.title !== undefined ? patch.title.trim().slice(0, 120) : order.title,
          locale,
          dialogLocale: locale,
          occasion,
          styleId,
          productKind: productKind ?? null,
          pageCount: patch.pageCount !== undefined ? patch.pageCount : order.pageCount,
          currentStep: patch.currentStep ?? order.currentStep,
          storyAnswers,
          ...(patch.dedication
            ? {
                dedicationTo: patch.dedication.to,
                dedicationFrom: patch.dedication.from,
                dedicationText: patch.dedication.text,
                giftDate: patch.dedication.date ? new Date(`${patch.dedication.date}T00:00:00Z`) : null,
              }
            : {}),
        },
      });
      if (locked.count !== 1) throw new DraftError(409, "order changed concurrently");

      if (patch.heroes) {
        const removed = await tx.character.findMany({
          where: { orderId: order.id, position: { notIn: patch.heroes.map((h) => h.position) } },
          select: { photoKeys: true },
        });
        await tx.character.deleteMany({ where: { orderId: order.id, position: { notIn: patch.heroes.map((h) => h.position) } } });
        const { storage } = await import("./storage");
        for (const key of removed.flatMap((character) => character.photoKeys)) {
          const stillUsed = await tx.character.count({ where: { photoKeys: { has: key } } });
          if (stillUsed === 0) await storage().delete(key);
        }
        for (const hero of patch.heroes) {
          await tx.character.upsert({
            where: { orderId_position: { orderId: order.id, position: hero.position } },
            create: { orderId: order.id, position: hero.position, name: hero.name, role: hero.role, description: hero.description },
            update: { name: hero.name, role: hero.role, description: hero.description },
          });
        }
      }

      if (patch.consent === true) {
        const existing = await tx.consent.findFirst({ where: { orderId: order.id, kind: "photo_processing" } });
        if (!existing) {
          await tx.consent.create({
            data: {
              orderId: order.id,
              kind: "photo_processing",
              textVersion: "2026-12",
              ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
              userAgent: req.headers.get("user-agent"),
            },
          });
        }
      }
    });

    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { characters: true, consents: true } });
    const storyJson = fresh.storyJson as { flowVersion?: number; status?: string } | null;
    if (storyJson?.flowVersion === 2 && storyJson.status === "story_ready" && previewInputHashOf(fresh) !== previousInputHash) {
      await db.order.update({ where: { id: order.id }, data: { storyJson: { ...storyJson, status: "story_stale" } } });
      fresh.storyJson = { ...storyJson, status: "story_stale" };
    }
    return json({ draft: serializeDraft(fresh) }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    if (err instanceof z.ZodError) return json({ error: "invalid body" }, 400, corsHeaders(req));
    throw err;
  }
}
