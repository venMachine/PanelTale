import { z } from "zod";
import { Prisma } from "@prisma/client";
import { assertDraftContentEditable, assertSavedDraftCapacity, corsHeaders, corsPreflight, DraftError, json, requireDraft } from "../../../../../../lib/draft";
import { QUEUES } from "../../../../../../lib/queue";
import { dispatchJobOutbox } from "../../../../../../lib/job-outbox";
import { FLOW2_MAX_ATTEMPTS, type Flow2StoryJson } from "../../../../../../lib/flow2";
import { assertPaidCallPreconditions } from "../../../../../../lib/paid-call";
import { extractClientIp } from "../../../../../../lib/client-ip";
import { consumeRollingQuota, ipSubject, lockRollingSubject, readQuotaLimit, userSubject } from "../../../../../../lib/quota";
import { isCaptchaRequired, validateCaptcha } from "../../../../../../lib/captcha";
import { withSerializableTransactionRetry } from "../../../../../../lib/serializable-transaction";

type Ctx = { params: Promise<{ id: string }> };
type StoryTransactionResult =
  | { kind: "active"; story: Partial<Flow2StoryJson> }
  | { kind: "max_attempts"; attempts: number }
  | {
    kind: "started";
    story: Flow2StoryJson;
    outboxId: string;
  };

const generateSchema = z.object({
  wishes: z.string().min(1).max(4000),
  captchaToken: z.string().optional(),
});

function isActiveStory(story: Partial<Flow2StoryJson>): boolean {
  return story.flowVersion === 2 &&
    ["queued", "checking_model", "writing_story", "building_panels", "saving"].includes(story.status ?? "");
}

/**
 * POST /api/drafts/[id]/story/generate
 *
 * Запуск генерации сюжета (flowVersion=2).
 * - Принимает { wishes: string }
 * - Проверяет requireDraft/владельца
 * - Сохраняет wishes в storyAnswers.wishes
 * - Ограничивает одну пользовательскую попытку (FLOW2_MAX_ATTEMPTS)
 * - Атомарно сохраняет revision и outbox book.story с retryLimit=0, singletonKey=story:<orderId>:<revision>
 * - После commit делает best-effort dispatch; relay восстанавливает pending outbox
 * - Идемпотентность: активный job не дублируется
 */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const order = await requireDraft(id, req);

    const body = await req.json().catch(() => null);
    const parsed = generateSchema.safeParse(body);
    if (!parsed.success) {
      return json({ error: "wishes is required" }, 400, corsHeaders(req));
    }

    const { wishes } = parsed.data;
    if (!order.userId && isCaptchaRequired()) {
      const captcha = await validateCaptcha(parsed.data.captchaToken);
      if (!captcha.ok) return json({ error: "captcha_failed" }, 403, corsHeaders(req));
    }

    const ip = extractClientIp(req);
    const ipLimit = readQuotaLimit(process.env.STORY_QUOTA_IP_PER_MONTH, 2);
    const userLimit = readQuotaLimit(process.env.STORY_QUOTA_USER_PER_MONTH, 3);
    const outcome = await withSerializableTransactionRetry(async (tx): Promise<StoryTransactionResult> => {
      await lockRollingSubject(tx, "StoryGenerate", order.id);
      const latest = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { characters: true, consents: true },
      });
      assertDraftContentEditable(latest);

      const latestStory = (latest.storyJson ?? {}) as Partial<Flow2StoryJson>;
      const latestAnswers = (latest.storyAnswers ?? {}) as Record<string, unknown>;
      if (isActiveStory(latestStory)) {
        await tx.order.update({
          where: { id: latest.id },
          data: { storyAnswers: { ...latestAnswers, wishes } },
        });
        return { kind: "active", story: latestStory };
      }

      assertPaidCallPreconditions(latest);
      const previousAttempts = latestStory.attempts ?? 0;
      if (previousAttempts >= FLOW2_MAX_ATTEMPTS) {
        return { kind: "max_attempts", attempts: previousAttempts };
      }
      if (latest.userId) await assertSavedDraftCapacity(latest.userId, tx);

      const initialStory: Flow2StoryJson = {
        flowVersion: 2,
        status: "queued",
        attempts: 0,
        revision: (latestStory.revision ?? 0) + 1,
        title: null,
        logline: null,
        script: null,
        scriptHash: null,
        modelId: null,
        requestId: null,
        costRub: null,
        error: null,
      };
      const subjects = [
        { subject: ipSubject(ip), limit: ipLimit },
        ...(latest.userId ? [{ subject: userSubject(latest.userId), limit: userLimit }] : []),
      ];
      await consumeRollingQuota(tx, "StoryQuota", subjects, new Date(), "story limit reached");
      await tx.order.update({
        where: { id: latest.id },
        data: {
          storyJson: initialStory as unknown as Prisma.InputJsonValue,
          storyAnswers: { ...latestAnswers, wishes },
        },
      });
      const outbox = await tx.jobOutbox.create({
        data: {
          queue: QUEUES.story,
          payload: { orderId: order.id, revision: initialStory.revision, wishes },
          singletonKey: `story:${order.id}:${initialStory.revision}`,
          retryLimit: 0,
        },
      });
      return { kind: "started", story: initialStory, outboxId: outbox.id };
    });

    if (outcome.kind === "active") {
      return json({
        status: "queued",
        revision: outcome.story.revision ?? 1,
        attempts: outcome.story.attempts ?? 0,
      }, 200, corsHeaders(req));
    }
    if (outcome.kind === "max_attempts") {
      return json({ error: "max attempts reached", attempts: outcome.attempts }, 429, corsHeaders(req));
    }

    const revision = outcome.story.revision;
    // Dispatch is best-effort: committed quota/story/outbox survive any queue failure.
    await dispatchJobOutbox(outcome.outboxId).catch(() => undefined);

    return json({
      status: "queued",
      revision,
      attempts: 0,
    }, 202, corsHeaders(req));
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

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
