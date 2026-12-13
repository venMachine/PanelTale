<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { bookPath, styleId } = useBookQuery();

const selectedStyle = ref(styleId.value);
const displayedStyle = ref(styleId.value);
const incomingStyle = ref<string | null>(null);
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
const displayedImage = computed(() => STYLES[displayedIndex.value]?.wizardImage ?? "stylecover-manga");
const incomingImage = computed(() => STYLES[incomingIndex.value]?.wizardImage ?? displayedImage.value);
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
    image.srcset = `/img/${style.wizardImage}-640.avif`;
    image.src = `/img/${style.wizardImage}-640.webp`;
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

async function showStyle(id: string) {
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
        ? "polygon(4% 0, 100% 0, 100% 100%, 4% 100%, 1% 90%, 3% 78%, 0 65%, 2% 52%, 0 39%, 3% 26%, 1% 13%)"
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

function selectStyle(id: string) {
  selectedStyle.value = id;
  showStyle(id);
  router.replace({ query: { ...route.query, s: id } });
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
  >
    <div class="style-scene" :class="`style-scene--${displayedStyle}`">
      <div class="style-stage">
        <div class="style-stage__art">
          <div ref="currentLayer" class="style-stage__layer">
            <AppPicture
              class="style-stage__backdrop"
              :name="displayedImage"
              :widths="[320, 640]"
              :width="640"
              :height="960"
              sizes="100vw"
              alt=""
              eager
            />
            <AppPicture
              class="style-stage__foreground"
              :name="displayedImage"
              :widths="[320, 640]"
              :width="640"
              :height="960"
              sizes="50vw"
              alt=""
              eager
            />
            <div class="style-stage__book">
              <AppPicture
                class="style-stage__cover"
                :name="displayedImage"
                :widths="[320, 640]"
                :width="640"
                :height="960"
                sizes="(max-width: 760px) 170px, 360px"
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
              :height="960"
              sizes="100vw"
              alt=""
              eager
            />
            <AppPicture
              class="style-stage__foreground"
              :name="incomingImage"
              :widths="[320, 640]"
              :width="640"
              :height="960"
              sizes="50vw"
              alt=""
              eager
            />
            <div class="style-stage__book">
              <AppPicture
                class="style-stage__cover"
                :name="incomingImage"
                :widths="[320, 640]"
                :width="640"
                :height="960"
                sizes="(max-width: 760px) 170px, 360px"
                alt=""
                eager
              />
            </div>
          </div>
        </div>
        <div class="style-stage__shade" aria-hidden="true"></div>
        <p class="style-stage__chapter">{{ t("create.style.chapter", { number: String(displayedIndex + 1).padStart(2, "0") }) }}</p>
        <div class="style-stage__title-mask" aria-hidden="true">
          <h2 ref="currentTitle">{{ displayedName }}</h2>
        </div>
        <div v-if="incomingStyle" class="style-stage__title-mask" aria-hidden="true">
          <h2 ref="incomingTitle">{{ incomingName }}</h2>
        </div>
        <p ref="currentTagline" class="style-stage__tagline" aria-hidden="true">{{ displayedTagline }}</p>
        <p v-if="incomingStyle" ref="incomingTagline" class="style-stage__tagline style-stage__tagline--incoming" aria-hidden="true">{{ incomingTaglineText }}</p>
        <h2 class="visually-hidden">{{ selectedName }}</h2>
      </div>

      <div class="style-selector">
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
        <p class="style-selector__note">
          <AppIcon name="check" :size="20" />
          <span>{{ t("create.style.selected", { name: selectedName }) }}</span>
        </p>
        <p class="style-selector__hint">{{ t("create.style.hint") }}</p>
      </div>
    </div>
  </WizardShell>
</template>

<style scoped>
.style-scene {
  position: relative;
  height: calc(100vh - 160px);
  min-height: 660px;
  max-height: 900px;
  overflow: hidden;
  border: 0;
  background: var(--ink);
  color: var(--paper);
}
.style-stage,
.style-stage__art,
.style-stage__layer {
  position: absolute;
  inset: 0;
}
.style-stage__layer {
  will-change: transform, opacity;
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
  object-position: 50% 42%;
  filter: blur(3px) brightness(0.66) saturate(0.98);
  transform: scale(1.08);
}
.style-stage__book {
  position: absolute;
  top: 46%;
  left: 63%;
  z-index: 2;
  width: clamp(280px, 22vw, 320px);
  aspect-ratio: 2 / 3;
  border: 0;
  clip-path: polygon(1.5% 0, 98% 0.7%, 100% 96%, 97% 98%, 94% 100%, 3% 99%, 0 96%, 0.8% 72%, 0 48%, 1% 24%);
  filter: drop-shadow(0 30px 34px rgb(0 0 0 / 0.5));
  transform: translate(-50%, -50%) perspective(1200px) rotateY(-9deg) rotateX(2deg) rotateZ(-1deg);
}
.style-stage__cover,
.style-stage__cover :deep(picture),
.style-stage__cover :deep(img) {
  width: 100%;
  height: 100%;
}
.style-stage__cover :deep(img) {
  object-fit: cover;
}
.style-stage__foreground {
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
.style-stage__foreground :deep(picture),
.style-stage__foreground :deep(img) {
  width: 100%;
  height: 100%;
}
.style-stage__foreground :deep(img) {
  object-fit: cover;
  object-position: 18% 66%;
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
  z-index: 3;
  background:
    radial-gradient(circle at 63% 38%, rgb(255 227 176 / 0.16), transparent 36%),
    linear-gradient(90deg, rgb(15 14 29 / 0.74) 0%, transparent 42%, rgb(15 14 29 / 0.32) 100%),
    linear-gradient(0deg, rgb(15 14 29 / 0.66), transparent 40%);
  pointer-events: none;
}
.style-stage__chapter {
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
.style-stage__title-mask {
  position: absolute;
  bottom: 98px;
  left: 40px;
  z-index: 4;
  max-width: 60%;
  overflow: hidden;
  pointer-events: none;
}
.style-stage__title-mask h2 {
  max-width: 10ch;
  color: var(--paper);
  font-size: clamp(3.8rem, 6.2vw, 6.5rem);
  line-height: 0.98;
  letter-spacing: -0.06em;
  text-shadow: 0 4px 32px rgb(0 0 0 / 0.35);
}
.style-stage__tagline {
  position: absolute;
  bottom: 38px;
  left: 42px;
  z-index: 4;
  max-width: 37ch;
  color: var(--paper);
  font-size: 0.9375rem;
  line-height: 1.55;
}
.style-stage__tagline--incoming {
  z-index: 5;
}
.style-selector {
  position: absolute;
  top: 50%;
  right: 34px;
  z-index: 5;
  width: 260px;
  transform: translateY(-50%);
}
.style-options {
  padding: 0 18px;
  background: rgb(20 19 36 / 0.86);
  border: 1px solid rgb(243 234 219 / 0.24);
}
.style-option {
  width: 100%;
  min-height: 96px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 12px;
  align-items: center;
  gap: var(--s4);
  padding: 14px 12px;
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
.style-option:last-child {
  border-bottom: 0;
}
.style-option:hover {
  padding-left: 18px;
  background: rgb(243 234 219 / 0.08);
}
.style-option--selected,
.style-option--selected:hover {
  background: var(--paper);
  color: var(--ink);
}
.style-option__copy {
  min-width: 0;
  display: grid;
  gap: 7px;
}
.style-option__number {
  color: var(--paper-on-ink);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.style-option--selected .style-option__number {
  color: var(--ink-soft);
}
.style-option__name {
  font-family: var(--font-display);
  font-size: 1.2rem;
  line-height: 1.3;
  letter-spacing: -0.035em;
}
.style-option__marker {
  width: 9px;
  height: 9px;
  border: 1px solid currentColor;
  transform: rotate(45deg);
}
.style-option--selected .style-option__marker {
  border-color: var(--vermilion);
  background: var(--vermilion);
}
.style-selector__note {
  display: flex;
  align-items: flex-start;
  gap: var(--s2);
  margin-top: var(--s5);
  color: var(--paper);
  font-weight: 600;
}
.style-selector__note svg {
  flex: 0 0 20px;
  margin-top: 2px;
}
.style-selector__hint {
  margin-top: var(--s3);
  color: var(--paper-on-ink);
  font-size: 0.8125rem;
  line-height: 1.55;
}
@media (max-width: 1050px) {
  .style-stage__book {
    left: 58%;
    width: 260px;
  }
  .style-stage__title-mask h2 {
    font-size: clamp(3.5rem, 6.5vw, 5.5rem);
  }
  .style-selector {
    right: 24px;
    width: 250px;
  }
}
@media (max-width: 760px) {
  .style-scene {
    height: min(132vw, 560px);
    min-height: 0;
    max-height: none;
  }
  .style-stage__backdrop :deep(img) {
    filter: blur(6px) brightness(0.54) saturate(0.88);
    transform: scale(1.1);
  }
  .style-stage__foreground {
    display: none;
  }
  .style-stage__book {
    top: 66%;
    left: 50%;
    width: 170px;
    box-shadow: 0 24px 50px rgb(0 0 0 / 0.48), -10px 8px 0 rgb(28 27 46 / 0.3);
    transform: translate(-50%, -50%) perspective(900px) rotateY(-7deg) rotateZ(-1deg);
  }
  .style-stage__shade {
    background: linear-gradient(180deg, rgb(15 14 29 / 0.68), transparent 48%, rgb(15 14 29 / 0.66));
  }
  .style-stage__chapter {
    top: 18px;
    right: auto;
    left: 18px;
  }
  .style-stage__title-mask {
    top: 70px;
    right: 18px;
    bottom: auto;
    left: 18px;
    max-width: none;
  }
  .style-stage__title-mask h2 {
    max-width: 10ch;
    font-size: clamp(3rem, 13vw, 4rem);
  }
  .style-stage__tagline {
    top: 178px;
    right: 18px;
    bottom: auto;
    left: 18px;
    max-width: 33ch;
    font-size: 0.8125rem;
  }
  .style-selector {
    inset: auto 12px 12px;
    width: auto;
    transform: none;
  }
  .style-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0;
    padding: 0 8px;
  }
  .style-option,
  .style-option:hover {
    min-height: 58px;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid rgb(243 234 219 / 0.18);
  }
  .style-option:nth-child(odd) {
    border-right: 1px solid rgb(243 234 219 / 0.18);
  }
  .style-option:nth-child(n + 3) {
    border-bottom: 0;
  }
  .style-option__copy {
    gap: 2px;
  }
  .style-option__name {
    font-family: var(--font-text);
    font-size: 0.8125rem;
    font-weight: 600;
    letter-spacing: 0;
  }
  .style-selector__note,
  .style-selector__hint {
    display: none;
  }
}
</style>
