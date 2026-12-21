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
    nextDisabled?: boolean;
    hideNav?: boolean;
    world?: boolean;
  }>(),
  { lead: "", backTo: "", nextTo: "", nextLabel: "", nextDisabled: false, hideNav: false, world: false },
);

const currentIndex = computed(() => Math.max(0, WIZARD_STEPS.findIndex((step) => step.id === props.current)));
const currentName = computed(() => t(`wizard.steps.${props.current}`).toLocaleLowerCase());
const nextText = computed(() => props.nextLabel || t("wizard.next"));

useSeoMeta({ robots: "noindex, nofollow" });
</script>

<template>
  <div class="wizard" :class="{ 'wizard--world': world }" :data-step="currentIndex">
    <SiteHeader compact />

    <nav class="steps" :aria-label="t('wizard.progressLabel')">
      <NuxtLink v-if="backTo" :to="backTo" class="steps__arrow steps__arrow--prev" :aria-label="t('wizard.back')">
        <AppIcon name="arrow-left" :size="15" />
      </NuxtLink>
      <span v-else class="steps__arrow steps__arrow--prev steps__arrow--hidden" aria-hidden="true">
        <AppIcon name="arrow-left" :size="15" />
      </span>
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
          <span class="steps__marker" aria-hidden="true">
            <AppIcon v-if="index < currentIndex" name="check" :size="11" />
            <template v-else>{{ index + 1 }}</template>
          </span>
          <span class="steps__label">{{ t(`wizard.steps.${step.id}`) }}</span>
        </li>
      </ol>
      <NuxtLink v-if="!hideNav && nextTo && !nextDisabled" :to="nextTo" class="steps__arrow steps__arrow--next" :aria-label="nextText">
        <AppIcon name="arrow-right" :size="15" />
      </NuxtLink>
      <span v-else class="steps__arrow steps__arrow--next steps__arrow--hidden" aria-hidden="true">
        <AppIcon name="arrow-right" :size="15" />
      </span>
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

    <NuxtLink v-if="!hideNav && backTo" :to="backTo" class="wizard-edge wizard-edge--prev" :aria-label="t('wizard.back')">
      <AppIcon name="arrow-left" :size="24" />
    </NuxtLink>
    <NuxtLink v-if="!hideNav && nextTo && !nextDisabled" :to="nextTo" class="wizard-edge wizard-edge--next" :aria-label="nextText">
      <AppIcon name="arrow-right" :size="24" />
    </NuxtLink>
  </div>
</template>

<style scoped>
@font-face {
  font-family: "PanelTale Garamond";
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url("/fonts/account/eb-garamond-regular-cyrillic.woff2") format("woff2");
  unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116;
}
@font-face {
  font-family: "PanelTale Garamond";
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url("/fonts/account/eb-garamond-regular-latin.woff2") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+0308, U+0329, U+2000-206F, U+20AC, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: "PanelTale Liter";
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url("/fonts/account/liter-regular-cyrillic.woff2") format("woff2");
  unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116;
}
@font-face {
  font-family: "PanelTale Liter";
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url("/fonts/account/liter-regular-latin.woff2") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+0308, U+0329, U+2000-206F, U+20AC, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}
.wizard {
  --w-font-display: "PanelTale Garamond", "Noto Serif SC", "Songti SC", serif;
  --w-font-ui: "PanelTale Liter", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  --w-paper: #f3eadb;
  --w-ink: #141a30;
  --w-ink-rgb: 20 26 48;
  --w-paper-rgb: 243 234 219;
  --w-vermilion: #e0522d;
  --vermilion: #e0522d;
  --ink: #1b1f36;
  min-height: 100vh;
  overflow-x: clip;
  display: flex;
  flex: 1;
  flex-direction: column;
  background: var(--paper);
}

/* ── Header overrides ── */
.wizard :deep(.site-header) {
  position: relative;
  z-index: 70;
  border-bottom: none;
  background: transparent;
}
.wizard :deep(.site-header__row) {
  width: 100%;
  max-width: none;
  min-height: 88px;
  margin: 0;
  padding-inline: 64px;
}
.wizard :deep(.logo) {
  font-family: var(--w-font-display);
  font-size: 26px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 0.5px;
}
.wizard :deep(.auth-link),
.wizard :deep(.lang) {
  font-family: var(--w-font-ui);
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
}
.wizard :deep(.lang) {
  gap: 16px;
}
.wizard :deep(.lang a) {
  opacity: 0.6;
}
.wizard :deep(.lang a[aria-current="page"]) {
  opacity: 1;
}
.wizard :deep(.auth-link) {
  opacity: 0.6;
}

