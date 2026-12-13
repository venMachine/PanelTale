<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";
import { formatRetailPrice, getRetailPrice } from "~/data/pricing";

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { bookPath, occasionId, styleId, pageCount, format } = useBookQuery();
const selectedFormat = ref<"print" | "digital">(format.value);
const bookSpread = ref<HTMLElement | null>(null);
const formatButtons = ref<HTMLButtonElement[]>([]);
const selectedStyle = computed(() => STYLES.find((style) => style.id === styleId.value) ?? STYLES[0]);
const occasionImage = computed(() => `occasion-${occasionId.value}`);
const hasStoryFrames = computed(() => styleId.value === "manga" || styleId.value === "superhero");
const detailFrame = computed(() => `/img/story-${styleId.value}-detail.webp`);
const reactionFrame = computed(() => `/img/story-${styleId.value}-reaction.webp`);
const widePanelPositions: Record<string, string> = {
  manga: "74% 20%",
  superhero: "50% 20%",
  fairytale: "50% 32%",
  webtoon: "50% 22%",
};
const widePanelPosition = computed(() => widePanelPositions[styleId.value] ?? "50% 25%");
const backPath = computed(() => bookPath("/create/story"));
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
  const page = bookSpread.value.querySelector(".book-page--first");
  bookAnimations = [
    gsap.fromTo(cover, { opacity: 0, rotationY: -22, x: -22 }, { opacity: 1, rotationY: 0, x: 0, duration: 0.72, ease: "power3.out", clearProps: "transform,opacity" }),
    gsap.fromTo(page, { opacity: 0, rotationY: 34, x: 28 }, { opacity: 1, rotationY: 0, x: 0, duration: 0.82, delay: 0.12, ease: "power3.out", clearProps: "transform,opacity" }),
  ];
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", finishBookAnimation);
  window.removeEventListener("focus", finishBookAnimation);
  finishBookAnimation();
});

