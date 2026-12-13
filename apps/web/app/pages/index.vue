<script setup lang="ts">
const { t } = useI18n();
useSeoMeta({
  title: () => t("seo.title"),
  description: () => t("seo.description"),
});
</script>

<template>
  <div class="home">
    <main>
      <LandingHero />
      <LandingOccasions />
      <LandingStyles />
      <LandingHow />
      <LandingExamples />
      <LandingPrices />
      <LandingFaq />
      <LandingFinal />
    </main>
    <SiteFooter />
  </div>
</template>

<style scoped>
.home {
  --font-display: "Tenor Sans", "Noto Sans SC", sans-serif;
  --font-text: "Onest", "Noto Sans SC", sans-serif;
  --fs-h1: clamp(2.5rem, 4vw, 3.5rem);
  --fs-h2: clamp(2rem, 3.2vw, 3rem);
  --fs-h3: clamp(1.25rem, 1.6vw, 1.5rem);
  --frame: 1px solid var(--ink);
}
.home :deep(.section-head) {
  grid-template-columns: minmax(0, 1fr) minmax(280px, 410px);
  align-items: end;
  column-gap: var(--s8);
  margin-bottom: var(--s7);
}
.home :deep(.section-head .lead) {
  font-size: 1.0625rem;
  line-height: 1.65;
}
.home :deep(h2) {
  letter-spacing: -0.035em;
}
.home :deep(h3) {
  letter-spacing: -0.02em;
}
@media (max-width: 767px) {
  .home :deep(.section-head) {
    grid-template-columns: 1fr;
    gap: var(--s4);
    margin-bottom: var(--s6);
  }
}
</style>