/* ── Steps bar ── */
.steps {
  position: relative;
  z-index: 70;
  max-width: none;
  display: flex;
  align-items: center;
  height: 76px;
  padding: 0 64px;
  border-bottom: 1px solid rgb(var(--w-paper-rgb) / 0.2);
  background: transparent;
}
.steps__list {
  display: flex;
  align-items: center;
  gap: 0;
  margin: 0 auto;
  padding: 0;
  list-style: none;
}
.steps__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0;
  border: none;
  font-family: var(--w-font-ui);
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
  color: rgb(var(--w-paper-rgb) / 0.6);
  white-space: nowrap;
}
.steps__item::before {
  content: "";
  display: block;
  width: 32px;
  height: 1px;
  margin-inline: 12px 4px;
  background: rgb(var(--w-paper-rgb) / 0.2);
  flex-shrink: 0;
}
.steps__item:first-child::before {
  display: none;
}
.steps__marker {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(var(--w-paper-rgb) / 0.3);
  border-radius: 0;
  background: transparent;
}
.steps__item--current .steps__marker {
  border-color: var(--w-vermilion);
  background: var(--w-vermilion);
}
.steps__item--done .steps__marker {
  border-color: rgb(var(--w-paper-rgb) / 0.2);
  background: transparent;
  color: var(--w-vermilion);
}
.steps__label {
  color: rgb(var(--w-paper-rgb) / 0.6);
}
.steps__item--current .steps__label {
  color: var(--w-paper);
}
.steps__item--done .steps__label {
  color: rgb(var(--w-paper-rgb) / 0.6);
}
.steps__mobile {
  display: none;
  margin: 0;
  font-weight: 600;
}

/* ── Arrows in steps bar ── */
.steps__arrow {
  position: absolute;
  top: 14px;
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(var(--w-paper-rgb) / 0.2);
  border-radius: 0;
  background: transparent;
  color: rgb(var(--w-paper-rgb) / 0.6);
  text-decoration: none;
  transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease;
  cursor: pointer;
}
.steps__arrow--prev {
  left: 64px;
}
.steps__arrow--next {
  right: 64px;
  border-color: var(--w-vermilion);
  background: var(--w-vermilion);
  color: var(--w-paper);
}
.steps__arrow--next:hover {
  background: #c9432a;
}
.steps__arrow--hidden {
  pointer-events: none;
}
.steps__arrow--next.steps__arrow--hidden {
  border-color: rgb(var(--w-paper-rgb) / 0.2);
  background: transparent;
  color: rgb(var(--w-paper-rgb) / 0.6);
}
.steps__arrow:hover {
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
}
.steps__arrow--next.steps__arrow:hover {
  border-color: transparent;
  background: #c9432a;
  color: var(--w-paper);
}

/* ── Main ── */
.wizard__main {
  width: 100%;
  max-width: 1312px;
  flex: 1;
  padding: 48px 64px 56px;
  transform-origin: 50% 30%;
}
.wizard__back-link {
  display: inline-block;
  margin-bottom: var(--s5);
  font-weight: 600;
}
.wizard__step-label {
  color: var(--w-vermilion);
  font-family: var(--w-font-ui);
  font-size: 0.8125rem;
  letter-spacing: 4px;
  text-transform: uppercase;
}
.wizard__head {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 32px;
}
.wizard__head h1 {
  font-family: var(--w-font-display);
  font-size: clamp(2rem, 3.5vw, 2.5rem);
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-weight: 400;
}
.wizard--world .wizard__head h1 {
  font-size: clamp(2.5rem, 4.4vw, 4rem);
  line-height: 1.08;
}
.wizard__head .lead {
  max-width: 56ch;
  font-size: 1rem;
  line-height: 1.6;
  color: var(--ink-soft);
}

/* ── Bottom nav (mobile fallback) ── */
.wizard-nav {
  position: relative;
  z-index: 20;
  margin-top: auto;
  padding-block: var(--s4);
  border-top: 1px solid rgb(var(--w-ink-rgb) / 0.2);
  background: rgb(var(--w-paper-rgb) / 0.96);
}
.wizard-nav__row {
  max-width: 1312px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}

/* ════════════════════════════════════════════
   WORLD variant
   ════════════════════════════════════════════ */
.wizard--world {
  background: var(--w-ink);
  color: var(--w-paper);
}
.wizard--world :deep(.site-header) {
  border-bottom: none;
  background: var(--w-ink);
  color: var(--w-paper);
}
.wizard--world :deep(.site-header__row) {
  min-height: 88px;
  padding-inline: 64px;
}
.wizard--world :deep(.logo) {
  font-family: var(--w-font-display);
  font-size: 1.625rem;
  letter-spacing: 0.5px;
  color: var(--w-paper);
}

