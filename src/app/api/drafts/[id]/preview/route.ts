import { Prisma } from "@prisma/client";
import { db } from "../../../../../lib/db";
import { corsHeaders, corsPreflight, DraftError, json, requireDraft } from "../../../../../lib/draft";
import { fileUrl } from "../../../../../lib/filetoken";
import { previewStale } from "../../../../../lib/draft";
import { QUEUES } from "../../../../../lib/queue";
import { dispatchJobOutbox } from "../../../../../lib/job-outbox";
import { isCaptchaRequired, validateCaptcha } from "../../../../../lib/captcha";
import { assertPaidCallPreconditions } from "../../../../../lib/paid-call";
import { extractClientIp } from "../../../../../lib/client-ip";
import { consumeRollingQuota, ipSubject, lockRollingSubject, readQuotaLimit, userSubject } from "../../../../../lib/quota";
import { withSerializableTransactionRetry } from "../../../../../lib/serializable-transaction";

type Ctx = { params: Promise<{ id: string }> };
type PreviewTransactionResult =
  | { kind: "idempotent"; alreadyStep: string }
  | {
    kind: "started";
    outboxId: string;
  };

/** Старт бесплатного предпросмотра. Идемпотентно: активное задание не дублируется. */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);

    // Captcha check
    if (isCaptchaRequired()) {
      let body: { captchaToken?: string } | null = null;
      try {
        body = await req.clone().json() as { captchaToken?: string };
      } catch {
        // body may be empty
      }
      const captchaResult = await validateCaptcha(body?.captchaToken);
      if (!captchaResult.ok) {
        return json({ error: "captcha_failed" }, 403, corsHeaders(req));
      }
    }

    const story = order.storyJson as { flowVersion?: number; status?: string; scriptHash?: string } | null;
    if (story?.flowVersion === 2) {
      if (story.status !== "story_ready") throw new DraftError(409, "story not ready");

      // Idempotent: already ready or queued
      if (order.previewStep === "ready") return json({ status: "ready" }, 200, corsHeaders(req));
      if (["cover", "queued"].includes(order.previewStep ?? "")) return json({ status: "queued" }, 200, corsHeaders(req));

      assertPaidCallPreconditions(order);

      // Quota check
      const ip = extractClientIp(req);
      const ipLimit = readQuotaLimit(process.env.PREVIEW_QUOTA_IP_PER_MONTH, 2);
      const userLimit = readQuotaLimit(process.env.PREVIEW_QUOTA_USER_PER_MONTH, 3);

      const result = await withSerializableTransactionRetry(async (tx): Promise<PreviewTransactionResult> => {
        await lockRollingSubject(tx, "PreviewGenerate", order.id);
        const current = await tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: { characters: true, consents: true },
        });
        const currentStory = current.storyJson as { flowVersion?: number; status?: string; scriptHash?: string } | null;
        if (currentStory?.flowVersion !== 2 || currentStory.status !== "story_ready") {
          throw new DraftError(409, "story not ready");
        }
        if (current.previewStep === "ready" || ["cover", "queued"].includes(current.previewStep ?? "")) {
          return { kind: "idempotent" as const, alreadyStep: current.previewStep! };
        }

        assertPaidCallPreconditions(current);
        const subjects = [ipSubject(ip), ...(current.userId ? [userSubject(current.userId)] : [])];
        await consumeRollingQuota(tx, "PreviewQuota", subjects.map((subject) => ({
          subject,
          limit: subject.startsWith("user:") ? userLimit : ipLimit,
        })));
        await tx.order.update({
          where: { id: current.id },
          data: { previewStep: "cover", status: "PREVIEW_QUEUED" },
        });
        const outbox = await tx.jobOutbox.create({
          data: {
            queue: QUEUES.cover,
            payload: { orderId: order.id },
            singletonKey: `cover:${order.id}`,
            retryLimit: 0,
          },
        });

        return { kind: "started", outboxId: outbox.id };
      });

      if (result.kind === "idempotent") {
        return json({ status: result.alreadyStep === "ready" ? "ready" : "queued" }, 200, corsHeaders(req));
      }

      // Dispatch is best-effort: committed quota/state/outbox survive any queue failure.
      await dispatchJobOutbox(result.outboxId).catch(() => undefined);

      return json({ status: "queued" }, 202, corsHeaders(req));
    }
    return json({ error: "legacy preview is no longer supported; complete the flow2 story first" }, 409, corsHeaders(req));
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return json({ error: "draft not found" }, 404, corsHeaders(req));
    }
    if (err instanceof DraftError) {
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