function selectFormat(value: "print" | "digital") {
  selectedFormat.value = value;
  router.replace({ query: { ...route.query, f: value } });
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
    current="preview"
    :title="t('create.preview.title')"
    :lead="t('create.preview.lead')"
    :back-to="backPath"
    hide-nav
  >
    <div class="preview-scene">
      <WizardWorld :image="occasionImage" />
      <WizardMobileHero :image="occasionImage" :title="t('create.preview.title')" compact />
      <div class="book-column">
        <section class="book-stage" :aria-label="t('create.preview.spreadLabel')">
          <p class="book-stage__caption">{{ t("create.preview.firstSpread") }}</p>
          <div class="book-labels" aria-hidden="true">
            <span>{{ t("create.preview.cover") }}</span>
            <span>{{ t("create.preview.pageOne") }}</span>
          </div>
          <div ref="bookSpread" class="book-spread">
            <div class="book-page book-page--cover">
              <AppPicture
                class="cover__picture"
                :name="selectedStyle.wizardImage"
                :widths="[320, 640]"
                :width="640"
                :height="960"
                sizes="(max-width: 760px) 45vw, 350px"
                :alt="t('create.preview.coverAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
                eager
              />
            </div>

            <div class="book-page book-page--first">
              <div class="comic-page__grid">
                <div class="comic-panel comic-panel--wide" :style="{ '--panel-pos': widePanelPosition }">
                  <AppPicture
                    class="comic-panel__picture"
                    :name="selectedStyle.wizardImage"
                    :widths="[320, 640]"
                    :width="640"
                    :height="960"
                    sizes="(max-width: 760px) 40vw, 320px"
                    :alt="t('create.preview.panelOneAlt')"
                    eager
                  />
                </div>
                <div class="comic-panel comic-panel--left">
                  <img
                    v-if="hasStoryFrames"
                    class="comic-panel__asset"
                    :src="detailFrame"
                    :width="styleId === 'manga' ? 250 : 260"
                    height="300"
                    :alt="t('create.preview.panelTwoAlt')"
                  />
                  <AppPicture
                    v-else
                    class="comic-panel__picture"
                    :name="selectedStyle.wizardImage"
                    :widths="[320, 640]"
                    :width="640"
                    :height="960"
                    sizes="160px"
                    :alt="t('create.preview.panelTwoAlt')"
                  />
                </div>
                <div class="comic-panel comic-panel--right">
                  <img
                    v-if="hasStoryFrames"
                    class="comic-panel__asset comic-panel__asset--reaction"
                    :src="reactionFrame"
                    :width="styleId === 'manga' ? 220 : 160"
                    height="620"
                    :alt="t('create.preview.panelThreeAlt')"
                  />
                  <AppPicture
                    v-else
                    class="comic-panel__picture"
                    :name="selectedStyle.wizardImage"
                    :widths="[320, 640]"
                    :width="640"
                    :height="960"
                    sizes="160px"
                    :alt="t('create.preview.panelThreeAlt')"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <UiButton variant="secondary" class="regen"><AppIcon name="regen" />{{ t("create.preview.regen") }}</UiButton>

        <div class="locked-leaves" :aria-label="t('create.preview.lockedLabel')">
          <div class="locked-leaves__title">
            <AppIcon name="lock" :size="22" />
            <p>{{ t("create.preview.lockedText") }}</p>
          </div>
        </div>
      </div>

      <aside class="order-sheet" aria-labelledby="format-title">
        <p class="order-sheet__caption">{{ t("create.preview.orderCaption") }}</p>
        <p class="order-sheet__config">{{ t("prices.selection", { style: t(`styles.items.${selectedStyle.id}.name`), pages: pageCount }) }}</p>
        <h2 id="format-title">{{ t("create.preview.format") }}</h2>
        <div class="formats" role="radiogroup" :aria-label="t('create.preview.format')" @keydown="onFormatKeydown">
          <button
            v-for="format in (['print', 'digital'] as const)"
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

        <div class="field email-field">
          <label for="email">{{ t("create.preview.email") }}</label>
          <input id="email" type="email" autocomplete="email" />
        </div>

        <UiButton block class="pay">{{ t("create.preview.pay", { price: selectedPrice }) }}</UiButton>
        <small class="offer">{{ t("create.preview.offer") }} <NuxtLink to="/offer">{{ t("create.preview.offerLink") }}</NuxtLink></small>
      </aside>
    </div>
  </WizardShell>
</template>

<style scoped>
.preview-scene {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 370px;
  gap: clamp(28px, 4vw, 48px);
  align-items: start;
  padding: 252px clamp(20px, 3vw, 36px) clamp(20px, 3vw, 36px);
  overflow: hidden;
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
  padding: 24px clamp(18px, 3vw, 36px) clamp(24px, 3vw, 36px);
  overflow: hidden;
  border: 1px solid rgb(243 234 219 / 0.2);
  background: rgb(20 19 36 / 0.72);
  color: var(--paper);
  perspective: 1600px;
}
.book-stage::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  width: 32%;
  height: 24%;
  opacity: 0.25;
  background: var(--halftone-dots);
  pointer-events: none;
}
.book-stage__caption {
  margin-bottom: 22px;
  color: var(--paper-on-ink);
  font-size: 0.75rem;
}
.book-labels {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  margin-bottom: 10px;
  color: var(--paper-on-ink);
  font-size: 0.75rem;
}
.book-spread {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  filter: drop-shadow(12px 18px 18px rgb(0 0 0 / 0.32));
  transform-style: preserve-3d;
}
.book-spread::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 16px;
  transform: translateX(-50%);
  background: linear-gradient(90deg, transparent, rgb(28 27 46 / 0.24), transparent);
  pointer-events: none;
}
.book-page {
  position: relative;
  min-width: 0;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  background: var(--paper);
  backface-visibility: hidden;
}
.book-page--cover {
  transform-origin: 100% 50%;
}
.book-page--first {
  transform-origin: 0 50%;
}
.cover__picture,
.cover__picture :deep(img) {
  width: 100%;
  height: 100%;
}
.cover__picture :deep(img) {
  object-fit: cover;
}
.comic-page__grid {
  height: 100%;
  display: grid;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
  grid-template-rows: 1.25fr 0.9fr;
  gap: 6px;
  padding: 8px;
  background: var(--paper);
}
.comic-panel {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--ink);
  background: var(--paper-deep);
}
.comic-panel--wide {
  grid-column: 1 / -1;
}
.comic-panel__asset {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.comic-panel__asset--reaction {
  object-position: 50% 28%;
}
.comic-panel__picture,
.comic-panel__picture :deep(picture),
.comic-panel__picture :deep(img) {
  width: 100%;
  height: 100%;
}
.comic-panel__picture :deep(img) {
  object-fit: cover;
}
.comic-panel--wide .comic-panel__picture :deep(img) {
  object-position: var(--panel-pos, 50% 25%);
}
.comic-panel--left .comic-panel__picture :deep(img) {
  object-position: 20% 55%;
}
.comic-panel--right .comic-panel__picture :deep(img) {
  object-position: 80% 72%;
}
.regen.btn--secondary {
  margin-top: var(--s5);
  border-color: rgb(243 234 219 / 0.38);
  background: transparent;
  color: var(--paper);
  box-shadow: none;
}
.regen.btn--secondary:hover {
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
}
.locked-leaves {
  margin-top: var(--s6);
  padding: 18px 0;
  border-top: 1px solid rgb(243 234 219 / 0.26);
  border-bottom: 1px solid rgb(243 234 219 / 0.26);
}
.locked-leaves__title {
  display: flex;
  align-items: center;
  gap: var(--s3);
  color: var(--paper-on-ink);
  font-size: 0.875rem;
}
.locked-leaves__title svg {
  flex: 0 0 22px;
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
  border: 1px solid rgb(243 234 219 / 0.3);
  color: var(--paper-on-ink);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.order-sheet {
  position: sticky;
  top: 24px;
  z-index: 1;
  min-width: 0;
  padding: 28px;
  border: 1px solid rgb(243 234 219 / 0.58);
  background: rgb(243 234 219 / 0.96);
  color: var(--ink);
  box-shadow: 0 28px 70px rgb(0 0 0 / 0.34);
}
.order-sheet__caption {
  color: var(--ink-soft);
  font-size: 0.75rem;
}
.order-sheet__config {
  margin-top: var(--s2);
  color: var(--ink-soft);
  font-size: 0.8125rem;
  line-height: 1.45;
}
.order-sheet h2 {
  margin-top: var(--s2);
  margin-bottom: var(--s5);
  font-size: 2rem;
  letter-spacing: -0.04em;
}
.formats {
  border-top: 1px solid rgb(28 27 46 / 0.22);
}
.format-option {
  width: 100%;
  display: block;
  padding: 20px 0;
  border: 0;
  border-bottom: 1px solid rgb(28 27 46 / 0.22);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-text);
  text-align: left;
  cursor: pointer;
}
.format-option--selected {
  padding-inline: 12px;
  background: var(--paper-deep);
  box-shadow: inset 3px 0 0 var(--vermilion);
}
.format-option__heading {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px;
}
.format-option__heading strong {
  font-family: var(--font-display);
  font-size: 1.125rem;
  font-weight: 400;
  line-height: 1.25;
  letter-spacing: -0.025em;
}
.format-option__marker {
  width: 12px;
  height: 12px;
  margin-top: 5px;
  border: 1px solid var(--ink);
  border-radius: 0;
  transform: rotate(45deg);
}
.format-option__marker svg {
  display: none;
}
.format-option--selected .format-option__marker {
  border-color: var(--vermilion);
  background: var(--vermilion);
}

.format-option__price {
  font-family: var(--font-display);
  font-size: 1.5rem;
  line-height: 1;
  letter-spacing: -0.04em;
  white-space: nowrap;
}
.format-option__list {
  display: grid;
  gap: 10px;
  margin-top: 16px;
  padding-left: 28px;
}
.format-option__list > span {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--ink);
  font-size: 0.8125rem;
  line-height: 1.5;
}
.format-option__list svg {
  flex: 0 0 17px;
  margin-top: 1px;
  color: var(--ink-soft);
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
  margin-top: var(--s5);
}
.offer {
  display: block;
  margin-top: var(--s4);
  color: var(--ink-soft);
  font-size: 0.75rem;
  line-height: 1.45;
}
@media (max-width: 1100px) {
  .preview-scene {
    grid-template-columns: minmax(0, 1fr) 330px;
    gap: 28px;
  }
  .order-sheet {
    padding: 22px;
  }
}
@media (max-width: 900px) {
  .preview-scene {
    grid-template-columns: 1fr;
    gap: 32px;
    padding: 0 0 32px;
  }
  .book-column,
  .order-sheet {
    margin-inline: 16px;
  }
  .book-column {
    max-width: 760px;
    width: 100%;
    margin-inline: auto;
  }
  .order-sheet {
    position: static;
    max-width: 620px;
    width: 100%;
    margin-inline: auto;
  }
}
@media (max-width: 760px) {
  .book-stage {
    margin-inline: -8px;
    padding: 18px 8px 20px;
  }
  .book-stage__caption {
    margin-bottom: 16px;
    padding-inline: 4px;
  }
  .book-labels {
    padding-inline: 4px;
  }
  .book-spread {
    gap: 3px;
    filter: drop-shadow(6px 10px 10px rgb(0 0 0 / 0.28));
  }
  .comic-page__grid {
    gap: 3px;
    padding: 4px;
  }
  .regen {
    width: 100%;
  }
  .locked-leaves__numbers {
    gap: 5px;
  }
  .locked-leaves__numbers span {
    font-size: 0.6875rem;
  }
  .order-sheet {
    padding: 22px;
    box-shadow: 0 20px 44px rgb(0 0 0 / 0.32);
  }
}
@media (min-width: 761px) and (max-width: 1050px) {
  .preview-scene {
    padding-top: 32px;
  }
}
</style>
