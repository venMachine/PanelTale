<script setup lang="ts">
import { WIZARD_STEPS } from "~/data/catalog";
const { t } = useI18n();
const props = withDefaults(defineProps<{ current: string; title: string; lead?: string; backTo?: string; nextTo?: string; nextLabel?: string; nextDisabled?: boolean; hideNav?: boolean; world?: boolean }>(), { lead: "", backTo: "", nextTo: "", nextLabel: "", nextDisabled: false, hideNav: false, world: false });
const currentIndex = computed(() => Math.max(0, WIZARD_STEPS.findIndex((step) => step.id === props.current)));
const currentName = computed(() => t(`wizard.steps.${props.current}`).toLocaleLowerCase());
const nextText = computed(() => props.nextLabel || t("wizard.next"));
useSeoMeta({ robots: "noindex, nofollow" });
</script>

<template>
  <div class="wizard" :class="{ 'wizard--world': world }" :data-step="currentIndex">
    <SiteHeader compact />
    <nav class="steps" :aria-label="t('wizard.progressLabel')">
      <NuxtLink v-if="backTo" :to="backTo" class="steps__arrow steps__arrow--prev" :aria-label="t('wizard.back')"><AppIcon name="arrow-left" :size="18" /></NuxtLink>
      <span v-else class="steps__arrow steps__arrow--prev steps__arrow--hidden" aria-hidden="true"><AppIcon name="arrow-left" :size="18" /></span>
      <ol class="steps__list">
        <li v-for="(step, index) in WIZARD_STEPS" :key="step.id" class="steps__item" :class="{ 'steps__item--current': index === currentIndex, 'steps__item--done': index < currentIndex, 'steps__item--future': index > currentIndex }" :aria-current="index === currentIndex ? 'step' : undefined">
          <span class="steps__marker" aria-hidden="true"><AppIcon v-if="index < currentIndex" name="check" :size="14" /><template v-else>{{ String(index + 1).padStart(2, "0") }}</template></span>
          <span class="steps__label">{{ t(`wizard.steps.${step.id}`) }}</span>
        </li>
      </ol>
      <NuxtLink v-if="!hideNav && nextTo && !nextDisabled" :to="nextTo" class="steps__arrow steps__arrow--next" :aria-label="nextText"><AppIcon name="arrow-right" :size="18" /></NuxtLink>
      <span v-else class="steps__arrow steps__arrow--next steps__arrow--hidden" aria-hidden="true"><AppIcon name="arrow-right" :size="18" /></span>
      <p class="steps__mobile">{{ t("wizard.progress", { current: currentIndex + 1, total: WIZARD_STEPS.length, name: currentName }) }}</p>
    </nav>
    <main class="container wizard__main">
      <header class="wizard__head">
        <p class="wizard__step-label">{{ t("wizard.progressShort", { current: currentIndex + 1, total: WIZARD_STEPS.length }) }}</p>
        <h1>{{ title }}</h1>
        <p v-if="lead" class="lead">{{ lead }}</p>
      </header>
      <slot />
    </main>
    <div v-if="!hideNav" class="wizard-nav">
      <div class="container wizard-nav__row">
        <UiButton v-if="backTo" :to="backTo" variant="secondary" class="wizard-nav__back"><AppIcon name="arrow-left" :size="20" />{{ t("wizard.back") }}</UiButton>
        <span v-else class="wizard-nav__back wizard-nav__back--placeholder" aria-hidden="true"><AppIcon name="arrow-left" :size="20" />{{ t("wizard.back") }}</span>
        <UiButton :to="nextDisabled ? undefined : nextTo || undefined" :disabled="nextDisabled" class="wizard-nav__next">{{ nextText }}<AppIcon name="arrow-right" :size="20" /></UiButton>
      </div>
    </div>
    <NuxtLink v-if="!hideNav && backTo" :to="backTo" class="wizard-edge wizard-edge--prev" :aria-label="t('wizard.back')"><AppIcon name="arrow-left" :size="24" /></NuxtLink>
    <NuxtLink v-if="!hideNav && nextTo && !nextDisabled" :to="nextTo" class="wizard-edge wizard-edge--next" :aria-label="nextText"><AppIcon name="arrow-right" :size="24" /></NuxtLink>
  </div>
</template>

