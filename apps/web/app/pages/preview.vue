<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";
import { formatRetailPrice, getRetailPrice } from "~/data/pricing";
import { previewStartErrorKey } from "~/composables/useBookDraft";

const { t, locale } = useI18n();
const localePath = useLocalePath();
const route = useRoute();
const router = useRouter();
const { occasionId, styleId, pageCount, format, printAvailable } = useBookQuery();
const selectedFormat = ref<"print" | "digital">(format.value);
const formatOptions = computed<Array<"print" | "digital">>(() => (printAvailable.value ? ["print", "digital"] : ["digital"]));
const previewStarting = ref(false);
const bookSpread = ref<HTMLElement | null>(null);
const formatButtons = ref<HTMLButtonElement[]>([]);
const selectedStyle = computed(() => STYLES.find((style) => style.id === styleId.value) ?? STYLES[0]!);
const occasionImage = computed(() => `occasion-${occasionId.value}`);
const backPath = computed(() => localePath("/account"));
const { startPreview, fetchPreview, checkout } = useBookDraft();
const checkoutPending = ref(false);
const checkoutError = ref("");
const previewStartError = ref("");
const coverZoomOpen = ref(false);
const coverZoomTrigger = ref<HTMLButtonElement | null>(null);
let previousBodyOverflow = "";
const previewState = ref<{ status: "not_started" | "queued" | "cover" | "page" | "ready" | "error"; coverUrl: string | null; pageUrl: string | null; provider?: "test" | "live" }>({
  status: "not_started",
  coverUrl: null,
  pageUrl: null,
});
const previewReady = computed(() => previewState.value.status === "ready");
const previewPending = computed(() => ["queued", "cover", "page"].includes(previewState.value.status));
const previewStatusText = computed(() =>
  previewState.value.status === "ready" && previewState.value.provider === "live"
    ? t("create.preview.genStatus.readyLive")
    : t(`create.preview.genStatus.${previewState.value.status}`),
);
let previewPoll: ReturnType<typeof setInterval> | null = null;
const selectedPrice = computed(() => priceLabel(selectedFormat.value));
const priceLabel = (value: "print" | "digital") =>
  formatRetailPrice(getRetailPrice(styleId.value, pageCount.value, value), locale.value);

watch(format, (value) => {
  selectedFormat.value = value;
});
let bookAnimations: Array<{ kill: () => void; progress: (value: number) => unknown }> = [];

useHead({ title: () => `${t("create.preview.title")} | PanelTale` });

function finishBookAnimation() {
  for (const animation of bookAnimations) {
    animation.progress(1);
    animation.kill();
  }
  bookAnimations = [];
}

onMounted(async () => {
  document.addEventListener("visibilitychange", finishBookAnimation);
  window.addEventListener("focus", finishBookAnimation);
  if (!bookSpread.value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { gsap } = await import("gsap");
  const cover = bookSpread.value.querySelector(".book-page--cover");
  bookAnimations = [
    gsap.fromTo(cover, { opacity: 0, rotationY: -22, x: -22 }, { opacity: 1, rotationY: 0, x: 0, duration: 0.72, ease: "power3.out", clearProps: "transform,opacity" }),
  ];
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", finishBookAnimation);
  window.removeEventListener("focus", finishBookAnimation);
  finishBookAnimation();
  if (previewPoll) clearInterval(previewPoll);
  document.removeEventListener("keydown", onCoverZoomKeydown);
  if (coverZoomOpen.value) document.body.style.overflow = previousBodyOverflow;
});

async function updatePreview() {
  const state = await fetchPreview();
  if (state) previewState.value = state;
  if ((state?.status === "ready" || state?.status === "error") && previewPoll) {
    clearInterval(previewPoll);
    previewPoll = null;
  }
  return state;
}

function startPreviewPolling() {
  if (!previewPoll) previewPoll = setInterval(updatePreview, 3000);
}

onMounted(async () => {
  // Cover generation is started only by regeneratePreview (explicit button click).
  await updatePreview();
  if (previewPending.value) startPreviewPolling();
});

function onCoverZoomKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") closeCoverZoom();
}

