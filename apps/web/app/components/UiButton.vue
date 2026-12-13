<script setup lang="ts">
/** Кнопка по design-system.md. to — внутренняя ссылка, href — внешняя/якорь, иначе <button>. */
withDefaults(
  defineProps<{
    variant?: "primary" | "secondary" | "on-ink";
    to?: string;
    href?: string;
    type?: "button" | "submit";
    block?: boolean;
    disabled?: boolean;
  }>(),
  { variant: "primary", type: "button", block: false, disabled: false },
);
</script>

<template>
  <NuxtLink v-if="to" :to="to" class="btn" :class="[`btn--${variant}`, { 'btn--block': block }]"><slot /></NuxtLink>
  <a v-else-if="href" :href="href" class="btn" :class="[`btn--${variant}`, { 'btn--block': block }]"><slot /></a>
  <button v-else :type="type" :disabled="disabled" class="btn" :class="[`btn--${variant}`, { 'btn--block': block }]">
    <slot />
  </button>
</template>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  min-height: 56px;
  padding: 0 28px;
  border: var(--frame);
  border-radius: var(--radius);
  font: 700 1.1875rem/1 var(--font-text);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 80ms ease-out, box-shadow 80ms ease-out;
}
@media (max-width: 640px) {
  .btn {
    min-height: 52px;
  }
}
.btn--block {
  width: 100%;
}
.btn--primary {
  background: var(--vermilion);
  color: var(--ink);
  box-shadow: var(--print-shadow);
}
.btn--primary:active {
  transform: translate(4px, 4px);
  box-shadow: 0 0 0 var(--ink);
}
.btn--secondary {
  background: transparent;
  color: var(--ink);
  font-weight: 600;
  font-size: 1.0625rem;
}
.btn--secondary:hover {
  background: var(--paper-deep);
}
.btn--on-ink {
  background: transparent;
  color: var(--paper);
  border-color: var(--paper);
  font-weight: 600;
  font-size: 1.0625rem;
}
.btn--on-ink:hover {
  background: rgb(243 234 219 / 0.08);
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  box-shadow: none;
}
</style>