/* World steps */
.wizard--world .steps {
  height: 76px;
  padding: 0 64px;
  border-bottom: 1px solid rgb(var(--w-paper-rgb) / 0.2);
  background: var(--w-ink);
}
.wizard--world .steps__marker {
  border: 1px solid rgb(var(--w-paper-rgb) / 0.2);
}
.wizard--world .steps__item--current .steps__marker {
  border-color: var(--w-vermilion);
  background: var(--w-vermilion);
}
.wizard--world .steps__item--done .steps__marker {
  border-color: rgb(var(--w-paper-rgb) / 0.2);
  background: transparent;
  color: var(--w-vermilion);
}
.wizard--world .steps .steps__arrow {
  border: 1px solid rgb(var(--w-paper-rgb) / 0.2);
}
.wizard--world .steps .steps__arrow--next:not(.steps__arrow--hidden) {
  border-color: var(--w-vermilion);
  background: var(--w-vermilion);
}

/* World main */
.wizard--world .wizard__main {
  position: relative;
  max-width: 1440px;
  padding: 48px 64px 56px;
}
.wizard--world .wizard__head {
  position: absolute;
  top: 48px;
  left: 64px;
  z-index: 5;
  gap: 16px;
  margin: 0;
  max-width: calc(100% - 128px);
}
.wizard--world .wizard__step-label {
  margin: 0;
  font-size: 13px;
  line-height: 24px;
}
.wizard--world .wizard__head h1 {
  margin: 0;
  color: var(--w-paper);
  font-family: var(--w-font-display);
  font-size: 64px;
  font-weight: 400;
  line-height: 1.1;
  letter-spacing: 0;
}
.wizard--world .wizard__head .lead {
  max-width: none;
  margin: 0;
  font-family: var(--w-font-ui);
  font-size: 15px;
  font-weight: 400;
  line-height: 24px;
  color: rgb(var(--w-paper-rgb) / 0.72);
}
.wizard--world:not([data-step="0"]) .wizard__head h1 {
  font-size: 56px;
}
.wizard--world[data-step="1"] .wizard__head h1 {
  line-height: 1.1;
}
.wizard--world[data-step="0"] .wizard__head .lead {
  max-width: 560px;
}
.wizard--world[data-step="1"] .wizard__head .lead,
.wizard--world[data-step="2"] .wizard__head .lead {
  max-width: 480px;
}
.wizard--world[data-step="3"] .wizard__head .lead {
  max-width: 440px;
}
.wizard--world[data-step="4"] .wizard__head .lead {
  max-width: 720px;
}
.wizard--world .wizard__back-link {
  color: var(--w-paper);
}

/* World bottom nav */
.wizard--world .wizard-nav {
  border-color: rgb(var(--w-paper-rgb) / 0.2);
  background: var(--w-ink);
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__back) {
  gap: 10px;
  border-color: rgb(var(--w-paper-rgb) / 0.35);
  background: transparent;
  color: var(--w-paper);
  font-weight: 600;
  box-shadow: none;
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__back:hover) {
  border-color: rgb(var(--w-paper-rgb) / 0.75);
  background: rgb(var(--w-paper-rgb) / 0.07);
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__next) {
  gap: 10px;
  border-color: var(--w-paper);
  background: var(--w-paper);
  color: var(--w-ink);
  box-shadow: none;
  transition: transform 140ms ease, background-color 140ms ease;
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__next:hover) {
  background: rgb(255 253 248);
  transform: translateY(-2px);
}
.wizard--world .wizard-nav__row :deep(.wizard-nav__next svg) {
  color: var(--w-vermilion);
}

/* ── Desktop: hide bottom nav when arrows visible ── */
@media (min-width: 761px) {
  .wizard--world .wizard-nav {
    display: none;
  }
}

