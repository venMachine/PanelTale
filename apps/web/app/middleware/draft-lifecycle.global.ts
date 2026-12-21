import { clearStoredBookDraft, isStoryCommitted, shouldDiscardTemporaryDraftOnLeave } from "~/composables/useBookDraft";

export default defineNuxtRouteMiddleware(async (to, from) => {
  if (!import.meta.client) return;
  const enteringWizard = /^\/(?:[a-z]{2}\/)?create\//.test(to.path);
  if (!enteringWizard && !shouldDiscardTemporaryDraftOnLeave(from.path, to.path)) return;

  const raw = localStorage.getItem("pt_draft_ref");
  if (!raw) {
    clearStoredBookDraft(localStorage);
    return;
  }

  let ref: { id: string; token: string };
  try {
    ref = JSON.parse(raw) as { id: string; token: string };
  } catch {
    clearStoredBookDraft(localStorage);
    return;
  }

  const config = useRuntimeConfig();
  const apiBase = (config.public.apiBase as string) || "";

  if (enteringWizard) {
    try {
      const res = await fetch(`${apiBase}/api/drafts/${ref.id}/story`, {
        credentials: "include",
        headers: ref.token ? { "x-draft-token": ref.token } : {},
      });
      if (res.ok) {
        const story = await res.json() as { status?: string };
        if (isStoryCommitted(story.status)) {
          return navigateTo({ path: useLocalePath()("/preview"), query: to.query }, { replace: true });
        }
      }
    } catch {
      // Серверная проверка редактирования всё равно защищает готовый заказ.
    }
    return;
  }

  const { csrfToken, refreshMe } = useAuth();
  if (!csrfToken.value) await refreshMe();

  try {
    const res = await fetch(`${apiBase}/api/drafts/${ref.id}`, {
      method: "DELETE",
      credentials: "include",
      headers: {
        ...(ref.token ? { "x-draft-token": ref.token } : {}),
        ...(csrfToken.value ? { "x-pt-csrf": csrfToken.value } : {}),
      },
    });
    // Активную генерацию не удаляем и не теряем: воркер ещё пишет заказ.
    if (res.ok || res.status === 404) clearStoredBookDraft(localStorage);
  } catch {
    // При сбое сети сохраняем локальную ссылку, чтобы временный заказ не потерялся.
  }
});
