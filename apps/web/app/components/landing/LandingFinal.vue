<script setup lang="ts">
const { t } = useI18n();
const localePath = useLocalePath();
const { email, refreshMe } = useAuth();
onMounted(() => {
  if (!email.value) void refreshMe();
});
const createPath = computed(() => email.value ? localePath("/account") : localePath({ name: "login", query: { next: "/account" } }));
</script>

<template>
  <section class="final" aria-labelledby="final-title">
    <div class="final__art">
      <AppPicture
        name="hero"
        :widths="[960, 1440, 2048]"
        :width="2048"
        :height="1152"
        sizes="100vw"
        :alt="t('final.imageAlt')"
      />
    </div>
    <div class="container final__content">
      <h2 id="final-title" class="h1">{{ t("final.title") }}</h2>
      <UiButton :to="createPath">{{ t("final.cta") }}</UiButton>
    </div>
  </section>
</template>

<style scoped>
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
  max-width: 15ch;
}
.final {
  position: relative;
  margin-top: var(--section-gap);
  background: var(--ink);
  color: var(--paper);
  overflow: hidden;
}
.final::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: linear-gradient(90deg, var(--ink) 0%, rgb(28 27 46 / 0.9) 35%, rgb(28 27 46 / 0.15) 75%);
}
.final__art {
  position: absolute;
  inset: 0;
}
.final__art :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 75% 50%;
}
.final__content {
  position: relative;
  z-index: 2;
  display: grid;
  gap: var(--s6);
  justify-items: start;
  min-height: 75svh;
  align-content: center;
  padding-block: var(--s9);
}
@media (max-width: 767px) {
  .final::after {
    display: none;
  }
  .final__art {
    position: relative;
    aspect-ratio: 4 / 3;
  }
  .final__art::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, transparent 55%, var(--ink));
  }
  .final__content {
    min-height: 0;
    padding-block: var(--s5) var(--s8);
  }
}
</style>
