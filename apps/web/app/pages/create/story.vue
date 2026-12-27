<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { clearStoredBookDraft, useBookDraft } from "~/composables/useBookDraft";
import { createStoryPollingController, shouldShowAttemptRecovery, type StoryStatus } from "~/composables/useStoryPolling";

const { t } = useI18n();
const localePath = useLocalePath();
const { bookPath } = useBookQuery();
const { draft, syncError } = useBookDraft();
const { csrfToken } = useAuth();
const config = useRuntimeConfig();
const apiBase = (config.public.apiBase as string) || "";

const backPath = computed(() => bookPath("/create/heroes"));
const nextPath = computed(() => bookPath("/preview"));
const localError = ref("");

function authHeaders(): Record<string, string> {
  return csrfToken.value ? { "x-pt-csrf": csrfToken.value } : {};
}

function draftHeaders(): Record<string, string> {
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

const storyPolling = createStoryPollingController({
  draftId: "",
  getDraftId: () => getDraftRef()?.id ?? "",
  apiBase,
  getHeaders: () => ({ ...authHeaders(), ...draftHeaders() }),
  getWishes: () => draft.wishes,
  translate: (key, params) => params ? t(`create.story.errors.${key}`, params) : t(`create.story.errors.${key}`),
});

const status = computed(() => storyPolling.state.status);
const title = computed(() => storyPolling.state.title);
const logline = computed(() => storyPolling.state.logline);
const polling = computed(() => storyPolling.state.polling);
const errorText = computed(() => localError.value || storyPolling.state.errorText);
const canGenerate = storyPolling.canGenerate;
const attemptsExhausted = storyPolling.attemptsExhausted;
const maxAttemptsMessage = computed(() => t("create.story.errors.maxAttempts"));
const showAttemptLimit = computed(() => shouldShowAttemptRecovery(status.value, polling.value, attemptsExhausted.value) && errorText.value !== maxAttemptsMessage.value);
const showNewDraft = computed(() => shouldShowAttemptRecovery(status.value, polling.value, attemptsExhausted.value));
const canProceed = computed(() => status.value === "story_ready");

const progressSteps: StoryStatus[] = ["checking_model", "writing_story", "building_panels", "saving"];
const currentProgressIndex = computed(() => {
  if (status.value === "queued") return 0;
  const idx = progressSteps.indexOf(status.value);
  return idx >= 0 ? idx : -1;
});

useHead({ title: () => `${t("create.story.title")} | PanelTale` });

async function startGeneration() {
  localError.value = "";
  if (!getDraftRef()) {
    localError.value = t("create.story.errors.noDraft");
    return;
  }
  await storyPolling.startGeneration();
}

function startNewDraft() {
  storyPolling.stop();
  clearStoredBookDraft(localStorage);
  window.location.assign(localePath("/create/occasion"));
}

onMounted(async () => {
  if (getDraftRef()) await storyPolling.restore();
});

onBeforeUnmount(() => {
  storyPolling.stop();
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
          <button
            v-if="showNewDraft"
            type="button"
            class="story-generate story-new-draft"
            @click="startNewDraft"
          >
            {{ t("create.story.newDraft") }}
          </button>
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
        <p v-if="showAttemptLimit" class="story-error" aria-live="polite">{{ maxAttemptsMessage }}</p>
      </section>
    </div>
  </WizardShell>
</template>

<style scoped>
.story-scene {
  position: relative;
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
  position: relative;
  z-index: 1;
  min-width: 0;
  padding: 40px 44px;
  border: 0;
  background: var(--paper);
  color: var(--ink);
  box-shadow: none;
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.story-wishes {
  display: block;
  width: 100%;
}
.story-wishes__label {
  display: block;
  height: 24px;
  color: var(--ink);
  font-family: var(--font-text);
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
  font-family: var(--font-text);
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
  resize: none;
  transition: border-color 160ms ease, background-color 160ms ease;
  box-sizing: border-box;
}
.story-wishes__input:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(255 253 248 / 0.6);
}
.story-wishes__input::placeholder {
  font: 400 14px/1.5 var(--font-text);
  color: var(--ink-soft);
  opacity: 0.8;
}
.story-wishes__input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.story-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  margin: 0;
  width: 100%;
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
  font-family: var(--font-text);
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
  margin: 0;
  padding-top: 24px;
  border-top: 1px solid rgb(27 31 54 / 0.2);
  width: 100%;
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
  font-family: var(--font-text);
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
  margin: 0;
  padding: 20px 24px;
  border: 1px solid rgb(27 31 54 / 0.2);
  background: transparent;
  width: 100%;
  box-sizing: border-box;
}
.story-result__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 400;
  line-height: 1.3;
  letter-spacing: 0;
  overflow-wrap: break-word;
}
.story-result__logline {
  margin: 12px 0 0;
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: break-word;
}
.story-error {
  margin: 0;
  color: var(--vermilion);
  font-family: var(--font-text);
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
  width: 100%;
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
  .story-manuscript {
    padding: 32px;
  }
}
@media (max-width: 760px) {
  .story-scene {
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 0 20px 24px;
  }
  .story-visual {
    display: none;
  }
  .story-manuscript {
    grid-column: auto;
    padding: 20px;
    gap: 20px;
  }
  .story-wishes__input {
    margin-top: 12px;
    min-height: 100px;
    font-size: 1rem;
  }
  .story-generate {
    width: 100%;
  }
}
.story-scene { position: relative; display: grid; grid-template-columns: 5fr 7fr; gap: var(--s6); align-items: stretch; padding: 0; background: transparent; }
.story-visual { width: 100%; height: auto; min-height: 360px; margin: 0; overflow: hidden; background: var(--paper-deep); clip-path: polygon(0 0, 92% 0, 100% 8%, 100% 100%, 0 100%); }
.story-visual::after { display: none; }
.story-visual :deep(img) { width: 100%; height: 100%; object-fit: cover; }
.story-manuscript { grid-column: 2; min-width: 0; display: flex; flex-direction: column; gap: var(--s5); padding: var(--s6); background: var(--paper); color: var(--ink); clip-path: polygon(0 0, 96% 0, 100% 6%, 100% 100%, 0 100%); }
.story-wishes__label { height: auto; font-family: var(--font-text); font-size: 0.75rem; font-weight: 500; letter-spacing: 0.12em; }
.story-wishes__input { height: 180px; margin-top: var(--s3); padding: var(--s4); border: 1px solid var(--line); background: var(--field); font-family: var(--font-text); font-size: 1rem; line-height: 1.6; resize: vertical; }
.story-wishes__input:focus-visible { outline: 3px solid var(--halftone); outline-offset: 2px; border-color: var(--halftone); }
.story-wishes__input::placeholder { font: 400 0.9375rem/1.6 var(--font-text); }
.story-actions { gap: var(--s3); }
.story-generate { width: auto; min-width: 190px; min-height: 52px; height: 52px; padding: 0 var(--s5); background: var(--vermilion); color: var(--ink); font-family: var(--font-text); font-size: 0.9375rem; font-weight: 600; clip-path: var(--cut-corner); }
.story-generate:hover:not(:disabled) { background: var(--halftone); color: var(--paper); transform: translateY(-2px); box-shadow: none; }
.story-generate:disabled { opacity: 1; background: #d2cec4; color: #615e56; }
.story-new-draft { background: transparent; border: 1px solid var(--ink); color: var(--ink); }
.story-progress { padding-top: var(--s4); border-color: var(--line); }
.story-progress__step { min-height: 36px; font-family: var(--font-text); }
.story-progress__step--done .story-progress__dot { background: var(--success); }
.story-result { padding: var(--s4); border-color: var(--line); border-left: 5px solid var(--success); }
.story-result__title { font-family: var(--font-display); font-size: 1.75rem; text-transform: uppercase; }
.story-result__logline { font-family: var(--font-text); }
.story-error { font-family: var(--font-text); line-height: 1.5; }
@media (max-width: 1000px) {
  .story-scene { grid-template-columns: 2fr 3fr; gap: var(--s4); padding: 0; }
  .story-manuscript { padding: var(--s5); }
}
@media (max-width: 760px) {
  .story-scene { display: flex; flex-direction: column; gap: var(--s4); padding: 0; }
  .story-manuscript { order: 1; padding: var(--s4); gap: var(--s4); }
  .story-visual { order: 2; display: block; min-height: 0; height: 210px; }
  .story-wishes__input { height: 150px; margin-top: var(--s2); }
  .story-generate { width: 100%; }
}
@media (min-width: 1024px) and (max-height: 800px) {
  .story-manuscript { gap: var(--s3); padding: var(--s4); }
  .story-wishes__input { height: 140px; }
}
</style>
