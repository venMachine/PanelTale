// Nuxt generates these auto-import types during dev/build.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../../.nuxt/types/imports.d.ts" />
import { computed, effectScope, reactive, ref, watch, type EffectScope } from "vue";

export type HeroPhoto = { id: string; key: string; url: string; name: string; size: number; type: string };
export type HeroDraft = {
  id: string;
  name: string;
  relation: string;
  appearance: string;
  photos: HeroPhoto[];
};
export type DraftState = {
  heroes: HeroDraft[];
  story: { meeting: string; likes: string; funny: string };
  wishes: string;
  scenes: string[];
  dedication: { to: string; from: string; date: string; text: string };
  consent: boolean;
};

export const MAX_HEROES = 3;
export const PHOTOS_PER_HERO = 3;
export const MAX_PHOTO_SIZE = 10 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const SCENE_COUNT = 8;

const REF_KEY = "pt_draft_ref";
const CACHE_KEY = "pt_book_draft_v1";

export function clearStoredBookDraft(storage: Pick<Storage, "removeItem">) {
  storage.removeItem(REF_KEY);
  storage.removeItem(CACHE_KEY);
}

export function selectStoredBookDraft(storage: Pick<Storage, "setItem" | "removeItem">, id: string) {
  storage.removeItem(CACHE_KEY);
  storage.setItem(REF_KEY, JSON.stringify({ id, token: "" }));
}

export function isStoryCommitted(status: string | null | undefined) {
  return status === "story_ready";
}

export function previewStartErrorKey(error: unknown) {
  return error instanceof Error && error.message === "preview_quota_exceeded" ? "quotaExceeded" : "error";
}

function isCreatePath(path: string) {
  return /^\/(?:[a-z]{2}\/)?create\//.test(path);
}

function isPreviewPath(path: string) {
  return /^\/(?:[a-z]{2}\/)?preview\/?$/.test(path);
}

export function shouldDiscardTemporaryDraftOnLeave(from: string, to: string) {
  return isCreatePath(from) && !isCreatePath(to) && !isPreviewPath(to);
}

type DraftRef = { id: string; token: string };

function emptyHero(id: string): HeroDraft {
  return { id, name: "", relation: "", appearance: "", photos: [] };
}

function defaultState(): DraftState {
  return {
    heroes: [emptyHero("h1")],
    story: { meeting: "", likes: "", funny: "" },
    wishes: "",
    scenes: Array.from({ length: SCENE_COUNT }, () => ""),
    dedication: { to: "", from: "", date: "", text: "" },
    consent: false,
  };
}

let state: DraftState | null = null;
const syncError = ref(false);
const configError = ref(false);
const syncing = ref(false);
let draftRef: DraftRef | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncChain: Promise<void> = Promise.resolve();
let dirty = false;
let localVersion = 0;
let serverUpdatedAt = "";
let applyingServer = false;
let ensureRefPromise: Promise<DraftRef> | null = null;
let watchScope: EffectScope | null = null;

