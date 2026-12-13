<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";

const { t } = useI18n();
const { bookPath, occasionId, styleId } = useBookQuery();
const activeQuestion = ref(0);
const selectedStyle = computed(() => STYLES.find((style) => style.id === styleId.value) ?? STYLES[0]);
const occasionImage = computed(() => `occasion-${occasionId.value}`);
const storyboard = ref<HTMLElement | null>(null);
const pages = ["scene1", "scene2", "scene3", "scene4", "scene5", "scene6", "scene7", "scene8"];
const backPath = computed(() => bookPath("/create/heroes"));
const nextPath = computed(() => bookPath("/preview"));
let arranging = false;

useHead({ title: () => `${t("create.story.title")} | PanelTale` });

async function arrangeStoryboard() {
  if (arranging || !storyboard.value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  arranging = true;
  const { gsap } = await import("gsap");
  const panels = storyboard.value.querySelectorAll<HTMLElement>(".story-page");
  gsap.killTweensOf(panels);
  gsap.fromTo(
    panels,
    {
      opacity: 0.3,
      x: (index) => (index % 2 === 0 ? -28 : 28),
      y: (index) => 34 + (index % 3) * 16,
      rotation: (index) => (index % 2 === 0 ? -4 : 4),
    },
    {
      opacity: 1,
      x: 0,
      y: 0,
      rotation: 0,
      duration: 0.58,
      stagger: 0.045,
      ease: "power3.out",
      clearProps: "transform,opacity",
      onComplete: () => { arranging = false; },
    },
  );
}
</script>

<template>
  <WizardShell
    world
    current="story"
    :title="t('create.story.title')"
    :lead="t('create.story.lead')"
    :back-to="backPath"
    :next-label="t('create.story.next')"
    :next-to="nextPath"
  >
    <div class="story-scene">
      <WizardWorld :image="occasionImage" tone="soft" />
      <WizardMobileHero :image="occasionImage" :title="t('create.story.title')" />
      <section class="manuscript" :aria-label="t('create.story.questionsLabel')">
        <div class="story-question">
          <button type="button" class="story-question__label" :class="{ 'is-active': activeQuestion === 0 }" :aria-expanded="activeQuestion === 0" aria-controls="meeting" @click="activeQuestion = activeQuestion === 0 ? -1 : 0">
            <span>01</span>
            <span>{{ t("create.story.meeting") }}</span>
            <AppIcon name="plus" :size="18" />
          </button>
          <textarea v-show="activeQuestion === 0" id="meeting" :aria-label="t('create.story.meeting')">{{ t("create.story.demo.meeting") }}</textarea>
        </div>
        <div class="story-question">
          <button type="button" class="story-question__label" :class="{ 'is-active': activeQuestion === 1 }" :aria-expanded="activeQuestion === 1" aria-controls="likes" @click="activeQuestion = activeQuestion === 1 ? -1 : 1">
            <span>02</span>
            <span>{{ t("create.story.likes") }}</span>
            <AppIcon name="plus" :size="18" />
          </button>
          <textarea v-show="activeQuestion === 1" id="likes" :aria-label="t('create.story.likes')">{{ t("create.story.demo.likes") }}</textarea>
        </div>
        <div class="story-question">
          <button type="button" class="story-question__label" :class="{ 'is-active': activeQuestion === 2 }" :aria-expanded="activeQuestion === 2" aria-controls="funny-story" @click="activeQuestion = activeQuestion === 2 ? -1 : 2">
            <span>03</span>
            <span>{{ t("create.story.funny") }}</span>
            <small>{{ t("create.story.optional") }}</small>
            <AppIcon name="plus" :size="18" />
          </button>
          <textarea v-show="activeQuestion === 2" id="funny-story" :aria-label="t('create.story.funny')" :placeholder="t('create.story.funnyPlaceholder')"></textarea>
        </div>
        <UiButton variant="secondary" class="invent" @click="arrangeStoryboard">
          <AppIcon name="sparkle" />{{ t("create.story.invent") }}
        </UiButton>
      </section>

      <section ref="storyboard" class="storyboard" aria-labelledby="storyboard-title">
        <header class="storyboard__head">
          <h2 id="storyboard-title">{{ t("create.story.storyboard") }}</h2>
          <p>{{ t("create.story.pageCount") }}</p>
        </header>
        <div class="storyboard__grid">
          <article v-for="(scene, index) in pages" :key="scene" class="story-page">
            <div class="story-page__top">
              <span class="story-page__number">{{ String(index + 1).padStart(2, "0") }}</span>
              <button type="button" class="icon-button" :aria-label="t('create.story.editFrame', { number: index + 1 })">
                <AppIcon name="pencil" :size="18" />
              </button>
            </div>
            <p>{{ t(`create.story.demo.${scene}`) }}</p>
          </article>
        </div>
      </section>
    </div>

    <section class="dedication" aria-labelledby="dedication-title">
      <div class="dedication__intro">
        <AppIcon name="book" :size="34" />
        <h2 id="dedication-title">{{ t("create.story.dedication") }}</h2>
        <p>{{ t("create.story.dedicationHint") }}</p>
      </div>
      <div class="dedication__fields">
        <div class="field">
          <label for="dedication-to">{{ t("create.story.to") }}</label>
          <input id="dedication-to" type="text" :value="t('create.story.demo.to')" />
        </div>
        <div class="field">
          <label for="dedication-from">{{ t("create.story.from") }}</label>
          <input id="dedication-from" type="text" :value="t('create.story.demo.from')" />
        </div>
        <div class="field">
          <label for="gift-date">{{ t("create.story.date") }}</label>
          <input id="gift-date" type="date" value="2026-12-31" />
        </div>
        <div class="field dedication__text">
          <label for="dedication-text">{{ t("create.story.dedicationText") }}</label>
          <textarea id="dedication-text">{{ t("create.story.demo.dedication") }}</textarea>
        </div>
      </div>
    </section>
  </WizardShell>
</template>

<style scoped>
.story-scene {
  position: relative;
  min-height: 680px;
  display: grid;
  grid-template-columns: minmax(340px, 0.95fr) minmax(0, 1.05fr);
  gap: clamp(28px, 4vw, 56px);
  align-items: start;
  padding: 192px clamp(22px, 3vw, 40px) clamp(22px, 3vw, 40px);
  overflow: hidden;
  border: 0;
  background: var(--ink);
}
.manuscript,
.storyboard {
  position: relative;
  z-index: 1;
}
.manuscript {
  padding: 0 24px;
  border: 1px solid rgb(243 234 219 / 0.58);
  background: rgb(243 234 219 / 0.95);
  color: var(--ink);
  box-shadow: 0 26px 64px rgb(0 0 0 / 0.3);
}
.story-question {
  padding: var(--s5) 0;
  border-bottom: 1px solid rgb(28 27 46 / 0.24);
}
.story-question__label {
  width: 100%;
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto auto;
  align-items: baseline;
  gap: var(--s2);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.story-question__label svg {
  transition: transform 180ms ease;
}
.story-question__label.is-active svg {
  transform: rotate(45deg);
}
.story-question__label > span {
  color: var(--halftone);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.story-question__label > span:nth-child(2) {
  display: block;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 1.25rem;
  letter-spacing: -0.025em;
  text-align: left;
}
.story-question__label small {
  color: var(--ink-soft);
  font-size: 0.75rem;
}
.story-question textarea {
  width: 100%;
  min-height: 98px;
  margin-top: var(--s3);
  padding: var(--s3) 2px;
  border: 0;
  border-bottom: 1px solid rgb(28 27 46 / 0.55);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font: 400 1.125rem/1.55 var(--font-display);
  letter-spacing: -0.01em;
  resize: vertical;
  transition: border-color 160ms ease, background-color 160ms ease;
}
.story-question textarea:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(255 253 248 / 0.6);
}
.story-question textarea::placeholder {
  font: 400 0.9375rem/1.5 var(--font-text);
  color: var(--ink-soft);
}
.invent.btn--secondary {
  margin-top: var(--s5);
  margin-bottom: var(--s5);
  background: var(--ink);
  color: var(--paper);
}
.storyboard {
  min-width: 0;
  padding: clamp(20px, 2.5vw, 32px);
  border: 0;
  background: rgb(20 19 36 / 0.88);
  color: var(--paper);
  box-shadow: 0 28px 70px rgb(0 0 0 / 0.34);
}
.storyboard__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s4);
  margin-bottom: var(--s5);
}
.storyboard__head h2 {
  font-size: clamp(1.75rem, 2.5vw, 2.5rem);
  letter-spacing: -0.04em;
}
.storyboard__head p {
  color: var(--paper-on-ink);
  font-size: 0.75rem;
}
.storyboard__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.story-page {
  min-width: 0;
  min-height: 137px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 14px;
  border: 1px solid var(--ink);
  background: var(--paper);
  color: var(--ink);
  will-change: transform;
  transition: transform 160ms ease, box-shadow 160ms ease;
}
.story-page:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgb(0 0 0 / 0.18);
}
.story-page:first-child {
  grid-column: 1 / -1;
  min-height: 154px;
}
.story-page:nth-child(4n + 2),
.story-page:nth-child(4n + 3) {
  background: var(--paper-deep);
}
.story-page__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s3);
  margin-bottom: 12px;
}
.story-page__number {
  font-family: var(--font-display);
  font-size: 1.75rem;
  line-height: 1;
  letter-spacing: -0.04em;
}
.story-page p {
  font-size: 0.8125rem;
  line-height: 1.45;
}
.icon-button {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--ink);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  cursor: pointer;
}
.icon-button:hover {
  background: var(--field);
}
.dedication {
  display: grid;
  grid-template-columns: minmax(220px, 0.55fr) minmax(0, 1.45fr);
  gap: clamp(36px, 5vw, 72px);
  margin-top: clamp(64px, 8vw, 104px);
  padding: var(--s7) 0;
  border-top: 1px solid rgb(243 234 219 / 0.36);
  border-bottom: 1px solid rgb(243 234 219 / 0.36);
  color: var(--paper);
}
.dedication__intro > svg {
  margin-bottom: var(--s5);
  color: var(--paper-on-ink);
}
.dedication__intro h2 {
  font-size: clamp(2rem, 3vw, 3rem);
  letter-spacing: -0.04em;
}
.dedication__intro p {
  margin-top: var(--s4);
  color: var(--paper-on-ink);
  font-size: 0.9375rem;
  line-height: 1.6;
}
.dedication .field label {
  color: var(--paper);
}
.dedication__fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s5);
}
.field {
  display: grid;
  gap: var(--s2);
  min-width: 0;
}
.field label {
  color: var(--paper-on-ink);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.field input,
.field textarea {
  width: 100%;
  min-width: 0;
  border: 0;
  border-bottom: 1px solid rgb(243 234 219 / 0.5);
  border-radius: 0;
  background: transparent;
  color: var(--paper);
  font-family: var(--font-display);
  font-size: 1.125rem;
  letter-spacing: -0.01em;
  transition: border-color 160ms ease, background-color 160ms ease;
}
.field input:focus-visible,
.field textarea:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(243 234 219 / 0.08);
}
.field input {
  height: 46px;
  padding: 0 2px;
  color-scheme: dark;
}
.field textarea {
  min-height: 112px;
  padding: var(--s3) 2px;
  line-height: 1.5;
  resize: vertical;
}
.dedication__text {
  grid-column: 1 / -1;
}
@media (max-width: 1000px) {
  .story-scene {
    grid-template-columns: minmax(300px, 0.75fr) minmax(0, 1.25fr);
    gap: 32px;
  }
  .storyboard__grid {
    grid-template-columns: 1fr;
  }
  .story-page {
    min-height: 116px;
  }
  .dedication {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 760px) {
  .story-scene {
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 0 0 24px;
  }
  .manuscript,
  .storyboard {
    margin-inline: 16px;
  }
  .story-question {
    padding: 20px 0;
  }
  .story-question__label {
    grid-template-columns: 24px minmax(0, 1fr) auto auto;
  }
  .story-question__label small {
    grid-column: 2;
  }
  .invent {
    width: 100%;
  }
  .storyboard {
    padding: 18px;
    box-shadow: 0 20px 44px rgb(0 0 0 / 0.32);
  }
  .storyboard__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .story-page {
    min-height: 148px;
    padding: 12px;
  }
  .story-page p {
    font-size: 0.75rem;
  }
  .dedication {
    gap: 32px;
    margin-top: 64px;
    padding: 40px 0;
  }
  .dedication__fields {
    grid-template-columns: 1fr;
    gap: 18px;
  }
  .dedication__text {
    grid-column: auto;
  }
}
@media (max-width: 370px) {
  .storyboard__grid {
    grid-template-columns: 1fr;
  }
  .story-page {
    min-height: 120px;
  }
}
@media (min-width: 761px) and (max-width: 1050px) {
  .story-scene {
    padding-top: 32px;
  }
}
</style>
