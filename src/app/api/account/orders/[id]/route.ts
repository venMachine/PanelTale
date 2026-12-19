import { AuthError, requireUser } from "../../../../../lib/auth";
import { db } from "../../../../../lib/db";
import { corsHeaders, corsPreflight, json, serializeDraft } from "../../../../../lib/draft";
import { fileUrl } from "../../../../../lib/filetoken";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const order = await db.order.findUnique({ where: { id }, include: { characters: true, consents: true } });
    if (!order || order.userId !== user.id) return json({ error: "not found" }, 404, corsHeaders(req));
    const generation = await db.comicRevision.findFirst({
      where: { orderId: order.id },
      orderBy: { revision: "desc" },
      select: { revision: true, status: true, lastSuccessPage: true, errorReason: true },
    });
    return json({
      order: {
        id: order.id,
        status: order.status,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        draft: serializeDraft(order),
        generation,
        pdfUrl: order.pdfKey ? fileUrl(order.id, order.pdfKey) : null,
      },
    }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
