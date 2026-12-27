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
.home :deep(.section-head) {
  grid-template-columns: 3fr 6fr 3fr;
  align-items: start;
  column-gap: var(--gutter);
  margin-bottom: var(--s6);
}
.home :deep(.section-head .section-number) {
  padding-top: var(--s2);
  font-size: 0.75rem;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.home :deep(.section-head .lead) {
  font-size: 0.9375rem;
  line-height: 1.6;
}
@media (max-width: 900px) {
  .home :deep(.section-head) {
    grid-template-columns: 1fr;
    gap: var(--s3);
    margin-bottom: var(--s5);
  }
  .home :deep(.section-head .section-number) {
    padding-top: 0;
  }
}
</style>
