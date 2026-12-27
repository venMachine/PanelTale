<script setup lang="ts">
import WizardShell from "~/components/wizard/WizardShell.vue";
import { STYLES } from "~/data/catalog";
import { MAX_HEROES, PHOTOS_PER_HERO, useBookDraft } from "~/composables/useBookDraft";

const { t } = useI18n();
const { bookPath, occasionId, styleId } = useBookQuery();
const { draft, syncError, addHero, removeHero, heroesValid, addPhoto, replacePhoto, removePhoto, photoUrl, refreshPhoto } = useBookDraft();
const activeHeroId = ref(draft.heroes[0]!.id);
const fileInputs = ref<HTMLInputElement[]>([]);
const replaceTarget = ref<string | null>(null);
const errorKey = ref("");
const selectedStyle = computed(() => STYLES.find((style) => style.id === styleId.value) ?? STYLES[0]!);
const occasionImage = computed(() => `occasion-${occasionId.value}`);
const currentHero = computed(() => draft.heroes.find((hero) => hero.id === activeHeroId.value) ?? draft.heroes[0]!);
const currentHeroIndex = computed(() => draft.heroes.findIndex((hero) => hero.id === currentHero.value.id) + 1);
const remainingHeroes = computed(() => MAX_HEROES - draft.heroes.length);
const backPath = computed(() => bookPath("/create/style"));
const nextPath = computed(() => bookPath("/create/story"));

useHead({ title: () => `${t("create.heroes.title")} | PanelTale` });

function onAddHero() {
  const hero = addHero();
  if (hero) {
    activeHeroId.value = hero.id;
    errorKey.value = "";
  }
}

function onRemoveHero() {
  if (removeHero(currentHero.value.id)) {
    activeHeroId.value = draft.heroes[0]!.id;
    errorKey.value = "";
  } else {
    errorKey.value = "lastHero";
  }
}

function pickPhoto(slotIndex: number) {
  replaceTarget.value = null;
  fileInputs.value[slotIndex]?.click();
}

function onReplacePhoto(photoId: string, slotIndex: number) {
  replaceTarget.value = photoId;
  fileInputs.value[slotIndex]?.click();
}

async function onFileChange(event: Event, slotIndex: number) {
  void slotIndex;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  errorKey.value = "";
  if (replaceTarget.value) {
    const result = await replacePhoto(currentHero.value.id, replaceTarget.value, file);
    if (result === "type" || result === "size" || result === "network") errorKey.value = result;
    replaceTarget.value = null;
    return;
  }
  const result = await addPhoto(currentHero.value.id, file);
  if (result === "type" || result === "size" || result === "limit" || result === "network") errorKey.value = result;
}

