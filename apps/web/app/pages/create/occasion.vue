<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { OCCASIONS } from "~/data/catalog";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { bookPath } = useBookQuery();

function routeOccasion(value: unknown) {
  return typeof value === "string" && OCCASIONS.some((occasion) => occasion.id === value) ? value : "anniversary";
}

const selectedOccasion = ref(routeOccasion(route.query.o));
const displayedOccasion = ref(selectedOccasion.value);
const incomingOccasion = ref<string | null>(null);
const occasionButtons = ref<HTMLButtonElement[]>([]);
const currentLayer = ref<HTMLElement | null>(null);
const incomingLayer = ref<HTMLElement | null>(null);
const currentChapter = ref<HTMLElement | null>(null);
const incomingChapter = ref<HTMLElement | null>(null);
const currentTitle = ref<HTMLElement | null>(null);
const incomingTitle = ref<HTMLElement | null>(null);
const currentHint = ref<HTMLElement | null>(null);
const incomingHint = ref<HTMLElement | null>(null);

const selectedIndex = computed(() => OCCASIONS.findIndex((occasion) => occasion.id === selectedOccasion.value));
const displayedIndex = computed(() => OCCASIONS.findIndex((occasion) => occasion.id === displayedOccasion.value));
const incomingIndex = computed(() => OCCASIONS.findIndex((occasion) => occasion.id === incomingOccasion.value));
const selectedName = computed(() => t(`occasions.items.${selectedOccasion.value}`));
const displayedName = computed(() => t(`occasions.items.${displayedOccasion.value}`));
const incomingName = computed(() => t(`occasions.items.${incomingOccasion.value}`));
const displayedHint = computed(() => t(`occasions.hints.${displayedOccasion.value}`));
const incomingHintText = computed(() => t(`occasions.hints.${incomingOccasion.value}`));
const displayedImage = computed(() => `occasion-${displayedOccasion.value}`);
const incomingImage = computed(() => `occasion-${incomingOccasion.value ?? displayedOccasion.value}`);
const nextPath = computed(() => bookPath("/create/style", { o: selectedOccasion.value }));

let motion: (typeof import("gsap"))["gsap"] | null = null;
let coverTimeline: ReturnType<(typeof import("gsap"))["gsap"]["timeline"]> | null = null;

useHead({ title: () => t("create.occasion.pageTitle") });

function clearMotionProps() {
  const elements = [
    currentLayer.value,
    currentChapter.value,
    currentTitle.value,
    currentHint.value,
  ].filter((element): element is HTMLElement => Boolean(element));
  motion?.set(elements, { clearProps: "all" });
}

function finishCoverTransition() {
  coverTimeline?.kill();
  coverTimeline = null;
  if (incomingOccasion.value) displayedOccasion.value = incomingOccasion.value;
  incomingOccasion.value = null;
  clearMotionProps();
}

