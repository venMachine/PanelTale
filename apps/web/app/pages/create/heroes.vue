<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";

const { t } = useI18n();
const { bookPath, occasionId, styleId } = useBookQuery();
const activeHero = ref(0);
const heroes = [
  { id: "masha", nameKey: "masha", relationKey: "wife", photos: [true, true, false] },
  { id: "sasha", nameKey: "sasha", relationKey: "me", photos: [false, false, false] },
];
const selectedStyle = computed(() => STYLES.find((style) => style.id === styleId.value) ?? STYLES[0]);
const occasionImage = computed(() => `occasion-${occasionId.value}`);
const currentHero = computed(() => heroes[activeHero.value]);
const backPath = computed(() => bookPath("/create/style"));
const nextPath = computed(() => bookPath("/create/story"));

useHead({ title: () => `${t("create.heroes.title")} | PanelTale` });
</script>

<template>
  <WizardShell
    world
    current="heroes"
    :title="t('create.heroes.title')"
    :lead="t('create.heroes.lead')"
    :back-to="backPath"
    :next-to="nextPath"
  >
    <div class="heroes-scene">
      <WizardWorld :image="occasionImage" tone="soft" />
      <WizardMobileHero :image="occasionImage" :title="t('create.heroes.title')" />
      <aside class="hero-cast" :aria-label="t('create.heroes.castLabel')">
        <p class="hero-cast__label">{{ t("create.heroes.castLabel") }}</p>
        <div class="hero-cast__list">
          <button
            v-for="(hero, index) in heroes"
            :key="hero.id"
            type="button"
            class="cast-person"
            :class="{ 'cast-person--active': activeHero === index }"
            :aria-pressed="activeHero === index"
            @click="activeHero = index"
          >
            <span class="cast-person__number">{{ String(index + 1).padStart(2, "0") }}</span>
            <span class="cast-person__copy">
              <strong>{{ t(`create.heroes.demo.${hero.nameKey}`) }}</strong>
              <small>{{ t(`create.heroes.demo.${hero.relationKey}`) }}</small>
            </span>
            <span class="cast-person__marker" aria-hidden="true"></span>
          </button>
        </div>
        <UiButton variant="secondary" class="add-hero"><AppIcon name="plus" />{{ t("create.heroes.add") }}</UiButton>
      </aside>

      <Transition name="hero-sheet" mode="out-in">
        <section :key="currentHero.id" class="hero-sheet" :aria-label="t('create.heroes.heroLabel', { number: activeHero + 1 })">
          <header class="hero-sheet__head">
            <p>{{ t("create.heroes.heroLabel", { number: activeHero + 1 }) }}</p>
            <span>{{ t("create.heroes.photoCount") }}</span>
          </header>

          <div class="hero-sheet__fields">
            <div class="field">
              <label :for="`${currentHero.id}-name`">{{ t("create.heroes.name") }}</label>
              <input :id="`${currentHero.id}-name`" :value="t(`create.heroes.demo.${currentHero.nameKey}`)" type="text" />
            </div>
            <div class="field">
              <label :for="`${currentHero.id}-relation`">{{ t("create.heroes.relation") }}</label>
              <input :id="`${currentHero.id}-relation`" :value="t(`create.heroes.demo.${currentHero.relationKey}`)" type="text" />
            </div>
          </div>

          <div class="photo-sheet" :aria-label="t('create.heroes.photosFor', { name: t(`create.heroes.demo.${currentHero.nameKey}`) })">
            <button
              v-for="(filled, photoIndex) in currentHero.photos"
              :key="photoIndex"
              type="button"
              class="photo-slot"
              :class="{ 'photo-slot--filled': filled }"
              :aria-label="filled ? t('create.heroes.photoAdded', { number: photoIndex + 1 }) : t('create.heroes.addPhotoNumber', { number: photoIndex + 1 })"
            >
              <span class="photo-slot__number">{{ String(photoIndex + 1).padStart(2, "0") }}</span>
              <span class="photo-slot__action">
                <AppIcon :name="filled ? 'check' : 'upload'" :size="28" />
                <span>{{ filled ? t("create.heroes.photoReady") : t("create.heroes.addPhoto") }}</span>
              </span>
            </button>
          </div>

          <div class="field appearance-field">
            <label :for="`${currentHero.id}-appearance`">{{ t("create.heroes.appearance") }}</label>
            <textarea :id="`${currentHero.id}-appearance`" :placeholder="t('create.heroes.appearancePlaceholder')"></textarea>
          </div>

          <button type="button" class="text-button">{{ t("create.heroes.remove") }}</button>
        </section>
      </Transition>

      <aside class="hero-bookmark">
        <div class="hero-bookmark__cover">
          <AppPicture
            :name="selectedStyle.wizardImage"
            :widths="[320, 640]"
            :width="640"
            :height="960"
            sizes="(max-width: 760px) 96px, 250px"
            :alt="t('styles.imageAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
          />
        </div>
        <div class="hero-bookmark__copy">
          <p class="hero-bookmark__label">{{ t("create.heroes.selectedStyle") }}</p>
          <h2>{{ t(`styles.items.${selectedStyle.id}.name`) }}</h2>
          <p>{{ t("create.heroes.bookmarkHint") }}</p>
        </div>
      </aside>
    </div>

    <div class="consent">
      <span class="consent__checkbox">
        <input id="photo-consent" type="checkbox" checked />
        <AppIcon name="check" :size="18" />
      </span>
      <p>
        <label for="photo-consent">{{ t("create.heroes.consent") }}</label>
        <NuxtLink class="consent__link" to="/consent">{{ t("create.heroes.consentLink") }}</NuxtLink>
      </p>
    </div>
  </WizardShell>
