<script setup lang="ts">
const { t } = useI18n();
const root = ref<HTMLElement | null>(null);
const tabButtons = ref<HTMLButtonElement[]>([]);
let readerAnimation: Animation | null = null;
let selectionVersion = 0;
const STEP_IDS = ["occasion", "heroes", "story", "preview"] as const;
const active = ref(0);
const steps = computed(() => STEP_IDS.map((id) => ({
  title: t(`how.steps.${id}.title`),
  text: t(`how.steps.${id}.text`),
})));
const pageImages = [
  "/img/how-step-1.avif",
  "/img/how-step-2.avif",
  "/img/how-step-3.avif",
  "/img/how-step-4.avif",
];
const selectPage = async (index: number) => {
  if (active.value === index) return;
  const selection = ++selectionVersion;
  active.value = index;
  const image = root.value?.querySelector<HTMLImageElement>(`#how-page-${index} img`);
  if (image) {
    try {
      await image.decode();
    } catch {
      return;
    }
  }
  if (selection !== selectionVersion) return;
  if (window.matchMedia("(max-width: 1023px), (prefers-reduced-motion: reduce)").matches) return;
  void nextTick(() => {
    const reader = root.value?.querySelector<HTMLElement>(".how__reader");
    if (!reader) return;
    readerAnimation?.cancel();
    readerAnimation = reader.animate([
      { clipPath: "inset(0 38% 0 38%)", opacity: 0.9 },
      { clipPath: "inset(0 0% 0 0%)", opacity: 1 },
    ], { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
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
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement.querySelector(".how__desktop"),
        start: "top 88%",
        end: "center 55%",
        scrub: 0.7,
      },
    });
    timeline
      .fromTo(rootElement.querySelector(".how__reader"),
        { scale: 1.08, rotateX: 5, transformPerspective: 1100, transformOrigin: "50% 62%" },
        { scale: 1, rotateX: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".how__navigation"),
        { y: 26 },
        { y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".section-head"),
        { y: -16 },
        { y: 0, ease: "none" }, 0);
  });
  media.add("(max-width: 1023px)", () => {
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement.querySelector(".how__list"),
        start: "top 90%",
        end: "center 62%",
        scrub: 0.7,
      },
    });
    timeline
      .fromTo(rootElement.querySelector(".how__list"),
        { y: 36 },
        { y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".section-head"),
        { y: -14 },
        { y: 0, ease: "none" }, 0);
  });
  return () => media.revert();
});

onBeforeUnmount(() => {
  selectionVersion += 1;
  readerAnimation?.cancel();
});
</script>

<template>
  <section id="how" ref="root" class="section how" aria-labelledby="how-title">
    <div class="container">
      <div class="section-head">
        <h2 id="how-title" class="h1">{{ t("how.title") }}</h2>
        <p class="how__progress">{{ t("how.progress", { current: active + 1, total: steps.length }) }}</p>
      </div>
      <div class="how__desktop">
        <div class="how__navigation">
          <div class="how__tabs" role="tablist" :aria-label="t('how.title')">
            <button
              v-for="(step, index) in steps"
              :id="`how-tab-${index}`"
              :key="step.title"
              ref="tabButtons"
              type="button"
              role="tab"
              :aria-selected="active === index"
              :aria-controls="`how-page-${index}`"
              :tabindex="active === index ? 0 : -1"
              :class="{ 'is-active': active === index }"
              @click="selectPage(index)"
              @keydown.left.prevent="selectRelative(-1)"
              @keydown.right.prevent="selectRelative(1)"
              @keydown.up.prevent="selectRelative(-1)"
              @keydown.down.prevent="selectRelative(1)"
            >
              <span>0{{ index + 1 }}</span>
              <strong>{{ step.title }}</strong>
            </button>
          </div>
          <p class="how__step-text">{{ steps[active]!.text }}</p>
        </div>
        <div class="how__reader">
          <article
            v-for="(image, pageIndex) in pageImages"
            :id="`how-page-${pageIndex}`"
            :key="image"
            class="comic-page"
            role="tabpanel"
            :aria-labelledby="`how-tab-${pageIndex}`"
            v-show="active === pageIndex"
          >
            <img
              class="comic-page__image"
              :src="image"
              width="1440"
              height="803"
              loading="eager"
              decoding="async"
              :alt="steps[pageIndex]!.title"
            />
          </article>
        </div>
      </div>
      <ol class="how__list">
        <li v-for="(step, index) in steps" :key="step.title" class="how__item">
          <UiFrame tone="field" class="how__frame">
            <span class="how__badge" aria-hidden="true">{{ index + 1 }}</span>
            <h3>{{ step.title }}</h3>
            <p class="how__step-text">{{ step.text }}</p>
          </UiFrame>
        </li>
      </ol>
    </div>
  </section>
</template>

<style scoped>
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
}
.how__progress {
  align-self: end;
  color: var(--ink-soft);
  font-size: 0.9375rem;
}
.how__desktop {
  display: none;
}
.how__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
.how__item :deep(.how__frame) {
  display: grid;
  grid-template-columns: 32px 1fr;
  gap: var(--s2) var(--s4);
  padding: var(--s5) 0;
  border: 0;
  border-top: 1px solid rgb(28 27 46 / 0.28);
  background: transparent;
}
.how__item:last-child :deep(.how__frame) {
  border-bottom: 1px solid rgb(28 27 46 / 0.28);
}
.how__badge {
  grid-row: 1 / span 2;
  font: 400 1.5rem/1.2 var(--font-display);
  color: var(--halftone);
}
.how__frame h3,
.how__frame .how__step-text {
  grid-column: 2;
}
.how__frame h3 {
  font-family: var(--font-text);
  font-weight: 600;
  letter-spacing: -0.01em;
}
.how__step-text {
  color: var(--ink-soft);
  font-size: 1.0625rem;
  line-height: 1.65;
}
@media (max-width: 767px) {
  .how__progress {
    font-size: 1rem;
  }
}
@media (min-width: 1024px) {
  .how__desktop {
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    gap: var(--s7);
    align-items: start;
    overflow: hidden;
  }
  .how__list {
    display: none;
  }
  .how__tabs {
    display: grid;
    margin-bottom: var(--s5);
    border-top: 1px solid rgb(28 27 46 / 0.28);
  }
  .how__tabs button {
    display: grid;
    grid-template-columns: 32px 1fr;
    gap: var(--s3);
    align-items: start;
    padding: var(--s4) 0;
    border: 0;
    border-bottom: 1px solid rgb(28 27 46 / 0.2);
    background: transparent;
    color: var(--ink-soft);
    text-align: left;
    cursor: pointer;
  }
  .how__tabs button span {
    color: var(--halftone);
    font-size: 0.875rem;
  }
  .how__tabs button strong {
    font-family: var(--font-text);
    font-size: 1rem;
    font-weight: 500;
    line-height: 1.4;
  }
  .how__tabs button.is-active {
    color: var(--ink);
  }
  .how__tabs button.is-active strong {
    font-weight: 600;
  }
  .how__tabs button.is-active span {
    color: var(--vermilion);
  }
  .how__reader {
    aspect-ratio: 16 / 9;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
  }
  .comic-page {
    width: 100%;
    height: 100%;
    padding: var(--s3);
    background: var(--paper-deep);
    box-shadow: 0 20px 44px rgb(28 27 46 / 0.16);
    box-sizing: border-box;
    max-width: 100%;
  }
  .comic-page__image {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}
@media (min-width: 1024px) and (max-width: 1199px) {
  .how__desktop {
    grid-template-columns: 220px minmax(0, 1fr);
    gap: var(--s5);
  }
}
</style>
