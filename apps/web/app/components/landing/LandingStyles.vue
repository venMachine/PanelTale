<script setup lang="ts">
import { STYLES } from "~/data/catalog";
import type Lenis from "lenis";
const { t } = useI18n();
const root = ref<HTMLElement | null>(null);
const cinematic = ref(false);
const active = ref(0);
const progress = ref(0);
let lenis: Lenis | null = null;
let cleanup: (() => void) | null = null;

const weight = (index: number) => Math.max(0, 1 - Math.abs(progress.value * (STYLES.length - 1) - index));
const sceneStyle = (index: number) => {
  if (!cinematic.value) return {};
  const value = weight(index);
  return {
    opacity: value,
    zIndex: value >= 0.5 ? 2 : 1,
    pointerEvents: value >= 0.5 ? "auto" : "none",
  };
};
const coverStyle = (index: number) => {
  if (!cinematic.value) return {};
  const closed = (1 - weight(index)) * 50;
  return { clipPath: `inset(0 ${closed}% 0 ${closed}%)` };
};
const contentStyle = (index: number) => {
  if (!cinematic.value) return {};
  return { opacity: Math.max(0, (weight(index) - 0.8) / 0.2) };
};

onMounted(async () => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !root.value || lenis) return;
  cinematic.value = true;
  await nextTick();
  const desktop = window.matchMedia("(min-width: 1024px)").matches;
  const [{ gsap }, { ScrollTrigger }, lenisModule] = await Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    desktop ? import("lenis") : Promise.resolve(null),
  ]);
  gsap.registerPlugin(ScrollTrigger);
  let raf: ((time: number) => void) | null = null;
  let onVisibility: (() => void) | null = null;
  if (desktop && lenisModule) {
    const Lenis = lenisModule.default;
    lenis = new Lenis({
      duration: 0.9,
      smoothWheel: true,
      wheelMultiplier: 1,
      anchors: true,
      respectReducedMotion: true,
    });
    lenis.on("scroll", ScrollTrigger.update);
    raf = (time: number) => lenis?.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    onVisibility = () => document.hidden ? lenis?.stop() : lenis?.start();
    document.addEventListener("visibilitychange", onVisibility);
  }
  const trigger = ScrollTrigger.create({
    trigger: root.value.querySelector(".styles__stage"),
    start: "top top",
    end: "bottom bottom",
    scrub: 0.85,
    snap: {
      snapTo: 1 / (STYLES.length - 1),
      delay: 0,
      duration: { min: 0.2, max: 0.6 },
      ease: "power3.out",
      directional: false,
      inertia: false,
    },
    onUpdate: (self) => {
      progress.value = self.progress;
      active.value = Math.min(STYLES.length - 1, Math.round(self.progress * (STYLES.length - 1)));
    },
  });
  cleanup = () => {
    trigger.kill();
    if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
    if (raf) gsap.ticker.remove(raf);
    lenis?.destroy();
    lenis = null;
  };
  document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => {});
});
onBeforeUnmount(() => cleanup?.());
</script>

