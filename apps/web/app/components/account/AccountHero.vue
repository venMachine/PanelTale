<script setup lang="ts">
import { clearStoredBookDraft } from "~/composables/useBookDraft";

const props = defineProps<{ email: string; count: number }>();
const { t, locale } = useI18n();
const localePath = useLocalePath();

function startNewComic() {
  clearStoredBookDraft(localStorage);
  window.location.assign(localePath("/create/occasion"));
}
const comicsText = computed(() => {
  if (locale.value === "zh") return t("account.comicsCount", { count: props.count });
  if (locale.value === "en") return t(props.count === 1 ? "account.comicsOne" : "account.comicsMany", { count: props.count });
  const lastTwo = props.count % 100;
  const last = props.count % 10;
  const key = last === 1 && lastTwo !== 11 ? "comicsOne" : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "comicsFew" : "comicsMany";
  return t(`account.${key}`, { count: props.count });
});
</script>

<template>
  <section class="pt-account-hero">
    <img class="pt-account-hero__image" src="/img/account/hero-cabinet.webp" alt="" width="1600" height="1000" fetchpriority="high" />
    <div class="pt-account-hero__content">
      <p class="pt-account-overline">{{ t("account.heroLabel") }}</p>
      <h1 class="pt-account-hero__title">
        {{ t("account.heroTitleBase") }}<span v-if="locale !== 'zh'">&nbsp;</span><em>{{ t("account.heroTitleAccent") }}</em>
      </h1>
      <p class="pt-account-hero__email">{{ email }}</p>
      <NuxtLink :to="localePath('/create/occasion')" class="pt-account-create" @click.prevent="startNewComic">
        <span aria-hidden="true">+</span>{{ t("account.create") }}
      </NuxtLink>
    </div>
    <div class="pt-account-hero__stats">
      <span>{{ comicsText }}</span>
    </div>
  </section>
</template>
