import { AuthError, requireUser } from "../../../../../../lib/auth";
import { db } from "../../../../../../lib/db";
import { corsHeaders, corsPreflight, json } from "../../../../../../lib/draft";
import { fileUrl } from "../../../../../../lib/filetoken";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const order = await db.order.findUnique({ where: { id }, select: { userId: true, pageCount: true } });
    if (!order || order.userId !== user.id) return json({ error: "not found" }, 404, corsHeaders(req));
    const pages = await db.page.findMany({ where: { orderId: id, renderKey: { not: null } }, orderBy: { number: "asc" }, select: { number: true, renderKey: true } });
    return json({
      pages: pages.map((page) => ({ number: page.number, url: fileUrl(id, page.renderKey!) })),
      pageCount: order.pageCount,
    }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
