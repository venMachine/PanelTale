<script setup lang="ts">
withDefaults(defineProps<{ image: string; tone?: "night" | "soft" }>(), { tone: "night" });
</script>

<template>
  <div class="wizard-world" :class="`wizard-world--${tone}`" aria-hidden="true">
    <AppPicture
      class="wizard-world__picture"
      :name="image"
      :widths="[320, 640]"
      :width="640"
      :height="960"
      sizes="100vw"
      alt=""
      eager
    />
    <div class="wizard-world__light"></div>
    <div class="wizard-world__grain"></div>
  </div>
</template>

<style scoped>
.wizard-world {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--ink);
  pointer-events: none;
}
.wizard-world__picture,
.wizard-world__picture :deep(picture),
.wizard-world__picture :deep(img) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.wizard-world__picture :deep(img) {
  object-fit: cover;
  object-position: 50% 42%;
  filter: blur(8px) brightness(0.66) saturate(0.94);
  transform: scale(1.1);
}
.wizard-world--soft .wizard-world__picture :deep(img) {
  filter: blur(10px) brightness(0.72) saturate(0.86);
}
.wizard-world__light {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle at 52% 40%, transparent 0 18%, rgb(15 14 29 / 0.2) 52%, rgb(15 14 29 / 0.82) 100%),
    linear-gradient(90deg, rgb(15 14 29 / 0.74), transparent 42%, rgb(15 14 29 / 0.4));
}
.wizard-world__grain {
  position: absolute;
  inset: 0;
  opacity: 0.08;
  background-image: radial-gradient(var(--paper) 0.65px, transparent 0.8px);
  background-size: 5px 5px;
  mask-image: linear-gradient(115deg, #000, transparent 58%);
}
@media (max-width: 760px) {
  .wizard-world__picture :deep(img) {
    filter: blur(11px) brightness(0.54) saturate(0.84);
    transform: scale(1.12);
  }
}
</style>
