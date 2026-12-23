import { Prisma } from "@prisma/client";
import { AuthError } from "../../../../../lib/auth";
import { requireAdmin } from "../../../../../lib/admin-auth";
import { db } from "../../../../../lib/db";
import { corsHeaders, corsPreflight, json } from "../../../../../lib/draft";

type Ctx = { params: Promise<{ id: string }> };

function adminJson(req: Request, body: unknown, status = 200) {
  return json(body, status, { ...corsHeaders(req), "Cache-Control": "no-store" });
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    await requireAdmin(req);
    const { id } = await ctx.params;
    const order = await db.order.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        status: true,
        locale: true,
        dialogLocale: true,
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
          select: { id: true, provider: true, externalId: true, status: true, amountMinor: true, currency: true, email: true, createdAt: true, paidAt: true },
        },
        generations: {
          orderBy: { createdAt: "desc" },
          take: 100,
          select: { id: true, kind: true, targetId: true, model: true, status: true, attempts: true, costRub: true, error: true, createdAt: true, finishedAt: true },
        },
        statusLog: {
          orderBy: { createdAt: "desc" },
          take: 100,
          select: { id: true, status: true, note: true, actor: true, createdAt: true },
        },
      },
    });
    if (!order) return adminJson(req, { error: "not found" }, 404);

    const [revisions, events, generationCost, reviewCost, liveJobs] = await Promise.all([
      db.comicRevision.findMany({
        where: { orderId: id },
        orderBy: { revision: "desc" },
        take: 50,
        select: { revision: true, modelId: true, status: true, lastSuccessPage: true, errorReason: true, errorRequestId: true, lockedUntil: true, createdAt: true, updatedAt: true },
      }),
      db.adminEvent.findMany({
        where: { orderId: id },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { id: true, revision: true, eventType: true, modelId: true, reason: true, pageNumber: true, safeText: true, deliveryStatus: true, createdAt: true },
      }),
      db.generation.aggregate({ where: { orderId: id }, _sum: { costRub: true } }),
      db.review.aggregate({ where: { orderId: id }, _sum: { costRub: true } }),
      db.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM pgboss.job
        WHERE name = 'book.full'
          AND state IN ('created', 'retry', 'active')
          AND data->>'orderId' = ${id}
        ORDER BY created_on DESC
        LIMIT 1
      `,
    ]);
    const generationTotal = generationCost._sum.costRub ?? new Prisma.Decimal(0);
    const reviewTotal = reviewCost._sum.costRub ?? new Prisma.Decimal(0);
    const revision = revisions[0] ?? null;
    const freshLease = revision?.lockedUntil && revision.lockedUntil.getTime() > Date.now();
    const expiredRunning = revision?.status === "running" && revision.lockedUntil !== null;
    const { user, ...orderData } = order;
    return adminJson(req, {
      order: {
        ...orderData,
        customerEmail: user?.email ?? null,
        revision,
        revisions,
        events,
        canResume: order.status === "GENERATING"
          && typeof order.pageCount === "number"
          && Number.isInteger(order.pageCount)
          && order.pageCount >= 1
          && !!revision
          && Number.isInteger(revision.revision)
          && revision.revision >= 1
          && !freshLease
          && (revision.status === "interrupted" || expiredRunning)
          && !liveJobs[0],
        generationCostRub: generationTotal.toFixed(4),
        reviewCostRub: reviewTotal.toFixed(4),
        totalCostRub: generationTotal.add(reviewTotal).toFixed(4),
      },
    });
  } catch (error) {
    if (error instanceof AuthError) return adminJson(req, { error: error.message }, error.status);
    throw error;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
