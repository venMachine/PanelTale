<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { useBookDraft } from "~/composables/useBookDraft";

type StoryStatus =
  | "idle"
  | "checking_model"
  | "writing_story"
  | "building_panels"
  | "saving"
  | "story_ready"
  | "story_error"
  | "story_stale";

const { t } = useI18n();
const { bookPath, occasionId, styleId } = useBookQuery();
const { draft, syncError } = useBookDraft();
const { csrfToken } = useAuth();
const config = useRuntimeConfig();
const apiBase = (config.public.apiBase as string) || "";

const status = ref<StoryStatus>("idle");
const attempts = ref(0);
const title = ref("");
const logline = ref("");
const errorText = ref("");
const polling = ref(false);
let pollTimer: ReturnType<typeof setTimeout> | null = null;

const MAX_ATTEMPTS = 3;

const occasionImage = computed(() => `occasion-${occasionId.value}`);
const styleImage = computed(() => `stylecover-${styleId.value}`);
const backPath = computed(() => bookPath("/create/heroes"));
const nextPath = computed(() => bookPath("/preview"));

const canGenerate = computed(() => draft.wishes.trim().length > 0 && !polling.value && attempts.value < MAX_ATTEMPTS);
const canProceed = computed(() => status.value === "story_ready");
const attemptsLeft = computed(() => MAX_ATTEMPTS - attempts.value);

const progressSteps: StoryStatus[] = ["checking_model", "writing_story", "building_panels", "saving"];
const currentProgressIndex = computed(() => {
  const idx = progressSteps.indexOf(status.value);
  return idx >= 0 ? idx : -1;
});

useHead({ title: () => `${t("create.story.title")} | PanelTale` });

function authHeaders() {
  return csrfToken.value ? { "x-pt-csrf": csrfToken.value } : {};
}

function draftHeaders() {
  const raw = localStorage.getItem("pt_draft_ref");
  if (!raw) return {};
  try {
    const ref = JSON.parse(raw) as { token: string };
    return ref.token ? { "x-draft-token": ref.token } : {};
  } catch {
    return {};
  }
}

function getDraftRef(): { id: string; token: string } | null {
  const raw = localStorage.getItem("pt_draft_ref");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { id: string; token: string };
  } catch {
    return null;
  }
}

async function startGeneration() {
  if (!canGenerate.value) return;
  const ref = getDraftRef();
  if (!ref) {
    errorText.value = t("create.story.errors.noDraft");
    return;
  }

  errorText.value = "";
  status.value = "checking_model";
  polling.value = true;
  attempts.value += 1;

  try {
    const res = await fetch(`${apiBase}/api/drafts/${ref.id}/story/generate`, {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json",
        ...authHeaders(),
        ...draftHeaders(),
      },
      body: JSON.stringify({ wishes: draft.wishes }),
    });

    if (!res.ok) {
      status.value = "story_error";
      errorText.value = t("create.story.errors.generateFailed", { status: res.status });
      polling.value = false;
      return;
    }

    void pollStatus(ref.id);
  } catch {
    status.value = "story_error";
    errorText.value = t("create.story.errors.network");
    polling.value = false;
  }
}

async function pollStatus(draftId: string) {
  const ref = getDraftRef();
  if (!ref) return;

  const headers: Record<string, string> = {
    ...authHeaders(),
    ...draftHeaders(),
  };

  async function tick() {
    try {
      const res = await fetch(`${apiBase}/api/drafts/${draftId}/story`, {
        credentials: "include",
        headers,
      });

      if (!res.ok) {
        if (res.status === 404) {
          pollTimer = setTimeout(tick, 2000);
          return;
        }
        status.value = "story_error";
        errorText.value = t("create.story.errors.pollFailed");
        polling.value = false;
        return;
      }

      const data = (await res.json()) as {
        status: StoryStatus;
        title?: string;
        logline?: string;
        error?: string;
      };

      if (data.status === "story_ready") {
        status.value = "story_ready";
        title.value = data.title || "";
        logline.value = data.logline || "";
        polling.value = false;
        return;
      }

      if (data.status === "story_error") {
        status.value = "story_error";
        errorText.value = data.error || t("create.story.errors.generateFailed", { status: "error" });
        polling.value = false;
        return;
      }

      if (["checking_model", "writing_story", "building_panels", "saving"].includes(data.status)) {
        status.value = data.status;
        pollTimer = setTimeout(tick, 1500);
        return;
      }

      pollTimer = setTimeout(tick, 2000);
    } catch {
      status.value = "story_error";
      errorText.value = t("create.story.errors.network");
      polling.value = false;
    }
  }

  await tick();
}

