<script setup lang="ts">
const { locale, setLocale, t } = useI18n();
const localePath = useLocalePath();
const switchLocalePath = useSwitchLocalePath();
const emit = defineEmits<{ logout: [] }>();
const languages = [
  { code: "ru", label: "RU" },
  { code: "en", label: "EN" },
  { code: "zh", label: "中文" },
] as const;
</script>

<template>
  <header class="pt-account-header account__head">
    <NuxtLink :to="localePath('/')" class="pt-account-logo logo" aria-label="PanelTale">PanelTale</NuxtLink>
    <div class="pt-account-header__nav">
      <nav class="pt-account-langs" :aria-label="t('nav.language')">
        <a
          v-for="language in languages"
          :key="language.code"
          :href="switchLocalePath(language.code)"
          :lang="language.code"
          :aria-current="locale === language.code ? 'page' : undefined"
          @click.prevent="setLocale(language.code)"
        >{{ language.label }}</a>
      </nav>
      <UiButton variant="on-ink" class="pt-account-logout" @click="emit('logout')">{{ t("account.logout") }}</UiButton>
    </div>
  </header>
</template>
