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
        ? "polygon(4% 0, 100% 0, 100% 100%, 4% 100%, 1% 90%, 3% 78%, 0 65%, 2% 52%, 0 39%, 3% 26%, 1% 13%)"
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
  router.replace({ query: { ...route.query, o: id } });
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
    <div class="occasion-scene" :class="`occasion-scene--${displayedOccasion}`">
      <div class="occasion-stage">
        <div class="occasion-stage__art">
          <div ref="currentLayer" class="occasion-stage__layer">
            <AppPicture
              class="occasion-stage__backdrop"
              :name="displayedImage"
              :widths="[320, 640]"
              :width="640"
              :height="954"
              sizes="100vw"
              alt=""
              eager
            />
            <AppPicture
              class="occasion-stage__foreground"
              :name="displayedImage"
              :widths="[320, 640]"
              :width="640"
              :height="954"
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
                :height="954"
                sizes="(max-width: 760px) 170px, 360px"
                :alt="t('create.occasion.previewAlt', { name: displayedName })"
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
              :height="954"
              sizes="100vw"
              alt=""
              eager
            />
            <AppPicture
              class="occasion-stage__foreground"
              :name="incomingImage"
              :widths="[320, 640]"
              :width="640"
              :height="954"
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
                :height="954"
                sizes="(max-width: 760px) 170px, 360px"
                alt=""
                eager
              />
            </div>
          </div>
        </div>
        <div class="occasion-stage__shade" aria-hidden="true"></div>
        <p ref="currentChapter" class="occasion-stage__chapter">{{ t("create.occasion.chapter", { number: String(displayedIndex + 1).padStart(2, "0") }) }}</p>
        <p v-if="incomingOccasion" ref="incomingChapter" class="occasion-stage__chapter occasion-stage__chapter--incoming" aria-hidden="true">{{ t("create.occasion.chapter", { number: String(incomingIndex + 1).padStart(2, "0") }) }}</p>
        <div class="occasion-stage__title-mask" aria-hidden="true">
          <h2 ref="currentTitle">{{ displayedName }}</h2>
        </div>
        <div v-if="incomingOccasion" class="occasion-stage__title-mask" aria-hidden="true">
          <h2 ref="incomingTitle">{{ incomingName }}</h2>
        </div>
        <p ref="currentHint" class="occasion-stage__tagline" aria-hidden="true">{{ displayedHint }}</p>
        <p v-if="incomingOccasion" ref="incomingHint" class="occasion-stage__tagline occasion-stage__tagline--incoming" aria-hidden="true">{{ incomingHintText }}</p>
        <h2 class="visually-hidden">{{ selectedName }}</h2>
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
          <AppIcon name="check" :size="20" />
          <span>{{ t("create.occasion.selected", { name: selectedName }) }}</span>
        </p>
        <p class="occasion-selector__hint">{{ t("create.occasion.note") }}</p>
      </div>
    </div>
  </WizardShell>
</template>

