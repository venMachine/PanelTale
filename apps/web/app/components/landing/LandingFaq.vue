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
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
}
.faq {
  display: grid;
  grid-template-columns: 4fr 8fr;
  gap: var(--s7);
  align-items: start;
}
.faq__list {
  border-top: var(--frame);
}
.faq__item {
  border-bottom: var(--frame);
}
summary {
  list-style: none;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--s4);
  padding-block: var(--s5);
  cursor: pointer;
}
summary::-webkit-details-marker {
  display: none;
}
summary h3 {
  font-family: var(--font-text);
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.faq__icon {
  flex: none;
  transition: transform 160ms ease-out;
}
details[open] .faq__icon {
  transform: rotate(45deg);
}
details p {
  padding-bottom: var(--s5);
  color: var(--ink-soft);
}
@media (max-width: 900px) {
  .faq {
    grid-template-columns: 1fr;
    gap: var(--s5);
  }
}
</style>
