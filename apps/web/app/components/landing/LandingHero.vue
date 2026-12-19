<script setup lang="ts">
const { t } = useI18n();
const localePath = useLocalePath();
const titleLines = computed(() => t("hero.title").split("\n"));
const { email, refreshMe } = useAuth();
onMounted(() => {
  if (!email.value) void refreshMe();
});
const createPath = computed(() => email.value ? localePath("/account") : localePath({ name: "login", query: { next: "/account" } }));
</script>

<template>
  <section class="hero" aria-labelledby="hero-title">
    <SiteHeader tone="ink" />
    <div class="hero__art">
      <picture>
        <source media="(max-width: 1023px), (max-width: 1100px) and (max-height: 850px)" type="image/avif" srcset="/img/hero-m-480.avif 480w, /img/hero-m-800.avif 800w" sizes="100vw" />
        <source media="(max-width: 1023px), (max-width: 1100px) and (max-height: 850px)" type="image/webp" srcset="/img/hero-m-480.webp 480w, /img/hero-m-800.webp 800w" sizes="100vw" />
        <source type="image/avif" srcset="/img/hero-960.avif 960w, /img/hero-1440.avif 1440w, /img/hero-2048.avif 2048w" sizes="100vw" />
        <source type="image/webp" srcset="/img/hero-960.webp 960w, /img/hero-1440.webp 1440w, /img/hero-2048.webp 2048w" sizes="100vw" />
        <img
          src="/img/hero-1440.webp"
          width="2048"
          height="1152"
          :alt="t('hero.imageAlt')"
          loading="eager"
          fetchpriority="high"
          decoding="async"
        />
      </picture>
    </div>
    <div class="container hero__content">
      <h1 id="hero-title" class="hero__title">
        <span v-for="(line, index) in titleLines" :key="index" class="hero__title-line" :class="`hero__title-line--${index + 1}`">{{ line }}</span>
      </h1>
      <p class="hero__lead">{{ t("hero.lead") }}</p>
      <div class="hero__actions">
        <UiButton :to="createPath">{{ t("hero.primary") }}</UiButton>
        <UiButton href="#styles" variant="on-ink">{{ t("hero.secondary") }}</UiButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero {
  --hero-display: "Tenor Sans", sans-serif;
  --hero-ui: "Onest", sans-serif;
  position: relative;
  isolation: isolate;
  min-height: 100svh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--ink);
  color: var(--paper);
  font-family: var(--hero-ui);
}
.hero :deep(.site-header) {
  background: rgb(28 27 46 / 0.88);
  animation: hero-header 700ms 150ms ease-out both;
}
.hero :deep(.site-header__row) {
  position: relative;
  min-height: 84px;
  border-bottom: 1px solid rgb(243 234 219 / 0.22);
}
.hero :deep(.logo) {
  position: absolute;
  left: 50%;
  margin: 0;
  transform: translateX(-50%);
  font-family: "Unbounded", sans-serif;
  font-size: 1.0625rem;
  font-weight: 500;
  letter-spacing: 0.035em;
}
.hero :deep(.lang) {
  margin-left: auto;
}
.hero :deep(.nav a),
.hero :deep(.lang a) {
  color: var(--paper);
  font-family: var(--hero-ui);
  font-size: 0.875rem;
  font-weight: 500;
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.55);
}
.hero :deep(.lang a:not([aria-current="page"])) {
  opacity: 0.85;
}
.hero__art {
  position: absolute;
  inset: 0;
  z-index: -1;
  animation: hero-art 1400ms cubic-bezier(0.22, 0.7, 0.2, 1) both;
}
.hero__art picture {
  display: block;
  width: 100%;
  height: 100%;
}
.hero__art img {
  width: 100%;
  height: 100%;
  max-width: none;
  object-fit: cover;
  object-position: 50% 50%;
}
.hero__art::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(90deg, rgb(28 27 46 / 0.94) 0%, rgb(28 27 46 / 0.8) 26%, rgb(28 27 46 / 0.2) 47%, rgb(28 27 46 / 0) 64%),
    linear-gradient(180deg, rgb(28 27 46 / 0.42) 0%, rgb(28 27 46 / 0) 22%, rgb(28 27 46 / 0) 78%, rgb(28 27 46 / 0.2) 100%);
}
.hero__content {
  position: relative;
  z-index: 1;
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  gap: 26px;
  padding-block: var(--s7) var(--s8);
  animation: hero-content 900ms 450ms ease-out both;
}
.hero__title {
  max-width: 520px;
  color: var(--paper);
  font-family: var(--hero-display);
  font-size: clamp(3rem, 4vw, 3.5rem);
  font-weight: 400;
  line-height: 1.08;
  letter-spacing: -0.04em;
  text-wrap: initial;
}
.hero__title-line {
  display: block;
}
.hero__title-line--3 {
  margin-left: 0;
}
.hero__lead {
  max-width: 380px;
  color: rgb(243 234 219 / 0.84);
  font-size: 1.125rem;
  font-weight: 400;
  line-height: 1.65;
}
.hero__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s5);
  margin-top: var(--s2);
  font-family: var(--hero-ui);
}
.hero__actions :deep(.btn) {
  font-family: var(--hero-ui);
  font-size: 1rem;
  font-weight: 600;
}
.hero__actions :deep(.btn--on-ink) {
  padding-inline: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
  color: rgb(243 234 219 / 0.96);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 5px;
}
.hero__actions :deep(.btn--primary):hover {
  transform: translate(-2px, -2px);
  box-shadow: 6px 6px 0 var(--ink);
}
.hero__actions :deep(.btn--primary):active {
  transform: translate(4px, 4px);
  box-shadow: none;
}

