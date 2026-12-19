import { db } from "../../../../../lib/db";
import { corsHeaders, corsPreflight, DraftError, json, requireDraft } from "../../../../../lib/draft";
import { fileUrl } from "../../../../../lib/filetoken";
import { previewStale } from "../../../../../lib/draft";
import { enqueue, QUEUES } from "../../../../../lib/queue";

type Ctx = { params: Promise<{ id: string }> };

/** Старт бесплатного предпросмотра. Идемпотентно: активное задание не дублируется. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    const story = order.storyJson as { flowVersion?: number; status?: string; scriptHash?: string } | null;
    if (story?.flowVersion === 2) {
      if (story.status !== "story_ready") throw new DraftError(409, "story not ready");
      if (order.previewStep === "ready") return json({ status: "ready" }, 200, corsHeaders(req));
      if (["cover", "queued"].includes(order.previewStep ?? "")) return json({ status: "queued" }, 200, corsHeaders(req));
      await db.order.update({ where: { id: order.id }, data: { previewStep: "cover", status: "PREVIEW_QUEUED" } });
      await enqueue(QUEUES.cover, { orderId: order.id }, { singletonKey: `flow2-cover:${order.id}:${story.scriptHash ?? order.previewRevision + 1}`, retryLimit: 0 });
      return json({ status: "queued" }, 202, corsHeaders(req));
    }
    return json({ error: "legacy preview is no longer supported; complete the flow2 story first" }, 409, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) {
      // Уже выполняется — это не ошибка запуска, возвращаем текущий статус
      if (err.status === 409) return json({ status: "queued" }, 200, corsHeaders(req));
      return json({ error: err.message }, err.status, corsHeaders(req));
    }
    throw err;
  }
}

/** Статус предпросмотра и подписанные URL результата. */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);
    const step = order.previewStep ?? "not_started";
    const coverKey = order.coverKey ?? `orders/${order.id}/full/r${Math.max(order.previewDisplayRevision ?? order.previewRevision, 1)}/page-0.png`;
    const lastGeneration = await db.generation.findFirst({ where: { orderId: order.id }, orderBy: { createdAt: "desc" }, select: { requestMeta: true } });
    return json({
      status: step,
      revision: order.previewRevision,
      stale: previewStale(order),
      provider: typeof (lastGeneration?.requestMeta as { requestId?: string } | null)?.requestId === "string" && (lastGeneration!.requestMeta as { requestId: string }).requestId.startsWith("fake-") ? "test" : "live",
      coverUrl: step === "ready" ? fileUrl(order.id, coverKey) : null,
      pageUrl: null,
    }, 200, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) return json({ error: err.message }, err.status, corsHeaders(req));
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