<style scoped>
.occasion-scene {
  position: relative;
  height: calc(100vh - 160px);
  min-height: 700px;
  max-height: 920px;
  overflow: hidden;
  border: 0;
  background: var(--ink);
  color: var(--paper);
}
.occasion-stage,
.occasion-stage__art,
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
  object-position: 50% 42%;
  filter: blur(7px) brightness(0.6) saturate(0.95);
  transform: scale(1.45);
}
.occasion-stage__book {
  position: absolute;
  top: 47%;
  left: 43%;
  z-index: 2;
  width: clamp(340px, 33vw, 500px);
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
.occasion-stage__shade {
  position: absolute;
  inset: 0;
  z-index: 3;
  background:
    radial-gradient(circle at 43% 38%, rgb(255 227 176 / 0.16), transparent 36%),
    linear-gradient(270deg, rgb(15 14 29 / 0.6) 0%, transparent 36%),
    linear-gradient(90deg, rgb(15 14 29 / 0.74) 0%, transparent 42%, rgb(15 14 29 / 0.32) 100%),
    linear-gradient(0deg, rgb(15 14 29 / 0.66), transparent 40%);
  pointer-events: none;
}
.occasion-stage__chapter {
  position: absolute;
  top: 24px;
  right: 36px;
  z-index: 4;
  padding: 7px 11px;
  border: 1px solid rgb(243 234 219 / 0.4);
  color: var(--paper);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.occasion-stage__chapter--incoming {
  z-index: 5;
}
.occasion-stage__title-mask {
  position: absolute;
  bottom: 108px;
  left: 36px;
  z-index: 4;
  max-width: 72%;
  overflow: hidden;
  pointer-events: none;
}
.occasion-stage__title-mask h2 {
  max-width: 14ch;
  color: var(--paper);
  font-size: clamp(4.2rem, 7vw, 7rem);
  line-height: 0.98;
  letter-spacing: -0.06em;
  text-shadow: 0 4px 32px rgb(0 0 0 / 0.35);
}
.occasion-stage__tagline {
  position: absolute;
  bottom: 48px;
  left: 42px;
  z-index: 4;
  max-width: 37ch;
  color: var(--paper);
  font-size: 0.9375rem;
  line-height: 1.55;
}
.occasion-stage__tagline--incoming {
  z-index: 5;
}
.occasion-selector {
  position: absolute;
  top: 50%;
  right: 34px;
  z-index: 5;
  width: 300px;
  margin-top: 26px;
  transform: translateY(-50%);
}
.occasion-options {
  padding: 0;
  background: transparent;
  border: 0;
  border-top: 1px solid rgb(243 234 219 / 0.28);
}
.occasion-option {
  width: 100%;
  min-height: 56px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 12px;
  align-items: center;
  gap: var(--s4);
  padding: 9px 4px;
  overflow: visible;
  border: 0;
  border-bottom: 1px solid rgb(243 234 219 / 0.18);
  border-radius: 0;
  background: transparent;
  color: var(--paper);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 180ms ease, color 180ms ease, padding 180ms ease;
}
.occasion-option:last-child {
  border-bottom: 0;
}
.occasion-option:hover {
  padding-left: 12px;
  background: rgb(243 234 219 / 0.08);
}
.occasion-option--selected,
.occasion-option--selected:hover {
  padding-left: 12px;
  background: var(--paper);
  color: var(--ink);
}
.occasion-option__copy {
  min-width: 0;
  display: grid;
  gap: 3px;
}
.occasion-option__number {
  color: var(--paper-on-ink);
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
}
.occasion-option--selected .occasion-option__number {
  color: var(--ink-soft);
}
.occasion-option__name {
  font-family: var(--font-display);
  font-size: 1.125rem;
  line-height: 1.3;
  letter-spacing: -0.03em;
}
.occasion-option__marker {
  width: 9px;
  height: 9px;
  border: 1px solid currentColor;
  transform: rotate(45deg);
}
.occasion-option--selected .occasion-option__marker {
  border-color: var(--vermilion);
  background: var(--vermilion);
}
.occasion-selector__note {
  display: flex;
  align-items: flex-start;
  gap: var(--s2);
  margin-top: var(--s4);
  color: var(--paper);
  font-size: 0.9375rem;
  font-weight: 600;
}
.occasion-selector__note svg {
  flex: 0 0 20px;
  margin-top: 1px;
}
.occasion-selector__hint {
  margin-top: var(--s2);
  color: var(--paper-on-ink);
  font-size: 0.8125rem;
  line-height: 1.55;
}
@media (max-width: 1100px) {
  .occasion-stage__book {
    left: 43%;
    width: 320px;
  }
  .occasion-stage__title-mask h2 {
    font-size: clamp(3.4rem, 6.4vw, 5.5rem);
  }
  .occasion-selector {
    right: 24px;
    width: 270px;
  }
  .occasion-option {
    min-height: 56px;
  }
}
@media (max-width: 760px) {
  .occasion-scene {
    height: auto;
    min-height: 0;
    max-height: none;
    display: flex;
    flex-direction: column;
  }
  .occasion-stage {
    position: relative;
    height: min(118vw, 470px);
    overflow: hidden;
  }
  .occasion-stage__backdrop :deep(img) {
    filter: blur(6px) brightness(0.54) saturate(0.88);
    transform: scale(1.1);
  }
  .occasion-stage__foreground {
    display: none;
  }
  .occasion-stage__book {
    top: 56%;
    left: 50%;
    width: 200px;
    transform: translate(-50%, -50%) perspective(900px) rotateY(-7deg) rotateZ(-1deg);
  }
  .occasion-stage__shade {
    background: linear-gradient(180deg, rgb(15 14 29 / 0.68), transparent 48%, rgb(15 14 29 / 0.66));
  }
  .occasion-stage__chapter {
    top: 18px;
    right: auto;
    left: 18px;
  }
  .occasion-stage__title-mask {
    top: 64px;
    right: 18px;
    bottom: auto;
    left: 18px;
    max-width: none;
  }
  .occasion-stage__title-mask h2 {
    max-width: 12ch;
    font-size: clamp(2.9rem, 12.5vw, 3.8rem);
  }
  .occasion-stage__tagline {
    top: auto;
    right: 18px;
    bottom: 20px;
    left: 18px;
    max-width: 24ch;
    font-size: 0.8125rem;
  }
  .occasion-selector {
    position: relative;
    inset: auto;
    width: auto;
    transform: none;
    padding: 14px 12px 16px;
  }
  .occasion-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0;
    padding: 0 8px;
  }
  .occasion-option,
  .occasion-option:hover {
    min-height: 56px;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid rgb(243 234 219 / 0.18);
  }
  .occasion-option:nth-child(odd) {
    border-right: 1px solid rgb(243 234 219 / 0.18);
  }
  .occasion-option:nth-child(n + 8) {
    border-bottom: 0;
  }
  .occasion-option:last-child:nth-child(odd) {
    grid-column: 1 / -1;
    border-right: 0;
  }
  .occasion-option__copy {
    gap: 2px;
  }
  .occasion-option__name {
    font-family: var(--font-text);
    font-size: 0.8125rem;
    font-weight: 600;
    letter-spacing: 0;
  }
  .occasion-selector__note {
    margin-top: 12px;
    padding-inline: 6px;
    font-size: 0.875rem;
  }
  .occasion-selector__hint {
    display: none;
  }
}
@media (max-width: 380px) {
  .occasion-option__name {
    font-size: 0.75rem;
  }
}
</style>
