<script setup lang="ts">
/** Кадр комикса: базовый контейнер вместо карточки. selected — выбранный вариант (рамка halftone 3px). */
withDefaults(
  defineProps<{ as?: string; tone?: "paper" | "field" | "deep" | "ink"; selected?: boolean; flush?: boolean }>(),
  { as: "div", tone: "field", selected: false, flush: false },
);
</script>

<template>
  <component :is="as" class="frame" :class="[`frame--${tone}`, { 'frame--selected': selected, 'frame--flush': flush }]">
    <slot />
  </component>
</template>

<style scoped>
.frame {
  position: relative;
  border: var(--frame);
  border-radius: var(--radius);
  padding: var(--s5);
}
.frame--flush {
  padding: 0;
  overflow: hidden;
}
.frame--paper {
  background: var(--paper);
}
.frame--field {
  background: var(--field);
}
.frame--deep {
  background: var(--paper-deep);
}
.frame--ink {
  background: var(--ink);
  color: var(--paper);
  border-color: var(--ink);
}
.frame--selected {
  outline: 3px solid var(--halftone);
  outline-offset: -1px;
}
</style>
