<script setup lang="ts">
import { formatRetailPrice, getRetailPrice, type BookFormat } from "~/data/pricing";
const { t, locale } = useI18n();
const { printAvailable } = useBookQuery();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);
const selectedStyle = "superhero";
const selectedPages = 20;
const selectedPrice = { print: getRetailPrice(selectedStyle, selectedPages, "print"), digital: getRetailPrice(selectedStyle, selectedPages, "digital") };
const formatPrice = (value: number) => formatRetailPrice(value, locale.value);
const offerPath = (format: BookFormat) => localePath({ path: "/create/occasion", query: { s: selectedStyle, p: selectedPages, f: format } });
useGsapReveal(root, (gsap, rootElement) => {
  gsap.from(rootElement.querySelectorAll(".offer"), { y: 32, opacity: 0, duration: 0.55, stagger: 0.1, ease: "power3.out", scrollTrigger: { trigger: rootElement.querySelector(".prices"), start: "top 86%", once: true } });
});
</script>

<template>
  <section id="prices" ref="root" class="section" aria-labelledby="prices-title">
    <div class="container">
      <div class="section-head"><span class="section-number" aria-hidden="true">05</span><h2 id="prices-title">{{ t("prices.title") }}</h2></div>
      <div class="prices" :class="{ 'prices--single': !printAvailable }">
        <article v-if="printAvailable" class="offer offer--main">
          <span class="offer__badge">{{ t("prices.badge") }}</span>
          <figure class="offer__visual"><img src="/img/price-print.webp" width="2752" height="1536" loading="lazy" decoding="async" :alt="t('hero.imageAlt')" /></figure>
          <h3>{{ t("prices.print.title") }}</h3>
          <p class="offer__price">{{ t("prices.from") }} {{ formatPrice(selectedPrice.print) }}</p>
          <ul class="offer__list"><li>{{ t("prices.print.format") }}</li><li>{{ t("prices.print.delivery") }}</li><li>{{ t("prices.print.digital") }}</li></ul>
          <UiButton :to="offerPath('print')">{{ t("prices.cta") }}<AppIcon name="arrow-right" :size="20" /></UiButton>
        </article>
        <article class="offer">
          <figure class="offer__visual"><img src="/img/price-digital.avif" width="1440" height="803" loading="lazy" decoding="async" :alt="t('prices.digital.imageAlt')" /></figure>
          <h3>{{ t("prices.digital.title") }}</h3>
          <p class="offer__price offer__price--muted">{{ t("prices.from") }} {{ formatPrice(selectedPrice.digital) }}</p>
          <ul class="offer__list"><li>{{ t("prices.digital.format") }}</li><li>{{ t("prices.digital.pdf") }}</li><li>{{ t("prices.digital.online") }}</li></ul>
          <UiButton :to="offerPath('digital')" variant="secondary">{{ t("prices.cta") }}<AppIcon name="arrow-right" :size="20" /></UiButton>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.prices { display: grid; grid-template-columns: 7fr 5fr; gap: var(--s8); align-items: start; }
.prices--single { grid-template-columns: minmax(0, 720px); }
.offer { position: relative; display: grid; gap: var(--s4); justify-items: start; padding-top: var(--s5); border-top: 2px solid var(--ink); }
.offer--main { border-top-color: var(--vermilion); }
.offer__badge { position: absolute; top: 0; right: 0; padding: var(--s2) var(--s3); background: var(--acid); font-size: 0.75rem; font-weight: 600; text-transform: uppercase; }
.offer__visual { width: 100%; aspect-ratio: 16 / 10; margin: 0 0 var(--s2); overflow: hidden; background: var(--ink); clip-path: polygon(0 0, 95% 0, 100% 10%, 100% 100%, 0 100%); }
.offer__visual img { width: 100%; height: 100%; object-fit: cover; object-position: 62% 50%; transition: transform 450ms ease; }
.offer:hover .offer__visual img { transform: scale(1.025); }
.offer h3 { font-size: clamp(1.75rem, 2.5vw, 2.5rem); }
.offer__price { color: var(--vermilion); font: 500 clamp(3.75rem, 6vw, 6rem)/0.95 var(--font-display); letter-spacing: -0.045em; }
.offer__price--muted { color: var(--halftone); }
.offer__list { list-style: none; margin: 0; padding: 0; display: grid; width: 100%; }
.offer__list li { padding-block: var(--s3); border-top: 1px solid var(--line); line-height: 1.55; }
.offer :deep(.btn) { margin-top: var(--s2); }
@media (max-width: 767px) {
  .prices { grid-template-columns: 1fr; gap: var(--s7); }
  .offer__price { font-size: clamp(3.5rem, 16vw, 4.75rem); }
  .offer :deep(.btn) { width: 100%; }
}
</style>
