<script setup lang="ts">
const { t } = useI18n();
const localePath = useLocalePath();
const { email, refreshMe } = useAuth();
onMounted(() => { if (!email.value) void refreshMe(); });
const createPath = computed(() => email.value ? localePath("/account") : localePath({ name: "login", query: { next: "/account" } }));
</script>

<template>
  <section class="final" aria-labelledby="final-title">
    <div class="final__layout">
      <div class="final__content">
        <span class="eyebrow">PanelTale</span>
        <h2 id="final-title">{{ t("final.title") }}</h2>
        <UiButton :to="createPath">{{ t("final.cta") }}<AppIcon name="arrow-right" :size="21" /></UiButton>
      </div>
      <div class="final__art">
        <AppPicture name="cta" :widths="[960, 1440]" :width="1440" :height="804" sizes="(max-width: 767px) 100vw, 58vw" :alt="t('final.imageAlt')" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.final { margin-top: var(--section-gap); overflow: hidden; background: var(--ink); color: var(--paper); }
.final__layout { display: grid; grid-template-columns: 5fr 7fr; min-height: 620px; }
.final__content { display: grid; gap: var(--s6); justify-items: start; align-content: center; padding: var(--s8) var(--s7) var(--s8) max(var(--pad-x), calc((100vw - var(--container)) / 2 + var(--pad-x))); }
.final__content .eyebrow { color: var(--acid); }
.final h2 { max-width: 12ch; font-size: clamp(3.5rem, 5.5vw, 6rem); }
.final__art { min-width: 0; clip-path: polygon(10% 0, 100% 0, 100% 100%, 0 100%); }
.final__art :deep(picture), .final__art :deep(img) { width: 100%; height: 100%; }
.final__art :deep(img) { object-fit: cover; object-position: 64% center; }
@media (max-width: 767px) {
  .final__layout { display: flex; flex-direction: column; min-height: 0; }
  .final__art { order: 1; aspect-ratio: 4 / 3; clip-path: polygon(0 0, 100% 0, 100% 90%, 90% 100%, 0 100%); }
  .final__content { order: 2; padding: var(--s6) var(--pad-x) var(--s7); }
  .final h2 { font-size: clamp(2.75rem, 13vw, 4rem); }
  .final :deep(.btn) { width: 100%; }
}
</style>