function openCoverZoom() {
  if (!previewReady.value || !previewState.value.coverUrl || coverZoomOpen.value) return;
  previousBodyOverflow = document.body.style.overflow;
  coverZoomOpen.value = true;
  document.body.style.overflow = "hidden";
  document.addEventListener("keydown", onCoverZoomKeydown);
}

function closeCoverZoom() {
  if (!coverZoomOpen.value) return;
  coverZoomOpen.value = false;
  document.body.style.overflow = previousBodyOverflow;
  document.removeEventListener("keydown", onCoverZoomKeydown);
  void nextTick(() => coverZoomTrigger.value?.focus());
}

async function onCheckout() {
  if (!previewReady.value || checkoutPending.value) return;
  checkoutPending.value = true;
  checkoutError.value = "";
  try {
    window.location.href = await checkout(selectedFormat.value === "print" ? "PRINT" : "DIGITAL");
  } catch (error) {
    checkoutError.value = error instanceof Error ? error.message : "checkout failed";
  } finally {
    checkoutPending.value = false;
  }
}

function selectFormat(value: "print" | "digital") {
  if (value === "print" && !printAvailable.value) return;
  selectedFormat.value = value;
  router.replace({ query: { ...route.query, f: value } });
}

async function regeneratePreview() {
  if (previewStarting.value || previewPending.value || previewReady.value) return;
  previewStarting.value = true;
  previewStartError.value = "";
  try {
    await startPreview();
    previewState.value = { ...previewState.value, status: "cover" };
    await updatePreview();
    if (previewPending.value) startPreviewPolling();
  } catch (error) {
    previewStartError.value = t(`create.preview.genStatus.${previewStartErrorKey(error)}`);
  } finally {
    previewStarting.value = false;
  }
}

function onFormatKeydown(event: KeyboardEvent) {
  if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  selectFormat(selectedFormat.value === "print" ? "digital" : "print");
  nextTick(() => formatButtons.value[selectedFormat.value === "print" ? 0 : 1]?.focus());
}
</script>