function restoreFromStatus() {
  const ref = getDraftRef();
  if (!ref) return;

  const headers: Record<string, string> = {
    ...authHeaders(),
    ...draftHeaders(),
  };

  fetch(`${apiBase}/api/drafts/${ref.id}/story`, {
    credentials: "include",
    headers,
  })
    .then((res) => {
      if (!res.ok) return null;
      return res.json() as Promise<{
        status: StoryStatus;
        title?: string;
        logline?: string;
      }>;
    })
    .then((data) => {
      if (!data) return;
      if (data.status === "story_ready") {
        status.value = "story_ready";
        title.value = data.title || "";
        logline.value = data.logline || "";
      } else if (data.status === "story_stale") {
        status.value = "story_stale";
        errorText.value = t("create.story.errors.stale");
        polling.value = false;
      } else if (["checking_model", "writing_story", "building_panels", "saving"].includes(data.status)) {
        status.value = data.status;
        polling.value = true;
        void pollStatus(ref.id);
      }
    })
    .catch(() => {
      // silent
    });
}

onMounted(() => {
  restoreFromStatus();
});

onBeforeUnmount(() => {
  if (pollTimer) clearTimeout(pollTimer);
});
</script>

<template>
  <WizardShell
    world
    current="story"
    :title="t('create.story.title')"
    :lead="t('create.story.lead')"
    :back-to="backPath"
    :next-to="canProceed ? nextPath : ''"
    :next-label="t('create.story.next')"
    :next-disabled="!canProceed"
  >
    <div class="story-scene">
      
      <div class="story-visual">
        <img src="/img/figma/story-book.png" :alt="t('create.story.title')" />
      </div>

      <section class="story-manuscript" :aria-label="t('create.story.wishesLabel')">
        <div class="story-wishes">
          <label for="story-wishes" class="story-wishes__label">{{ t("create.story.wishes") }}</label>
          <textarea
            id="story-wishes"
            v-model="draft.wishes"
            class="story-wishes__input"
            :placeholder="t('create.story.wishesPlaceholder')"
            :disabled="polling"
            rows="5"
          />
        </div>

        <div class="story-actions">
          <button
            type="button"
            class="story-generate"
            :disabled="!canGenerate"
            @click="startGeneration"
          >
            <AppIcon name="sparkle" :size="12" />{{ t("create.story.generate") }}
          </button>
          <p v-if="attempts > 0 && attempts < MAX_ATTEMPTS" class="story-attempts">
            {{ t("create.story.attemptsLeft", { count: attemptsLeft }) }}
          </p>
          <p v-if="attempts >= MAX_ATTEMPTS && status !== 'story_ready'" class="story-attempts story-attempts--error">
            {{ t("create.story.errors.maxAttempts") }}
          </p>
        </div>

        <div v-if="polling || status === 'story_ready'" class="story-progress" aria-live="polite">
          <div class="story-progress__steps">
            <div
              v-for="(step, index) in progressSteps"
              :key="step"
              class="story-progress__step"
              :class="{
                'story-progress__step--active': currentProgressIndex === index,
                'story-progress__step--done': status === 'story_ready' || currentProgressIndex > index,
              }"
            >
              <span class="story-progress__dot" />
              <span class="story-progress__label">{{ t(`create.story.progress.${step}`) }}</span>
            </div>
          </div>
        </div>

        <div v-if="status === 'story_ready' && title" class="story-result">
          <h3 class="story-result__title">{{ title }}</h3>
          <p v-if="logline" class="story-result__logline">{{ logline }}</p>
        </div>

        <p v-if="errorText" class="story-error" aria-live="polite">{{ errorText }}</p>
        <p v-else-if="syncError && !polling" class="story-error" aria-live="polite">{{ t("create.story.errors.network") }}</p>
      </section>
    </div>
  </WizardShell>
</template>

