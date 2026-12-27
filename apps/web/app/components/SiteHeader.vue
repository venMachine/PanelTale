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
watch(() => route.fullPath, () => closeMenu());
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
  <header class="site-header" :class="[`site-header--${tone}`, { 'site-header--compact': compact }]">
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
        <button ref="menuButton" type="button" class="mobile-menu__button" :aria-expanded="menuOpen" aria-controls="mobile-menu-panel" @click="menuOpen = !menuOpen">
          <span class="mobile-menu__icon" aria-hidden="true"></span><span>{{ t("nav.menu") }}</span>
        </button>
        <div v-show="menuOpen" id="mobile-menu-panel" class="mobile-menu__panel">
          <NuxtLink :to="`${localePath('/')}#styles`" @click="closeMenu()">{{ t("nav.styles") }}</NuxtLink>
          <NuxtLink :to="`${localePath('/')}#how`" @click="closeMenu()">{{ t("nav.how") }}</NuxtLink>
          <NuxtLink :to="`${localePath('/')}#prices`" @click="closeMenu()">{{ t("nav.prices") }}</NuxtLink>
          <NuxtLink :to="`${localePath('/')}#faq`" @click="closeMenu()">{{ t("nav.faq") }}</NuxtLink>
          <a class="mobile-menu__support" :href="supportTelegramUrl" target="_blank" rel="noopener noreferrer" @click="closeMenu()"><AppIcon name="headphones" :size="20" />{{ t("nav.support") }}</a>
          <NuxtLink class="mobile-menu__auth" :to="authPath" @click="closeMenu()">{{ email ? t("nav.cabinet") : t("nav.login") }}</NuxtLink>
        </div>
      </div>
      <div class="lang" :aria-label="t('nav.language')">
        <a v-for="language in languages" :key="language.code" :href="switchLocalePath(language.code)" :lang="language.code" :aria-current="locale === language.code ? 'page' : undefined" @click.prevent="setLocale(language.code)">{{ language.label }}</a>
      </div>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: relative;
  z-index: 20;
  color: var(--ink);
}
.site-header--ink {
  color: var(--paper);
}
.site-header__row {
  display: flex;
  align-items: center;
  gap: var(--s5);
  min-height: 88px;
  border-bottom: 1px solid currentColor;
}
.logo {
  order: 1;
  flex: none;
}
.nav {
  order: 2;
  display: flex;
  align-items: center;
  gap: var(--s5);
  margin-left: auto;
}
.nav a,
.lang a,
.auth-link,
.support-link {
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  color: inherit;
  font-size: 0.875rem;
  font-weight: 500;
  text-decoration: none;
}
.nav a:hover,
.auth-link:hover,
.support-link:hover {
  color: var(--vermilion);
}
.support-link {
  order: 3;
  gap: var(--s2);
  white-space: nowrap;
}
.lang {
  order: 4;
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.lang a {
  min-width: 36px;
  justify-content: center;
  opacity: 0.65;
}
.lang a[aria-current="page"] {
  opacity: 1;
  text-decoration: underline;
}
.auth-link {
  order: 5;
  text-decoration: underline;
}
.mobile-menu {
  display: none;
  position: relative;
  order: 4;
}
.mobile-menu__button {
  min-width: 48px;
  min-height: 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  padding: 0 var(--s2);
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.mobile-menu__button > span:last-child {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.mobile-menu__icon,
.mobile-menu__icon::before,
.mobile-menu__icon::after {
  display: block;
  width: 24px;
  height: 2px;
  background: currentColor;
}
.mobile-menu__icon {
  position: relative;
}
.mobile-menu__icon::before,
.mobile-menu__icon::after {
  content: "";
  position: absolute;
  left: 0;
}
.mobile-menu__icon::before { top: -7px; }
.mobile-menu__icon::after { top: 7px; }
.mobile-menu__panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  display: grid;
  width: min(320px, calc(100vw - 32px));
  padding: var(--s2) var(--s4);
  border: 1px solid var(--paper);
  background: var(--ink);
  color: var(--paper);
  box-shadow: 6px 6px 0 var(--vermilion);
}
.mobile-menu__panel a {
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: var(--s2);
  border-bottom: 1px solid rgb(243 240 232 / 0.2);
  color: inherit;
  text-decoration: none;
}
.mobile-menu__panel a:last-child {
  border-bottom: 0;
}
@media (max-width: 1100px) {
  .site-header__row { gap: var(--s3); }
  .nav { gap: var(--s3); }
  .support-link__text { display: none; }
}
@media (max-width: 900px) {
  .site-header__row { min-height: 68px; }
  .logo { margin-right: auto; }
  .nav, .auth-link { display: none; }
  .site-header--compact .auth-link { display: inline-flex; order: 4; margin-left: 0; font-size: 0.75rem; }
  .support-link { order: 2; }
  .lang { order: 3; }
  .mobile-menu { display: block; }
  .mobile-menu__auth { display: flex; }
}
@media (max-width: 430px) {
  .site-header__row { gap: var(--s1); }
  .support-link { display: none; }
  .lang a { min-width: 44px; font-size: 0.75rem; }
}
@media (max-width: 360px) {
  .lang a:not([aria-current="page"]) { display: none; }
}
</style>