<template>
  <WizardShell
    world
    class="preview-wizard"
    current="preview"
    :title="t('create.preview.title')"
    :lead="''"
    :back-to="backPath"
    hide-nav
  >
    <div class="preview-scene">
      <div class="book-column">
        <section class="book-stage" :aria-label="t('create.preview.spreadLabel')">
          <p class="book-stage__caption">{{ t("create.preview.firstSpread") }}</p>
          <div class="book-labels" aria-hidden="true">
            <span>{{ t("create.preview.cover") }}</span>
          </div>
          <div ref="bookSpread" class="book-spread">
            <div class="book-page book-page--cover">
              <button
                v-if="previewReady && previewState.coverUrl"
                ref="coverZoomTrigger"
                type="button"
                class="cover-zoom-trigger"
                :aria-label="t('create.preview.zoomOpen')"
                @click="openCoverZoom"
              >
                <img
                  class="real-preview-backdrop"
                  :src="previewState.coverUrl"
                  alt=""
                  aria-hidden="true"
                  referrerpolicy="no-referrer"
                />
                <img
                  class="real-preview"
                  :src="previewState.coverUrl"
                  :alt="t('create.preview.coverAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
                  referrerpolicy="no-referrer"
                />
              </button>
              <AppPicture
                v-else
                class="cover__picture"
                :name="selectedStyle.image"
                :widths="[320, 640]"
                :width="640"
                :height="954"
                sizes="720px"
                :alt="t('create.preview.coverAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
                eager
              />
            </div>
          </div>
          <UiButton variant="secondary" class="regen" :disabled="previewStarting || previewPending || previewReady" @click="regeneratePreview"><AppIcon name="sparkle" :size="12" />{{ t("create.preview.regen") }}</UiButton>
          <div class="locked-leaves" :aria-label="t('create.preview.lockedLabel')">
            <div class="locked-leaves__title">
              <AppIcon name="lock" :size="22" />
              <p>{{ t("create.preview.lockedText") }}</p>
            </div>
          </div>
        </section>
        <p
          v-if="previewStarting || previewPending || previewState.status === 'error' || previewStartError"
          class="preview-feedback"
          role="status"
          aria-live="polite"
        >{{ previewStartError || previewStatusText }}</p>
      </div>

      <aside class="order-sheet" aria-labelledby="format-title">
        <p class="order-sheet__caption">{{ t("create.preview.orderCaption") }}</p>
        <p class="order-sheet__config">{{ t("prices.selection", { style: t(`styles.items.${selectedStyle.id}.name`), pages: pageCount }) }}</p>
        <h2 id="format-title">{{ t("create.preview.format") }}</h2>
        <div class="formats" role="radiogroup" :aria-label="t('create.preview.format')" @keydown="onFormatKeydown">
          <button
            v-for="format in formatOptions"
            :key="format"
            ref="formatButtons"
            type="button"
            class="format-option"
            :class="{ 'format-option--selected': selectedFormat === format }"
            role="radio"
            :aria-checked="selectedFormat === format"
            :tabindex="selectedFormat === format ? 0 : -1"
            @click="selectFormat(format)"
          >
            <span class="format-option__heading">
              <span class="format-option__marker" aria-hidden="true"><AppIcon name="check" :size="15" /></span>
              <strong>{{ t(`prices.${format}.title`) }}</strong>
              <span class="format-option__price">{{ priceLabel(format) }}</span>
            </span>
            <span class="format-option__list">
              <span v-if="format === 'print'"><AppIcon name="book" :size="17" />{{ t("prices.print.format") }}</span>
              <span v-if="format === 'print'"><AppIcon name="delivery" :size="17" />{{ t("prices.print.delivery") }}</span>
              <span v-if="format === 'print'"><AppIcon name="pdf" :size="17" />{{ t("prices.print.digital") }}</span>
              <span v-if="format === 'digital'"><AppIcon name="book" :size="17" />{{ t("prices.digital.format") }}</span>
              <span v-if="format === 'digital'"><AppIcon name="pdf" :size="17" />{{ t("prices.digital.pdf") }}</span>
              <span v-if="format === 'digital'"><AppIcon name="check" :size="17" />{{ t("prices.digital.online") }}</span>
            </span>
          </button>
        </div>

        <UiButton block class="pay" :disabled="!previewReady || checkoutPending" @click="onCheckout"><AppIcon name="sparkle" :size="12" />{{ checkoutPending ? t("create.preview.checkoutPending") : t("create.preview.pay", { price: selectedPrice }) }}</UiButton>
        <small v-if="checkoutError" class="offer backend-note" aria-live="polite">{{ checkoutError }}</small>
        <small class="offer">
          {{ t("create.preview.offer") }}
          <NuxtLink :to="localePath('/offer')">{{ t("create.preview.offerLink") }}</NuxtLink>.
          {{ t("footer.label") }}:
          <NuxtLink :to="localePath('/privacy')">{{ t("footer.privacy") }}</NuxtLink>,
          <NuxtLink :to="localePath('/consent')">{{ t("footer.consent") }}</NuxtLink>,
          <NuxtLink :to="localePath('/delivery')">{{ t("footer.delivery") }}</NuxtLink>.
        </small>
      </aside>
    </div>
    <nav class="preview-mobile-nav" :aria-label="t('wizard.progressLabel')">
      <UiButton variant="secondary" :to="backPath"><AppIcon name="arrow-left" :size="12" />{{ t("wizard.back") }}</UiButton>
      <UiButton variant="secondary" :to="localePath('/account')">{{ t("nav.cabinet") }}</UiButton>
    </nav>
    <Teleport to="body">
      <div
        v-if="coverZoomOpen && previewState.coverUrl"
        class="cover-zoom-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="t('create.preview.coverAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
        @click="closeCoverZoom"
      >
        <img
          class="cover-zoom-modal__image"
          :src="previewState.coverUrl"
          :alt="t('create.preview.coverAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
          referrerpolicy="no-referrer"
        />
      </div>
    </Teleport>
  </WizardShell>
</template>

<style scoped>
.preview-scene {
  position: relative;
  margin-top: 100px;
  display: grid;
  grid-template-columns: minmax(0, 784px) 480px;
  gap: 48px;
  align-items: start;
  padding: 0 0 41px;
  overflow: visible;
  border: 0;
  background: var(--ink);
}
.book-column {
  position: relative;
  z-index: 1;
  min-width: 0;
}
.book-stage {
  position: relative;
  height: clamp(380px, 48vh, 520px);
  padding: 28px 32px 32px;
  overflow: hidden;
  border: 0;
  background: var(--paper);
  color: var(--ink);
  perspective: 1600px;
}
.book-stage::after {
  display: none;
}
.book-stage__caption {
  position: absolute;
  top: 28px;
  left: 32px;
  margin: 0;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 26px;
  line-height: 24px;
}
.preview-feedback {
  margin: 12px 0 0;
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 14px;
  line-height: 20px;
}
.cover-zoom-trigger {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: transparent;
  cursor: zoom-in;
  appearance: none;
}
.cover-zoom-trigger:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
}
.real-preview-backdrop {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transform: scale(1.12);
  opacity: 0.55;
}
.real-preview {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.cover-zoom-modal {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(27 31 54 / 94%);
  cursor: zoom-out;
}
.cover-zoom-modal__image {
  display: block;
  width: auto;
  height: auto;
  max-width: calc(100vw - 48px);
  max-height: calc(100vh - 48px);
  max-height: calc(100dvh - 48px);
  object-fit: contain;
}
@media (max-width: 640px) {
  .cover-zoom-modal {
    padding: 12px;
  }
  .cover-zoom-modal__image {
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
  }
}
.book-labels {
  position: absolute;
  top: 43px;
  right: 32px;
  display: flex;
  margin: 0;
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 12px;
  line-height: 24px;
}
.book-spread {
  position: absolute;
  top: 72px;
  left: 32px;
  z-index: 1;
  width: 720px;
  height: 480px;
  margin: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  transform-style: preserve-3d;
}
.book-page {
  position: relative;
  min-width: 0;
  width: 100%;
  height: 100%;
  aspect-ratio: auto;
  overflow: hidden;
  background: var(--paper-deep);
  backface-visibility: hidden;
}
.book-page--cover {
  transform-origin: 50% 50%;
}
.cover__picture,
.cover__picture :deep(img) {
  width: 100%;
  height: 100%;
}
.cover__picture :deep(img) {
  object-fit: cover;
}
.regen.btn--secondary {
  position: absolute;
  bottom: 32px;
  left: 32px;
  width: 179px;
  height: 48px;
  min-height: 0;
  margin: 0;
  padding: 0 16px;
  border: 1px solid rgb(27 31 54 / 0.2);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-text);
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
  box-shadow: none;
}
.regen.btn--secondary svg {
  width: 12px;
  height: 12px;
}
.regen.btn--secondary:hover {
  border-color: var(--ink);
  background: var(--ink);
  color: var(--paper);
}
.locked-leaves {
  position: absolute;
  bottom: 44px;
  left: 451px;
  width: 269px;
  height: 24px;
  margin: 0;
  padding: 0;
  border: 0;
}
.locked-leaves__title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 13px;
  line-height: 24px;
}
.locked-leaves__title p {
  margin: 0;
  white-space: nowrap;
}
.locked-leaves__title svg {
  flex: 0 0 12px;
  width: 12px;
  height: 12px;
  color: var(--vermilion);
}
.locked-leaves__numbers {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}
.locked-leaves__numbers span {
  aspect-ratio: 2 / 2.6;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(28 27 46 / 0.2);
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.order-sheet {
  position: relative;
  top: auto;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  height: clamp(380px, 48vh, 520px);
  padding: 32px 36px 36px;
  border: 0;
  background: var(--paper);
  color: var(--ink);
  box-shadow: none;
}
.order-sheet__caption,
.order-sheet__config {
  display: none;
}
.order-sheet h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 30px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
}
.formats {
  display: grid;
  gap: 20px;
  margin-top: 0;
  border: 0;
}
.format-option {
  width: 100%;
  height: 166px;
  min-height: 0;
  display: block;
  padding: 20px 24px;
  border: 1px solid rgb(27 31 54 / 0.2);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 160ms ease;
}
.format-option--selected {
  margin: 0;
  padding: 20px 24px;
  border-color: rgb(224 82 45 / 0.7);
  background: transparent;
  box-shadow: none;
}
.format-option__heading {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  align-items: start;
  gap: 12px;
}
.format-option__heading strong {
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
}
.format-option__marker {
  position: relative;
  width: 18px;
  height: 18px;
  margin-top: 3px;
  border: 1px solid rgb(27 31 54 / 0.15);
  border-radius: 50%;
  transform: none;
}
.format-option__marker svg {
  display: none;
}
.format-option--selected .format-option__marker {
  border-color: var(--vermilion);
  background: transparent;
}
.format-option--selected .format-option__marker::after {
  content: "";
  position: absolute;
  inset: 4px;
  border-radius: 50%;
  background: var(--vermilion);
}