onMounted(async () => {
  document.addEventListener("visibilitychange", finishCoverTransition);
  window.addEventListener("focus", finishCoverTransition);
  for (const occasion of OCCASIONS) {
    const image = new Image();
    image.srcset = `/img/occasion-${occasion.id}-640.avif`;
    image.src = `/img/occasion-${occasion.id}-640.webp`;
    image.decoding = "async";
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  motion = (await import("gsap")).gsap;
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", finishCoverTransition);
  window.removeEventListener("focus", finishCoverTransition);
  coverTimeline?.kill();
});

watch(
  () => route.query.o,
  (value) => {
    const id = routeOccasion(value);
    selectedOccasion.value = id;
    showOccasion(id);
  },
);

async function showOccasion(id: string) {
  if ((id === displayedOccasion.value && !incomingOccasion.value) || id === incomingOccasion.value) return;
  if (!motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    coverTimeline?.kill();
    coverTimeline = null;
    displayedOccasion.value = id;
    incomingOccasion.value = null;
    return;
  }
  if (coverTimeline) finishCoverTransition();
  if (id === displayedOccasion.value) return;

  const forward = OCCASIONS.findIndex((occasion) => occasion.id === id) >= displayedIndex.value;
  incomingOccasion.value = id;
  await nextTick();
  if (!incomingLayer.value || !incomingTitle.value || !incomingHint.value || !incomingChapter.value) return;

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
  motion.set(incomingChapter.value, { opacity: 0, y: 8 });
  motion.set(incomingHint.value, { opacity: 0, y: 12 });

  const timeline = motion.timeline({
    onComplete: () => {
      if (coverTimeline !== timeline) return;
      displayedOccasion.value = id;
      incomingOccasion.value = null;
      coverTimeline = null;
      nextTick(clearMotionProps);
    },
  });
  coverTimeline = timeline;

  timeline
    .to({}, { duration: mobile ? 0.34 : 0.94 }, 0)
    .to([currentTitle.value, currentChapter.value, currentHint.value], { opacity: 0, y: -12, duration: mobile ? 0.12 : 0.2 }, 0)
    .to(currentLayer.value, { opacity: mobile ? 0 : 0.28, scale: 1.06, x: direction * -14, duration: mobile ? 0.3 : 0.78, ease: "power2.inOut" }, 0)
    .to(incomingLayer.value, { opacity: 1, xPercent: 0, scale: 1, duration: mobile ? 0.32 : 0.84, ease: "power3.inOut" }, 0.04)
    .to(incomingTitle.value, { opacity: 1, yPercent: 0, y: 0, duration: mobile ? 0.2 : 0.32, ease: "power3.out" }, mobile ? 0.12 : 0.5)
    .to(incomingChapter.value, { opacity: 1, y: 0, duration: 0.22 }, mobile ? 0.14 : 0.56)
    .to(incomingHint.value, { opacity: 1, y: 0, duration: 0.22 }, mobile ? 0.16 : 0.64);
}

function selectOccasion(id: string) {
  selectedOccasion.value = id;
  showOccasion(id);
  router.replace(bookPath("/create/occasion", { o: id }));
}

function onKeydown(event: KeyboardEvent) {
  const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
  if (!keys.includes(event.key)) return;
  event.preventDefault();

  let next = selectedIndex.value;
  if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (next + 1) % OCCASIONS.length;
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (next - 1 + OCCASIONS.length) % OCCASIONS.length;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = OCCASIONS.length - 1;

  const id = OCCASIONS[next]?.id;
  if (!id) return;
  selectOccasion(id);
  nextTick(() => occasionButtons.value[next]?.focus());
}
</script>

<template>
  <WizardShell
    world
    class="occasion-wizard"
    current="occasion"
    :title="t('create.occasion.title')"
    :lead="t('create.occasion.lead')"
    :next-to="nextPath"
    :next-label="t('create.occasion.next')"
  >
    <div class="occasion-layout">
      <div class="occasion-photo">
        <div class="occasion-stage" :class="`occasion-stage--${displayedOccasion}`">
          <div class="occasion-stage__art">
            <div ref="currentLayer" class="occasion-stage__layer">
              <AppPicture
                class="occasion-stage__backdrop"
                :name="displayedImage"
                :widths="[320, 640]"
                :width="640"
                :height="961"
                sizes="(max-width: 760px) 100vw, 760px"
                :alt="t('create.occasion.previewAlt', { name: displayedName })"
                eager
              />
              <AppPicture
                class="occasion-stage__foreground"
                :name="displayedImage"
                :widths="[320, 640]"
                :width="640"
                :height="961"
                sizes="50vw"
                alt=""
                eager
              />
              <div class="occasion-stage__book">
                <AppPicture
                  class="occasion-stage__cover"
                  :name="displayedImage"
                  :widths="[320, 640]"
                  :width="640"
                  :height="961"
                  sizes="(max-width: 760px) 170px, 360px"
                  alt=""
                  eager
                />
              </div>
            </div>
            <div v-if="incomingOccasion" :key="incomingOccasion" ref="incomingLayer" class="occasion-stage__layer occasion-stage__layer--incoming" aria-hidden="true">
              <AppPicture
                class="occasion-stage__backdrop"
                :name="incomingImage"
                :widths="[320, 640]"
                :width="640"
                :height="961"
                sizes="(max-width: 760px) 100vw, 760px"
                alt=""
                eager
              />
              <AppPicture
                class="occasion-stage__foreground"
                :name="incomingImage"
                :widths="[320, 640]"
                :width="640"
                :height="961"
                sizes="50vw"
                alt=""
                eager
              />
              <div class="occasion-stage__book">
                <AppPicture
                  class="occasion-stage__cover"
                  :name="incomingImage"
                  :widths="[320, 640]"
                  :width="640"
                  :height="961"
                  sizes="(max-width: 760px) 170px, 360px"
                  alt=""
                  eager
                />
              </div>
            </div>
          </div>
          <p ref="currentChapter" class="occasion-stage__chapter">{{ t("create.occasion.chapter", { number: String(displayedIndex + 1).padStart(2, "0") }) }}</p>
          <p v-if="incomingOccasion" ref="incomingChapter" class="occasion-stage__chapter occasion-stage__chapter--incoming" aria-hidden="true">{{ t("create.occasion.chapter", { number: String(incomingIndex + 1).padStart(2, "0") }) }}</p>
          <div class="occasion-stage__caption" aria-hidden="true">
            <div class="occasion-stage__title-mask">
              <h2 ref="currentTitle">{{ displayedName }}</h2>
            </div>
            <p ref="currentHint" class="occasion-stage__tagline">{{ displayedHint }}</p>
          </div>
          <div v-if="incomingOccasion" class="occasion-stage__caption occasion-stage__caption--incoming" aria-hidden="true">
            <div class="occasion-stage__title-mask">
              <h2 ref="incomingTitle">{{ incomingName }}</h2>
            </div>
            <p ref="incomingHint" class="occasion-stage__tagline">{{ incomingHintText }}</p>
          </div>
          <h2 class="visually-hidden">{{ selectedName }}</h2>
        </div>
      </div>

      <div class="occasion-selector">
        <div class="occasion-options" role="radiogroup" :aria-label="t('create.occasion.groupLabel')" @keydown="onKeydown">
          <button
            v-for="(occasion, index) in OCCASIONS"
            :key="occasion.id"
            ref="occasionButtons"
            type="button"
            class="occasion-option"
            :class="{ 'occasion-option--selected': occasion.id === selectedOccasion }"
            role="radio"
            :aria-checked="occasion.id === selectedOccasion"
            :tabindex="occasion.id === selectedOccasion ? 0 : -1"
            @click="selectOccasion(occasion.id)"
          >
            <span class="occasion-option__copy">
              <span class="occasion-option__number">{{ String(index + 1).padStart(2, "0") }}</span>
              <span class="occasion-option__name">{{ t(`occasions.items.${occasion.id}`) }}</span>
            </span>
            <span class="occasion-option__marker" aria-hidden="true"></span>
          </button>
        </div>
        <p class="occasion-selector__note" aria-live="polite">
          <AppIcon name="check" :size="13" />
          <span>{{ t("create.occasion.selected", { name: selectedName }) }}</span>
        </p>
      </div>
    </div>
  </WizardShell>
</template>

<style scoped>
/* ── Two-column layout ── */
.occasion-layout {
  display: flex;
  height: 755px;
  gap: 48px;
  align-items: flex-start;
}

/* ── Left column: photo ── */
.occasion-photo {
  flex: 1 1 0;
  min-width: 0;
  max-width: 760px;
  padding-top: 180px;
}
.occasion-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 760 / 620;
  overflow: hidden;
  background: var(--ink);
  color: var(--paper);
}
.occasion-stage__art {
  position: absolute;
  inset: 0 46% 0 0;
}
.occasion-stage__layer {
  position: absolute;
  inset: 0;
}
.occasion-stage__layer {
  will-change: transform, opacity;
}
.occasion-stage__backdrop,
.occasion-stage__backdrop :deep(picture),
.occasion-stage__backdrop :deep(img) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.occasion-stage__backdrop :deep(img) {
  object-fit: cover;
  object-position: 50% 50%;
}
.occasion-stage__book {
  display: none;
  position: absolute;
  top: 47%;
  left: 43%;
  z-index: 2;
  width: clamp(200px, 42%, 360px);
  aspect-ratio: 2 / 3;
  border: 0;
  clip-path: polygon(1.5% 0, 98% 0.7%, 100% 96%, 97% 98%, 94% 100%, 3% 99%, 0 96%, 0.8% 72%, 0 48%, 1% 24%);
  filter: drop-shadow(0 30px 34px rgb(0 0 0 / 0.5));
  transform: translate(-50%, -50%) perspective(1200px) rotateY(-9deg) rotateX(2deg) rotateZ(-1deg);
}
.occasion-stage__cover,
.occasion-stage__cover :deep(picture),
.occasion-stage__cover :deep(img) {
  width: 100%;
  height: 100%;
}
.occasion-stage__cover :deep(img) {
  object-fit: cover;
}
.occasion-stage__book::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(112deg, rgb(255 255 255 / 0.16), transparent 28%, transparent 72%, rgb(0 0 0 / 0.18));
  pointer-events: none;
}
.occasion-stage__foreground {
  display: none;
  position: absolute;
  bottom: -14%;
  left: -8%;
  z-index: 3;
  width: 46%;
  height: 88%;
  opacity: 0.72;
  filter: brightness(0.42) blur(1px);
  mask-image: linear-gradient(90deg, #000 35%, transparent 96%);
  transform: scale(1.2);
  transform-origin: 0 100%;
}
.occasion-stage__foreground :deep(picture),
.occasion-stage__foreground :deep(img) {
  width: 100%;
  height: 100%;
}
.occasion-stage__foreground :deep(img) {
  object-fit: cover;
  object-position: 18% 66%;
}
.occasion-stage__layer--incoming {
  z-index: 1;
}
.occasion-stage__chapter {
  display: none;
  position: absolute;
  top: 24px;
  right: 36px;
  z-index: 4;
  padding: 7px 11px;
  border: 1px solid rgb(243 234 219 / 0.4);
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.occasion-stage__chapter--incoming {
  z-index: 5;
}
.occasion-stage__caption {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 4;
  display: flex;
  width: 46%;
  padding: 32px;
  flex-direction: column;
  justify-content: center;
  background: var(--ink);
}
.occasion-stage__caption--incoming {
  z-index: 5;
}
.occasion-stage__title-mask {
  max-width: none;
  overflow: visible;
  pointer-events: none;
}
.occasion-stage__title-mask h2 {
  color: var(--paper);
  font-family: var(--font-display);
  font-size: 48px;
  line-height: 1.08;
  letter-spacing: 0;
  font-weight: 400;
}
.occasion-stage__tagline {
  max-width: none;
  margin: 16px 0 0;
  color: rgb(243 234 219 / 0.72);
  font-family: var(--font-text);
  font-size: 14px;
  line-height: 1.6;
}

/* ── Right column: options ── */
.occasion-selector {
  flex: 0 0 504px;
  width: 504px;
}
.occasion-options {
  padding: 0;
  background: transparent;
  border: none;
}
.occasion-option {
  width: 100%;
  height: 54px;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10px;
  align-items: center;
  gap: var(--s4);
  padding: 15px 8px 15px 0;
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
.occasion-option:first-child {
  border-top: 1px solid rgb(243 234 219 / 0.2);
}
.occasion-option:last-child {
  border-bottom: 1px solid rgb(243 234 219 / 0.2);
}
.occasion-option:hover {
  padding-left: 8px;
  background: rgb(243 234 219 / 0.06);
}
.occasion-option--selected,
.occasion-option--selected:hover {
  padding-left: 16px;
  background: var(--paper);
  color: var(--ink);
}
.occasion-option__copy {
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.occasion-option__number {
  flex: 0 0 auto;
  color: rgb(243 234 219 / 0.6);
  font-family: var(--font-text);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.occasion-option--selected .occasion-option__number {
  color: var(--ink-soft);
}
.occasion-option__name {
  font-family: var(--font-display);
  font-size: 1.375rem;
  line-height: 24px;
  letter-spacing: 0;
  font-weight: 400;
}
.occasion-option__marker {
  width: 10px;
  height: 10px;
  border: 0;
  border-radius: 1px;
  background: rgb(243 234 219 / 0.2);
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}
.occasion-option--selected .occasion-option__marker {
  background: var(--vermilion);
}
.occasion-selector__note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 28px;
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 14px;
  font-weight: 400;
  line-height: 24px;
}
.occasion-selector__note svg {
  flex: 0 0 13px;
  margin-top: 5px;
  color: var(--vermilion);
}

/* ── Responsive: tablet ── */
@media (max-width: 1279px) {
  .occasion-layout {
    height: auto;
    flex-direction: column;
    gap: 0;
  }
  .occasion-photo {
    flex: none;
    width: 100%;
    max-width: 760px;
    padding-top: 200px;
  }
  .occasion-selector {
    flex: none;
    width: 100%;
    max-width: 760px;
    padding-top: 32px;
  }
  .occasion-stage__title-mask h2 {
    font-size: clamp(2.4rem, 4.5vw, 3.5rem);
  }
}

/* ── Responsive: mobile ── */
@media (max-width: 760px) {
  .occasion-layout {
    height: auto;
    flex-direction: column;
    gap: 0;
  }
  .occasion-photo {
    flex: none;
    width: 100%;
    max-width: none;
    padding-top: 0;
  }
  .occasion-stage {
    aspect-ratio: auto;
    height: auto;
  }
  .occasion-stage__art {
    position: relative;
    inset: auto;
    aspect-ratio: 640 / 961;
  }
  .occasion-stage__backdrop :deep(img) {
    filter: none;
    transform: none;
  }
  .occasion-stage__caption {
    position: relative;
    inset: auto;
    width: 100%;
    min-height: 144px;
    padding: 24px 20px;
    justify-content: flex-start;
  }
  .occasion-stage__caption--incoming {
    position: absolute;
    inset: 0;
  }
  .occasion-stage__title-mask h2 {
    font-size: 30px;
    line-height: 1.15;
  }
  .occasion-stage__tagline {
    margin-top: 12px;
    font-size: 12px;
    line-height: 1.6;
  }
  .occasion-selector {
    flex: none;
    width: 100%;
    padding: 24px 0 0;
  }
  .occasion-options {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    padding: 0;
  }
  .occasion-option,
  .occasion-option:hover {
    height: 48px;
    min-height: 48px;
    gap: 8px;
    padding: 12px 4px;
    border-bottom: 1px solid rgb(243 234 219 / 0.18);
  }
  .occasion-option:nth-child(odd) {
    border-right: 0;
  }
  .occasion-option:nth-child(n + 8) {
    border-bottom: 1px solid rgb(243 234 219 / 0.2);
  }
  .occasion-option:last-child:nth-child(odd) {
    grid-column: auto;
    border-right: 0;
  }
  .occasion-option--selected,
  .occasion-option--selected:hover {
    padding-left: 12px;
  }
  .occasion-option__copy {
    gap: 8px;
  }
  .occasion-option__number {
    display: none;
  }
  .occasion-option__name {
    font-size: 1.125rem;
    font-weight: 400;
  }
  .occasion-option__marker {
    width: 8px;
    height: 8px;
  }
  .occasion-selector__note {
    margin-top: 20px;
    padding-inline: 0;
    font-size: 14px;
  }
  .occasion-layout {
    padding-bottom: 4px;
  }
}
@media (max-width: 380px) {
  .occasion-option__name {
    font-size: 1.125rem;
  }
}
@media (min-width: 1024px) {
  .occasion-layout { display: contents; height: auto; }
  .occasion-photo { grid-column: 1; grid-row: 1 / 3; width: 100%; max-width: none; height: calc(100vh - 300px); min-height: 450px; padding: 0; }
  .occasion-stage { width: 100%; height: 100%; aspect-ratio: auto; clip-path: polygon(0 0, 94% 0, 100% 8%, 100% 100%, 7% 100%, 0 92%); }
  .occasion-stage__art { inset: 0; }
  .occasion-stage__backdrop :deep(img) { object-position: center 58%; }
  .occasion-stage__book, .occasion-stage__foreground { display: none; }
  .occasion-stage__chapter { display: block; top: 24px; right: auto; left: 24px; border-color: var(--acid); color: var(--acid); font-family: var(--font-text); }
  .occasion-stage__caption { top: auto; bottom: 0; width: 100%; padding: 80px 28px 28px; justify-content: flex-end; background: linear-gradient(transparent, rgb(23 23 21 / 0.88)); }
  .occasion-stage__title-mask h2 { font-family: var(--font-display); font-size: 3rem; font-weight: 500; text-transform: uppercase; }
  .occasion-stage__tagline { max-width: 46ch; font-family: var(--font-text); color: var(--paper); }
  .occasion-selector { grid-column: 2; grid-row: 2; width: 100%; max-width: none; padding: 0; }
}
.occasion-options { border-top: 1px solid rgb(243 240 232 / 0.35); }
.occasion-option,
.occasion-option:first-child,
.occasion-option:last-child { height: 52px; min-height: 52px; grid-template-columns: minmax(0, 1fr) 26px; padding: 0 12px 0 0; border: 0; border-bottom: 1px solid rgb(243 240 232 / 0.22); font-family: var(--font-text); }
.occasion-option:hover { padding-left: 12px; background: rgb(243 240 232 / 0.06); }
.occasion-option--selected,
.occasion-option--selected:hover { padding-left: 12px; background: var(--acid); color: var(--ink); }
.occasion-option__name { font-family: var(--font-text); font-size: 0.9375rem; font-weight: 500; }
.occasion-option__number { font-family: var(--font-display); font-size: 1rem; }
.occasion-option--selected .occasion-option__number { color: var(--ink); }
.occasion-option__marker { width: 24px; height: 24px; display: grid; place-items: center; border: 1px solid rgb(243 240 232 / 0.45); background: transparent; clip-path: none; }
.occasion-option--selected .occasion-option__marker { border-color: var(--ink); background: var(--ink); }
.occasion-option--selected .occasion-option__marker::after { content: "✓"; color: var(--acid); font-size: 0.875rem; }
.occasion-selector__note { margin-top: var(--s4); font-family: var(--font-text); font-size: 0.8125rem; }
.occasion-selector__note svg { color: var(--acid); }
@media (max-width: 1023px) {
  .occasion-layout { display: flex; flex-direction: column; height: auto; gap: 0; }
  .occasion-selector { order: 1; width: 100%; max-width: none; padding: 0; }
  .occasion-photo { order: 2; width: 100%; max-width: none; margin-top: var(--s5); padding: 0; }
  .occasion-stage { height: 260px; aspect-ratio: auto; clip-path: polygon(0 0, 95% 0, 100% 12%, 100% 100%, 6% 100%, 0 88%); }
  .occasion-stage__art { position: absolute; inset: 0; aspect-ratio: auto; }
  .occasion-stage__backdrop :deep(img) { object-position: center 58%; }
  .occasion-stage__book, .occasion-stage__foreground, .occasion-stage__chapter { display: none; }
  .occasion-stage__caption { position: absolute; inset: auto 0 0; width: 100%; min-height: 0; padding: 60px 20px 20px; justify-content: flex-end; background: linear-gradient(transparent, rgb(23 23 21 / 0.9)); }
  .occasion-stage__caption--incoming { inset: auto 0 0; }
  .occasion-stage__title-mask h2 { font-family: var(--font-display); font-size: 1.875rem; text-transform: uppercase; }
  .occasion-stage__tagline { margin-top: var(--s2); font-family: var(--font-text); font-size: 0.75rem; color: var(--paper); }
}
@media (max-width: 760px) {
  .occasion-option,
  .occasion-option:first-child,
  .occasion-option:last-child,
  .occasion-option:hover { height: 52px; min-height: 52px; padding: 0 8px 0 0; border-bottom: 1px solid rgb(243 240 232 / 0.22); }
  .occasion-option--selected,
  .occasion-option--selected:hover { padding-left: 12px; }
  .occasion-option__number { display: block; }
  .occasion-option__name { font-size: 0.875rem; }
  .occasion-selector__note { margin-top: var(--s3); }
  .occasion-stage { height: 220px; }
}
@media (min-width: 1024px) and (max-height: 800px) {
  .occasion-photo { height: calc(100vh - 240px); min-height: 400px; }
  .occasion-option, .occasion-option:first-child, .occasion-option:last-child { height: 44px; min-height: 44px; }
  .occasion-selector__note { margin-top: var(--s2); }
}
</style>
