<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";
import type { ComicStyleId } from "~/data/pricing";

const { t } = useI18n();
const router = useRouter();
const { bookPath, styleId, pageCount, configurationValid } = useBookQuery();
useBookDraft();

const selectedStyle = ref(styleId.value);
const displayedStyle = ref(styleId.value);
const incomingStyle = ref<ComicStyleId | null>(null);
const styleButtons = ref<HTMLButtonElement[]>([]);
const currentLayer = ref<HTMLElement | null>(null);
const incomingLayer = ref<HTMLElement | null>(null);
const currentTitle = ref<HTMLElement | null>(null);
const incomingTitle = ref<HTMLElement | null>(null);
const currentTagline = ref<HTMLElement | null>(null);
const incomingTagline = ref<HTMLElement | null>(null);

const selectedIndex = computed(() => STYLES.findIndex((style) => style.id === selectedStyle.value));
const displayedIndex = computed(() => STYLES.findIndex((style) => style.id === displayedStyle.value));
const incomingIndex = computed(() => STYLES.findIndex((style) => style.id === incomingStyle.value));
const selectedName = computed(() => t(`styles.items.${selectedStyle.value}.name`));
const displayedName = computed(() => t(`styles.items.${displayedStyle.value}.name`));
const incomingName = computed(() => t(`styles.items.${incomingStyle.value}.name`));
const displayedTagline = computed(() => t(`styles.items.${displayedStyle.value}.tagline`));
const incomingTaglineText = computed(() => t(`styles.items.${incomingStyle.value}.tagline`));
const displayedImage = computed(() => STYLES[displayedIndex.value]?.image ?? "style-manga");
const incomingImage = computed(() => STYLES[incomingIndex.value]?.image ?? displayedImage.value);
const nextPath = computed(() => bookPath("/create/heroes", { s: selectedStyle.value }));
const backPath = computed(() => bookPath("/create/occasion"));

let motion: (typeof import("gsap"))["gsap"] | null = null;
let styleTimeline: ReturnType<(typeof import("gsap"))["gsap"]["timeline"]> | null = null;

useHead({ title: () => `${t("create.style.title")} | PanelTale` });

function clearMotionProps() {
  const elements = [currentLayer.value, currentTitle.value, currentTagline.value].filter((element): element is HTMLElement => Boolean(element));
  motion?.set(elements, { clearProps: "all" });
}

function finishStyleTransition() {
  styleTimeline?.kill();
  styleTimeline = null;
  if (incomingStyle.value) displayedStyle.value = incomingStyle.value;
  incomingStyle.value = null;
  clearMotionProps();
}