<template>
  <section id="styles" ref="root" class="styles section" :class="{ 'is-cinematic': cinematic }" aria-labelledby="styles-title">
    <div class="container">
      <div class="section-head">
        <h2 id="styles-title" class="h1">{{ t("styles.title") }}</h2>
        <p class="lead">{{ t("styles.lead") }}</p>
      </div>
    </div>
    <div class="styles__stage">
      <div class="styles__sticky">
        <ul class="shelf">
          <li
            v-for="(s, index) in STYLES"
            :key="s.id"
            class="book"
            :class="[`book--${s.id}`, { 'is-active': active === index }]"
            :aria-hidden="cinematic && active !== index"
            :style="sceneStyle(index)"
          >
            <div class="book__cover" :style="coverStyle(index)">
              <AppPicture
                :name="s.image"
                :widths="[320, 640]"
                :width="640"
                :height="960"
                :sizes="cinematic ? '(max-width: 1023px) 100vw, 58vw' : '(max-width: 640px) 50vw, 280px'"
                :eager="index === 0"
                :alt="t('styles.imageAlt', { name: t(`styles.items.${s.id}.name`) })"
              />
            </div>
            <div class="book__content" :style="contentStyle(index)">
              <span class="book__index">0{{ index + 1 }} / 04</span>
              <h3 class="book__name">{{ t(`styles.items.${s.id}.name`) }}</h3>
              <p class="book__tagline">{{ t(`styles.items.${s.id}.tagline`) }}</p>
            </div>
          </li>
        </ul>
        <div class="styles__progress" aria-hidden="true"><span :style="{ transform: `scaleX(${progress})` }" /></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
}
.styles__stage {
  max-width: calc(var(--container) + 2 * var(--pad-x));
  margin-inline: auto;
  padding-inline: var(--pad-x);
}
.shelf {
  list-style: none;
  margin: 0;
  padding: 0 0 var(--s5);
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--s6);
  border-bottom: 1px solid rgb(28 27 46 / 0.32);
}
.book__cover {
  border: var(--frame);
  border-radius: 1px 3px 3px 1px;
  overflow: hidden;
  box-shadow: inset 6px 0 0 rgb(28 27 46 / 0.35);
  aspect-ratio: 2 / 3;
  position: relative;
}
.book__cover::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 7px;
  background: linear-gradient(90deg, rgb(28 27 46 / 0.45), rgb(28 27 46 / 0));
  z-index: 1;
}
.book__cover :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.book__index {
  display: none;
}
.book__name {
  margin-top: var(--s4);
}
.book__tagline {
  margin-top: var(--s2);
  color: var(--ink-soft);
  font-size: var(--fs-small);
}
.styles__progress {
  display: none;
}
.is-cinematic {
  padding-bottom: 0;
}
.is-cinematic .section-head {
  margin-bottom: var(--s8);
}
.is-cinematic .styles__stage {
  max-width: none;
  height: 320vh;
  margin: 0;
  padding: 0;
}
.is-cinematic .styles__sticky {
  position: sticky;
  top: 0;
  height: 100svh;
  overflow: hidden;
  background: var(--ink);
}
.is-cinematic .shelf {
  display: block;
  height: 100%;
  padding: 0;
  border: 0;
}
.is-cinematic .book {
  --scene-bg: var(--ink);
  --scene-text: var(--paper);
  --scene-muted: rgb(243 234 219 / 0.72);
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--scene-bg);
  color: var(--scene-text);
  opacity: 0;
  pointer-events: none;
}
.is-cinematic .book.is-active {
  opacity: 1;
  pointer-events: auto;
}
.is-cinematic .book--manga {
  --scene-bg: #d9d5cc;
  --scene-text: #1c1b2e;
  --scene-muted: rgb(28 27 46 / 0.7);
}
.is-cinematic .book--superhero {
  --scene-bg: #172b43;
}
.is-cinematic .book--fairytale {
  --scene-bg: #59442e;
}
.is-cinematic .book--webtoon {
  --scene-bg: #111a2c;
}
.is-cinematic .book__cover {
  position: absolute;
  inset: 0 0 0 42%;
  border: 0;
  border-radius: 0;
  aspect-ratio: auto;
  box-shadow: none;
}
.is-cinematic .book__cover::before {
  inset: 0;
  width: auto;
  z-index: 1;
  background: linear-gradient(90deg, var(--scene-bg) 0%, color-mix(in srgb, var(--scene-bg) 55%, transparent) 12%, transparent 38%);
}
.is-cinematic .book__cover :deep(picture) {
  display: block;
  width: 100%;
  height: 100%;
}
.is-cinematic .book__cover :deep(img) {
  transform: scale(1.045);
  transition: transform 1600ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
.is-cinematic .book.is-active .book__cover :deep(img) {
  transform: scale(1);
}
.is-cinematic .book__content {
  position: absolute;
  z-index: 2;
  top: 50%;
  left: max(var(--pad-x), calc((100vw - var(--container)) / 2 + var(--pad-x)));
  width: min(40vw, 560px);
  transform: translateY(-50%);
}
.is-cinematic .book__index {
  display: block;
  margin-bottom: var(--s6);
  color: var(--scene-muted);
  font-family: var(--font-text);
  font-size: 0.875rem;
  font-weight: 500;
}
.is-cinematic .book__name {
  margin: 0;
  color: var(--scene-text);
  font-size: clamp(4.5rem, 8vw, 8rem);
  line-height: 0.98;
  letter-spacing: -0.055em;
  text-wrap: balance;
}
.is-cinematic .book__tagline {
  max-width: 31ch;
  margin-top: var(--s6);
  color: var(--scene-muted);
  font-size: 1.125rem;
  line-height: 1.65;
}
.is-cinematic .book--manga .book__content {
  top: 56%;
  transform: translateY(-50%);
}
.is-cinematic .book--superhero .book__cover {
  inset: 0 42% 0 0;
}
.is-cinematic .book--superhero .book__cover::before {
  background: linear-gradient(270deg, var(--scene-bg) 0%, color-mix(in srgb, var(--scene-bg) 55%, transparent) 12%, transparent 38%);
}
.is-cinematic .book--superhero .book__cover :deep(img) {
  object-position: 50% 86%;
}
.is-cinematic .book--superhero .book__content {
  right: max(var(--pad-x), calc((100vw - var(--container)) / 2 + var(--pad-x)));
  left: auto;
  text-align: right;
}
.is-cinematic .book--superhero .book__tagline {
  margin-left: auto;
}
.is-cinematic .book--manga .book__cover :deep(img) {
  object-position: 50% 86%;
}
.is-cinematic .book--fairytale .book__cover {
  inset: 0;
}
.is-cinematic .book--fairytale .book__cover :deep(img) {
  object-position: 50% 68%;
}
.is-cinematic .book--fairytale .book__cover::before {
  background:
    linear-gradient(90deg, rgb(39 30 20 / 0.82) 0%, rgb(39 30 20 / 0.32) 38%, transparent 68%),
    linear-gradient(180deg, rgb(39 30 20 / 0.35) 0%, transparent 48%);
}
.is-cinematic .book--fairytale .book__content {
  top: var(--s9);
  transform: none;
}
.is-cinematic .book--fairytale .book__tagline {
  max-width: 34ch;
  padding: var(--s3) var(--s4);
  background: linear-gradient(90deg, rgb(39 30 20 / 0.72) 0%, rgb(39 30 20 / 0.4) 65%, transparent 100%);
}
.is-cinematic .book--webtoon .book__cover :deep(img) {
  object-position: 50% 82%;
}
.is-cinematic .styles__progress {
  position: absolute;
  z-index: 4;
  right: var(--s7);
  bottom: var(--s6);
  display: block;
  width: 160px;
  height: 1px;
  background: rgb(243 234 219 / 0.28);
}
.is-cinematic .styles__progress span {
  display: block;
  width: 100%;
  height: 100%;
  background: currentColor;
  transform-origin: left;
}
@media (max-width: 1023px) {
  .is-cinematic .styles__stage {
    height: 300vh;
  }
  .is-cinematic .book {
    padding: 0;
  }
  .is-cinematic .book__cover,
  .is-cinematic .book--superhero .book__cover,
  .is-cinematic .book--fairytale .book__cover {
    inset: 0;
  }
  .is-cinematic .book__cover::before,
  .is-cinematic .book--superhero .book__cover::before,
  .is-cinematic .book--fairytale .book__cover::before {
    inset: 0;
    width: auto;
    background:
      linear-gradient(180deg, rgb(15 14 29 / 0.3) 0%, rgb(15 14 29 / 0.08) 34%, rgb(15 14 29 / 0.82) 100%);
  }
  .is-cinematic .book--manga .book__cover::before {
    background:
      linear-gradient(180deg, rgb(217 213 204 / 0.2) 0%, rgb(217 213 204 / 0.05) 34%, rgb(217 213 204 / 0.88) 100%);
  }
  .is-cinematic .book__cover :deep(img) {
    object-position: 50% 34%;
  }
  .is-cinematic .book__content,
  .is-cinematic .book--manga .book__content,
  .is-cinematic .book--superhero .book__content,
  .is-cinematic .book--fairytale .book__content {
    top: auto;
    right: var(--pad-x);
    bottom: 12svh;
    left: var(--pad-x);
    width: auto;
    max-width: none;
    transform: none;
    text-align: left;
  }
  .is-cinematic .book--superhero .book__tagline {
    margin-left: 0;
  }
  .is-cinematic .book__index {
    margin-bottom: var(--s3);
  }
  .is-cinematic .book__name {
    font-size: clamp(2.75rem, 11vw, 4.5rem);
  }
  .is-cinematic .book__tagline {
    max-width: 34ch;
    margin-top: var(--s4);
    padding: 0;
    background: none;
    font-size: 1rem;
  }
  .is-cinematic .styles__progress {
    right: var(--pad-x);
    bottom: var(--s5);
  }
}
@media (max-width: 900px) {
  .shelf {
    grid-template-columns: repeat(2, 1fr);
    gap: var(--s5) var(--s4);
    border-bottom: 0;
  }
}
@media (max-width: 640px) {
  .shelf {
    grid-template-columns: 1fr;
    gap: var(--s6);
  }
  .book {
    padding: var(--s4);
  }
  .book--manga {
    background: #d9d5cc;
  }
  .book--superhero {
    background: #172b43;
    color: var(--paper);
  }
  .book--fairytale {
    background: #59442e;
    color: var(--paper);
  }
  .book--webtoon {
    background: #111a2c;
    color: var(--paper);
  }
  .book__cover {
    aspect-ratio: 4 / 5;
    border: 0;
    box-shadow: none;
  }
  .book:first-child .book__cover {
    aspect-ratio: 1 / 1;
  }
  .book:first-child .book__cover :deep(img) {
    object-position: 50% 68%;
  }
  .book__name {
    margin-top: var(--s4);
    font-size: 2rem;
  }
  .book__tagline {
    font-size: 1rem;
  }
  .book--superhero .book__tagline,
  .book--fairytale .book__tagline,
  .book--webtoon .book__tagline {
    color: rgb(243 234 219 / 0.76);
  }
}
</style>
