<script setup lang="ts">
/** Плашка рассказчика: короткая подпись (срок, цена, «Пример»). offset — сдвиг за край кадра. */
withDefaults(defineProps<{ offset?: "none" | "top-left" | "bottom-right" }>(), { offset: "none" });
</script>

<template>
  <span class="caption" :class="`caption--${offset}`"><slot /></span>
</template>

<style scoped>
.caption {
  display: inline-block;
  background: var(--paper);
  color: var(--ink);
  border: var(--frame);
  border-radius: var(--radius);
  padding: 6px 12px;
  font: 500 0.9375rem/1.35 var(--font-text);
}
.caption--top-left {
  position: absolute;
  top: -8px;
  left: -8px;
  z-index: 2;
}
.caption--bottom-right {
  position: absolute;
  right: -8px;
  bottom: -8px;
  z-index: 2;
}
</style>