function guardNext(event: MouseEvent) {
  const target = (event.target as HTMLElement).closest(".wizard-nav__next, .wizard-edge--next, .steps__arrow--next:not(.steps__arrow--hidden)");
  if (!target) return;
  if (!draft.consent) {
    errorKey.value = "consent";
  } else if (!heroesValid.value) {
    errorKey.value = "heroes";
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

onMounted(() => document.addEventListener("click", guardNext, true));
onBeforeUnmount(() => document.removeEventListener("click", guardNext, true));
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
      <aside class="hero-cast" :aria-label="t('create.heroes.castLabel')">
        <p class="hero-cast__label">{{ t("create.heroes.castLabel") }}</p>
        <div class="hero-cast__list">
          <button
            v-for="(hero, index) in draft.heroes"
            :key="hero.id"
            type="button"
            class="cast-person"
            :class="{ 'cast-person--active': hero.id === currentHero.id }"
            :aria-pressed="hero.id === currentHero.id"
            @click="activeHeroId = hero.id"
          >
            <span class="cast-person__number">{{ String(index + 1).padStart(2, "0") }}</span>
            <span class="cast-person__copy">
              <strong>{{ hero.name || t("create.heroes.unnamed", { number: index + 1 }) }}</strong>
            </span>
            <span class="cast-person__marker" aria-hidden="true"></span>
          </button>
        </div>
        <UiButton v-if="remainingHeroes > 0" variant="secondary" class="add-hero" @click="onAddHero"><AppIcon name="plus" />{{ t("create.heroes.addMore", { count: remainingHeroes }) }}</UiButton>
      </aside>

      <Transition name="hero-sheet" mode="out-in">
        <section :key="currentHero.id" class="hero-sheet" :aria-label="t('create.heroes.heroLabel', { number: currentHeroIndex })">
          <header class="hero-sheet__head">
            <p>{{ t("create.heroes.heroLabel", { number: currentHeroIndex }) }}</p>
            <span>{{ t("create.heroes.photoCount") }}</span>
          </header>

          <div class="hero-sheet__fields">
            <div class="field">
              <label :for="`${currentHero.id}-name`">{{ t("create.heroes.name") }}</label>
              <input :id="`${currentHero.id}-name`" v-model="currentHero.name" type="text" />
            </div>
          </div>

          <div class="photo-sheet" :aria-label="t('create.heroes.photosFor', { name: currentHero.name || t('create.heroes.unnamed', { number: currentHeroIndex }) })">
            <span v-for="slot in PHOTOS_PER_HERO" :key="slot" class="photo-slot__wrap">
              <button
                type="button"
                class="photo-slot"
                :class="{ 'photo-slot--filled': currentHero.photos[slot - 1] }"
                :aria-label="currentHero.photos[slot - 1] ? t('create.heroes.photoAdded', { number: slot }) : t('create.heroes.addPhotoNumber', { number: slot })"
                @click="currentHero.photos[slot - 1] ? onReplacePhoto(currentHero.photos[slot - 1]!.id, slot - 1) : pickPhoto(slot - 1)"
              >
                <img v-if="currentHero.photos[slot - 1]" class="photo-slot__preview" :src="photoUrl(currentHero.photos[slot - 1]!.id)" :alt="currentHero.photos[slot - 1]!.name" referrerpolicy="no-referrer" @error="refreshPhoto(currentHero.photos[slot - 1]!.id)" />
                <template v-else>
                  <span class="photo-slot__number">{{ String(slot).padStart(2, "0") }}</span>
                  <span class="photo-slot__action">
                    <AppIcon name="upload" :size="28" />
                    <span>{{ t("create.heroes.addPhoto") }}</span>
                  </span>
                </template>
              </button>
              <button
                v-if="currentHero.photos[slot - 1]"
                type="button"
                class="photo-slot__remove"
                :aria-label="t('create.heroes.removePhoto', { number: slot })"
                @click.stop="removePhoto(currentHero.id, currentHero.photos[slot - 1]!.id)"
              >×</button>
            </span>
          </div>
          <input
            v-for="slot in PHOTOS_PER_HERO"
            :key="`file-${slot}`"
            ref="fileInputs"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="visually-hidden"
            :aria-hidden="true"
            tabindex="-1"
            @change="onFileChange($event, slot - 1)"
          />

          <div class="field appearance-field">
            <label :for="`${currentHero.id}-appearance`">{{ t("create.heroes.appearance") }}</label>
            <textarea :id="`${currentHero.id}-appearance`" v-model="currentHero.appearance" :placeholder="t('create.heroes.appearancePlaceholder')"></textarea>
          </div>

          <button type="button" class="text-button" @click="onRemoveHero">{{ t("create.heroes.remove") }}</button>
          <p v-if="errorKey" class="heroes-error" aria-live="polite">{{ t(`create.heroes.errors.${errorKey}`) }}</p>
          <p v-else-if="syncError" class="heroes-error" aria-live="polite">{{ t("create.heroes.errors.network") }}</p>
        </section>
      </Transition>

      <aside class="hero-bookmark">
        <div class="hero-bookmark__cover">
          <AppPicture
            :name="selectedStyle.image"
            :widths="[320, 640]"
            :width="640"
            :height="954"
            sizes="200px"
            :alt="t('styles.imageAlt', { name: t(`styles.items.${selectedStyle.id}.name`) })"
            eager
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
        <input id="photo-consent" type="checkbox" v-model="draft.consent" />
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
  height: 873px;
  display: grid;
  grid-template-columns: 460px minmax(0, 804px);
  gap: 48px;
  align-items: start;
  padding: 0;
  overflow: visible;
  border: 0;
}
.hero-cast,
.hero-sheet,
.hero-bookmark {
  position: relative;
  z-index: 1;
}
.hero-cast {
  position: absolute;
  top: 554px;
  left: 0;
  z-index: 2;
  grid-column: auto;
  grid-row: auto;
  width: 460px;
  margin-top: 0;
}
.hero-sheet {
  grid-column: 2;
  height: 670px;
  max-width: 804px;
  width: 100%;
  margin-left: 0;
  justify-self: start;
}
.hero-bookmark {
  position: absolute;
  top: 200px;
  left: 0;
  grid-column: 1;
  grid-row: 1;
  width: 214px;
  margin-top: 0;
}
.hero-cast__label {
  height: 24px;
  margin: 0 0 12px;
  color: var(--paper-on-ink);
  font-family: var(--font-text);
  font-size: 12px;
  line-height: 24px;
}
.hero-cast__list {
  border-top: 1px solid rgb(243 234 219 / 0.28);
}
.cast-person {
  width: 100%;
  min-height: 52px;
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
  font-size: 20px;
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
  min-height: 56px;
  margin-top: 12px;
  padding-inline: 12px;
  border: 1px solid rgb(243 234 219 / 0.2);
  background: transparent;
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 14px;
  font-weight: 400;
  box-shadow: none;
}
.add-hero.btn--secondary svg {
  width: 12px;
  height: 12px;
}
.add-hero.btn--secondary:hover {
  border-color: var(--paper);
  background: var(--paper);
  color: var(--ink);
}
.hero-sheet {
  min-width: 0;
  padding: 0;
  border: 0;
  background: var(--paper);
  color: var(--ink);
  box-shadow: none;
}
.hero-sheet__head p {
  margin: 0;
  font-family: var(--font-display);
  font-size: 30px;
  line-height: 24px;
}
.hero-sheet__head span {
  position: absolute;
  top: 19px;
  right: 0;
  font-family: var(--font-text);
  font-size: 12px;
  line-height: 24px;
}
.hero-sheet__head {
  position: absolute;
  top: 40px;
  right: 44px;
  left: 44px;
  height: 24px;
  margin: 0;
  padding: 0;
  border: 0;
  color: var(--ink);
}
.hero-sheet__fields {
  position: absolute;
  top: 84px;
  right: 44px;
  left: 44px;
  display: block;
  margin: 0;
}
.field {
  display: block;
  min-width: 0;
}
.field label {
  display: block;
  height: 24px;
  color: var(--ink);
  font-family: var(--font-text);
  font-size: 12px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 2px;
  text-transform: uppercase;
}
.field input,
.field textarea {
  width: 100%;
  min-width: 0;
  margin-top: 20px;
  border: 1px solid rgb(27 31 54 / 0.2);
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 20px;
  line-height: 24px;
  letter-spacing: 0;
  transition: border-color 160ms ease, background-color 160ms ease;
}
.field input:focus-visible,
.field textarea:focus-visible {
  outline: none;
  border-bottom: 2px solid var(--vermilion);
  background: rgb(255 253 248 / 0.6);
}
.field input {
  height: 52px;
  padding: 12px 18px;
}
.field textarea {
  display: block;
  height: 96px;
  min-height: 0;
  padding: 12px 18px;
  font-family: var(--font-text);
  font-size: 14px;
  line-height: 24px;
  resize: none;
}
.field textarea::placeholder {
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 13px;
  opacity: 0.8;
}
.photo-sheet {
  position: absolute;
  top: 200px;
  left: 44px;
  width: 716px;
  max-width: none;
  display: grid;
  grid-template-columns: repeat(3, 228px);
  gap: 16px;
  margin: 0;
}
.photo-slot__wrap {
  position: relative;
  display: block;
  min-width: 0;
}
.photo-slot__wrap .photo-slot {
  width: 100%;
}
.photo-slot__preview {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.photo-slot__remove {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 2;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--ink);
  border-radius: 0;
  background: var(--paper);
  color: var(--ink);
  font: 600 0.9375rem/1 var(--font-text);
  cursor: pointer;
}
.heroes-error {
  margin-top: var(--s4);
  color: var(--vermilion);
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.5;
}
.photo-slot {
  position: relative;
  min-width: 0;
  width: 228px;
  height: 170px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  border: 1px solid rgb(27 31 54 / 0.2);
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
  top: 12px;
  left: 14px;
  color: var(--ink-soft);
  font-family: var(--font-text);
  font-size: 11px;
  line-height: 24px;
}
.photo-slot__action {
  display: grid;
  justify-items: center;
  gap: 10px;
  font-family: var(--font-text);
  font-size: 13px;
  line-height: 24px;
  text-align: center;
}
.photo-slot__action svg {
  width: 18px;
  height: 18px;
}
.photo-slot--filled .photo-slot__action {
  color: var(--ink);
  font-weight: 600;
}
.appearance-field {
  position: absolute;
  top: 398px;
  right: 44px;
  left: 44px;
  margin: 0;
}
.text-button {
  position: absolute;
  top: 562px;
  left: 44px;
  display: inline-block;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-text);
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.heroes-error {
  position: absolute;
  top: 606px;
  left: 44px;
  margin: 0;
  font-family: var(--font-text);
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
}
.heroes-error::before {
  content: "";
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 10px;
  background: var(--vermilion);
}
.hero-bookmark {
  min-width: 0;
}
.hero-bookmark__cover {
  position: relative;
  width: 214px;
  height: 314px;
  border: 0;
  background: var(--ink);
}
.hero-bookmark__cover::after {
  content: "";
  position: absolute;
  top: 14px;
  left: 14px;
  width: 200px;
  height: 300px;
  border: 1px solid rgb(243 234 219 / 0.2);
}
.hero-bookmark__cover :deep(img) {
  position: relative;
  z-index: 1;
  display: block;
  width: 200px;
  height: 300px;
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
  max-width: none;
  height: 68px;
  min-height: 68px;
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: center;
  margin: 57px -64px -56px;
  padding: 22px 64px;
  background: #10152a;
  color: var(--paper);
  font-family: var(--font-text);
  font-size: 13px;
  line-height: 24px;
}
.consent p {
  display: flex;
  align-items: center;
  width: auto;
  max-width: none;
  margin: 0;
}
.consent__checkbox {
  position: relative;
  width: 18px;
  height: 18px;
  margin-top: 0;
}
.consent__checkbox input {
  appearance: none;
  width: 18px;
  height: 18px;
  margin: 0;
  border: 0;
  border-radius: 0;
  background: var(--paper);
  cursor: pointer;
}
.consent__checkbox input:checked {
  border-color: var(--vermilion);
  background: var(--vermilion);
}
.consent__checkbox svg {
  position: absolute;
  inset: 2px;
  width: 14px;
  height: 14px;
  color: var(--paper);
  pointer-events: none;
  visibility: hidden;
}
.consent__checkbox input:checked + svg {
  visibility: visible;
}
.consent label {
  white-space: nowrap;
  cursor: pointer;
}
.consent__link {
  display: inline-block;
  flex-shrink: 0;
  margin-left: 12px;
  color: var(--paper);
  font-weight: 400;
  white-space: nowrap;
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
@media (max-width: 1200px) {
  .heroes-scene {
    height: auto;
    grid-template-columns: minmax(0, 1fr);
    gap: 32px;
    padding: 220px 0 0;
  }
  .hero-cast {
    position: static;
    grid-column: 1;
    grid-row: 3;
    width: 100%;
  }
  .hero-sheet {
    grid-column: 1;
    grid-row: 2;
    max-width: none;
  }
  .hero-bookmark {
    position: relative;
    top: auto;
    left: auto;
    grid-column: 1;
    grid-row: 1;
    width: 214px;
  }
  .photo-sheet {
    left: 32px;
    right: 32px;
    width: auto;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .photo-slot {
    width: 100%;
  }
}
@media (max-width: 760px) {
  .heroes-scene {
    height: auto;
    min-height: 0;
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 0 20px 24px;
  }
  .hero-sheet {
    grid-column: 1;
    grid-row: auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    height: auto;
    margin: 0;
    max-width: none;
    padding: 20px;
    box-shadow: none;
  }
  .hero-sheet__head,
  .hero-sheet__fields,
  .photo-sheet,
  .appearance-field,
  .text-button,
  .heroes-error {
    position: static;
  }
  .hero-sheet__head {
    height: auto;
  }
  .hero-sheet__head span {
    position: static;
  }
  .hero-sheet__fields {
    width: 100%;
  }
  .field input,
  .field textarea {
    margin-top: 8px;
  }
  .photo-sheet {
    width: 100%;
  }
  .text-button {
    align-self: flex-start;
  }
  .hero-cast {
    position: relative;
    top: auto;
    bottom: auto;
    left: auto;
    grid-row: auto;
    width: auto;
    margin-inline: 0;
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
  .photo-sheet {
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .photo-slot {
    width: 100%;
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
    height: auto;
    min-height: auto;
    margin: 24px -20px -50px;
    padding: 16px 20px;
    justify-content: flex-start;
    font-size: 14px;
  }
  .consent p {
    display: block;
  }
  .consent label,
  .consent__link {
    white-space: normal;
  }
  .consent__link {
    margin: 5px 0 0 8px;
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
.heroes-scene { position: relative; height: auto; display: grid; grid-template-columns: 3fr 6fr 3fr; gap: var(--s5); align-items: start; padding: 0; }
.hero-cast, .hero-sheet, .hero-bookmark { position: relative; inset: auto; width: 100%; margin: 0; }
.hero-cast { grid-column: 1; grid-row: 1; }
.hero-sheet { grid-column: 2; grid-row: 1; height: auto; max-width: none; display: flex; flex-direction: column; gap: var(--s5); padding: var(--s6); background: var(--paper); color: var(--ink); clip-path: polygon(0 0, 96% 0, 100% 5%, 100% 100%, 0 100%); }
.hero-bookmark { grid-column: 3; grid-row: 1; }
.hero-cast__label, .hero-cast__list { font-family: var(--font-text); }
.cast-person { min-height: 56px; grid-template-columns: 28px minmax(0, 1fr) 20px; padding: var(--s2) var(--s2) var(--s2) 0; border-bottom: 1px solid rgb(243 240 232 / 0.25); font-family: var(--font-text); }
.cast-person--active, .cast-person--active:hover { padding-left: var(--s3); background: var(--acid); color: var(--ink); }
.cast-person__copy strong { font-family: var(--font-text); font-size: 0.9375rem; font-weight: 500; letter-spacing: 0; }
.cast-person__marker { width: 20px; height: 20px; transform: none; }
.cast-person--active .cast-person__marker { border-color: var(--ink); background: var(--ink); }
.add-hero.btn--secondary { min-height: 52px; border-color: rgb(243 240 232 / 0.45); font-family: var(--font-text); }
.hero-sheet__head, .hero-sheet__fields, .photo-sheet, .appearance-field, .text-button, .heroes-error { position: static; inset: auto; width: 100%; height: auto; margin: 0; }
.hero-sheet__head { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); }
.hero-sheet__head p { font-family: var(--font-display); font-size: 1.75rem; line-height: 1; text-transform: uppercase; }
.hero-sheet__head span { position: static; font-family: var(--font-text); font-size: 0.75rem; }
.field label { height: auto; font-family: var(--font-text); font-size: 0.75rem; font-weight: 500; line-height: 1.4; letter-spacing: 0.12em; }
.field input, .field textarea { margin-top: var(--s2); border: 1px solid var(--line); background: var(--field); font-family: var(--font-text); font-size: 1rem; line-height: 1.5; }
.field input { height: 52px; padding: 0 var(--s4); }
.field textarea { height: 112px; padding: var(--s3) var(--s4); font-size: 0.9375rem; resize: vertical; }
.field input:focus-visible, .field textarea:focus-visible { outline: 3px solid var(--halftone); outline-offset: 2px; border-color: var(--halftone); }
.photo-sheet { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s3); }
.photo-slot { width: 100%; height: 170px; padding: var(--s3); border: 1px solid var(--line); background: var(--paper-deep); font-family: var(--font-text); }
.photo-slot:hover { border-color: var(--halftone); background: var(--field); }
.photo-slot__number, .photo-slot__action { font-family: var(--font-text); }
.photo-slot__remove { width: 44px; height: 44px; top: 0; right: 0; }
.text-button { min-height: 44px; align-self: flex-start; font-family: var(--font-text); text-align: left; }
.heroes-error { position: static; max-width: none; font-family: var(--font-text); line-height: 1.5; }
.hero-bookmark__cover { width: 100%; height: auto; aspect-ratio: 2 / 3; overflow: hidden; clip-path: polygon(0 0, 90% 0, 100% 8%, 100% 100%, 0 100%); }
.hero-bookmark__cover::after { display: none; }
.hero-bookmark__cover :deep(picture), .hero-bookmark__cover :deep(img) { width: 100%; height: 100%; }
.hero-bookmark__cover :deep(img) { object-fit: cover; }
.hero-bookmark__copy { display: block; margin-top: var(--s4); }
.hero-bookmark__copy h2 { font-family: var(--font-display); font-size: 1.75rem; }
.consent { max-width: none; height: auto; min-height: 0; display: flex; align-items: flex-start; justify-content: flex-start; gap: var(--s3); margin: var(--s5) 0 0; padding: var(--s5) 0 0; border-top: 1px solid rgb(243 240 232 / 0.25); background: transparent; font-family: var(--font-text); font-size: 0.875rem; line-height: 1.55; }
.consent p { display: block; }
.consent__checkbox { flex: 0 0 44px; width: 44px; height: 44px; display: grid; place-items: center; margin-top: -8px; }
.consent__checkbox input { width: 44px; height: 44px; border: 1px solid var(--paper); background: transparent; }
.consent__checkbox input:checked { background: var(--acid); }
.consent__checkbox svg { inset: 12px; width: 20px; height: 20px; color: var(--ink); }
.consent label { white-space: normal; cursor: pointer; }
.consent__link { min-height: 44px; display: inline-flex; align-items: center; margin-left: var(--s2); color: var(--acid); white-space: normal; }
@media (max-width: 1100px) {
  .heroes-scene { grid-template-columns: 1fr 2fr; padding: 0; }
  .hero-cast { grid-column: 1; grid-row: 1; }
  .hero-sheet { grid-column: 2; grid-row: 1 / 3; }
  .hero-bookmark { grid-column: 1; grid-row: 2; }
}
@media (max-width: 760px) {
  .heroes-scene { grid-template-columns: 1fr; gap: var(--s4); padding: 0; }
  .hero-cast, .hero-sheet, .hero-bookmark { grid-column: 1; grid-row: auto; }
  .hero-sheet { padding: var(--s4); gap: var(--s4); }
  .hero-bookmark { display: grid; grid-template-columns: 96px 1fr; gap: var(--s4); align-items: center; }
  .hero-bookmark__copy { margin-top: 0; }
  .hero-bookmark__copy h2 { font-size: 1.5rem; }
  .cast-person { min-height: 52px; border: 0; border-bottom: 1px solid rgb(243 240 232 / 0.25); }
  .photo-slot { height: 120px; padding: var(--s2); }
  .photo-slot__action { font-size: 0.6875rem; }
  .consent { margin-top: var(--s4); padding-top: var(--s4); }
}
@media (max-width: 350px) {
  .photo-sheet { gap: var(--s2); }
  .photo-slot { height: 104px; }
  .photo-slot__action svg { display: none; }
}
@media (min-width: 1024px) and (max-height: 950px) {
  .hero-sheet { gap: var(--s3); padding: var(--s4); }
  .hero-sheet__head p { font-size: 1.5rem; }
  .field input { height: 48px; }
  .field textarea { height: 80px; }
  .photo-slot { height: 120px; }
  .consent { margin-top: var(--s3); padding-top: var(--s3); }
}
@media (min-width: 1024px) and (max-height: 800px) {
  .hero-sheet { gap: var(--s2); padding: var(--s4); }
  .hero-sheet__head p { font-size: 1.375rem; }
  .field textarea { height: 64px; }
  .photo-slot { height: 100px; }
  .photo-slot__action { gap: var(--s1); font-size: 0.6875rem; }
  .photo-slot__action svg { width: 18px; height: 18px; }
  .consent { font-size: 0.75rem; }
}
</style>
