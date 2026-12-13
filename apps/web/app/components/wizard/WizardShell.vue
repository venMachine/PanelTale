<script setup lang="ts">
import { WIZARD_STEPS } from "~/data/catalog";

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    current: string;
    title: string;
    lead?: string;
    backTo?: string;
    nextTo?: string;
    nextLabel?: string;
    hideNav?: boolean;
    world?: boolean;
  }>(),
  { lead: "", backTo: "", nextTo: "", nextLabel: "", hideNav: false, world: false },
);

const currentIndex = computed(() => Math.max(0, WIZARD_STEPS.findIndex((step) => step.id === props.current)));
const currentName = computed(() => t(`wizard.steps.${props.current}`).toLocaleLowerCase());
const nextText = computed(() => props.nextLabel || t("wizard.next"));

useSeoMeta({ robots: "noindex, nofollow" });
</script>

<template>
  <div class="wizard" :class="{ 'wizard--world': world }" :data-step="currentIndex">
    <SiteHeader compact />

    <nav class="container steps" :aria-label="t('wizard.progressLabel')">
      <ol class="steps__list">
        <li
          v-for="(step, index) in WIZARD_STEPS"
          :key="step.id"
          class="steps__item"
          :class="{
            'steps__item--current': index === currentIndex,
            'steps__item--done': index < currentIndex,
            'steps__item--future': index > currentIndex,
          }"
          :aria-current="index === currentIndex ? 'step' : undefined"
        >
          <span class="steps__number" aria-hidden="true">
            <AppIcon v-if="index < currentIndex" name="check" :size="17" />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <span>{{ t(`wizard.steps.${step.id}`) }}</span>
        </li>
      </ol>
      <p class="steps__mobile">{{ t("wizard.progress", { current: currentIndex + 1, total: WIZARD_STEPS.length, name: currentName }) }}</p>
    </nav>

    <main class="container wizard__main">
      <NuxtLink v-if="hideNav && backTo" :to="backTo" class="wizard__back-link">{{ t("wizard.backToStory") }}</NuxtLink>
      <header class="wizard__head">
        <h1>{{ title }}</h1>
        <p v-if="lead" class="lead">{{ lead }}</p>
      </header>
      <slot />
    </main>

    <div v-if="!hideNav" class="wizard-nav">
      <div class="container wizard-nav__row">
        <UiButton v-if="backTo" :to="backTo" variant="secondary" class="wizard-nav__back"><AppIcon name="arrow-left" :size="20" />{{ t("wizard.back") }}</UiButton>
        <span v-else aria-hidden="true"></span>
        <UiButton :to="nextTo || undefined" class="wizard-nav__next">{{ nextText }}<AppIcon name="arrow-right" :size="20" /></UiButton>
      </div>
    </div>

    <NuxtLink v-if="!hideNav && backTo" :to="backTo" class="wizard-edge wizard-edge--prev" :aria-label="t('wizard.back')">
      <AppIcon name="arrow-left" :size="24" />
    </NuxtLink>
    <NuxtLink v-if="!hideNav && nextTo" :to="nextTo" class="wizard-edge wizard-edge--next" :aria-label="nextText">
      <AppIcon name="arrow-right" :size="24" />
    </NuxtLink>
  </div>
</template>