@keyframes hero-art {
  from { clip-path: inset(0 0 100% 0); }
  to { clip-path: inset(0); }
}
@keyframes hero-content {
  from { opacity: 0; transform: translateY(24px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes hero-header {
  from { opacity: 0; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .hero__art,
  .hero__content,
  .hero :deep(.site-header) {
    animation: none;
  }
}
@media (max-width: 1023px) {
  .hero :deep(.nav) {
    display: none;
  }
  .hero :deep(.logo) {
    position: static;
    left: auto;
    margin-right: auto;
    transform: none;
  }
  .hero :deep(.lang) {
    margin-left: 0;
  }
  .hero__title {
    max-width: 480px;
    font-size: clamp(2.75rem, 5vw, 3.5rem);
  }
}

@media (min-width: 768px) and (max-width: 1023px), (min-width: 768px) and (max-width: 1100px) and (max-height: 850px) {
  .hero :deep(.site-header__row) {
    min-height: 76px;
    padding-inline: 24px;
  }
  .hero :deep(.logo) {
    font-size: 1rem;
  }
  .hero :deep(.lang) {
    gap: 12px;
  }
  .hero :deep(.nav) {
    gap: 16px;
    margin-left: 128px;
  }
  .hero__content {
    order: 2;
    flex: 0 0 auto;
    justify-content: flex-start;
    gap: 18px;
    max-width: 680px;
    padding-block: 32px 28px;
  }
  .hero__title {
    max-width: 680px;
    font-size: clamp(2.5rem, 6vw, 3.5rem);
  }
  .hero__lead {
    max-width: 560px;
    font-size: 1.0625rem;
  }
  .hero__actions {
    gap: 16px;
  }
  .hero__actions :deep(.btn) {
    min-height: 52px;
  }
  .hero__art {
    position: relative;
    inset: auto;
    order: 3;
    flex: 1 0 min(54svh, 560px);
    min-height: min(54svh, 560px);
    margin-top: 0;
  }
  .hero__art img {
    object-fit: contain;
    object-position: 50% 100%;
  }
  .hero__art::after {
    background: linear-gradient(180deg, var(--ink) 0%, rgb(28 27 46 / 0) 18%);
  }
}
@media (min-width: 768px) and (max-width: 1100px) and (max-height: 850px) {
  .hero__content {
    padding-block: 24px;
  }
  .hero__art {
    flex-basis: 340px;
    min-height: 340px;
  }
}
@media (max-width: 767px) {
  .hero :deep(.site-header__row) {
    min-height: 68px;
    padding-inline: 16px;
  }
  .hero :deep(.logo) {
    font-size: 0.9375rem;
  }
  .hero :deep(.lang) {
    gap: 12px;
  }
  .hero :deep(.lang a) {
    font-size: 0.9375rem;
  }
  .hero__art {
    position: relative;
    inset: auto;
    order: 3;
    flex: 1 0 260px;
    width: 100%;
    min-height: 260px;
    margin-top: calc(-1 * var(--s2));
  }
  .hero__art img {
    object-position: 50% 100%;
  }
  .hero__art::after {
    background: linear-gradient(180deg, var(--ink) 0%, rgb(28 27 46 / 0.72) 5%, rgb(28 27 46 / 0) 24%);
  }
  .hero__content {
    order: 2;
    flex: 0 0 auto;
    justify-content: flex-start;
    gap: var(--s2);
    padding-block: var(--s2) var(--s3);
    padding-inline: 16px;
  }
  .hero__title {
    max-width: 100%;
    font-size: clamp(2.375rem, 9.75vw, 2.625rem);
    line-height: 1.03;
    letter-spacing: -0.03em;
  }
  .hero__title-line--3 {
    margin-left: 0;
  }
  .hero__lead {
    max-width: 100%;
    font-size: 1.0625rem;
    line-height: 1.45;
  }
  .hero__actions {
    width: 100%;
    gap: var(--s1);
    margin-top: var(--s1);
  }
  .hero__actions > * {
    flex: 1 1 100%;
  }
  .hero__actions :deep(.btn--on-ink) {
    min-height: 44px;
    padding-inline: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: rgb(243 234 219 / 0.96);
    font-weight: 500;
    text-decoration: underline;
    text-underline-offset: 5px;
  }
}
</style>
