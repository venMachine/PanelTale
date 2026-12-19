import { AuthError, requireUser } from "../../../../lib/auth";
import { db } from "../../../../lib/db";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const orders = await db.order.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        status: true,
        locale: true,
        occasion: true,
        styleId: true,
        productKind: true,
        pageCount: true,
        currentStep: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const revisions = await db.comicRevision.findMany({
      where: { orderId: { in: orders.map((order) => order.id) } },
      orderBy: { revision: "desc" },
      select: { orderId: true, revision: true, status: true, lastSuccessPage: true },
    });
    const latest = new Map<string, (typeof revisions)[number]>();
    for (const revision of revisions) if (!latest.has(revision.orderId)) latest.set(revision.orderId, revision);
    return json({ orders: orders.map((order) => ({ ...order, generation: latest.get(order.id) ?? null })) }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