<style scoped>
.wizard {
  --font-display: "Tenor Sans", "Noto Sans SC", sans-serif;
  --font-text: "Onest", "Noto Sans SC", sans-serif;
  --frame: 1px solid var(--ink);
  min-height: 100vh;
  display: flex;
  flex: 1;
  flex-direction: column;
  background: var(--paper);
}
.wizard :deep(.site-header) {
  position: relative;
  z-index: 70;
  border-bottom: 1px solid rgb(28 27 46 / 0.18);
  background: var(--paper);
}
.wizard :deep(.site-header__row) {
  min-height: 76px;
}
.wizard :deep(.logo) {
  font-family: var(--font-display);
  font-size: 1.375rem;
  letter-spacing: -0.035em;
}
.steps {
  position: relative;
  z-index: 70;
  max-width: none;
  padding: 0;
  border-bottom: 1px solid rgb(28 27 46 / 0.18);
  background: var(--paper);
}
.steps__list {
  max-width: 850px;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0;
  margin: 0 auto;
  padding: 0;
  list-style: none;
}
.steps__item {
  min-width: 0;
  min-height: 66px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  border-left: 1px solid rgb(28 27 46 / 0.14);
  font-size: 0.875rem;
  font-weight: 500;
}
.steps__item:last-child {
  border-right: 1px solid rgb(28 27 46 / 0.14);
}
.steps__number {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--ink);
  border-radius: 50%;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1;
}
.steps__item--current .steps__number {
  background: var(--vermilion);
}
.steps__item--future {
  color: var(--ink-soft);
}
.steps__item--future .steps__number {
  border-color: var(--ink-soft);
}
.steps__mobile {
  display: none;
  margin: 0;
  font-weight: 600;
}
.wizard__main {
  width: 100%;
  max-width: 1280px;
  flex: 1;
  padding-top: clamp(32px, 4vw, 56px);
  padding-bottom: clamp(48px, 6vw, 80px);
  transform-origin: 50% 30%;
}
.wizard__back-link {
  display: inline-block;
  margin-bottom: var(--s5);
  font-weight: 600;
}
.wizard__head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 410px);
  align-items: end;
  column-gap: var(--s7);
  margin-bottom: clamp(30px, 3.5vw, 48px);
}
.wizard__head h1 {
  max-width: 780px;
  font-size: clamp(2.75rem, 4.5vw, 4.25rem);
  line-height: 1.04;
  letter-spacing: -0.045em;
}
.wizard__head .lead {
  max-width: 40ch;
  font-size: 1rem;
  line-height: 1.6;
}
.wizard-nav {
  position: relative;
  z-index: 20;
  margin-top: auto;
  padding-block: var(--s4);
  border-top: 1px solid rgb(28 27 46 / 0.2);
  background: rgb(243 234 219 / 0.96);
}
.wizard-nav__row {
  max-width: 1280px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}
