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

<!-- Базовые стили .btn вынесены в assets/css/base.css, чтобы работать и на нативных элементах. -->