<style scoped>
.story-scene {
  position: relative;
  height: 755px;
  display: grid;
  grid-template-columns: 480px minmax(0, 768px);
  gap: 64px;
  align-items: start;
  padding: 0;
  overflow: visible;
  border: 0;
  background: var(--ink);
}
.story-visual {
  position: relative;
  grid-column: 1;
  width: 416px;
  height: 276px;
  margin-top: 192px;
  border: 0;
  background: var(--ink);
}
.story-visual::after {
  content: "";
  position: absolute;
  top: 16px;
  left: 16px;
  width: 400px;
  height: 260px;
  border: 1px solid rgb(243 234 219 / 0.2);
}
.story-visual :deep(img) {
  position: relative;
  z-index: 1;
  display: block;
  width: 400px;
  height: 260px;
  object-fit: fill;
}
.story-manuscript {
  grid-column: 2;
  height: 698px;
  position: relative;
  z-index: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: var(--paper);
  color: var(--ink);
  box-shadow: none;
}
.story-wishes {
  position: absolute;
  top: 40px;
  left: 44px;
  display: block;
  width: 680px;
}
.story-wishes__label {
  display: block;
  height: 24px;
  color: var(--ink);
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 12px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 2px;
  text-transform: uppercase;
}
.story-wishes__input {
  width: 100%;
  min-width: 0;
  height: 120px;
  min-height: 0;
  margin-top: 24px;
  padding: 12px 18px;
  border: 1px solid rgb(27 31 54 / 0.2);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
  resize: none;
  transition: border-color 160ms ease, background-color 160ms ease;
}
.story-wishes__input:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(255 253 248 / 0.6);
}
.story-wishes__input::placeholder {
  font: 400 14px/1.5 "PanelTale Liter", "Noto Sans SC", sans-serif;
  color: var(--ink-soft);
  opacity: 0.8;
}
.story-wishes__input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.story-actions {
  position: absolute;
  top: 232px;
  left: 44px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  margin: 0;
}
.story-generate {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 178px;
  height: 56px;
  min-height: 0;
  min-width: 0;
  padding: 0 16px;
  border: 0;
  border-radius: 0;
  background: var(--ink);
  color: var(--paper);
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
  cursor: pointer;
  transition: background-color 160ms ease, transform 160ms ease, box-shadow 160ms ease;
}
.story-generate:hover:not(:disabled) {
  background: var(--ink-soft);
  transform: translate(-1px, -1px);
  box-shadow: 3px 3px 0 rgb(28 27 46 / 0.3);
}
.story-generate:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.story-attempts {
  color: var(--ink-soft);
  font-size: 0.875rem;
}
.story-attempts--error {
  color: var(--vermilion);
  font-weight: 600;
}
.story-progress {
  position: absolute;
  top: 312px;
  left: 44px;
  width: 680px;
  height: 156px;
  margin: 0;
  padding-top: 24px;
  border-top: 1px solid rgb(27 31 54 / 0.2);
}
.story-progress__steps {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.story-progress__step {
  display: flex;
  align-items: center;
  gap: var(--s3);
  color: var(--ink-soft);
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
  transition: color 200ms ease;
}
.story-progress__dot {
  width: 8px;
  height: 8px;
  flex: 0 0 8px;
  border: 0;
  border-radius: 0;
  transition: border-color 200ms ease, background-color 200ms ease;
}
.story-progress__step--active {
  color: var(--ink);
  font-weight: 600;
}
.story-progress__step--active .story-progress__dot {
  border-color: var(--vermilion);
  background: var(--vermilion);
  animation: story-pulse 1.2s ease-in-out infinite;
}
.story-progress__step--done {
  color: var(--ink);
}
.story-progress__step--done .story-progress__dot {
  border-color: var(--ink);
  background: var(--ink);
}
.story-result {
  position: absolute;
  top: 492px;
  left: 44px;
  width: 680px;
  height: 118px;
  margin: 0;
  padding: 20px 24px;
  border: 1px solid rgb(27 31 54 / 0.2);
  background: transparent;
}
.story-result__title {
  margin: 0;
  font-family: "PanelTale Garamond", "Noto Serif SC", serif;
  font-size: 24px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
}
.story-result__logline {
  margin: 12px 0 0;
  color: var(--ink-soft);
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 14px;
  line-height: 24px;
}
.story-error {
  position: absolute;
  top: 634px;
  left: 44px;
  margin: 0;
  color: var(--vermilion);
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
}
.story-error::before {
  content: "";
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 10px;
  background: var(--vermilion);
}
@keyframes story-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
@media (max-width: 1200px) {
  .story-scene {
    grid-template-columns: minmax(280px, 0.4fr) minmax(0, 1fr);
    gap: 40px;
    padding: 0 40px;
  }
  .story-visual {
    width: 100%;
    max-width: 416px;
    margin-top: 48px;
  }
  .story-wishes,
  .story-progress,
  .story-result,
  .story-actions,
  .story-error {
    left: 32px;
    right: 32px;
    width: auto;
  }
}
@media (max-width: 760px) {
  .story-scene {
    height: auto;
    min-height: 0;
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 0 20px 24px;
  }
  .story-visual {
    display: none;
  }
  .story-manuscript {
    height: auto;
  }
  .story-manuscript {
    grid-column: auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin-inline: 0;
    padding: 20px;
    box-shadow: none;
  }
  .story-wishes,
  .story-actions,
  .story-progress,
  .story-result,
  .story-error {
    position: static;
    width: 100%;
    height: auto;
    margin: 0;
  }
  .story-wishes__input {
    margin-top: 12px;
  }
  .story-wishes__input {
    min-height: 100px;
    font-size: 1rem;
  }
  .story-generate {
    width: 100%;
  }
}
@media (min-width: 1280px) and (max-height: 1200px) {
  .story-scene {
    flex: 1;
    min-height: 0;
    height: auto;
  }
  .story-manuscript {
    height: 100%;
  }
  .story-wishes {
    top: 24px;
    right: 32px;
    left: 32px;
    width: auto;
  }
  .story-wishes__input {
    height: 88px;
    margin-top: 12px;
  }
  .story-actions {
    top: 164px;
    left: 32px;
  }
  .story-generate {
    height: 44px;
  }
  .story-progress {
    top: 228px;
    right: 32px;
    left: 32px;
    width: auto;
    height: 140px;
    padding-top: 16px;
  }
  .story-progress__steps {
    gap: 8px;
  }
  .story-result {
    top: 380px;
    right: 32px;
    left: 32px;
    width: auto;
    height: 88px;
    padding: 12px 16px;
  }
  .story-result__logline {
    margin-top: 8px;
  }
  .story-error {
    top: 470px;
    left: 32px;
  }
}
</style>
