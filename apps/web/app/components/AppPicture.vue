<script setup lang="ts">
/** Картинка из /public/img: name-<width>.avif|webp. */
const props = withDefaults(
  defineProps<{
    name: string;
    widths: number[];
    alt: string;
    sizes?: string;
    width: number;
    height: number;
    eager?: boolean;
  }>(),
  { sizes: "100vw", eager: false },
);
const set = (ext: string) => props.widths.map((w) => `/img/${props.name}-${w}.${ext} ${w}w`).join(", ");
const fallback = computed(() => `/img/${props.name}-${props.widths[props.widths.length - 1]}.webp`);
</script>

<template>
  <picture>
    <source type="image/avif" :srcset="set('avif')" :sizes="sizes" />
    <source type="image/webp" :srcset="set('webp')" :sizes="sizes" />
    <img
      :src="fallback"
      :alt="alt"
      :width="width"
      :height="height"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : 'auto'"
      decoding="async"
    />
  </picture>
</template>
