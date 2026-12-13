<script setup lang="ts">
withDefaults(defineProps<{ image: string; title: string; compact?: boolean }>(), { compact: false });
</script>

<template>
  <section class="mobile-world-hero" :class="{ 'mobile-world-hero--compact': compact }" aria-hidden="true">
    <AppPicture
      class="mobile-world-hero__picture"
      :name="image"
      :widths="[320, 640]"
      :width="640"
      :height="960"
      sizes="100vw"
      alt=""
      eager
    />
    <div class="mobile-world-hero__shade"></div>
    <h2>{{ title }}</h2>
  </section>
</template>

<style scoped>
.mobile-world-hero {
  display: none;
}
@media (max-width: 760px) {
  .mobile-world-hero {
    position: relative;
    height: 43svh;
    min-height: 320px;
    max-height: 400px;
    display: block;
    overflow: hidden;
    background: var(--ink);
    color: var(--paper);
  }
  .mobile-world-hero--compact {
    height: 36svh;
    min-height: 270px;
    max-height: 320px;
  }
  .mobile-world-hero__picture,
  .mobile-world-hero__picture :deep(picture),
  .mobile-world-hero__picture :deep(img) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .mobile-world-hero__picture :deep(img) {
    object-fit: cover;
    object-position: 50% 42%;
    filter: brightness(0.82) saturate(0.98);
    transform: scale(1.04);
  }
  .mobile-world-hero__shade {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(circle at 60% 38%, rgb(255 227 176 / 0.14), transparent 40%),
      linear-gradient(180deg, rgb(15 14 29 / 0.16) 30%, rgb(15 14 29 / 0.62) 68%, rgb(15 14 29 / 0.9) 100%);
  }
  .mobile-world-hero h2 {
    position: absolute;
    right: 20px;
    bottom: 24px;
    left: 20px;
    max-width: 12ch;
    color: var(--paper);
    font-size: clamp(2.65rem, 11vw, 3.25rem);
    line-height: 1.02;
    letter-spacing: -0.055em;
    text-shadow: 0 4px 24px rgb(0 0 0 / 0.38);
  }
}
</style>