onMounted(async () => {
  document.addEventListener("visibilitychange", finishStyleTransition);
  window.addEventListener("focus", finishStyleTransition);
  for (const style of STYLES) {
    const image = new Image();
    image.srcset = `/img/${style.image}-640.avif`;
    image.src = `/img/${style.image}-640.webp`;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  motion = (await import("gsap")).gsap;
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", finishStyleTransition);
  window.removeEventListener("focus", finishStyleTransition);
  styleTimeline?.kill();
});

watch(styleId, (id) => {
  selectedStyle.value = id;
  showStyle(id);
});

async function showStyle(id: ComicStyleId) {
  if ((id === displayedStyle.value && !incomingStyle.value) || id === incomingStyle.value) return;
  if (!motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    styleTimeline?.kill();
    styleTimeline = null;
    displayedStyle.value = id;
    incomingStyle.value = null;
    return;
  }
  if (styleTimeline) finishStyleTransition();
  if (id === displayedStyle.value) return;

  const forward = STYLES.findIndex((style) => style.id === id) >= displayedIndex.value;
  incomingStyle.value = id;
  await nextTick();
  if (!incomingLayer.value || !incomingTitle.value || !incomingTagline.value) return;
  const mobile = window.matchMedia("(max-width: 760px)").matches;
  const direction = forward ? 1 : -1;

  motion.set(currentLayer.value, { opacity: 1, scale: 1 });
  motion.set(incomingLayer.value, {
    opacity: mobile ? 0 : 1,
    scale: 1.08,
    xPercent: mobile ? 0 : direction * 100,
    clipPath: mobile
      ? "inset(0 0 0 0)"
      : direction > 0
        ? "polygon(4% 0, 100% 0, 100% 100%, 4% 100%, 1% 90%, 3% 78%, 0 65%, 2% 52%, 0 39%, 2% 26%, 1% 13%)"
        : "polygon(0 0, 96% 0, 99% 13%, 97% 26%, 100% 39%, 98% 52%, 100% 65%, 97% 78%, 99% 90%, 96% 100%, 0 100%)",
  });
  motion.set(incomingTitle.value, { opacity: mobile ? 0 : 1, yPercent: mobile ? 0 : 110, y: mobile ? 16 : 0 });
  motion.set(incomingTagline.value, { opacity: 0, y: 12 });

  const timeline = motion.timeline({
    onComplete: () => {
      if (styleTimeline !== timeline) return;
      displayedStyle.value = id;
      incomingStyle.value = null;
      styleTimeline = null;
      nextTick(clearMotionProps);
    },
  });
  styleTimeline = timeline;
  timeline
    .to({}, { duration: mobile ? 0.34 : 0.94 }, 0)
    .to([currentTitle.value, currentTagline.value], { opacity: 0, y: -12, duration: mobile ? 0.12 : 0.2 }, 0)
    .to(currentLayer.value, { opacity: mobile ? 0 : 0.28, scale: 1.06, x: direction * -14, duration: mobile ? 0.3 : 0.78, ease: "power2.inOut" }, 0)
    .to(incomingLayer.value, { opacity: 1, xPercent: 0, scale: 1, duration: mobile ? 0.32 : 0.84, ease: "power3.inOut" }, 0.04)
    .to(incomingTitle.value, { opacity: 1, yPercent: 0, y: 0, duration: mobile ? 0.2 : 0.32, ease: "power3.out" }, mobile ? 0.12 : 0.5)
    .to(incomingTagline.value, { opacity: 1, y: 0, duration: 0.22 }, mobile ? 0.14 : 0.64);
}

function selectStyle(id: ComicStyleId) {
  selectedStyle.value = id;
  showStyle(id);
  router.replace(bookPath("/create/style", { s: id }));
}

function selectPageCount(value: number) {
  router.replace(bookPath("/create/style", { s: selectedStyle.value, p: value }));
}

function onKeydown(event: KeyboardEvent) {
  const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  let next = selectedIndex.value;
  if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (next + 1) % STYLES.length;
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (next - 1 + STYLES.length) % STYLES.length;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = STYLES.length - 1;
  const id = STYLES[next]?.id;
  if (!id) return;
  selectStyle(id);
  nextTick(() => styleButtons.value[next]?.focus());
}
</script>

<template>
  <WizardShell
    world
    current="style"
    :title="t('create.style.title')"
    :lead="t('create.style.lead')"
    :back-to="backPath"
    :next-to="nextPath"
    :next-disabled="!configurationValid"
  >
    <div class="style-layout">
      <div class="style-preview">
        <div class="style-stage" :class="`style-stage--${displayedStyle}`">
          <div class="style-stage__art">
            <div ref="currentLayer" class="style-stage__layer">
              <AppPicture
                class="style-stage__backdrop"
                :name="displayedImage"
                :widths="[320, 640]"
                :width="640"
                :height="954"
                sizes="1440px"
                alt=""
                eager
              />
              <div class="style-stage__book">
                <AppPicture
                  class="style-stage__cover"
                  :name="displayedImage"
                  :widths="[320, 640]"
                  :width="640"
                  :height="954"
                  sizes="220px"
                  :alt="t('styles.imageAlt', { name: displayedName })"
                  eager
                />
              </div>
            </div>
            <div v-if="incomingStyle" :key="incomingStyle" ref="incomingLayer" class="style-stage__layer style-stage__layer--incoming" aria-hidden="true">
              <AppPicture
                class="style-stage__backdrop"
                :name="incomingImage"
                :widths="[320, 640]"
                :width="640"
                :height="954"
                sizes="1440px"
                alt=""
                eager
              />
              <div class="style-stage__book">
                <AppPicture
                  class="style-stage__cover"
                  :name="incomingImage"
                  :widths="[320, 640]"
                  :width="640"
                  :height="954"
                  sizes="220px"
                  alt=""
                  eager
                />
              </div>
            </div>
          </div>
          <div class="style-stage__shade" aria-hidden="true"></div>
          <div class="style-stage__caption" aria-hidden="true">
            <div class="style-stage__title-mask">
              <h2 ref="currentTitle">{{ displayedName }}</h2>
            </div>
            <p ref="currentTagline" class="style-stage__tagline">{{ displayedTagline }}</p>
          </div>
          <div v-if="incomingStyle" class="style-stage__caption style-stage__caption--incoming" aria-hidden="true">
            <div class="style-stage__title-mask">
              <h2 ref="incomingTitle">{{ incomingName }}</h2>
            </div>
            <p ref="incomingTagline" class="style-stage__tagline">{{ incomingTaglineText }}</p>
          </div>
          <h2 class="visually-hidden">{{ selectedName }}</h2>
        </div>
      </div>

      <div class="style-panel">
        <div class="style-options" role="radiogroup" :aria-label="t('create.style.groupLabel')" @keydown="onKeydown">
          <button
            v-for="(style, index) in STYLES"
            :key="style.id"
            ref="styleButtons"
            type="button"
            class="style-option"
            :class="{ 'style-option--selected': style.id === selectedStyle }"
            role="radio"
            :aria-checked="style.id === selectedStyle"
            :tabindex="style.id === selectedStyle ? 0 : -1"
            @click="selectStyle(style.id)"
          >
            <span class="style-option__copy">
              <span class="style-option__number">{{ String(index + 1).padStart(2, "0") }}</span>
              <span class="style-option__name">{{ t(`styles.items.${style.id}.name`) }}</span>
            </span>
            <span class="style-option__marker" aria-hidden="true"></span>
          </button>
        </div>
        <WizardPageCount :model-value="pageCount" :style-id="selectedStyle" @select="selectPageCount" />
        <p class="style-summary">
          <AppIcon name="check" :size="13" />
          <span>{{ t("create.style.selected", { name: selectedName }) }}</span>
        </p>
      </div>
    </div>
  </WizardShell>
</template>

<style scoped>
/* ── Two-column layout ── */
.style-layout {
  position: relative;
  display: flex;
  height: 755px;
  gap: 64px;
  align-items: flex-start;
}

/* ── Left column: book preview ── */
.style-preview {
  flex: 0 0 480px;
  width: 480px;
}
.style-stage {
  position: absolute;
  top: -48px;
  left: -64px;
  width: 1440px;
  height: 860px;
  overflow: hidden;
  background: var(--ink);
  color: var(--paper);
}
.style-stage__art,
.style-stage__layer {
  position: absolute;
  inset: 0;
}
.style-stage__backdrop,
.style-stage__backdrop :deep(picture),
.style-stage__backdrop :deep(img) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.style-stage__backdrop :deep(img) {
  object-fit: cover;
  object-position: center;
  filter: blur(3px) brightness(0.65);
  transform: scale(1.03);
}
.style-stage__book {
  position: absolute;
  top: 312px;
  left: 64px;
  z-index: 2;
  width: 266px;
  height: 391px;
  padding: 0;
  border: 0;
}
.style-stage__book::after {
  display: none;
}
.style-stage__cover {
  display: block;
  width: 250px;
  height: 375px;
  object-fit: fill;
}
.style-stage__cover,
.style-stage__cover :deep(picture),
.style-stage__cover :deep(img) {
  width: 250px;
  height: 375px;
}
.style-stage__cover :deep(img) {
  object-fit: cover;
}
.style-stage__book::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(112deg, rgb(255 255 255 / 0.16), transparent 28%, transparent 72%, rgb(0 0 0 / 0.18));
  pointer-events: none;
}
.style-stage__layer--incoming {
  z-index: 1;
}
.style-stage__shade {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(180deg, rgb(20 26 48 / 0.949) 0%, rgb(20 26 48 / 0.702) 55%, rgb(20 26 48 / 0.4) 100%);
  pointer-events: none;
}
.style-stage__caption {
  position: absolute;
  right: 64px;
  bottom: 24px;
  left: 64px;
  z-index: 4;
  pointer-events: none;
}
.style-stage__caption--incoming {
  z-index: 5;
}
.style-stage__title-mask {
  overflow: visible;
  pointer-events: none;
}
.style-stage__title-mask h2 {
  color: var(--paper);
  font-family: var(--font-display);
  font-size: 48px;
  line-height: 1.1;
  letter-spacing: 0;
  font-weight: 400;
}
.style-stage__tagline {
  max-width: 52ch;
  margin: 8px 0 0;
  color: rgb(243 234 219 / 0.72);
  font-family: var(--font-text);
  font-size: 14px;
  line-height: 1.6;
}

