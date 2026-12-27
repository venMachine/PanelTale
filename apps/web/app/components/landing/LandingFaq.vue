<script setup lang="ts">
const { t } = useI18n();
const FAQ_IDS = ["photos", "likeness", "delivery", "dialogue", "children", "deliveryContents"] as const;
const faq = computed(() => FAQ_IDS.map((id) => ({ q: t(`faq.items.${id}.q`), a: t(`faq.items.${id}.a`) })));
</script>

<template>
  <section id="faq" class="section" aria-labelledby="faq-title">
    <div class="container faq">
      <h2 id="faq-title" class="h1">{{ t("faq.title") }}</h2>
      <div class="faq__list">
        <details v-for="(item, i) in faq" :key="item.q" class="faq__item" :open="i === 0">
          <summary>
            <h3>{{ item.q }}</h3>
            <AppIcon name="plus" class="faq__icon" />
          </summary>
          <p>{{ item.a }}</p>
        </details>
      </div>
    </div>
  </section>
</template>

<style scoped>
.h1 { font-size: var(--fs-h1); line-height: 1; }
.faq { display: grid; grid-template-columns: 4fr 8fr; gap: var(--s7); align-items: start; }
.faq__list { border-top: 2px solid var(--ink); }
.faq__item { border-bottom: 1px solid var(--line); }
summary { list-style: none; display: flex; min-height: 72px; justify-content: space-between; align-items: center; gap: var(--s4); padding-block: var(--s4); cursor: pointer; }
summary::-webkit-details-marker { display: none; }
summary h3 { font-size: 1.375rem; font-weight: 500; }
.faq__icon { flex: none; color: var(--halftone); transition: transform 180ms ease-out; }
details[open] summary { color: var(--halftone); }
details[open] .faq__icon { transform: rotate(45deg); }
details p { max-width: 62ch; padding: 0 0 var(--s5); color: var(--ink-soft); line-height: 1.7; }
@media (max-width: 900px) {
  .faq { grid-template-columns: 1fr; gap: var(--s5); }
  summary h3 { font-size: 1.25rem; }
}
</style>