<style scoped>
.wizard {
  min-height: 100vh;
  display: flex;
  flex: 1;
  flex-direction: column;
  background: var(--paper);
  color: var(--ink);
}
.wizard--world { background: var(--ink); color: var(--paper); }
.wizard :deep(.site-header) { z-index: 40; background: var(--paper); }
.wizard--world :deep(.site-header) { background: var(--ink); color: var(--paper); }
.wizard :deep(.site-header__row) { max-width: none; padding-inline: var(--pad-x); }
.wizard :deep(.support-link) { margin-left: auto; }
.steps {
  position: relative;
  z-index: 30;
  min-height: 76px;
  display: flex;
  align-items: stretch;
  gap: var(--s4);
  padding-inline: var(--pad-x);
  border-bottom: 1px solid var(--line);
}
.wizard--world .steps { border-color: rgb(243 240 232 / 0.25); }
.steps__list { flex: 1; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0; padding: 0; list-style: none; }
.steps__item { position: relative; display: flex; align-items: center; gap: var(--s3); padding-inline: var(--s4); border-left: 1px solid var(--line); color: var(--ink-soft); font-size: 0.8125rem; white-space: nowrap; }
.wizard--world .steps__item { border-color: rgb(243 240 232 / 0.2); color: var(--paper-on-ink); }
.steps__item:last-child { border-right: 1px solid var(--line); }
.wizard--world .steps__item:last-child { border-color: rgb(243 240 232 / 0.2); }
.steps__marker { font: 500 1.25rem/1 var(--font-display); color: var(--halftone); }
.steps__item--current { color: var(--ink); }
.wizard--world .steps__item--current { color: var(--acid); }
.steps__item--current::after { content: ""; position: absolute; right: var(--s4); bottom: 0; left: var(--s4); height: 3px; background: var(--halftone); }
.wizard--world .steps__item--current::after { background: var(--acid); }
.steps__item--done .steps__marker { color: var(--success); }
.wizard--world .steps__item--done .steps__marker { color: var(--acid); }
.steps__arrow { align-self: center; flex: 0 0 48px; width: 48px; height: 48px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid currentColor; color: inherit; text-decoration: none; }
.steps__arrow--next:not(.steps__arrow--hidden) { border-color: var(--vermilion); background: var(--vermilion); color: var(--ink); }
.steps__arrow--hidden { opacity: 0.35; pointer-events: none; }
.steps__mobile { display: none; }
.wizard__main { width: 100%; flex: 1; padding-block: var(--s6) var(--s7); }
.wizard__head { display: flex; flex-direction: column; gap: var(--s3); margin-bottom: var(--s5); }
.wizard__step-label { color: var(--vermilion); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; }
.wizard--world .wizard__step-label { color: var(--acid); }
.wizard__head h1 { font-size: clamp(3rem, 4.6vw, 4.625rem); line-height: 1; }
.wizard__head .lead { max-width: 54ch; color: var(--ink-soft); font-size: 0.9375rem; line-height: 1.6; }
.wizard--world .wizard__head .lead { color: var(--paper-on-ink); }
.wizard-nav { position: relative; z-index: 30; margin-top: auto; padding-block: var(--s4); border-top: 1px solid var(--line); background: var(--paper); }
.wizard--world .wizard-nav { border-color: rgb(243 240 232 / 0.25); background: var(--ink); }
.wizard-nav__row { display: flex; align-items: center; justify-content: space-between; gap: var(--s4); }
.wizard-nav__back--placeholder { min-height: 52px; display: inline-flex; align-items: center; gap: var(--s2); color: var(--ink-soft); }
.wizard--world .wizard-nav__back { border-color: rgb(243 240 232 / 0.5); color: var(--paper); }
.wizard--world .wizard-nav__next { border-color: var(--vermilion); background: var(--vermilion); color: var(--ink); }
.wizard-edge { display: none; }
@media (min-width: 1024px) {
  .wizard--world .wizard-nav { display: none; }
  .wizard--world[data-step="0"] .wizard__main,
  .wizard--world[data-step="1"] .wizard__main {
    display: grid;
    grid-template-columns: minmax(0, 7fr) minmax(360px, 5fr);
    grid-template-rows: auto 1fr;
    column-gap: clamp(32px, 4vw, 64px);
    min-height: calc(100vh - 164px);
    padding-block: var(--s6);
  }
  .wizard--world[data-step="0"] .wizard__head,
  .wizard--world[data-step="1"] .wizard__head { grid-column: 2; grid-row: 1; margin-bottom: var(--s4); }
}
@media (max-width: 1100px) {
  .steps__item { padding-inline: var(--s2); gap: var(--s2); }
  .steps__item::after { right: var(--s2); left: var(--s2); }
}
@media (max-width: 760px) {
  .wizard :deep(.site-header__row) { min-height: 68px; }
  .steps { min-height: 52px; padding-inline: 16px; gap: 0; }
  .steps__arrow { display: none; }
  .steps__list { width: 100%; }
  .steps__item { justify-content: center; padding: 0; border: 0; }
  .steps__item:last-child { border-right: 0; }
  .steps__marker { font-size: 1rem; }
  .steps__label { display: none; }
  .steps__item--current .steps__label { display: inline; margin-left: 6px; font-size: 0.75rem; }
  .steps__item--current::after { right: 6px; left: 6px; }
  .wizard__main { padding: var(--s5) 16px var(--s6); }
  .wizard__head { gap: var(--s2); margin-bottom: var(--s4); }
  .wizard__head h1 { font-size: clamp(2.75rem, 12vw, 3.25rem); }
  .wizard__head .lead { font-size: 0.875rem; }
  .wizard-nav { position: sticky; bottom: 0; padding: 10px 0 max(10px, env(safe-area-inset-bottom)); }
  .wizard-nav__row { padding-inline: 16px; gap: var(--s2); }
  .wizard-nav__row :deep(.btn) { min-height: 52px; padding-inline: var(--s4); }
  .wizard-nav__row :deep(.wizard-nav__back) { width: 96px; flex: 0 0 96px; justify-content: center; }
  .wizard-nav__row :deep(.wizard-nav__next) { flex: 1; }
  .wizard-nav__back--placeholder { display: none; }
}
@media (max-width: 350px) {
  .steps__item--current .steps__label { display: none; }
  .wizard-nav__row :deep(.wizard-nav__back) { width: 52px; flex-basis: 52px; font-size: 0; }
}
@media (min-width: 1024px) and (max-height: 950px) {
  .wizard--world[data-step="0"] .wizard__main,
  .wizard--world[data-step="1"] .wizard__main { padding-block: var(--s5); }
  .wizard__main { padding-block: var(--s5); }
  .wizard__head { gap: var(--s2); margin-bottom: var(--s3); }
  .wizard__head h1 { font-size: 3rem; }
  .wizard__head .lead { font-size: 0.8125rem; line-height: 1.5; }
}
@media (min-width: 1024px) and (max-height: 800px) {
  .wizard__head h1 { font-size: 2.5rem; }
  .wizard__main { padding-block: var(--s4); }
}
</style>