export function useBookDraft() {
  const config = useRuntimeConfig();
  const apiBase = (config.public.apiBase as string) || "";
  const { locale } = useI18n();
  const { occasionId, styleId, pageCount, configurationValid, format } = useBookQuery();
  const { csrfToken, refreshMe } = useAuth();
  const route = useRoute();

  function authHeaders(ref: DraftRef) {
    const headers: Record<string, string> = {};
    if (ref.token) headers["x-draft-token"] = ref.token;
    if (csrfToken.value) headers["x-pt-csrf"] = csrfToken.value;
    return headers;
  }

  if (!state) {
    state = defaultState();
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as Partial<DraftState>;
          state = {
            ...defaultState(),
            ...parsed,
            story: { ...defaultState().story, ...parsed.story },
            wishes: typeof parsed.wishes === "string" ? parsed.wishes : defaultState().wishes,
            dedication: { ...defaultState().dedication, ...parsed.dedication },
            heroes: Array.isArray(parsed.heroes) && parsed.heroes.length > 0
              ? parsed.heroes.map((hero) => ({ ...emptyHero(hero.id), ...hero, photos: [] }))
              : defaultState().heroes,
            scenes: Array.isArray(parsed.scenes) && parsed.scenes.length === SCENE_COUNT
              ? parsed.scenes
              : defaultState().scenes,
          };
        }
        const rawRef = localStorage.getItem(REF_KEY);
        if (rawRef) draftRef = JSON.parse(rawRef) as DraftRef;
      } catch {
        state = defaultState();
      }
      state = reactive(state) as DraftState;
      if (draftRef) void hydrate();
      // Отсоединённый scope: watch не должен умирать при размонтировании
      // страницы, в setup которой composable был вызван впервые.
      if (!watchScope) watchScope = effectScope(true);
      watchScope.run(() => {
        watch(state as DraftState, scheduleSync, { deep: true });
        watch([occasionId, styleId, pageCount], () => scheduleSync());
      });
    } else {
      state = reactive(state) as DraftState;
    }
  }

  const draft = state as DraftState;

  function persistCache() {
    try {
      const { heroes, story, wishes, scenes, dedication, consent } = draft;
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        heroes: heroes.map((hero) => ({
          id: hero.id,
          name: hero.name,
          relation: hero.relation,
          appearance: hero.appearance,
        })),
        story,
        wishes,
        scenes,
        dedication,
        consent,
      }));
    } catch {
      // кэш необязателен
    }
  }

  function saveRef(ref: DraftRef) {
    draftRef = ref;
    localStorage.setItem(REF_KEY, JSON.stringify(ref));
  }

  // После привязки к аккаунту guestToken ротируется — дальше работаем по сессии.
  function dropGuestToken() {
    if (!draftRef) return;
    draftRef = { ...draftRef, token: "" };
    localStorage.setItem(REF_KEY, JSON.stringify(draftRef));
  }

  async function hydrate() {
    if (!draftRef) return;
    try {
      const res = await fetch(`${apiBase}/api/drafts/${draftRef.id}`, {
        credentials: "include",
        headers: draftRef.token ? { "x-draft-token": draftRef.token } : {},
      });
      if (!res.ok) {
        if (res.status === 404) localStorage.removeItem(REF_KEY);
        draftRef = null;
        return;
      }
      const { draft: server } = (await res.json()) as { draft: ServerDraft };
      if (dirty) {
        // Есть несохранённые правки: сначала сливаем их на сервер,
        // затем применяем свежее серверное состояние целиком.
        try {
          await pushSync();
          const fresh = await fetch(`${apiBase}/api/drafts/${draftRef.id}`, {
            credentials: "include",
            headers: draftRef.token ? { "x-draft-token": draftRef.token } : {},
          });
          if (fresh.ok) {
            const { draft: latest } = (await fresh.json()) as { draft: ServerDraft };
            applyServer(latest);
            dirty = false;
            syncError.value = false;
            return;
          }
        } catch {
          // офлайн — обновляем только URL фото
        }
        for (const [index, hero] of server.heroes.entries()) {
          const local = draft.heroes[index];
          if (!local) continue;
          for (const [slot, photo] of hero.photos.entries()) {
            const localPhoto = local.photos[slot];
            if (localPhoto && localPhoto.key === photo.key) localPhoto.url = `${apiBase}${photo.url}`;
          }
        }
      } else {
        applyServer(server);
        dirty = false;
      }
      syncError.value = false;
    } catch {
      syncError.value = true;
    }
  }

  type ServerDraft = {
    updatedAt: string;
    story: { meeting: string; likes: string; funny: string };
    wishes?: string;
    scenes: string[];
    dedication: { to: string; from: string; date: string; text: string };
    consent: boolean;
    heroes: Array<{ position: number; name: string; relation: string; appearance: string; photos: Array<{ slot: number; key: string; url: string }> }>;
  };

  function applyServer(server: ServerDraft) {
    applyingServer = true;
    try {
      serverUpdatedAt = server.updatedAt;
      draft.story = { ...server.story };
      if (typeof server.wishes === "string") draft.wishes = server.wishes;
      draft.scenes = server.scenes.length === SCENE_COUNT ? [...server.scenes] : defaultState().scenes;
      draft.dedication = { ...server.dedication };
      draft.consent = server.consent;
      if (server.heroes.length > 0) {
        const localByPosition = new Map(draft.heroes.map((hero, index) => [index, hero.id]));
        draft.heroes = server.heroes.map((hero, index) => ({
          id: localByPosition.get(index) ?? `srv${hero.position}`,
          name: hero.name,
          relation: hero.relation,
          appearance: hero.appearance,
          photos: hero.photos.map((photo) => ({
            id: photo.key,
            key: photo.key,
            url: `${apiBase}${photo.url}`,
            name: photo.key.split("/").pop() ?? "photo",
            size: 0,
            type: "",
          })),
        }));
      }
    } finally {
      applyingServer = false;
    }
  }

  async function createDraftRef(): Promise<DraftRef> {
    if (!configurationValid.value) throw new Error("invalid book configuration");
    if (draftRef) return draftRef;
    // Для авторизованного создания заказа нужен CSRF-токен сессии
    if (!csrfToken.value) await refreshMe();
    const res = await fetch(`${apiBase}/api/drafts`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", ...(csrfToken.value ? { "x-pt-csrf": csrfToken.value } : {}) },
      body: JSON.stringify({
        locale: locale.value,
        occasion: occasionId.value,
        styleId: styleId.value,
        pageCount: pageCount.value,
        productKind: format.value === "print" ? "PRINT" : "DIGITAL",
      }),
    });
    if (!res.ok) throw new Error(`create draft failed: ${res.status}`);
    const data = (await res.json()) as { id: string; token: string; draft: ServerDraft };
    serverUpdatedAt = data.draft.updatedAt;
    saveRef({ id: data.id, token: data.token });
    return draftRef!;
  }

  function ensureRef(): Promise<DraftRef> {
    if (!ensureRefPromise) {
      ensureRefPromise = createDraftRef().finally(() => {
        ensureRefPromise = null;
      });
    }
    return ensureRefPromise;
  }

  function payload() {
    const step = route.path.includes("/create/heroes") ? "heroes"
      : route.path.includes("/create/story") ? "story"
      : route.path.includes("/preview") ? "preview"
      : route.path.includes("/create/style") ? "style"
      : "occasion";
    return {
      locale: locale.value,
      occasion: occasionId.value,
      styleId: styleId.value,
      pageCount: pageCount.value,
      productKind: (format.value === "print" ? "PRINT" : "DIGITAL") as "PRINT" | "DIGITAL",
      ifMatchUpdatedAt: serverUpdatedAt || undefined,
      currentStep: step as "occasion" | "style" | "heroes" | "story" | "preview",
      storyAnswers: { ...draft.story, wishes: draft.wishes },
      scenes: [...draft.scenes],
      dedication: { ...draft.dedication },
      consent: draft.consent,
      heroes: draft.heroes.map((hero, position) => ({
        position,
        name: hero.name,
        description: hero.appearance,
      })),
    };
  }

  function scheduleSync() {
    if (applyingServer) return;
    localVersion += 1;
    dirty = true;
    persistCache();
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => void pushSync(), 800);
  }

  async function refreshServerVersion(ref: DraftRef) {
    const res = await fetch(`${apiBase}/api/drafts/${ref.id}`, {
      credentials: "include",
      headers: authHeaders(ref),
    });
    if (res.ok) {
      const { draft: latest } = (await res.json()) as { draft: ServerDraft };
      serverUpdatedAt = latest.updatedAt;
    }
  }

  async function syncOnce(version: number): Promise<"done" | "retry"> {
    const ref = await ensureRef();
    const res = await fetch(`${apiBase}/api/drafts/${ref.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json", ...authHeaders(ref) },
      body: JSON.stringify(payload()),
    });
    if (res.status === 409) {
      await refreshServerVersion(ref);
      return "retry";
    }
    if (!res.ok) throw new Error(`sync failed: ${res.status}`);
    const { draft: latest } = (await res.json()) as { draft: ServerDraft };
    serverUpdatedAt = latest.updatedAt;
    if (localVersion === version) {
      dirty = false;
      syncError.value = false;
      configError.value = false;
      return "done";
    }
    dirty = true;
    return "retry";
  }

  async function pushSync() {
    syncChain = syncChain.then(async () => {
      if (!configurationValid.value) {
        configError.value = true;
        return;
      }
      syncing.value = true;
      try {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const version = localVersion;
          if ((await syncOnce(version)) === "done") return;
        }
        syncError.value = true;
        dirty = true;
      } catch {
        syncError.value = true;
        dirty = true;
      } finally {
        syncing.value = false;
      }
    });
    return syncChain;
  }

  function addHero() {
    if (draft.heroes.length >= MAX_HEROES) return null;
    const hero = emptyHero(`h${Date.now().toString(36)}`);
    draft.heroes.push(hero);
    return hero;
  }

  function removeHero(id: string) {
    const index = draft.heroes.findIndex((hero) => hero.id === id);
    if (index < 0 || draft.heroes.length <= 1) return false;
    draft.heroes.splice(index, 1);
    return true;
  }

  function heroComplete(hero: HeroDraft) {
    return hero.name.trim().length > 0 && (hero.photos.length > 0 || hero.appearance.trim().length > 0);
  }

  const heroesValid = computed(() => draft.heroes.length > 0 && draft.heroes.every(heroComplete));
  const storyValid = computed(() => draft.wishes.trim().length > 0);

  function validatePhoto(file: File): "type" | "size" | null {
    if (!PHOTO_TYPES.includes(file.type)) return "type";
    if (file.size > MAX_PHOTO_SIZE) return "size";
    return null;
  }

  function heroPosition(heroId: string) {
    return draft.heroes.findIndex((hero) => hero.id === heroId);
  }

  async function addPhoto(heroId: string, file: File): Promise<"type" | "size" | "limit" | "network" | null> {
    const hero = draft.heroes.find((item) => item.id === heroId);
    if (!hero) return null;
    if (hero.photos.length >= PHOTOS_PER_HERO) return "limit";
    const invalid = validatePhoto(file);
    if (invalid) return invalid;
    try {
      const ref = await ensureRef();
      let res = await fetch(`${apiBase}/api/drafts/${ref.id}/photos?position=${heroPosition(heroId)}`, {
        method: "POST",
        credentials: "include",
        headers: { ...authHeaders(ref), "content-type": "application/octet-stream" },
        body: file,
      });
      if (res.status === 409) {
        // Сервер ещё не знает героя — сливаем черновик и повторяем один раз
        await pushSync();
        res = await fetch(`${apiBase}/api/drafts/${ref.id}/photos?position=${heroPosition(heroId)}`, {
          method: "POST",
          credentials: "include",
          headers: { ...authHeaders(ref), "content-type": "application/octet-stream" },
          body: file,
        });
      }
      if (!res.ok) return res.status === 413 ? "size" : res.status === 415 ? "type" : res.status === 409 ? "limit" : "network";
      const { key, url } = (await res.json()) as { key: string; url: string };
      hero.photos.push({ id: key, key, url: `${apiBase}${url}`, name: file.name, size: file.size, type: file.type });
      syncError.value = false;
      return null;
    } catch {
      syncError.value = true;
      return "network";
    }
  }

  async function replacePhoto(heroId: string, photoId: string, file: File): Promise<"type" | "size" | "network" | null> {
    const hero = draft.heroes.find((item) => item.id === heroId);
    const photo = hero?.photos.find((item) => item.id === photoId);
    if (!hero || !photo) return null;
    const invalid = validatePhoto(file);
    if (invalid) return invalid;
    try {
      const ref = await ensureRef();
      const res = await fetch(`${apiBase}/api/drafts/${ref.id}/photos?position=${heroPosition(heroId)}&slot=${hero.photos.indexOf(photo)}`, {
        method: "PUT",
        credentials: "include",
        headers: { ...authHeaders(ref), "content-type": "application/octet-stream" },
        body: file,
      });
      if (!res.ok) return res.status === 413 ? "size" : res.status === 415 ? "type" : "network";
      const { key, url } = (await res.json()) as { key: string; url: string };
      photo.id = key;
      photo.key = key;
      photo.url = `${apiBase}${url}`;
      photo.name = file.name;
      photo.size = file.size;
      photo.type = file.type;
      syncError.value = false;
      return null;
    } catch {
      syncError.value = true;
      return "network";
    }
  }

  async function removePhoto(heroId: string, photoId: string) {
    const hero = draft.heroes.find((item) => item.id === heroId);
    const index = hero?.photos.findIndex((photo) => photo.id === photoId) ?? -1;
    if (!hero || index < 0) return;
    try {
      const ref = await ensureRef();
      const res = await fetch(`${apiBase}/api/drafts/${ref.id}/photos`, {
        method: "DELETE",
        credentials: "include",
        headers: { "content-type": "application/json", ...authHeaders(ref) },
        body: JSON.stringify({ position: heroPosition(heroId), slot: index }),
      });
      if (!res.ok) throw new Error(`delete failed: ${res.status}`);
      hero.photos.splice(index, 1);
      syncError.value = false;
    } catch {
      syncError.value = true;
    }
  }

  async function checkout(productKind: "PRINT" | "DIGITAL") {
    await refreshMe();
    const ref = await ensureRef();
    const res = await fetch(`${apiBase}/api/orders/${ref.id}/checkout`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", ...authHeaders(ref) },
      body: JSON.stringify({ productKind }),
    });
    const data = await res.json() as { confirmationUrl?: string; error?: string };
    if (!res.ok || !data.confirmationUrl) throw new Error(data.error ?? "checkout failed");
    return data.confirmationUrl;
  }

  async function startPreview(captchaToken?: string) {
    const ref = await ensureRef();
    const body: Record<string, string> = {};
    if (captchaToken) body.captchaToken = captchaToken;
    const res = await fetch(`${apiBase}/api/drafts/${ref.id}/preview`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", ...authHeaders(ref) },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({})) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? "preview_start_failed");
    return true;
  }

  type PreviewStatus = {
    status: "not_started" | "queued" | "cover" | "page" | "ready" | "error";
    revision: number;
    provider?: "test" | "live";
    coverUrl: string | null;
    pageUrl: string | null;
  };

  async function fetchPreview(): Promise<PreviewStatus | null> {
    if (!draftRef) return null;
    try {
      const res = await fetch(`${apiBase}/api/drafts/${draftRef.id}/preview`, {
        credentials: "include",
        headers: draftRef.token ? { "x-draft-token": draftRef.token } : {},
      });
      if (!res.ok) return null;
      const data = (await res.json()) as PreviewStatus;
      return {
        ...data,
        coverUrl: data.coverUrl ? `${apiBase}${data.coverUrl}` : null,
        pageUrl: data.pageUrl ? `${apiBase}${data.pageUrl}` : null,
      };
    } catch {
      return null;
    }
  }

  const refreshAttempted = new Set<string>();

  // Обновление URL только при реальном 404 (истёкшая подпись/удалённый файл).
  // Decode error битого файла не должен запускать гидратацию — иначе она
  // затирает свежие несинхронизированные данные и зацикливается.
  async function refreshPhoto(photoId: string) {
    if (refreshAttempted.has(photoId)) return;
    refreshAttempted.add(photoId);
    const url = photoUrl(photoId);
    if (!url) return;
    try {
      const res = await fetch(url, { method: "HEAD" });
      if (res.status === 404) void hydrate();
    } catch {
      // сеть недоступна — оставляем как есть
    }
  }

  function photoUrl(photoId: string) {
    for (const hero of draft.heroes) {
      const photo = hero.photos.find((item) => item.id === photoId);
      if (photo) return photo.url;
    }
    return "";
  }

  return {
    draft,
    syncError,
    configError,
    syncing,
    isDirty: computed(() => dirty),
    addHero,
    removeHero,
    heroComplete,
    heroesValid,
    storyValid,
    addPhoto,
    replacePhoto,
    removePhoto,
    photoUrl,
    refresh: hydrate,
    refreshPhoto,
    dropGuestToken,
    checkout,
    startPreview,
    fetchPreview,
  };
}
