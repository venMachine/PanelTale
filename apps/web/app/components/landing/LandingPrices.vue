<script setup lang="ts">
import { formatRetailPrice, getRetailPrice, type BookFormat } from "~/data/pricing";
const { t, locale } = useI18n();
const { printAvailable } = useBookQuery();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);
const selectedStyle = "superhero";
const selectedPages = 20;
const selectedPrice = {
  print: getRetailPrice(selectedStyle, selectedPages, "print"),
  digital: getRetailPrice(selectedStyle, selectedPages, "digital"),
};
const formatPrice = (value: number) => formatRetailPrice(value, locale.value);
const offerPath = (format: BookFormat) =>
  localePath({
    path: "/create/occasion",
    query: { s: selectedStyle, p: selectedPages, f: format },
  });

useGsapReveal(root, (gsap, rootElement) => {
  const media = gsap.matchMedia();
  media.add("(min-width: 1024px)", () => {
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement.querySelector(".prices"),
        start: "top 88%",
        end: "center 58%",
        scrub: 0.7,
      },
    });
    timeline
      .fromTo(rootElement.querySelector(".offer--main"),
        { x: -26, scale: 0.97, transformOrigin: "50% 30%" },
        { x: 0, scale: 1, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".offer:not(.offer--main)"),
        { x: 26, scale: 0.97, transformOrigin: "50% 30%" },
        { x: 0, scale: 1, ease: "none" }, 0);
  });
  media.add("(max-width: 1023px)", () => {
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement.querySelector(".prices"),
        start: "top 90%",
        end: "center 62%",
        scrub: 0.7,
      },
    });
    timeline
      .fromTo(rootElement.querySelector(".offer--main"),
        { y: 24 },
        { y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".offer:not(.offer--main)"),
        { y: 40 },
        { y: 0, ease: "none" }, 0);
  });
  return () => media.revert();
});
</script>

<template>
  <section id="prices" ref="root" class="section" aria-labelledby="prices-title">
    <div class="container">
      <div class="section-head">
        <h2 id="prices-title" class="h1">{{ t("prices.title") }}</h2>
      </div>
      <div class="prices" :class="{ 'prices--single': !printAvailable }">
        <article v-if="printAvailable" class="offer offer--main">
          <figure class="offer__visual">
            <img src="/img/price-print.webp" width="2752" height="1536" loading="lazy" decoding="async" :alt="t('hero.imageAlt')" />
          </figure>
          <h3>{{ t("prices.print.title") }}</h3>
          <p class="offer__price">{{ t("prices.from") }} {{ formatPrice(selectedPrice.print) }}</p>
          <ul class="offer__list">
            <li>{{ t("prices.print.format") }}</li>
            <li>{{ t("prices.print.delivery") }}</li>
            <li>{{ t("prices.print.digital") }}</li>
          </ul>
          <UiButton :to="offerPath('print')">{{ t("prices.cta") }}</UiButton>
        </article>
        <article class="offer">
          <figure class="offer__visual">
            <img src="/img/price-digital.avif" width="1440" height="803" loading="lazy" decoding="async" :alt="t('prices.digital.imageAlt')" />
          </figure>
          <h3>{{ t("prices.digital.title") }}</h3>
          <p class="offer__price offer__price--muted">{{ t("prices.from") }} {{ formatPrice(selectedPrice.digital) }}</p>
          <ul class="offer__list">
            <li>{{ t("prices.digital.format") }}</li>
            <li>{{ t("prices.digital.pdf") }}</li>
            <li>{{ t("prices.digital.online") }}</li>
          </ul>
          <UiButton :to="offerPath('digital')" variant="secondary">{{ t("prices.cta") }}</UiButton>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
}
.prices {
  display: grid;
  grid-template-columns: 7fr 5fr;
  gap: var(--s8);
  align-items: start;
}
.prices--single {
  grid-template-columns: minmax(0, 620px);
}
.offer {
  display: grid;
  gap: var(--s5);
  justify-items: start;
  padding-top: var(--s5);
  border-top: 1px solid rgb(28 27 46 / 0.32);
}
.offer--main {
  border-top: 3px solid var(--vermilion);
}
.offer__visual {
  width: 100%;
  aspect-ratio: 16 / 9;
  margin: 0 0 var(--s3);
  overflow: hidden;
  background: var(--ink);
}
.offer__visual img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 62% 50%;
}
.offer h3 {
  font-size: clamp(1.5rem, 2.2vw, 2rem);
}
.offer__price {
  font: 400 clamp(4rem, 7vw, 6.5rem) / 0.95 var(--font-display);
  color: var(--vermilion);
  letter-spacing: -0.055em;
}
.offer__price--muted {
  color: var(--ink);
}
.offer__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  width: 100%;
}
.offer__list li {
  padding-block: var(--s3);
  border-top: 1px solid rgb(28 27 46 / 0.14);
  line-height: 1.6;
}
.offer :deep(.btn) {
  margin-top: var(--s2);
}
.offer :deep(.btn--primary) {
  box-shadow: none;
}
@media (max-width: 767px) {
  .prices {
    grid-template-columns: 1fr;
    gap: var(--s7);
  }
  .offer__price {
    font-size: clamp(3.75rem, 18vw, 5rem);
  }
  .offer :deep(.btn) {
    width: 100%;
  }
}
</style>
