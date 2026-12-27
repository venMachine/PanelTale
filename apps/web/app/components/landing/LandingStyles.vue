<script setup lang="ts">
import type { CSSProperties } from "vue";
import { STYLES } from "~/data/catalog";
const { t } = useI18n();
const root = ref<HTMLElement | null>(null);
const cinematic = ref(false);
const active = ref(0);
const progress = ref(0);
let cleanup: (() => void) | null = null;
let media: MediaQueryList | null = null;
let disposed = false;
let initializing = false;

const weight = (index: number) => Math.max(0, 1 - Math.abs(progress.value * (STYLES.length - 1) - index));
const sceneStyle = (index: number): CSSProperties => {
  if (!cinematic.value) return {};
  const value = weight(index);
  return { opacity: value, zIndex: value >= 0.5 ? 2 : 1, pointerEvents: value >= 0.5 ? "auto" : "none" };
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

async function createScene() {
  if (!root.value || !media?.matches || cinematic.value || initializing || disposed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  initializing = true;
  cinematic.value = true;
  await nextTick();
  const [{ gsap }, { ScrollTrigger }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger")]);
  if (disposed || !media.matches || !root.value) {
    cinematic.value = false;
    initializing = false;
    return;
  }
  gsap.registerPlugin(ScrollTrigger);
  const trigger = ScrollTrigger.create({
    trigger: root.value.querySelector(".styles__stage"),
    start: "top top",
    end: "bottom bottom",
    scrub: 0.7,
    snap: { snapTo: 1 / (STYLES.length - 1), delay: 0, duration: { min: 0.2, max: 0.5 }, ease: "power3.out", directional: false, inertia: false },
    onUpdate: (self) => {
      progress.value = self.progress;
      active.value = Math.min(STYLES.length - 1, Math.round(self.progress * (STYLES.length - 1)));
    },
  });
  cleanup = () => trigger.kill();
  initializing = false;
  document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => {});
}
function onMediaChange() {
  if (media?.matches) {
    void createScene();
  } else {
    cleanup?.();
    cleanup = null;
    cinematic.value = false;
    active.value = 0;
    progress.value = 0;
  }
}
onMounted(() => {
  media = window.matchMedia("(min-width: 1024px)");
  media.addEventListener("change", onMediaChange);
  void createScene();
});
onBeforeUnmount(() => {
  disposed = true;
  media?.removeEventListener("change", onMediaChange);
  cleanup?.();
});
</script>

<template>
  <section id="styles" ref="root" class="styles section" :class="{ 'is-cinematic': cinematic }" aria-labelledby="styles-title">
    <div class="container">
      <div class="section-head">
        <span class="section-number" aria-hidden="true">02</span>
        <h2 id="styles-title">{{ t("styles.title") }}</h2>
        <p class="lead">{{ t("styles.lead") }}</p>
      </div>
    </div>
    <div class="styles__stage">
      <div class="styles__sticky">
        <ul class="shelf">
          <li v-for="(s, index) in STYLES" :key="s.id" class="book" :class="[`book--${s.id}`, { 'is-active': active === index }]" :aria-hidden="cinematic && active !== index" :style="sceneStyle(index)">
            <div class="book__cover" :style="coverStyle(index)">
              <AppPicture :name="s.image" :widths="[320, 640]" :width="640" :height="960" :sizes="cinematic ? '(max-width: 1023px) 100vw, 58vw' : '(max-width: 640px) 50vw, 280px'" :eager="index === 0" :alt="t('styles.imageAlt', { name: t(`styles.items.${s.id}.name`) })" />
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
.styles__stage {
  max-width: calc(var(--container) + 2 * var(--pad-x));
  margin-inline: auto;
  padding-inline: var(--pad-x);
}
.shelf {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--gutter);
}
.book__cover {
  position: relative;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  background: var(--ink);
  clip-path: polygon(0 0, 92% 0, 100% 7%, 100% 100%, 0 100%);
}
.book__cover :deep(picture),
.book__cover :deep(img) {
  width: 100%;
  height: 100%;
}
.book__cover :deep(img) { object-fit: cover; }
.book__index {
  display: block;
  margin-top: var(--s4);
  color: var(--halftone);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.12em;
}
.book__name { margin-top: var(--s2); }
.book__tagline { margin-top: var(--s2); color: var(--ink-soft); font-size: var(--fs-small); line-height: 1.55; }
.styles__progress { display: none; }
.is-cinematic { padding-bottom: 0; }
.is-cinematic .section-head { margin-bottom: var(--s7); }
.is-cinematic .styles__stage { max-width: none; height: 300vh; margin: 0; padding: 0; }
.is-cinematic .styles__sticky { position: sticky; top: 0; height: 100svh; overflow: hidden; background: var(--ink); }
.is-cinematic .shelf { display: block; height: 100%; }
.is-cinematic .book {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--ink);
  color: var(--paper);
  opacity: 0;
  pointer-events: none;
}
.is-cinematic .book.is-active { opacity: 1; pointer-events: auto; }
.is-cinematic .book__cover {
  position: absolute;
  inset: 0 0 0 43%;
  aspect-ratio: auto;
  clip-path: polygon(10% 0, 100% 0, 100% 100%, 0 100%, 0 10%);
}
.is-cinematic .book__cover :deep(img) { object-fit: cover; object-position: center 35%; }
.is-cinematic .book__content {
  position: absolute;
  z-index: 2;
  top: 50%;
  left: max(var(--pad-x), calc((100vw - var(--container)) / 2 + var(--pad-x)));
  width: min(38vw, 560px);
  transform: translateY(-50%);
}
.is-cinematic .book__index { margin: 0 0 var(--s5); color: var(--acid); }
.is-cinematic .book__name { margin: 0; color: var(--paper); font-size: clamp(4.5rem, 8vw, 8rem); line-height: 0.95; }
.is-cinematic .book__tagline { max-width: 32ch; margin-top: var(--s5); color: var(--paper-on-ink); font-size: 1.125rem; }
.is-cinematic .book--superhero .book__cover { inset: 0 43% 0 0; clip-path: polygon(0 0, 90% 0, 100% 10%, 100% 100%, 0 100%); }
.is-cinematic .book--superhero .book__content { right: max(var(--pad-x), calc((100vw - var(--container)) / 2 + var(--pad-x))); left: auto; text-align: right; }
.is-cinematic .book--superhero .book__tagline { margin-left: auto; }
.is-cinematic .book--fairytale .book__cover { inset: 0 0 0 48%; }
.is-cinematic .book--webtoon .book__index { color: var(--vermilion); }
.is-cinematic .styles__progress { position: absolute; z-index: 4; right: var(--s7); bottom: var(--s6); display: block; width: 160px; height: 2px; background: rgb(243 240 232 / 0.25); }
.is-cinematic .styles__progress span { display: block; width: 100%; height: 100%; background: var(--acid); transform-origin: left; }
@media (max-width: 1023px) {
  .shelf { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s6) var(--s4); }
}
@media (max-width: 640px) {
  .shelf { gap: var(--s5) var(--s2); }
  .book__index { margin-top: var(--s3); }
  .book__name { font-size: 1.5rem; }
  .book__tagline { font-size: 0.8125rem; }
}
</style>
