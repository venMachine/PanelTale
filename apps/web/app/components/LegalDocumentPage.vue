<script lang="ts">
export interface Section {
  heading: string;
  text?: string;
  texts?: Array<string>;
}
</script>

<script setup lang="ts">
const { t } = useI18n();
const props = defineProps<{ title: string; sections: Array<Section> }>();
</script>

<template>
  <main class="legal-page">
    <div class="container legal-content">
      <p class="legal-overline">{{ t("footer.label") }}</p>
      <h1 class="legal-title">{{ title }}</h1>
      <div class="legal-sections">
        <section v-for="(section, index) in sections" :key="index" class="legal-section">
          <div class="legal-section__heading-group"><span class="legal-section__number">{{ String(index + 1).padStart(2, "0") }}</span><h2 class="legal-section__heading">{{ section.heading }}</h2></div>
          <p v-if="section.text" class="legal-section__text">{{ section.text }}</p>
          <template v-if="section.texts"><p v-for="(paragraph, pIndex) in section.texts" :key="pIndex" class="legal-section__text">{{ paragraph }}</p></template>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
.legal-page { flex: 1; display: flex; padding-block: var(--s7) var(--s8); }
.legal-content { width: 100%; }
.legal-overline { margin-bottom: var(--s4); color: var(--vermilion); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; }
.legal-title { max-width: 1100px; margin: 0 0 var(--s6); padding-bottom: var(--s6); border-bottom: 2px solid var(--ink); font-size: clamp(3.5rem, 6.3vw, 5.875rem); }
.legal-section { display: grid; grid-template-columns: 4fr 8fr; gap: var(--s5); margin: 0; padding: 0 0 var(--s6); margin-bottom: var(--s6); border-bottom: 1px solid var(--line); }
.legal-section:last-child { margin-bottom: 0; }
.legal-section__heading-group { display: grid; grid-template-columns: 48px 1fr; gap: var(--s3); align-items: start; }
.legal-section__number { color: var(--halftone); font: 500 1.75rem/1 var(--font-display); }
.legal-section__heading { margin: 0; font-size: clamp(1.5rem, 2.2vw, 2rem); line-height: 1.1; }
.legal-section__text { grid-column: 2; max-width: 720px; margin: 0 0 var(--s3); color: var(--ink); font-size: 1rem; line-height: 1.8; }
.legal-section__text:last-child { margin-bottom: 0; }
@media (max-width: 700px) {
  .legal-page { padding-block: var(--s5) var(--s6); }
  .legal-title { margin-bottom: var(--s5); padding-bottom: var(--s5); font-size: 3rem; }
  .legal-section { grid-template-columns: 36px minmax(0, 1fr); gap: var(--s2); padding-bottom: var(--s5); margin-bottom: var(--s5); }
  .legal-section__heading-group { display: contents; }
  .legal-section__number { grid-column: 1; grid-row: 1; font-size: 1.375rem; }
  .legal-section__heading { grid-column: 2; grid-row: 1; font-size: 1.5rem; }
  .legal-section__text { grid-column: 2; font-size: 0.9375rem; line-height: 1.7; }
}
</style>