/* ── Right column: options + volume + summary ── */
.style-panel {
  position: relative;
  z-index: 3;
  flex: 1 1 0;
  min-width: 0;
  max-width: 768px;
  height: auto;
  margin-top: 112px;
  padding: 32px;
  background: rgb(13 18 38 / 0.9);
}
.style-options {
  padding: 0;
  background: transparent;
  border: none;
}
.style-option {
  width: 100%;
  height: 60px;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10px;
  align-items: center;
  gap: 16px;
  padding: 18px 8px 18px 0;
  overflow: visible;
  border: 0;
  border-bottom: 1px solid rgb(243 234 219 / 0.2);
  border-radius: 0;
  background: transparent;
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 12px;
  line-height: 24px;
  text-align: left;
  cursor: pointer;
  transition: background-color 180ms ease, color 180ms ease, padding 180ms ease;
}
.style-option:first-child {
  height: 56px;
  padding-block: 16px;
}
.style-option:last-child {
  border-bottom: 1px solid rgb(243 234 219 / 0.2);
}
.style-option:hover {
  padding-left: 8px;
  background: rgb(243 234 219 / 0.06);
}
.style-option--selected,
.style-option--selected:hover {
  padding-left: 20px;
  background: var(--paper);
  color: var(--ink);
}
.style-option__copy {
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.style-option__number {
  flex: 0 0 auto;
  color: rgb(243 234 219 / 0.6);
  font-family: var(--font-text);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.style-option--selected .style-option__number {
  color: var(--ink-soft);
}
.style-option__name {
  font-family: var(--font-display);
  font-size: 1.375rem;
  line-height: 24px;
  letter-spacing: 0;
  font-weight: 400;
}
.style-option__marker {
  width: 10px;
  height: 10px;
  border: 0;
  border-radius: 1px;
  background: rgb(243 234 219 / 0.2);
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}
.style-option--selected .style-option__marker {
  background: var(--vermilion);
}
.style-summary {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 20px 0 0;
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
}
.style-summary svg {
  flex: 0 0 13px;
  margin-top: 5px;
  color: var(--vermilion);
}

/* ── Responsive: tablet ── */
@media (max-width: 1100px) {
  .style-layout {
    gap: 32px;
  }
  .style-preview {
    flex: 0 0 360px;
    width: 360px;
  }
  .style-stage__title-mask h2 {
    font-size: clamp(2rem, 3.5vw, 2.8rem);
  }
}

/* ── Responsive: mobile ── */
@media (max-width: 760px) {
  .style-layout {
    height: auto;
    flex-direction: column;
    gap: 0;
  }
  .style-preview {
    flex: none;
    width: 100%;
  }
  .style-stage {
    position: relative;
    top: auto;
    left: auto;
    width: 100%;
    height: 340px;
    aspect-ratio: auto;
  }
  .style-stage__backdrop :deep(img) {
    filter: blur(6px) brightness(0.45) saturate(0.88);
    transform: scale(1.1);
  }
  .style-stage__book {
    top: 20px;
    left: 50%;
    width: 140px;
    height: 206px;
    transform: translateX(-50%);
  }
  .style-stage__cover,
  .style-stage__cover :deep(img) {
    width: 124px;
    height: 190px;
  }
  .style-stage__shade {
    background: linear-gradient(180deg, rgb(15 14 29 / 0.35) 0%, transparent 45%, rgb(15 14 29 / 0.95) 68%);
  }
  .style-stage__caption {
    right: 16px;
    bottom: 20px;
    left: 16px;
  }
  .style-stage__title-mask h2 {
    font-size: 24px;
    line-height: 1.15;
  }
  .style-stage__tagline {
    margin-top: 8px;
    color: rgb(243 234 219 / 0.85);
    font-size: 12px;
    line-height: 1.45;
  }
  .style-panel {
    flex: none;
    width: 100%;
    height: auto;
    margin-top: 0;
    padding: 14px 0 16px;
  }
  .style-summary {
    position: static;
    margin-top: 16px;
  }
  .style-options {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    padding: 0;
  }
  .style-option,
  .style-option:hover {
    height: 48px;
    min-height: 48px;
    gap: 12px;
    padding: 12px;
    border-bottom: 1px solid rgb(243 234 219 / 0.18);
  }
  .style-option--selected,
  .style-option--selected:hover {
    padding-left: 12px;
  }
  .style-option:nth-child(odd) {
    border-right: 0;
  }
  .style-option:nth-child(n + 3) {
    border-bottom: 0;
  }
  .style-option__copy {
    gap: 8px;
  }
  .style-option__name {
    font-size: 1.125rem;
    font-weight: 400;
  }
  .style-option__marker {
    width: 8px;
    height: 8px;
  }
}
@media (min-width: 1024px) {
  .style-layout { display: contents; height: auto; }
  .style-preview { grid-column: 1; grid-row: 1 / 3; width: 100%; height: calc(100vh - 300px); min-height: 450px; }
  .style-stage { position: relative; top: auto; left: auto; width: 100%; height: 100%; clip-path: polygon(0 0, 94% 0, 100% 8%, 100% 100%, 7% 100%, 0 92%); }
  .style-stage__backdrop :deep(img) { filter: none; transform: none; object-position: center 32%; }
  .style-stage__book { display: none; }
  .style-stage__shade { background: linear-gradient(transparent 48%, rgb(23 23 21 / 0.88)); }
  .style-stage__caption { right: 28px; bottom: 28px; left: 28px; }
  .style-stage__title-mask h2 { font-family: var(--font-display); font-size: 3.5rem; font-weight: 500; text-transform: uppercase; }
  .style-stage__tagline { font-family: var(--font-text); color: var(--paper); }
  .style-panel { grid-column: 2; grid-row: 2; width: 100%; max-width: none; height: auto; margin: 0; padding: 0; background: transparent; }
}
.style-options { border-top: 1px solid rgb(243 240 232 / 0.35); }
.style-option,
.style-option:first-child { height: 60px; min-height: 60px; grid-template-columns: minmax(0, 1fr) 26px; padding: 0 12px 0 0; border: 0; border-bottom: 1px solid rgb(243 240 232 / 0.22); font-family: var(--font-text); }
.style-option:hover { padding-left: 12px; background: rgb(243 240 232 / 0.06); }
.style-option--selected,
.style-option--selected:hover { padding-left: 12px; background: var(--acid); color: var(--ink); }
.style-option__name { font-family: var(--font-text); font-size: 0.9375rem; font-weight: 500; }
.style-option__number { font-family: var(--font-display); font-size: 1rem; }
.style-option--selected .style-option__number { color: var(--ink); }
.style-option__marker { width: 24px; height: 24px; display: grid; place-items: center; border: 1px solid rgb(243 240 232 / 0.45); background: transparent; clip-path: none; }
.style-option--selected .style-option__marker { border-color: var(--ink); background: var(--ink); }
.style-option--selected .style-option__marker::after { content: "✓"; color: var(--acid); font-size: 0.875rem; }
.style-summary { font-family: var(--font-text); font-size: 0.8125rem; }
.style-summary svg { color: var(--acid); }
@media (max-width: 1023px) {
  .style-layout { display: flex; flex-direction: column; height: auto; gap: 0; }
  .style-panel { order: 1; width: 100%; max-width: none; height: auto; margin: 0; padding: 0; background: transparent; }
  .style-preview { order: 2; width: 100%; margin-top: var(--s5); }
  .style-stage { position: relative; top: auto; left: auto; width: 100%; height: 280px; clip-path: polygon(0 0, 95% 0, 100% 12%, 100% 100%, 6% 100%, 0 88%); }
  .style-stage__backdrop :deep(img) { filter: none; transform: none; object-position: center 32%; }
  .style-stage__book { display: none; }
  .style-stage__shade { background: linear-gradient(transparent 40%, rgb(23 23 21 / 0.9)); }
  .style-stage__caption { right: 20px; bottom: 20px; left: 20px; }
  .style-stage__title-mask h2 { font-family: var(--font-display); font-size: 2rem; text-transform: uppercase; }
  .style-stage__tagline { font-family: var(--font-text); font-size: 0.75rem; color: var(--paper); }
}
@media (max-width: 760px) {
  .style-option,
  .style-option:first-child,
  .style-option:hover { height: 52px; min-height: 52px; padding: 0 8px 0 0; border-bottom: 1px solid rgb(243 240 232 / 0.22); }
  .style-option--selected,
  .style-option--selected:hover { padding-left: 12px; }
  .style-option__name { font-size: 0.875rem; }
  .style-stage { height: 230px; }
}
@media (min-width: 1024px) and (max-height: 800px) {
  .style-preview { height: calc(100vh - 240px); min-height: 400px; }
  .style-option, .style-option:first-child { height: 48px; min-height: 48px; }
}
</style>