.format-option__price {
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0;
  white-space: nowrap;
}
.format-option__list {
  display: grid;
  gap: 10px;
  margin-top: 10px;
  padding-left: 30px;
}
.format-option__list > span {
  display: flex;
  align-items: flex-start;
  gap: 0;
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 13px;
  line-height: 24px;
}
.format-option__list svg {
  display: none;
}
.field {
  display: grid;
  gap: var(--s2);
}
.field label {
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.field input {
  width: 100%;
  height: 46px;
  min-width: 0;
  padding: 0 2px;
  border: 0;
  border-bottom: 1px solid rgb(28 27 46 / 0.55);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 1.125rem;
  letter-spacing: -0.01em;
  transition: border-color 160ms ease, background-color 160ms ease;
}
.field input:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(255 253 248 / 0.6);
}
.email-field {
  margin-top: var(--s6);
}
.pay {
  position: static;
  width: 100%;
  height: 60px;
  min-height: 60px;
  margin: auto 0 0;
  border: 0;
  border-radius: 0;
  background: #e85336;
  color: var(--ink);
  font-family: var(--font-text);
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
}
.pay:disabled {
  opacity: 0.45;
}
.pay:hover:not(:disabled) {
  background: #f05e41;
}
.offer {
  position: static;
  display: block;
  width: 100%;
  margin: 0;
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 13px;
  line-height: 24px;
}
.offer.backend-note {
  z-index: 2;
  padding: 8px;
  background: var(--paper);
}
.backend-note {
  color: var(--vermilion);
  font-weight: 600;
}
.preview-mobile-nav {
  display: none;
}
@media (max-width: 1200px) {
  .preview-scene {
    grid-template-columns: minmax(0, 1fr) minmax(320px, 480px);
    gap: 32px;
    padding: 0 40px 40px;
  }
  .book-stage {
    height: auto;
    min-height: 560px;
    padding-bottom: 110px;
  }
  .book-spread {
    width: min(720px, calc(100% - 64px));
    height: auto;
    aspect-ratio: 3 / 2;
  }
  .locked-leaves {
    top: auto;
    bottom: 24px;
    left: 32px;
    width: calc(100% - 64px);
  }
  .order-sheet {
    padding: 28px 32px 32px;
  }
}
@media (max-width: 1100px) {
  .preview-wizard.wizard--world :deep(.wizard__head) {
    position: static;
    margin-bottom: 24px;
  }
  .preview-wizard.wizard--world :deep(.wizard__head h1) {
    font-size: 40px;
  }
  .preview-scene {
    margin-top: 0;
    grid-template-columns: 1fr;
    gap: 20px;
    padding: 0 0 20px;
  }
  .book-column {
    max-width: none;
    width: 100%;
    margin: 0;
  }
  .book-stage {
    min-height: 600px;
  }
  .book-spread {
    width: min(720px, calc(100% - 64px));
  }
  .locked-leaves {
    bottom: 32px;
  }
  .order-sheet {
    position: relative;
    max-width: none;
    width: 100%;
    margin: 0;
    box-shadow: none;
  }
}
@media (max-width: 760px) {
  .preview-wizard :deep(.wizard__main) {
    padding-bottom: 0;
  }
  .preview-scene {
    margin-top: 36px;
  }
  .book-stage {
    height: 500px;
    min-height: 0;
    padding: 0;
  }
  .book-stage__caption {
    top: 20px;
    left: 20px;
    font-size: 22px;
  }
  .book-labels {
    top: 32px;
    right: 20px;
    font-size: 11px;
  }
  .book-spread {
    top: 60px;
    left: 20px;
    right: auto;
    width: calc(100% - 40px);
    height: auto;
    aspect-ratio: 3 / 2;
  }
  .regen.btn--secondary {
    top: 336px;
    left: 20px;
    right: auto;
    width: calc(100% - 40px);
    height: 48px;
    font-size: 13px;
  }
  .locked-leaves {
    top: 400px;
    bottom: auto;
    left: 20px;
    right: auto;
    width: calc(100% - 40px);
  }
  .locked-leaves__title {
    gap: 7px;
    font-size: 12px;
  }
  .order-sheet {
    height: auto;
    min-height: 0;
    padding: 0;
    gap: 16px;
  }
  .order-sheet h2 {
    position: static;
    font-size: 24px;
  }
  .formats {
    position: static;
    width: 100%;
    gap: 16px;
    margin: 0;
  }
  .format-option,
  .format-option--selected {
    height: 120px;
    min-height: 0;
    padding: 16px 18px;
  }
  .format-option__heading {
    grid-template-columns: 16px minmax(0, 1fr) auto;
    gap: 10px;
  }
  .format-option__heading strong,
  .format-option__price {
    font-size: 19px;
    line-height: 24px;
  }
  .format-option__marker {
    width: 16px;
    height: 16px;
    margin-top: 4px;
  }
  .format-option__list {
    gap: 8px;
    margin-top: 8px;
    padding-left: 26px;
  }
  .format-option__list > span {
    font-size: 11px;
    line-height: 24px;
  }
  .format-option__list > span:nth-child(3) {
    display: none;
  }
  .pay {
    height: 56px;
    min-height: 56px;
    margin-top: 4px;
  }
  .offer {
    font-size: 12px;
  }
  .preview-mobile-nav {
    display: grid;
    grid-template-columns: 97px minmax(0, 1fr);
    gap: 12px;
    margin-top: 24px;
    padding-bottom: max(16px, env(safe-area-inset-bottom));
  }
  .preview-mobile-nav :deep(.btn) {
    min-height: 52px;
    padding: 0 12px;
    border: 1px solid rgb(243 234 219 / 0.2);
    background: transparent;
    color: var(--paper);
    font-family: var(--font-text);
    font-size: 13px;
    font-weight: 400;
    line-height: 24px;
    box-shadow: none;
  }
}
.preview-scene { position: relative; display: grid; grid-template-columns: minmax(0, 7fr) minmax(360px, 5fr); gap: var(--s5); align-items: start; margin: 0; padding: 0; background: transparent; }
.book-column { min-width: 0; }
.book-stage { position: relative; height: auto; min-height: 0; display: grid; grid-template-columns: 1fr auto; gap: var(--s4); padding: var(--s6); overflow: hidden; background: var(--paper); color: var(--ink); clip-path: polygon(0 0, 96% 0, 100% 5%, 100% 100%, 0 100%); }
.book-stage__caption { position: static; margin: 0; font-family: var(--font-display); font-size: 1.75rem; line-height: 1; text-transform: uppercase; }
.book-labels { position: static; margin: 0; align-self: center; color: var(--ink-soft); font-family: var(--font-text); font-size: 0.75rem; }
.book-spread { position: relative; inset: auto; grid-column: 1 / -1; justify-self: center; width: min(100%, 400px); height: auto; aspect-ratio: 2 / 3; margin: 0; }
.book-page { width: 100%; height: 100%; overflow: hidden; background: var(--paper-deep); }
.cover__picture, .cover__picture :deep(picture), .cover__picture :deep(img) { width: 100%; height: 100%; }
.cover__picture :deep(img) { object-fit: cover; }
.cover-zoom-trigger:focus-visible { outline-color: var(--halftone); }
.real-preview-backdrop { display: none; }
.regen.btn--secondary { position: static; grid-column: 1; width: 100%; min-height: 48px; height: 48px; margin: 0; border: 1px solid var(--ink); font-family: var(--font-text); }
.locked-leaves { position: static; grid-column: 2; align-self: center; width: auto; height: auto; margin: 0; }
.locked-leaves__title { font-family: var(--font-text); line-height: 1.45; }
.locked-leaves__title p { white-space: normal; }
.preview-feedback { margin-top: var(--s3); padding-left: var(--s3); border-left: 4px solid var(--acid); font-family: var(--font-text); line-height: 1.5; }
.order-sheet { position: relative; display: flex; flex-direction: column; gap: var(--s4); min-width: 0; height: auto; padding: var(--s6); background: var(--paper); color: var(--ink); clip-path: polygon(0 0, 94% 0, 100% 7%, 100% 100%, 0 100%); }
.order-sheet__caption { display: block; color: var(--vermilion); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; }
.order-sheet__config { display: block; color: var(--ink-soft); font-size: 0.8125rem; }
.order-sheet h2 { font-family: var(--font-display); font-size: 2rem; line-height: 1; }
.formats { display: grid; gap: var(--s3); }
.format-option, .format-option--selected { width: 100%; height: auto; min-height: 0; display: block; margin: 0; padding: var(--s4); border: 1px solid var(--line); background: transparent; color: var(--ink); font-family: var(--font-text); text-align: left; }
.format-option--selected { border-color: var(--ink); background: var(--acid); }
.format-option__heading { grid-template-columns: 24px minmax(0, 1fr) auto; align-items: center; gap: var(--s3); }
.format-option__heading strong, .format-option__price { font-family: var(--font-text); font-size: 1rem; font-weight: 600; line-height: 1.3; }
.format-option__marker { width: 22px; height: 22px; margin: 0; border: 1px solid var(--ink); border-radius: 0; }
.format-option--selected .format-option__marker { background: var(--ink); }
.format-option--selected .format-option__marker::after { display: none; }
.format-option--selected .format-option__marker svg { display: block; color: var(--acid); }
.format-option__list { gap: var(--s2); margin-top: var(--s3); padding-left: 36px; }
.format-option__list > span { gap: var(--s2); font-family: var(--font-text); font-size: 0.75rem; line-height: 1.5; }
.format-option__list svg { display: block; flex: none; margin-top: 2px; }
.pay { width: 100%; min-height: 56px; height: 56px; margin: var(--s2) 0 0; background: var(--vermilion); font-family: var(--font-text); font-weight: 600; }
.pay:disabled { opacity: 1; background: #d2cec4; border-color: #d2cec4; color: #615e56; }
.regen.btn--secondary:disabled { background: #d2cec4; border-color: #d2cec4; color: #615e56; }
.offer { font-family: var(--font-text); font-size: 0.75rem; line-height: 1.6; }
.offer a { min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; }
.cover-zoom-modal { background: rgb(23 23 21 / 96%); }
@media (max-width: 1100px) {
  .preview-scene { grid-template-columns: 1fr; gap: var(--s4); padding: 0; }
  .book-stage { min-height: 0; }
  .order-sheet { height: auto; }
}
@media (max-width: 760px) {
  .preview-scene { margin: 0; padding: 0; }
  .book-stage { height: auto; min-height: 0; padding: var(--s4); }
  .book-stage__caption { font-size: 1.5rem; }
  .book-spread { position: relative; inset: auto; width: min(100%, 290px); height: auto; aspect-ratio: 2 / 3; }
  .regen.btn--secondary { position: static; grid-column: 1 / -1; width: 100%; height: 48px; }
  .locked-leaves { position: static; grid-column: 1 / -1; width: 100%; }
  .order-sheet { height: auto; padding: var(--s4); }
  .format-option, .format-option--selected { height: auto; padding: var(--s4); }
  .format-option__list > span:nth-child(3) { display: flex; }
  .preview-mobile-nav { display: grid; grid-template-columns: 100px 1fr; gap: var(--s2); margin-top: var(--s4); padding-bottom: max(16px, env(safe-area-inset-bottom)); }
  .preview-mobile-nav :deep(.btn) { min-height: 52px; border-color: rgb(243 240 232 / 0.45); color: var(--paper); font-family: var(--font-text); }
}
@media (min-width: 1024px) and (max-height: 950px) {
  .book-stage, .order-sheet { padding: var(--s4); gap: var(--s3); }
  .book-spread { width: min(100%, 260px); }
}
@media (min-width: 1024px) and (max-height: 800px) {
  .book-spread { width: min(100%, 210px); }
  .book-stage__caption { font-size: 1.375rem; }
  .order-sheet { gap: var(--s2); }
  .format-option, .format-option--selected { padding: var(--s3); }
  .format-option__list { margin-top: var(--s2); }
  .pay { min-height: 48px; height: 48px; }
}
</style>
