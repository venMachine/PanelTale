import { z } from "zod";
import { AuthError, requireUser } from "../../../../lib/auth";
import { db } from "../../../../lib/db";
import { corsHeaders, corsPreflight, DraftError, json, newGuestToken } from "../../../../lib/draft";

const schema = z.object({ draftId: z.string().min(1).max(64), guestToken: z.string().min(32).max(128) });

/**
 * Привязка гостевого черновика к аккаунту после первого входа.
 * Идемпотентно: повторная привязка своего же черновика — ok без дубликата.
 * После привязки guestToken ротируется: прежний guest-доступ отзывается.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const { draftId, guestToken } = schema.parse(await req.json());
    const order = await db.order.findUnique({ where: { id: draftId } });
    if (!order || order.guestToken !== guestToken) throw new DraftError(404, "draft not found");
    if (order.userId && order.userId !== user.id) throw new DraftError(404, "draft not found");

    if (!order.userId) {
      await db.order.update({ where: { id: order.id }, data: { userId: user.id, guestToken: newGuestToken() } });
    }
    return json({ ok: true, orderId: order.id }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, corsHeaders(req));
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    if (err instanceof z.ZodError) return json({ error: "invalid body" }, 400, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
