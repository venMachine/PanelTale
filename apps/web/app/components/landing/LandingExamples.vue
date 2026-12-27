<script setup lang="ts">
import DemoComicReader from "~/components/landing/DemoComicReader.vue";

const { t } = useI18n();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);
const activePage = ref("fairytale");
const readerPageId = ref<string | null>(null);
const pages = [
  {
    id: "fairytale",
    nameKey: "examples.books.fairytale.name",
    images: [1, 2, 3].map((page) => `/demo-comics/fairytale/page-${page}.webp`),
  },
  {
    id: "superhero",
    nameKey: "examples.books.superhero.name",
    images: [1, 2, 3].map((page) => `/demo-comics/superhero/page-${page}.webp`),
  },
];
const readerPage = computed(() => pages.find((page) => page.id === readerPageId.value) ?? null);

useGsapReveal(root, (gsap, rootElement) => {
  const media = gsap.matchMedia();
  media.add("(min-width: 1024px)", () => {
    const timeline = gsap.timeline({ scrollTrigger: { trigger: rootElement, start: "top 90%", end: "center 55%", scrub: 0.7 } });
    timeline.fromTo(rootElement.querySelector(".spread"), { scale: 0.94, x: 36 }, { scale: 1, x: 0, ease: "none" }, 0);
  });
  media.add("(max-width: 1023px)", () => {
    gsap.from(rootElement.querySelector(".spread"), { y: 26, opacity: 0, duration: 0.5, scrollTrigger: { trigger: rootElement.querySelector(".spread"), start: "top 88%", once: true } });
  });
  return () => media.revert();
});
</script>

<template>
  <section ref="root" class="section examples-section" aria-labelledby="examples-title">
    <div class="container">
      <div class="examples">
        <div class="examples__text">
          <span class="section-number" aria-hidden="true">04</span>
          <h2 id="examples-title">{{ t("examples.title") }}</h2>
          <p class="lead">{{ t("examples.lead") }}</p>
          <UiButton :to="localePath('/create/occasion')">{{ t("examples.cta") }}<AppIcon name="arrow-right" :size="20" /></UiButton>
        </div>
        <div class="examples__tabs" role="tablist" :aria-label="t('examples.title')">
          <button v-for="page in pages" :key="page.id" type="button" role="tab" :aria-selected="activePage === page.id" :aria-controls="`example-${page.id}`" :class="{ 'is-active': activePage === page.id }" @click="activePage = page.id">{{ t(page.nameKey) }}</button>
        </div>
        <div class="spread">
          <article v-for="page in pages" :id="`example-${page.id}`" :key="page.id" class="page" :class="{ 'is-current': activePage === page.id }" role="tabpanel">
            <h3>{{ t(page.nameKey) }}</h3>
            <button class="page__cover" type="button" :aria-label="t('examples.openBook', { name: t(page.nameKey) })" @click="readerPageId = page.id">
              <img :src="page.images[0]" width="1600" height="2263" loading="lazy" decoding="async" :alt="t('examples.coverAlt', { name: t(page.nameKey) })" />
              <span class="page__action"><AppIcon name="book" :size="20" />{{ t("examples.open") }}<AppIcon name="arrow-right" :size="20" /></span>
            </button>
          </article>
        </div>
      </div>
    </div>
    <DemoComicReader v-if="readerPage" :title="t(readerPage.nameKey)" :pages="readerPage.images" @close="readerPageId = null" />
  </section>
</template>

<style scoped>
.examples-section { padding-bottom: var(--section-gap); background: var(--ink); color: var(--paper); }
.examples { display: grid; grid-template-columns: 4fr 8fr; gap: var(--s7); align-items: center; }
.examples__text { display: grid; gap: var(--s5); justify-items: start; }
.section-number { color: var(--acid); font-size: 0.75rem; letter-spacing: 0.14em; }
.examples__text .lead { color: var(--paper-on-ink); line-height: 1.7; }
.examples__tabs { display: none; }
.spread { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s3); min-width: 0; align-items: start; }
.page { min-width: 0; padding: var(--s3); background: var(--paper); color: var(--ink); clip-path: polygon(0 0, 94% 0, 100% 5%, 100% 100%, 0 100%); }
.page h3 { margin-bottom: var(--s3); font-size: 1rem; }
.page__cover { display: block; width: 100%; padding: 0; overflow: hidden; border: 1px solid var(--ink); background: var(--paper-deep); color: var(--ink); text-align: left; cursor: pointer; }
.page__cover img { display: block; width: 100%; height: auto; aspect-ratio: 1600 / 2263; object-fit: cover; transition: transform 240ms ease; }
.page__action { min-height: 52px; display: flex; align-items: center; gap: var(--s2); padding: var(--s2) var(--s3); background: var(--field); font-size: 0.875rem; font-weight: 600; }
.page__action :deep(svg:last-child) { margin-left: auto; }
.page__cover:hover img { transform: scale(1.015); }
.page__cover:hover .page__action { color: var(--vermilion); }
.page__cover:focus-visible { outline: 3px solid var(--acid); outline-offset: 4px; }
@media (max-width: 1100px) {
  .examples { grid-template-columns: 1fr; }
  .examples__text { max-width: 620px; }
  .spread { width: min(100%, 760px); margin-inline: auto; }
}
@media (max-width: 767px) {
  .examples { gap: var(--s5); }
  .examples__tabs { display: grid; grid-template-columns: 1fr 1fr; }
  .examples__tabs button { min-height: 48px; border: 0; border-bottom: 2px solid rgb(243 240 232 / 0.3); background: transparent; color: var(--paper); font-weight: 600; cursor: pointer; }
  .examples__tabs button.is-active { border-bottom-color: var(--acid); color: var(--acid); }
  .spread { grid-template-columns: 1fr; }
  .page { display: none; width: min(100%, 460px); margin-inline: auto; }
  .page.is-current { display: block; }
}
@media (max-width: 350px) {
  .page { padding: var(--s2); }
}
@media (prefers-reduced-motion: reduce) {
  .page__cover img { transition: none; }
}
</style>
