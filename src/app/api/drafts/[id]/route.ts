import { z } from "zod";
import { db } from "../../../../lib/db";
import { storage } from "../../../../lib/storage";
import { flushStorageDeletions, stageStorageDeletions } from "../../../../lib/storage-deletion";
import { corsHeaders, corsPreflight, DraftError, draftPatchSchema, json, requireDraft, serializeDraft } from "../../../../lib/draft";
import { applyDraftPatch } from "../../../../lib/draft-patch";
import { withSerializableTransactionRetry } from "../../../../lib/serializable-transaction";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    return json({ draft: serializeDraft(order) }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    const patch = draftPatchSchema.parse(await req.json());
    return await applyDraftPatch(order, req, patch);
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    if (err instanceof z.ZodError) return json({ error: "invalid body" }, 400, corsHeaders(req));
    throw err;
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    const prefix = `orders/${order.id}/`;
    await withSerializableTransactionRetry(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
      const latest = await tx.order.findUnique({ where: { id: order.id }, select: { status: true, storyJson: true } });
      if (!latest) throw new DraftError(404, "draft not found");
      const latestStoryStatus = latest.storyJson && typeof latest.storyJson === "object" && !Array.isArray(latest.storyJson)
        ? (latest.storyJson as Record<string, unknown>).status
        : null;
      if (latest.status !== "DRAFT" || (latestStoryStatus != null && latestStoryStatus !== "story_error")) {
        throw new DraftError(409, "only an inactive temporary draft can be deleted");
      }
      await stageStorageDeletions(tx, [prefix]);
      await tx.order.delete({ where: { id: order.id } });
    });
    await flushStorageDeletions(db, storage(), {
      keys: [prefix],
      onError: (key, error) => console.error("[draft-delete] storage deletion deferred", { key, error }),
    });
    return json({ deleted: true }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
