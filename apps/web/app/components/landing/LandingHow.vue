<script setup lang="ts">
const { t } = useI18n();
const root = ref<HTMLElement | null>(null);
const tabButtons = ref<HTMLButtonElement[]>([]);
let readerAnimation: Animation | null = null;
let selectionVersion = 0;
const STEP_IDS = ["occasion", "heroes", "story", "preview"] as const;
const active = ref(0);
const steps = computed(() => STEP_IDS.map((id) => ({ title: t(`how.steps.${id}.title`), text: t(`how.steps.${id}.text`) })));
const pageImages = ["/img/how-step-1.avif", "/img/how-step-2.avif", "/img/how-step-3.avif", "/img/how-step-4.avif"];
const selectPage = async (index: number) => {
  if (active.value === index) return;
  const selection = ++selectionVersion;
  active.value = index;
  const image = root.value?.querySelector<HTMLImageElement>(`#how-page-${index} img`);
  if (image) {
    try { await image.decode(); } catch { return; }
  }
  if (selection !== selectionVersion) return;
  if (window.matchMedia("(max-width: 1023px), (prefers-reduced-motion: reduce)").matches) return;
  void nextTick(() => {
    const reader = root.value?.querySelector<HTMLElement>(".how__reader");
    if (!reader) return;
    readerAnimation?.cancel();
    readerAnimation = reader.animate([{ transform: "translateX(24px)", opacity: 0.75 }, { transform: "translateX(0)", opacity: 1 }], { duration: 380, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  });
};
const selectRelative = (direction: number) => {
  const nextIndex = (active.value + direction + steps.value.length) % steps.value.length;
  void selectPage(nextIndex);
  tabButtons.value[nextIndex]?.focus();
};
useGsapReveal(root, (gsap, rootElement) => {
  const media = gsap.matchMedia();
  media.add("(min-width: 1024px)", () => {
    gsap.from(rootElement.querySelector(".how__reader"), {
      x: 42, scale: 1.035, opacity: 0.6, ease: "none",
      scrollTrigger: { trigger: rootElement.querySelector(".how__desktop"), start: "top 88%", end: "center 58%", scrub: 0.6 },
    });
  });
  media.add("(max-width: 1023px)", () => {
    gsap.from(rootElement.querySelectorAll(".how__item"), { y: 26, opacity: 0, stagger: 0.08, duration: 0.45, scrollTrigger: { trigger: rootElement.querySelector(".how__list"), start: "top 88%", once: true } });
  });
  return () => media.revert();
});
onBeforeUnmount(() => { selectionVersion += 1; readerAnimation?.cancel(); });
</script>

<template>
  <section id="how" ref="root" class="section how" aria-labelledby="how-title">
    <div class="container">
      <div class="section-head">
        <span class="section-number" aria-hidden="true">03</span>
        <h2 id="how-title">{{ t("how.title") }}</h2>
        <p class="how__progress">{{ t("how.progress", { current: active + 1, total: steps.length }) }}</p>
      </div>
      <div class="how__desktop">
        <div class="how__navigation">
          <div class="how__tabs" role="tablist" :aria-label="t('how.title')">
            <button v-for="(step, index) in steps" :id="`how-tab-${index}`" :key="step.title" ref="tabButtons" type="button" role="tab" :aria-selected="active === index" :aria-controls="`how-page-${index}`" :tabindex="active === index ? 0 : -1" :class="{ 'is-active': active === index }" @click="selectPage(index)" @keydown.left.prevent="selectRelative(-1)" @keydown.right.prevent="selectRelative(1)" @keydown.up.prevent="selectRelative(-1)" @keydown.down.prevent="selectRelative(1)">
              <span>0{{ index + 1 }}</span><strong>{{ step.title }}</strong>
            </button>
          </div>
          <p class="how__step-text">{{ steps[active]!.text }}</p>
        </div>
        <div class="how__reader">
          <article v-for="(image, pageIndex) in pageImages" :id="`how-page-${pageIndex}`" :key="image" class="comic-page" role="tabpanel" :aria-labelledby="`how-tab-${pageIndex}`" v-show="active === pageIndex">
            <img class="comic-page__image" :src="image" width="1440" height="803" loading="eager" decoding="async" :alt="steps[pageIndex]!.title" />
          </article>
        </div>
      </div>
      <ol class="how__list">
        <li v-for="(step, index) in steps" :key="step.title" class="how__item">
          <UiFrame tone="field" class="how__frame"><span class="how__badge" aria-hidden="true">0{{ index + 1 }}</span><h3>{{ step.title }}</h3><p class="how__step-text">{{ step.text }}</p></UiFrame>
        </li>
      </ol>
    </div>
  </section>
</template>

<style scoped>
.how__progress { align-self: start; padding-top: var(--s2); color: var(--ink-soft); font-size: 0.875rem; }
.how__desktop { display: none; }
.how__list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, 1fr); border-top: 1px solid var(--ink); }
.how__item { border-bottom: 1px solid var(--line); }
.how__item:nth-child(odd) { border-right: 1px solid var(--line); }
.how__item :deep(.how__frame) { display: grid; grid-template-columns: 42px 1fr; gap: var(--s2) var(--s3); height: 100%; padding: var(--s5) var(--s4) var(--s5) 0; border: 0; background: transparent; }
.how__badge { grid-row: 1 / span 2; color: var(--halftone); font: 500 1.75rem/1 var(--font-display); }
.how__frame h3, .how__frame .how__step-text { grid-column: 2; }
.how__step-text { color: var(--ink-soft); font-size: 0.9375rem; line-height: 1.6; }
@media (max-width: 640px) {
  .how__list { grid-template-columns: 1fr; }
  .how__item:nth-child(odd) { border-right: 0; }
  .how__item :deep(.how__frame) { padding-right: 0; }
}
@media (min-width: 1024px) {
  .how__desktop { display: grid; grid-template-columns: 4fr 8fr; gap: var(--s7); align-items: center; }
  .how__list { display: none; }
  .how__tabs { display: grid; margin-bottom: var(--s5); border-top: 1px solid var(--ink); }
  .how__tabs button { min-height: 68px; display: grid; grid-template-columns: 38px 1fr; gap: var(--s3); align-items: center; padding: var(--s3) var(--s3) var(--s3) 0; border: 0; border-bottom: 1px solid var(--line); background: transparent; color: var(--ink-soft); text-align: left; cursor: pointer; }
  .how__tabs button span { color: var(--halftone); font: 500 1.375rem/1 var(--font-display); }
  .how__tabs button strong { font-size: 0.9375rem; font-weight: 500; line-height: 1.4; }
  .how__tabs button.is-active { padding-left: var(--s3); background: var(--acid); color: var(--ink); }
  .how__tabs button.is-active span { color: var(--ink); }
  .how__reader { aspect-ratio: 16 / 9; min-width: 0; overflow: hidden; background: var(--ink); clip-path: polygon(0 0, 94% 0, 100% 10%, 100% 100%, 6% 100%, 0 90%); }
  .comic-page { width: 100%; height: 100%; }
  .comic-page__image { width: 100%; height: 100%; object-fit: cover; }
}
</style>
