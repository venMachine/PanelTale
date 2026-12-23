import { OrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { AuthError } from "../../../../lib/auth";
import { requireAdmin } from "../../../../lib/admin-auth";
import { db } from "../../../../lib/db";
import { corsHeaders, corsPreflight, json } from "../../../../lib/draft";

const PAGE_SIZE = 50;
const querySchema = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

function adminJson(req: Request, body: unknown, status = 200) {
  return json(body, status, { ...corsHeaders(req), "Cache-Control": "no-store" });
}

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const query = querySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    const where: Prisma.OrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q ? {
        OR: [
          { id: query.q },
          { user: { email: { contains: query.q, mode: "insensitive" } } },
        ],
      } : {}),
    };
    const [total, orders] = await Promise.all([
      db.order.count({ where }),
      db.order.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          title: true,
          status: true,
          locale: true,
          occasion: true,
          styleId: true,
          productKind: true,
          pageCount: true,
          priceMinor: true,
          currency: true,
          paidAt: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { email: true } },
          payments: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { provider: true, status: true, amountMinor: true, currency: true, paidAt: true },
          },
        },
      }),
    ]);
    const orderIds = orders.map((order) => order.id);
    const [revisions, costs] = await Promise.all([
      db.comicRevision.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { revision: "desc" },
        select: { orderId: true, revision: true, status: true, lastSuccessPage: true, errorReason: true },
      }),
      db.generation.groupBy({
        by: ["orderId"],
        where: { orderId: { in: orderIds } },
        _sum: { costRub: true },
      }),
    ]);
    const latestRevisions = new Map<string, (typeof revisions)[number]>();
    for (const revision of revisions) {
      if (!latestRevisions.has(revision.orderId)) latestRevisions.set(revision.orderId, revision);
    }
    const costByOrder = new Map(costs.map((row) => [row.orderId, row._sum.costRub]));
    return adminJson(req, {
      orders: orders.map(({ user, payments, ...order }) => ({
        ...order,
        customerEmail: user?.email ?? null,
        revision: latestRevisions.get(order.id) ?? null,
        generationCostRub: (costByOrder.get(order.id) ?? new Prisma.Decimal(0)).toFixed(4),
        payment: payments[0] ?? null,
      })),
      total,
      page: query.page,
      pageSize: PAGE_SIZE,
    });
  } catch (error) {
    if (error instanceof AuthError) return adminJson(req, { error: error.message }, error.status);
    if (error instanceof z.ZodError) return adminJson(req, { error: "invalid query" }, 400);
    throw error;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