</template>

<style scoped>
.heroes-scene {
  position: relative;
  min-height: 740px;
  display: grid;
  grid-template-columns: minmax(280px, 0.85fr) minmax(460px, 1.15fr);
  gap: 0;
  align-items: start;
  padding: 192px clamp(28px, 4vw, 52px) clamp(28px, 4vw, 52px);
  overflow: hidden;
  border: 0;
  background: var(--ink);
}
.hero-cast,
.hero-sheet,
.hero-bookmark {
  position: relative;
  z-index: 1;
}
.hero-cast {
  position: relative;
  z-index: 2;
  grid-column: 1;
  grid-row: 2;
  width: min(30vw, 360px);
  margin-top: var(--s5);
}
.hero-sheet {
  grid-column: 2;
  max-width: 650px;
  margin-left: -80px;
  justify-self: start;
}
.hero-bookmark {
  grid-column: 1;
  grid-row: 1;
  width: min(30vw, 360px);
  margin-top: 8px;
}
.hero-cast__label {
  margin-bottom: var(--s4);
  color: var(--paper-on-ink);
  font-size: 0.875rem;
}
.hero-cast__list {
  border-top: 1px solid rgb(243 234 219 / 0.28);
}
.cast-person {
  width: 100%;
  min-height: 64px;
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) 12px;
  align-items: center;
  gap: 10px;
  padding: 10px 4px;
  border: 0;
  border-bottom: 1px solid rgb(243 234 219 / 0.22);
  border-radius: 0;
  background: transparent;
  color: var(--paper);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease, padding 160ms ease;
}
.cast-person:hover {
  padding-left: 12px;
  background: rgb(243 234 219 / 0.08);
}
.cast-person--active,
.cast-person--active:hover {
  padding-left: 12px;
  background: var(--paper);
  color: var(--ink);
}
.cast-person__number {
  color: var(--paper-on-ink);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.cast-person--active .cast-person__number {
  color: var(--ink-soft);
}
.cast-person__copy {
  min-width: 0;
  display: grid;
  gap: 2px;
}
.cast-person__copy strong {
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 400;
  letter-spacing: -0.03em;
}
.cast-person__copy small {
  color: var(--paper-on-ink);
}
.cast-person--active .cast-person__copy small {
  color: var(--ink-soft);
}
.cast-person__marker {
  width: 9px;
  height: 9px;
  border: 1px solid currentColor;
  transform: rotate(45deg);
}
.cast-person--active .cast-person__marker {
  border-color: var(--vermilion);
  background: var(--vermilion);
}
.add-hero.btn--secondary {
  width: 100%;
  margin-top: var(--s5);
  padding-inline: 12px;
  border-color: rgb(243 234 219 / 0.38);
  background: transparent;
  color: var(--paper);
  font-size: 0.875rem;
  box-shadow: none;
}
.add-hero.btn--secondary:hover {
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
}
.hero-sheet {
  min-width: 0;
  padding: clamp(22px, 3vw, 36px);
  border: 0;
  clip-path: polygon(0 0.5%, 99.5% 0, 100% 98.5%, 98% 100%, 0.6% 99.5%, 0 2%);
  background: rgb(243 234 219 / 0.96);
  color: var(--ink);
  box-shadow: 0 28px 70px rgb(0 0 0 / 0.34);
}
.hero-sheet__head {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
  margin-bottom: var(--s5);
  padding-bottom: var(--s3);
  border-bottom: 1px solid rgb(28 27 46 / 0.18);
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
.hero-sheet__fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s4);
  margin-bottom: var(--s5);
}
.field {
  display: grid;
  gap: var(--s2);
  min-width: 0;
}
.field label {
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.field input,
.field textarea {
  width: 100%;
  min-width: 0;
  border: 0;
  border-bottom: 1px solid rgb(28 27 46 / 0.55);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 1.125rem;
  letter-spacing: -0.01em;
  transition: border-color 160ms ease, background-color 160ms ease;
}
.field input:focus-visible,
.field textarea:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(255 253 248 / 0.6);
}
.field input {
  height: 46px;
  padding: 0 2px;
}
.field textarea {
  min-height: 104px;
  padding: var(--s3) 2px;
  line-height: 1.5;
  resize: vertical;
}
.field textarea::placeholder {
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 0.9375rem;
  opacity: 0.8;
}
.photo-sheet {
  display: grid;
  grid-template-columns: 1.25fr 1fr 1fr;
  gap: var(--s3);
  margin-bottom: var(--s5);
}
.photo-slot {
  position: relative;
  min-width: 0;
  height: 174px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--s4);
  border: 1px solid rgb(28 27 46 / 0.45);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-text);
  cursor: pointer;
  transition: border-color 180ms ease, background-color 180ms ease, transform 180ms ease;
}
.photo-slot:hover {
  border-color: var(--ink);
  background: rgb(255 253 248 / 0.6);
  transform: translateY(-3px);
}
.photo-slot--filled {
  border-color: var(--ink);
  background: var(--halftone-dots), transparent;
}
.photo-slot__number {
  position: absolute;
  top: 10px;
  left: 12px;
  color: var(--ink-soft);
  font-size: 0.75rem;
}
.photo-slot__action {
  display: grid;
  justify-items: center;
  gap: var(--s3);
  font-size: 0.8125rem;
  line-height: 1.3;
  text-align: center;
}
.photo-slot--filled .photo-slot__action {
  color: var(--ink);
  font-weight: 600;
}
.appearance-field {
  margin-top: var(--s5);
}
.text-button {
  display: inline-block;
  margin-top: var(--s4);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: 600 0.9375rem/1.55 var(--font-text);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.hero-bookmark {
  min-width: 0;
}
.hero-bookmark__cover {
  position: relative;
  border: 1px solid var(--ink);
  background: var(--paper-deep);
  transform: rotate(1.25deg);
  box-shadow: 0 24px 54px rgb(0 0 0 / 0.42);
}
.hero-bookmark__cover :deep(img) {
  width: 100%;
  aspect-ratio: 2 / 3;
  object-fit: cover;
}
.hero-bookmark__copy {
  display: none;
  margin-top: var(--s6);
}
.hero-bookmark__label {
  color: var(--paper-on-ink);
  font-size: 0.75rem;
}
.hero-bookmark__copy h2 {
  margin-top: var(--s2);
  color: var(--paper);
  font-size: 1.75rem;
  letter-spacing: -0.035em;
}
.hero-bookmark__copy > p:last-child {
  margin-top: var(--s3);
  color: var(--paper-on-ink);
  font-size: 0.8125rem;
  line-height: 1.55;
}
.consent {
  max-width: 850px;
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  gap: var(--s3);
  align-items: start;
  margin: var(--s7) auto 0;
  color: var(--paper);
}
.consent__checkbox {
  position: relative;
  width: 24px;
  height: 24px;
  margin-top: var(--s1);
}
.consent__checkbox input {
  appearance: none;
  width: 24px;
  height: 24px;
  margin: 0;
  border: 1px solid var(--ink);
  border-radius: 0;
  background: var(--field);
  cursor: pointer;
}
.consent__checkbox input:checked {
  border-color: var(--vermilion);
  background: var(--vermilion);
}
.consent__checkbox svg {
  position: absolute;
  inset: 3px;
  width: 18px;
  height: 18px;
  color: var(--paper);
  pointer-events: none;
  visibility: hidden;
}
.consent__checkbox input:checked + svg {
  visibility: visible;
}
.consent label {
  cursor: pointer;
}
.consent__link {
  display: inline-block;
  margin-left: var(--s2);
  color: var(--paper);
  font-weight: 600;
}
.hero-sheet-enter-active,
.hero-sheet-leave-active {
  transition: opacity 160ms ease, transform 180ms ease;
}
.hero-sheet-enter-from {
  opacity: 0;
  transform: translateX(18px);
}
.hero-sheet-leave-to {
  opacity: 0;
  transform: translateX(-12px);
}
@media (max-width: 1100px) {
  .heroes-scene {
    grid-template-columns: minmax(220px, 0.7fr) minmax(420px, 1fr);
  }
  .hero-bookmark {
    width: min(28vw, 300px);
  }
  .hero-cast {
    width: min(28vw, 300px);
  }
  .hero-bookmark__copy {
    margin-top: 24px;
  }
}
@media (max-width: 760px) {
  .heroes-scene {
    min-height: 0;
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 0 0 24px;
  }
  .hero-sheet {
    margin-right: 20px;
    margin-left: 20px;
  }
  .hero-cast {
    position: relative;
    bottom: auto;
    left: auto;
    grid-row: auto;
    width: auto;
  }
  .hero-sheet {
    grid-column: auto;
    max-width: none;
  }
  .hero-cast {
    margin-inline: 20px;
  }
  .hero-cast__label {
    margin-bottom: 12px;
  }
  .hero-cast__list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    border: 0;
  }
  .cast-person {
    min-height: 68px;
    grid-template-columns: 22px minmax(0, 1fr);
    border: 1px solid rgb(243 234 219 / 0.3);
  }
  .cast-person__marker {
    display: none;
  }
  .add-hero {
    min-height: 48px;
    margin-top: 12px;
  }
  .hero-sheet {
    padding: 20px;
    box-shadow: 0 20px 44px rgb(0 0 0 / 0.32);
  }
  .photo-sheet {
    gap: 8px;
  }
  .photo-slot {
    height: 132px;
    padding: 10px;
  }
  .photo-slot__action {
    gap: 8px;
    font-size: 0.6875rem;
  }
  .photo-slot__action svg {
    width: 24px;
    height: 24px;
  }
  .hero-bookmark {
    display: none;
    order: -1;
    grid-column: auto;
    width: 100%;
    grid-template-columns: 112px minmax(0, 1fr);
    gap: 22px;
    align-items: center;
    margin-top: 0;
  }
  .hero-bookmark__copy {
    display: block;
    margin-top: 0;
  }
  .hero-bookmark__copy h2 {
    font-size: 1.5rem;
  }
  .consent {
    margin-top: 40px;
    font-size: 0.875rem;
  }
  .consent__link {
    margin: 5px 0 0 var(--s2);
  }
}
@media (max-width: 480px) {
  .hero-sheet__fields {
    grid-template-columns: 1fr;
  }
  .hero-sheet__head {
    align-items: flex-start;
    flex-direction: column;
    gap: 4px;
  }
}
@media (min-width: 761px) and (max-width: 1050px) {
  .heroes-scene {
    padding-top: 32px;
  }
}
</style>
