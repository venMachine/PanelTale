import { corsHeaders, corsPreflight, DraftError, json, requireDraft } from "../../../../../lib/draft";
import { readFlow2StoryState } from "../../../../../lib/flow2";

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/drafts/[id]/story
 *
 * Возвращает статус генерации сюжета:
 * - status: текущий статус (idle/queued/story_ready/story_error)
 * - progress: текущий этап (checking_model/writing_story/building_panels/saving/story_ready/story_error)
 * - attempts: количество попыток
 * - title: название комикса (если готово)
 * - logline: краткое описание (если готово)
 * - modelId: использованная модель (если готово)
 * - error: сообщение об ошибке (если ошибка)
 *
 * Не возвращает приватные URL, script, scriptHash.
 */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    await requireDraft(id, req);

    const state = await readFlow2StoryState(id);

    if (!state) {
      return json({
        status: "idle",
        progress: null,
        attempts: 0,
        title: null,
        logline: null,
        modelId: null,
        error: null,
      }, 200, corsHeaders(req));
    }

    return json({
      status: state.status,
      progress: state.progress,
      attempts: state.attempts,
      title: state.title,
      logline: state.logline,
      modelId: state.modelId,
      error: state.error,
    }, 200, corsHeaders(req));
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
