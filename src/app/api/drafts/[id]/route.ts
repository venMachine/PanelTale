import { z } from "zod";
import { corsHeaders, corsPreflight, DraftError, draftPatchSchema, json, requireDraft, serializeDraft } from "../../../../lib/draft";
import { applyDraftPatch } from "../../../../lib/draft-patch";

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

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
