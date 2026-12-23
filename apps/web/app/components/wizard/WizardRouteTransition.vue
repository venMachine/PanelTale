<script setup lang="ts">
const { occasionId } = useBookQuery();
const occasionImage = computed(() => `occasion-${occasionId.value}`);
</script>

<template>
  <div class="route-transition" aria-hidden="true">
    <div class="route-transition__ink"></div>
    <div class="route-transition__paper">
      <AppPicture
        class="route-transition__world"
        :name="occasionImage"
        :widths="[320, 640]"
        :width="640"
        :height="960"
        sizes="100vw"
        alt=""
        eager
      />
      <div class="route-transition__grain"></div>
      <div class="route-transition__book">
        <AppPicture
          :name="occasionImage"
          :widths="[320, 640]"
          :width="640"
          :height="960"
          sizes="220px"
          alt=""
          eager
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.route-transition {
  position: fixed;
  inset: 0;
  z-index: 60;
  visibility: hidden;
  overflow: hidden;
  pointer-events: none;
}
.route-transition__ink,
.route-transition__paper {
  position: absolute;
  inset: 0;
  transform: none;
  will-change: transform;
}
.route-transition__ink {
  background: var(--ink);
}
.route-transition__paper {
  overflow: hidden;
  background: var(--ink);
  color: var(--paper);
  clip-path: polygon(3% 0, 100% 0, 100% 100%, 3% 100%, 1.4% 96%, 2.6% 91%, 0.8% 85%, 2.2% 79%, 0.4% 72%, 2% 66%, 0.7% 59%, 2.4% 52%, 0.5% 45%, 1.8% 38%, 0.3% 31%, 2.1% 24%, 0.8% 17%, 2.5% 11%, 1% 5%);
}
.route-transition__world {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.route-transition__world :deep(picture),
.route-transition__world :deep(img) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.route-transition__world :deep(img) {
  object-fit: cover;
  filter: blur(6px) brightness(0.52) saturate(0.95);
  transform: scale(1.1);
}
.route-transition__grain {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 46%, transparent, rgb(15 14 29 / 0.66) 78%);
}
.route-transition__book {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 2;
  width: 210px;
  aspect-ratio: 2 / 3;
  border: 1px solid rgb(243 234 219 / 0.72);
  box-shadow: 0 30px 90px rgb(0 0 0 / 0.58);
  transform: translate(-50%, -50%);
  will-change: transform, opacity;
}
.route-transition__book :deep(picture),
.route-transition__book :deep(img) {
  width: 100%;
  height: 100%;
}
.route-transition__book :deep(img) {
  object-fit: cover;
}
@media (max-width: 760px) {
  .route-transition__book {
    width: 154px;
  }
}
</style>
