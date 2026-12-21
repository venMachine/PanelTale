import { AuthError, requireUser } from "../../../../lib/auth";
import { db } from "../../../../lib/db";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";
import { fileUrl } from "../../../../lib/filetoken";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const orders = await db.order.findMany({
      where: {
        userId: user.id,
        OR: [
          { status: { not: "DRAFT" } },
          { storyJson: { path: ["status"], equals: "story_ready" } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        storyText: true,
        status: true,
        locale: true,
        occasion: true,
        styleId: true,
        productKind: true,
        pageCount: true,
        pdfKey: true,
        currentStep: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const orderIds = orders.map((order) => order.id);
    const [revisions, pages] = await Promise.all([
      db.comicRevision.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { revision: "desc" },
        select: { orderId: true, revision: true, status: true, lastSuccessPage: true },
      }),
      db.page.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { number: "asc" },
        select: { orderId: true, number: true, renderKey: true },
      }),
    ]);
    const latest = new Map<string, (typeof revisions)[number]>();
    for (const revision of revisions) if (!latest.has(revision.orderId)) latest.set(revision.orderId, revision);
    const pagesByOrder = new Map<string, typeof pages>();
    for (const page of pages) {
      const list = pagesByOrder.get(page.orderId) ?? [];
      list.push(page);
      pagesByOrder.set(page.orderId, list);
    }
    return json({
      orders: orders.map((order) => {
        const { storyText, ...orderData } = order;
        const orderPages = pagesByOrder.get(order.id) ?? [];
        const cover = orderPages.find((page) => page.number === 0);
        return {
          ...orderData,
          title: order.title || storyText || null,
          generation: latest.get(order.id) ?? null,
          coverUrl: cover?.renderKey ? fileUrl(order.id, cover.renderKey) : null,
          pageUrls: order.status === "READY"
            ? orderPages.filter((page): page is typeof page & { renderKey: string } => page.number > 0 && Boolean(page.renderKey)).map((page) => fileUrl(order.id, page.renderKey))
            : [],
          pdfUrl: order.pdfKey ? fileUrl(order.id, order.pdfKey) : null,
        };
      }),
    }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