.wizard--world {
  background: var(--ink);
  color: var(--paper);
}
.wizard--world :deep(.site-header),
.wizard--world .steps {
  border-color: rgb(243 234 219 / 0.18);
  background: var(--ink);
  color: var(--paper);
}
.wizard--world .steps__item {
  border-color: rgb(243 234 219 / 0.14);
}
.wizard--world .steps__item:last-child {
  border-color: rgb(243 234 219 / 0.14);
}
.wizard--world .steps__number {
  border-color: rgb(243 234 219 / 0.62);
}
.wizard--world .steps__item--current .steps__number {
  border-color: var(--vermilion);
  color: var(--ink);
}
.wizard--world .steps__item--future {
  color: var(--paper-on-ink);
}
.wizard--world .steps__item--future .steps__number {
  border-color: rgb(243 234 219 / 0.36);
}
.wizard--world .wizard__main {
  max-width: 1600px;
  padding-top: 24px;
}
.wizard--world :deep(.site-header__row) {
  min-height: 58px;
}
.wizard--world .steps__item {
  min-height: 48px;
}
.wizard--world .wizard__head {
  margin-bottom: 30px;
}
.wizard--world .wizard__head h1 {
  color: var(--paper);
  font-size: clamp(3.2rem, 4.6vw, 4.75rem);
}
.wizard--world .wizard__head .lead {
  color: var(--paper-on-ink);
}
.wizard--world .wizard__back-link {
  color: var(--paper);
}
.wizard--world .wizard-nav {
  border-color: rgb(243 234 219 / 0.2);
  background: rgb(28 27 46);
}
.wizard--world .wizard-nav__row {
  max-width: 1440px;
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__back) {
  gap: 10px;
  border-color: rgb(243 234 219 / 0.35);
  background: transparent;
  color: var(--paper);
  font-weight: 600;
  box-shadow: none;
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__back:hover) {
  border-color: rgb(243 234 219 / 0.75);
  background: rgb(243 234 219 / 0.07);
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__next) {
  gap: 10px;
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
  box-shadow: none;
  transition: transform 140ms ease, background-color 140ms ease;
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__next:hover) {
  background: rgb(255 253 248);
  transform: translateY(-2px);
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__next svg) {
  color: var(--vermilion);
}
.wizard-edge {
  position: fixed;
  top: 46%;
  left: 18px;
  z-index: 55;
  width: 60px;
  height: 60px;
  display: none;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(243 234 219 / 0.38);
  border-radius: 0;
  background: rgb(15 14 29 / 0.9);
  color: var(--paper);
  text-decoration: none;
  transform: translateY(-50%);
  transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease, transform 160ms ease;
}
.wizard-edge--next {
  right: 18px;
  left: auto;
}
.wizard-edge::after {
  content: "";
  position: absolute;
  width: 8px;
  height: 8px;
  background: var(--vermilion);
  transform: rotate(45deg) scale(0);
  transition: transform 160ms ease;
}
.wizard-edge--prev::after {
  left: 6px;
}
.wizard-edge--next::after {
  right: 6px;
}
.wizard-edge:hover {
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
  transform: translateY(-50%) scale(1.05);
}
.wizard-edge:hover::after {
  transform: rotate(45deg) scale(1);
}
@media (min-width: 1051px) {
  .wizard--world .wizard-nav {
    display: none;
  }
  .wizard--world .wizard__main {
    padding-inline: 84px;
  }
  .wizard-edge {
    display: inline-flex;
  }
}
@media (min-width: 761px) {
  .wizard--world .wizard__main {
    position: relative;
    padding-top: 0;
  }
  .wizard--world .wizard__head {
    position: absolute;
    top: 34px;
    right: 40px;
    left: 40px;
    z-index: 8;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s3);
    margin: 0;
    pointer-events: none;
  }
  .wizard--world .wizard__head h1 {
    width: fit-content;
    max-width: 30ch;
    color: var(--paper);
    font-size: clamp(2.9rem, 4.6vw, 4.8rem);
    text-shadow: 0 4px 28px rgb(0 0 0 / 0.42);
  }
  .wizard--world .wizard__head .lead {
    max-width: 46ch;
    color: var(--paper);
    text-shadow: 0 2px 16px rgb(0 0 0 / 0.5);
  }
  .wizard--world .wizard__back-link {
    position: relative;
    z-index: 9;
    margin-bottom: 0;
    padding-top: 12px;
    color: var(--paper);
  }
  .wizard--world .wizard__back-link + .wizard__head {
    top: 60px;
  }
}
@media (min-width: 761px) and (max-width: 1050px) {
  .wizard--world .wizard__head {
    position: static;
    width: auto;
    margin: 0;
    padding: 26px 40px 20px;
    pointer-events: auto;
  }
  .wizard--world .wizard__head h1 {
    font-size: clamp(2.4rem, 4.6vw, 3rem);
  }
}
@media (max-width: 760px) {
  .wizard :deep(.site-header__row) {
    min-height: 64px;
  }
  .steps {
    min-height: 52px;
    display: flex;
    align-items: center;
  }
  .steps__list {
    display: none;
  }
  .steps__mobile {
    display: block;
  }
  .wizard__main {
    padding-top: 28px;
    padding-bottom: 116px;
  }
  .wizard--world .wizard__main {
    padding-top: 0;
  }
  .wizard--world .wizard__head {
    position: static;
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    margin: 0;
    padding: 12px var(--pad-x) 16px;
  }
  .wizard--world .wizard__head h1 {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .wizard--world .wizard__head .lead {
    max-width: none;
    color: var(--paper-on-ink);
    font-size: 0.875rem;
    line-height: 1.5;
  }
  .wizard__head {
    grid-template-columns: 1fr;
    gap: var(--s4);
    margin-bottom: 30px;
  }
  .wizard__head h1 {
    font-size: clamp(2.35rem, 10vw, 3.25rem);
    letter-spacing: -0.05em;
  }
  .wizard__head .lead {
    max-width: 46ch;
    font-size: 0.9375rem;
  }
  .wizard-nav {
    position: sticky;
    bottom: 0;
    z-index: 40;
    padding-block: var(--s3);
  }
  .wizard-nav__row :deep(.btn) {
    min-height: 50px;
    padding-inline: 20px;
    font-size: 1rem;
  }
}
@media (max-width: 390px) {
  .wizard-nav__row :deep(.btn) {
    padding-inline: 16px;
  }
}
</style>
