<script setup lang="ts">
const supportTelegramUrl = 'https://t.me/PanelTale';
withDefaults(defineProps<{ tone?: "ink" | "paper"; compact?: boolean }>(), { tone: "paper", compact: false });
const { locale, setLocale, t } = useI18n();
const localePath = useLocalePath();
const switchLocalePath = useSwitchLocalePath();
const route = useRoute();
const languages = [
  { code: "ru", label: "RU" },
  { code: "en", label: "EN" },
  { code: "zh", label: "中文" },
] as const;

const { email, refreshMe } = useAuth();
onMounted(() => {
  if (!email.value) void refreshMe();
});
const authPath = computed(() => email.value ? localePath("/account") : localePath({ name: "login", query: { next: "/account" } }));

const menuOpen = ref(false);
const menuRoot = ref<HTMLElement | null>(null);
const menuButton = ref<HTMLButtonElement | null>(null);

function closeMenu(restoreFocus = false) {
  if (!menuOpen.value) return;
  menuOpen.value = false;
  if (restoreFocus) menuButton.value?.focus();
}

function onDocumentClick(event: MouseEvent) {
  if (menuRoot.value && !menuRoot.value.contains(event.target as Node)) closeMenu();
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") closeMenu(true);
}

watch(
  () => route.fullPath,
  () => closeMenu(),
);

onMounted(() => {
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onDocumentKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", onDocumentClick);
  document.removeEventListener("keydown", onDocumentKeydown);
});
</script>

