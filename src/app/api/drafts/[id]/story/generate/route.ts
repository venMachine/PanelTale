import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "../../../../../../lib/db";
import { assertDraftContentEditable, assertSavedDraftCapacity, corsHeaders, corsPreflight, DraftError, json, requireDraft } from "../../../../../../lib/draft";
import { enqueue, QUEUES } from "../../../../../../lib/queue";
import { FLOW2_MAX_ATTEMPTS, type Flow2StoryJson } from "../../../../../../lib/flow2";

type Ctx = { params: Promise<{ id: string }> };

const generateSchema = z.object({
  wishes: z.string().min(1).max(4000),
});

/**
 * POST /api/drafts/[id]/story/generate
 *
 * Запуск генерации сюжета (flowVersion=2).
 * - Принимает { wishes: string }
 * - Проверяет requireDraft/владельца
 * - Сохраняет wishes в storyAnswers.wishes
 * - Ограничивает одну пользовательскую попытку (FLOW2_MAX_ATTEMPTS)
 * - Создаёт revision и job book.story с retryLimit=0, singletonKey=story:<orderId>:<revision>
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
    assertDraftContentEditable(order);

    // Сохраняем wishes в storyAnswers
    const currentStoryAnswers = (order.storyAnswers ?? {}) as Record<string, unknown>;
    await db.order.update({
      where: { id: order.id },
      data: {
        storyAnswers: { ...currentStoryAnswers, wishes },
      },
    });

    // Проверяем текущее состояние storyJson
    const currentStoryJson = (order.storyJson ?? {}) as Partial<Flow2StoryJson>;
    const isActive = currentStoryJson.flowVersion === 2 &&
      ["queued", "checking_model", "writing_story", "building_panels", "saving"].includes(currentStoryJson.status ?? "");

    if (isActive) {
      // Идемпотентность: активный job уже запущен
      return json({
        status: "queued",
        revision: currentStoryJson.revision ?? 1,
        attempts: currentStoryJson.attempts ?? 0,
      }, 200, corsHeaders(req));
    }

    // Проверяем лимит попыток
    const previousAttempts = currentStoryJson.attempts ?? 0;
    if (previousAttempts >= FLOW2_MAX_ATTEMPTS) {
      return json({
        error: "max attempts reached",
        attempts: previousAttempts,
      }, 429, corsHeaders(req));
    }

    if (order.userId) await assertSavedDraftCapacity(order.userId);

    // Создаём новую revision
    const revision = (currentStoryJson.revision ?? 0) + 1;

    // Инициализируем storyJson
    const initialStoryJson: Flow2StoryJson = {
      flowVersion: 2,
      status: "queued",
      attempts: 0,
      revision,
      title: null,
      logline: null,
      script: null,
      scriptHash: null,
      modelId: null,
      requestId: null,
      costRub: null,
      error: null,
    };

    await db.order.update({
      where: { id: order.id },
      data: { storyJson: initialStoryJson as unknown as Prisma.InputJsonValue },
    });

    // Создаём job с singletonKey для идемпотентности
    await enqueue(
      QUEUES.story,
      { orderId: order.id, revision, wishes },
      {
        singletonKey: `story:${order.id}:${revision}`,
        retryLimit: 0,
      },
    );

    return json({
      status: "queued",
      revision,
      attempts: 0,
    }, 202, corsHeaders(req));
  } catch (err) {
    if (err instanceof DraftError) {
      return json({ error: err.message }, err.status, corsHeaders(req));
    }
    throw err;
  }
}

export function OPTIONS(req: Request) {
  return corsPreflight(req);
}