/* ── Desktop: viewport-height layout, page stage fills the remaining space ── */
@media (min-width: 1280px) {
  .wizard {
    height: 100vh;
    height: 100dvh;
  }
  .wizard__main {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .wizard--world[data-step="4"] .wizard__main {
    padding-top: 32px;
    padding-bottom: 32px;
  }
  .wizard--world[data-step="4"] .wizard__head {
    top: 32px;
  }
}

/* ── Edge arrows (fixed position, for e2e + desktop) ── */
.wizard-edge {
  position: fixed;
  top: 46%;
  left: 18px;
  z-index: 55;
  width: 48px;
  height: 48px;
  display: none;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(var(--w-paper-rgb) / 0.38);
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
  background: var(--w-vermilion);
  border-color: transparent;
}
.wizard-edge:hover {
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
  transform: translateY(-50%) scale(1.05);
}
.wizard-edge--next:hover {
  background: #c9432a;
  color: var(--w-paper);
  border-color: transparent;
}
@media (min-width: 1051px) {
  .wizard-edge {
    display: none;
  }
}

/* ════════════════════════════════════════════
   MOBILE
   ════════════════════════════════════════════ */
@media (max-width: 760px) {
  .wizard :deep(.site-header__row) {
    min-height: 64px;
    padding-inline: var(--pad-x);
  }
  .wizard--world :deep(.site-header__row) {
    min-height: 64px;
    padding-inline: 20px;
  }
  .steps,
  .wizard--world .steps {
    height: 56px;
    padding: 0 20px;
  }
  .steps__list {
    gap: 0;
    display: flex;
  }
  .steps__item {
    gap: 0;
    padding: 0;
  }
  .steps__item::before {
    width: 12px;
    margin-inline: 9px 7px;
  }
  .steps__marker {
    width: 22px;
    height: 22px;
    flex: 0 0 22px;
    border-radius: 0;
    font-size: 11px;
    font-weight: 400;
    line-height: 24px;
    text-align: center;
    color: var(--paper);
  }
  .steps__label {
    display: none;
  }
  .steps__item--current .steps__label {
    display: inline;
    margin-left: 6px;
    font-size: 12px;
  }
  .steps__arrow {
    display: none;
  }
  .steps__arrow--hidden {
    display: none;
  }
  .steps__mobile {
    display: none;
  }
  .wizard__main {
    padding: 28px var(--pad-x) 116px;
  }
  .wizard--world .wizard__main {
    flex: none;
    max-width: none;
    padding: 0 20px 50px;
  }
  .wizard--world .wizard__head {
    position: static;
    gap: 10px;
    max-width: none;
    margin-bottom: 20px;
    padding: 28px 0 0;
  }
  .wizard__step-label,
  .wizard--world .wizard__step-label {
    font-size: 11px;
    line-height: 24px;
    letter-spacing: 3px;
  }
  .wizard--world .wizard__head h1,
  .wizard--world:not([data-step="0"]) .wizard__head h1,
  .wizard--world[data-step="1"] .wizard__head h1 {
    height: auto;
    font-size: 36px;
    line-height: 1.15;
    letter-spacing: 0;
  }
  .wizard--world .wizard__head .lead {
    max-width: 350px;
    font-size: 13px;
    line-height: 20px;
    white-space: normal;
  }
  .wizard--world[data-step="1"] .wizard__head .lead {
    white-space: normal;
  }
  .wizard--world[data-step="4"] .wizard__head h1 {
    max-width: 330px;
    font-size: 34px;
    line-height: 38px;
  }
  .wizard--world[data-step="4"] :deep(.logo) {
    font-size: 20px;
  }
  .wizard--world[data-step="4"] :deep(.lang) {
    font-size: 12px;
  }
  .wizard__head {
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
    position: relative;
    bottom: auto;
    z-index: 40;
    margin-top: 0;
    padding: 0;
    border: 0;
  }
  .wizard-nav__row {
    max-width: none;
    gap: 12px;
    padding: 0 20px;
  }
  .wizard-nav__row :deep(.btn) {
    min-height: 52px;
    padding-inline: 16px;
    border-radius: 0;
    font-family: var(--w-font-ui);
    font-size: 14px;
    font-weight: 400;
    line-height: 24px;
  }
  .wizard-nav__row :deep(.wizard-nav__back) {
    width: 96px;
    flex: 0 0 96px;
    justify-content: center;
    gap: 8px;
  }
  .wizard-nav__row :deep(.wizard-nav__next) {
    flex: 1;
    justify-content: center;
    gap: 8px;
    background: var(--w-vermilion);
    color: var(--w-paper);
  }
  .wizard-nav__row :deep(.wizard-nav__next svg) {
    width: 12px;
    height: 12px;
    color: var(--w-paper);
  }
  .wizard--world .wizard-nav__row {
    gap: 13px;
  }
  .wizard--world .wizard-nav__row :deep(.wizard-nav__back) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid rgb(var(--w-paper-rgb) / 0.2);
    background: transparent;
    color: rgb(var(--w-paper-rgb) / 0.6);
    font-weight: 400;
    box-shadow: none;
  }
  .wizard--world .wizard-nav__row :deep(.wizard-nav__next) {
    border: 0;
    background: var(--w-vermilion);
    color: var(--w-paper);
    font-weight: 400;
    transform: none;
  }
  .wizard--world .wizard-nav {
    position: sticky;
    bottom: 0;
    padding: 10px 0 max(10px, env(safe-area-inset-bottom));
    border-top: 1px solid rgb(var(--w-paper-rgb) / 0.2);
    background: var(--w-ink);
  }
}
@media (max-width: 390px) {
  .wizard-nav__row :deep(.btn) {
    padding-inline: 16px;
  }
}
</style>
