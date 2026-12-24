<script setup lang="ts">
/**
 * Контурные иконки 24×24, линия 2px, скруглённые концы (design-system.md → Иконки).
 * Новую иконку добавлять в PATHS.
 */
const PATHS: Record<string, string> = {
  // поводы
  birthday: "M5 21h14v-8H5zM3 13h18M8 13V9m4 4V9m4 4V9M8 6.5c0-1 1-2 1-2s1 1 1 2-1 1.5-1 1.5-1-.5-1-1.5zm4 0c0-1 1-2 1-2s1 1 1 2-1 1.5-1 1.5-1-.5-1-1.5zm4 0c0-1 1-2 1-2s1 1 1 2-1 1.5-1 1.5-1-.5-1-1.5z",
  anniversary: "M8.5 14.5a5 5 0 1 0 0-.01zM15.5 14.5a5 5 0 1 0 0-.01zM10 4l2-2 2 2-2 3z",
  newyear: "M12 2l4 6h-2l4 6h-3l4 6H5l4-6H6l4-6H8zM12 20v2",
  christmas: "M12 2v20M3.34 7l17.32 10M3.34 17L20.66 7M8 4l4 3 4-3M8 20l4-3 4 3M3 10l4 2-4 2M21 10l-4 2 4 2",
  valentines: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
  feb23: "M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z",
  march8: "M12 21v-8m0 0c-3 0-5-2-5-5 2 0 4 1 5 3 1-2 3-3 5-3 0 3-2 5-5 5zm0-5V3m-3 2 3-2 3 2M7 17c2 0 4 1 5 3 1-2 3-3 5-3",
  kids: "M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21c0-4 3-6 7-6s7 2 7 6M8 4 6 2m10 2 2-2",
  other: "M4 8h16v13H4zM2 8h20M12 8v13M12 8C10 8 7 7 7 5a2 2 0 0 1 4-.5L12 8l1-3.5A2 2 0 0 1 17 5c0 2-3 3-5 3",
  // служебные
  lock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11M12 15v2",
  upload: "M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4",
  regen: "M20 11a8 8 0 0 0-14.5-4.5M4 4v3h3M4 13a8 8 0 0 0 14.5 4.5M20 20v-3h-3",
  delivery: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01",
  pdf: "M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h4",
  book: "M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14",
  check: "M5 12.5 10 17l9-10",
  close: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  pencil: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  sparkle: "M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M18 6l-2.5 2.5m-7 7L6 18",
  "arrow-left": "M19 12H5m0 0 6-6m-6 6 6 6",
  "arrow-right": "M5 12h14m0 0-6-6m6 6-6 6",
  headphones: "M4 21a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h1V9a7 7 0 0 1 14 0v3h1a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v-7H5v7z",
};

withDefaults(defineProps<{ name: string; size?: number; label?: string }>(), { size: 24 });
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    :role="label ? 'img' : undefined"
    :aria-hidden="label ? undefined : 'true'"
    :aria-label="label"
  >
    <path :d="PATHS[name]" />
  </svg>
</template>
