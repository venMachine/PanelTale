<script setup lang="ts">
const { t } = useI18n();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);
const titleLines = computed(() => t("hero.title").split("\n"));
const { email, refreshMe } = useAuth();
onMounted(() => {
  if (!email.value) void refreshMe();
});
const createPath = computed(() => email.value ? localePath("/account") : localePath({ name: "login", query: { next: "/account" } }));

useGsapReveal(root, (gsap, rootElement) => {
  const timeline = gsap.timeline({ defaults: { ease: "power3.out" } });
  timeline
    .from(rootElement.querySelectorAll(".hero__title-line"), { yPercent: 35, opacity: 0, duration: 0.6, stagger: 0.08 })
    .from(rootElement.querySelector(".hero__art"), { x: 42, scale: 1.035, opacity: 0, duration: 0.8 }, 0.08)
    .from(rootElement.querySelector(".hero__mini"), { rotate: -12, x: -22, opacity: 0, duration: 0.55 }, 0.38)
    .from(rootElement.querySelector(".hero__stamp"), { scale: 0.7, rotate: 20, opacity: 0, duration: 0.45 }, 0.5);
});
</script>

<template>
  <section ref="root" class="hero" aria-labelledby="hero-title">
    <SiteHeader tone="paper" />
    <div class="container hero__layout">
      <div class="hero__content">
        <div class="hero__kicker eyebrow"><span>{{ t("hero.primary") }}</span><span>№ 001</span></div>
        <h1 id="hero-title" class="hero__title">
          <span v-for="(line, index) in titleLines" :key="index" class="hero__title-line" :class="`hero__title-line--${index + 1}`">{{ line }}</span>
        </h1>
        <p class="hero__lead">{{ t("hero.lead") }}</p>
        <div class="hero__actions">
          <UiButton :to="createPath">{{ t("hero.primary") }}<AppIcon name="arrow-right" :size="21" /></UiButton>
          <UiButton href="#styles" variant="secondary">{{ t("hero.secondary") }}</UiButton>
        </div>
      </div>
      <div class="hero__visual">
        <div class="hero__art crop-frame">
          <picture>
            <source media="(max-width: 700px)" type="image/avif" srcset="/img/hero-m-480.avif 480w, /img/hero-m-800.avif 800w" sizes="100vw" />
            <source media="(max-width: 700px)" type="image/webp" srcset="/img/hero-m-480.webp 480w, /img/hero-m-800.webp 800w" sizes="100vw" />
            <source type="image/avif" srcset="/img/hero-960.avif 960w, /img/hero-1440.avif 1440w, /img/hero-2048.avif 2048w" sizes="(max-width: 700px) 100vw, 46vw" />
            <source type="image/webp" srcset="/img/hero-960.webp 960w, /img/hero-1440.webp 1440w, /img/hero-2048.webp 2048w" sizes="(max-width: 700px) 100vw, 46vw" />
            <img src="/img/hero-1440.webp" width="2048" height="1152" :alt="t('hero.imageAlt')" loading="eager" fetchpriority="high" decoding="async" />
          </picture>
          <div class="hero__caption eyebrow"><span>{{ t("hero.primary") }}</span><span>01 / 08</span></div>
        </div>
        <div class="hero__mini"><AppPicture name="style-manga" :widths="[320, 640]" :width="640" :height="960" sizes="150px" :alt="t('styles.imageAlt', { name: t('styles.items.manga.name') })" eager /></div>
        <span class="hero__stamp">{{ titleLines[0] }}</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero {
  background: var(--paper);
  color: var(--ink);
}
.hero__layout {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: var(--gutter);
  min-height: 700px;
  padding-block: var(--s6) var(--s8);
}
.hero__content {
  grid-column: 1 / 8;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.hero__kicker {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
  padding-bottom: var(--s4);
  border-bottom: 1px solid var(--ink);
}
.hero__title {
  max-width: none;
  margin-block: var(--s6) var(--s5);
  font-size: clamp(4.5rem, 7.2vw, 7.125rem);
  line-height: 0.94;
  text-wrap: initial;
}
.hero__title-line {
  display: block;
}
.hero__title-line--1 {
  white-space: nowrap;
}
.hero__title-line--2 {
  margin-left: 8%;
  color: var(--halftone);
}
.hero__lead {
  max-width: 475px;
  margin: auto 0 var(--s5) 8%;
  font-size: 1.125rem;
  line-height: 1.55;
}
.hero__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  margin-left: 8%;
}
.hero__visual {
  grid-column: 8 / 13;
  position: relative;
  min-width: 0;
  min-height: 580px;
}
.hero__art {
  position: absolute;
  inset: 0;
  color: var(--paper);
  clip-path: polygon(9% 0, 100% 0, 100% 92%, 90% 100%, 0 100%, 0 9%);
}
.hero__art picture,
.hero__art img {
  width: 100%;
  height: 100%;
}
.hero__art img {
  max-width: none;
  object-fit: cover;
  object-position: 60% center;
}
.hero__art::after {
  content: none;
}
.hero__caption {
  position: absolute;
  right: var(--s5);
  bottom: var(--s5);
  left: var(--s5);
  z-index: 3;
  display: flex;
  justify-content: space-between;
  gap: var(--s3);
  color: var(--paper);
}
.hero__mini {
  position: absolute;
  z-index: 4;
  top: 70px;
  left: -58px;
  width: 150px;
  aspect-ratio: 2 / 3;
  padding: 6px;
  background: var(--paper);
  box-shadow: 7px 7px 0 var(--ink);
  transform: rotate(-5deg);
}
.hero__mini :deep(picture),
.hero__mini :deep(img) {
  width: 100%;
  height: 100%;
}
.hero__mini :deep(img) {
  object-fit: cover;
}
.hero__stamp {
  position: absolute;
  z-index: 5;
  top: -14px;
  right: -8px;
  width: 96px;
  height: 96px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: var(--s3);
  border-radius: 50%;
  background: var(--acid);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  text-transform: uppercase;
  transform: rotate(9deg);
}
@media (max-width: 1100px) {
  .hero__layout { min-height: 620px; }
  .hero__title { font-size: clamp(3.75rem, 6.7vw, 5.5rem); }
  .hero__visual { min-height: 520px; }
  .hero__mini { left: -32px; width: 118px; }
}
@media (max-width: 700px) {
  .hero__layout {
    display: flex;
    flex-direction: column;
    gap: var(--s5);
    min-height: 0;
    padding-block: var(--s5) var(--s6);
  }
  .hero__title {
    margin-block: var(--s5) var(--s4);
    font-size: clamp(2.75rem, 12.8vw, 3.5rem);
    line-height: 0.96;
  }
  .hero__title-line--2 { margin-left: 0; }
  .hero__lead { margin: 0 0 var(--s4); font-size: 1rem; }
  .hero__actions { display: grid; grid-template-columns: 1fr; margin-left: 0; gap: var(--s2); }
  .hero__actions :deep(.btn) { width: 100%; }
  .hero__visual { min-height: 390px; margin-left: 18px; }
  .hero__mini { top: 32px; left: -20px; width: 92px; padding: 4px; box-shadow: 5px 5px 0 var(--ink); }
  .hero__stamp { top: -18px; right: 0; width: 74px; height: 74px; padding: 9px; font-size: 0.625rem; }
  .hero__caption { right: var(--s4); bottom: var(--s4); left: var(--s4); font-size: 0.625rem; }
}
@media (max-width: 350px) {
  .hero__visual { min-height: 340px; }
}
</style>