<template>
  <header class="site-header" :class="`site-header--${tone}`">
    <div class="container site-header__row">
      <NuxtLink :to="localePath('/')" class="logo">PanelTale</NuxtLink>
      <NuxtLink class="auth-link" :to="authPath">{{ email ? t("nav.cabinet") : t("nav.login") }}</NuxtLink>
      <a class="support-link" :href="supportTelegramUrl" target="_blank" rel="noopener noreferrer" :aria-label="t('nav.support')">
        <AppIcon name="headphones" :size="20" />
        <span class="support-link__text">{{ t("nav.support") }}</span>
      </a>
      <nav v-if="!compact" class="nav" :aria-label="t('nav.sections')">
        <NuxtLink :to="`${localePath('/')}#styles`">{{ t("nav.styles") }}</NuxtLink>
        <NuxtLink :to="`${localePath('/')}#how`">{{ t("nav.how") }}</NuxtLink>
        <NuxtLink :to="`${localePath('/')}#prices`">{{ t("nav.prices") }}</NuxtLink>
        <NuxtLink :to="`${localePath('/')}#faq`">{{ t("nav.faq") }}</NuxtLink>
      </nav>
      <div v-if="!compact" ref="menuRoot" class="mobile-menu">
        <button
          ref="menuButton"
          type="button"
          class="mobile-menu__button"
          :aria-expanded="menuOpen"
          aria-controls="mobile-menu-panel"
          @click="menuOpen = !menuOpen"
        >{{ t("nav.menu") }}</button>
        <div v-show="menuOpen" id="mobile-menu-panel" class="mobile-menu__panel">
          <NuxtLink :to="`${localePath('/')}#styles`" @click="closeMenu()">{{ t("nav.styles") }}</NuxtLink>
          <NuxtLink :to="`${localePath('/')}#how`" @click="closeMenu()">{{ t("nav.how") }}</NuxtLink>
          <NuxtLink :to="`${localePath('/')}#prices`" @click="closeMenu()">{{ t("nav.prices") }}</NuxtLink>
          <NuxtLink :to="`${localePath('/')}#faq`" @click="closeMenu()">{{ t("nav.faq") }}</NuxtLink>
          <a class="mobile-menu__support" :href="supportTelegramUrl" target="_blank" rel="noopener noreferrer" @click="closeMenu()">
            <AppIcon name="headphones" :size="20" />
            {{ t("nav.support") }}
          </a>
          <NuxtLink class="mobile-menu__auth" :to="authPath" @click="closeMenu()">{{ email ? t("nav.cabinet") : t("nav.login") }}</NuxtLink>
        </div>
      </div>
      <div class="lang" :aria-label="t('nav.language')">
        <a
          v-for="language in languages"
          :key="language.code"
          :href="switchLocalePath(language.code)"
          :lang="language.code"
          :aria-current="locale === language.code ? 'page' : undefined"
          @click.prevent="setLocale(language.code)"
        >{{ language.label }}</a>
      </div>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: relative;
  z-index: 10;
}
.site-header--ink {
  color: var(--paper);
}
.site-header__row {
  display: flex;
  align-items: center;
  gap: var(--s6);
  min-height: 72px;
}
.logo {
  font: 400 1.375rem/1 var(--font-display);
  color: inherit;
  text-decoration: none;
}
.nav {
  display: flex;
  gap: var(--s5);
  margin-left: auto;
}
.nav a,
.lang a,
.auth-link {
  color: inherit;
  text-decoration: none;
  font-weight: 500;
}
.nav a:hover {
  text-decoration: underline;
}
.support-link {
  display: inline-flex;
  align-items: center;
  gap: var(--s2, 0.375rem);
  color: inherit;
  text-decoration: none;
  font-weight: 500;
  white-space: nowrap;
}
.support-link:hover {
  text-decoration: underline;
}
.support-link:focus-visible {
  outline: 2px solid var(--vermilion);
  outline-offset: 3px;
  border-radius: 2px;
}
.lang {
  display: flex;
  gap: var(--s3);
  font-size: var(--fs-small);
}
.lang a {
  opacity: 0.7;
}
.lang a[aria-current="page"] {
  opacity: 1;
  text-decoration: underline;
}
.mobile-menu {
  display: none;
  position: relative;
  font-size: var(--fs-small);
}
.mobile-menu__button {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 500;
  cursor: pointer;
}
.mobile-menu__button:focus-visible {
  outline: 2px solid var(--vermilion);
  outline-offset: 3px;
}
.mobile-menu__panel {
  position: absolute;
  top: calc(100% + 12px);
  right: 0;
  z-index: 20;
  display: grid;
  min-width: 160px;
  padding: var(--s3) var(--s4);
  border: 1px solid currentColor;
  background: var(--ink);
  color: var(--paper);
}
.mobile-menu__panel a {
  padding-block: var(--s2);
  color: inherit;
  text-decoration: none;
}
.mobile-menu__panel a:focus-visible {
  outline: 2px solid var(--vermilion);
  outline-offset: 2px;
}
.mobile-menu__auth {
  display: none;
}
.mobile-menu__support {
  display: flex;
  align-items: center;
  gap: var(--s2, 0.375rem);
  padding-block: var(--s2);
  color: inherit;
  text-decoration: none;
}
.mobile-menu__support:focus-visible {
  outline: 2px solid var(--vermilion);
  outline-offset: 2px;
}
@media (max-width: 1023px) {
  .site-header__row {
    gap: var(--s4);
  }
  .auth-link {
    display: none;
  }
  .mobile-menu {
    display: block;
    margin-left: auto;
  }
  .nav {
    display: none;
  }
  .support-link__text {
    display: none;
  }
  .mobile-menu__auth {
    display: block;
    margin-top: var(--s2);
    padding-top: var(--s3) !important;
    border-top: 1px solid rgb(243 234 219 / 0.25);
  }
}
@media (max-width: 430px) {
  .site-header__row {
    gap: var(--s3);
  }
  .mobile-menu__button {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 var(--s2);
    border: 1px solid currentColor;
  }
  .lang {
    gap: var(--s2);
  }
  .lang a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 28px;
    min-height: 44px;
    white-space: nowrap;
  }
}
@media (max-width: 360px) {
  .site-header__row {
    gap: var(--s1);
  }
  .lang {
    gap: var(--s1);
  }
  .lang a {
    min-width: 20px;
  }
}
</style>
