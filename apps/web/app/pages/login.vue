<script setup lang="ts">
import "~/components/account/account.css";
const { locale, setLocale, t } = useI18n();
const localePath = useLocalePath();
const switchLocalePath = useSwitchLocalePath();
const route = useRoute();
const { login } = useAuth();
const email = ref("");
const sent = ref(false);
const pending = ref(false);
const failed = ref(false);
const sentTitle = ref<HTMLElement | null>(null);
watch(sent, async (isSent) => { if (!isSent) return; await nextTick(); sentTitle.value?.focus(); });
const languages = [{ code: "ru", label: "RU" }, { code: "en", label: "EN" }, { code: "zh", label: "中文" }] as const;
const nextPath = computed(() => {
  const next = route.query.next;
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/";
});
useHead({ title: () => `${t("account.loginTitle")} | PanelTale` });
useSeoMeta({ robots: "noindex, nofollow" });
if (import.meta.client && nextPath.value !== "/") localStorage.setItem("pt_login_next", nextPath.value);
async function onSubmit() {
  if (pending.value || !email.value.trim()) return;
  pending.value = true;
  failed.value = false;
  try {
    const response = await login(email.value);
    if (!response.ok) throw new Error("Login request failed");
    sent.value = true;
  } catch { failed.value = true; } finally { pending.value = false; }
}
</script>

<template>
  <div class="auth-login">
    <header class="auth-header">
      <NuxtLink :to="localePath('/')" class="auth-logo logo" aria-label="PanelTale">PanelTale</NuxtLink>
      <div class="auth-header__nav">
        <NuxtLink class="auth-header__login" :to="localePath('/login')">{{ t("nav.login") }}</NuxtLink>
        <nav class="auth-langs" :aria-label="t('nav.language')"><a v-for="language in languages" :key="language.code" :href="switchLocalePath(language.code)" :lang="language.code" :aria-current="locale === language.code ? 'page' : undefined" @click.prevent="setLocale(language.code)">{{ language.label }}</a></nav>
      </div>
    </header>
    <main class="auth-main">
      <section v-if="!sent" class="auth-card" aria-labelledby="login-title">
        <p class="auth-overline">{{ t("account.loginLabel") }}</p>
        <h1 id="login-title" class="auth-title">{{ t("account.loginTitle") }}</h1>
        <p class="auth-lead">{{ t("account.loginLead") }}</p>
        <form class="auth-form" :aria-busy="pending" @submit.prevent="onSubmit">
          <label class="auth-field-label" for="login-email">{{ t("account.emailLabel") }}</label>
          <div class="auth-field"><input id="login-email" v-model="email" type="email" autocomplete="email" placeholder="you@email.com" aria-describedby="login-error" :aria-invalid="failed || undefined" required @input="failed = false" /></div>
          <p v-show="failed" id="login-error" class="auth-error" role="alert">{{ t("account.loginError") }}</p>
          <button class="auth-submit" type="submit" :disabled="pending"><AppIcon name="arrow-right" :size="18" /><span>{{ t("account.submit") }}</span></button>
        </form>
      </section>
      <section v-else class="auth-card auth-card--sent" role="status" aria-live="polite" aria-labelledby="sent-title">
        <div class="auth-sent-icon"><svg viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="11" fill="currentColor" /><path d="m6.5 11.2 3 3 6-6.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg></div>
        <h1 id="sent-title" ref="sentTitle" class="auth-title" tabindex="-1">{{ t("account.sentTitle") }}</h1>
        <p class="auth-lead">{{ t("account.sentText") }}</p>
        <NuxtLink :to="localePath('/')" class="auth-home"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m2 7 6-5 6 5v7H9.5v-4h-3v4H2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" /></svg><span>{{ t("account.backHome") }}</span></NuxtLink>
      </section>
    </main>
  </div>
</template>

<style scoped>
.auth-login { min-height: 100svh; display: flex; flex-direction: column; background: var(--paper); color: var(--ink); font-family: var(--font-text); }
.auth-header { flex: 0 0 88px; display: flex; align-items: center; justify-content: space-between; padding: 0 var(--pad-x); border-bottom: 1px solid var(--ink); }
.auth-logo { color: var(--ink); }
.auth-header__nav, .auth-langs { display: flex; align-items: center; }
.auth-header__nav { gap: var(--s5); }
.auth-langs { gap: var(--s2); }
.auth-header__login, .auth-langs a { min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; color: var(--ink); font-size: 0.875rem; text-decoration: none; }
.auth-langs a { opacity: 0.6; }
.auth-langs a[aria-current="page"] { opacity: 1; text-decoration: underline; }
.auth-main { position: relative; flex: 1; display: grid; grid-template-columns: 7fr 5fr; gap: var(--s6); align-items: center; padding: var(--s7) var(--pad-x); }
.auth-main::before { content: ""; align-self: stretch; min-height: 520px; background: url("/img/account/login-background.png") center / cover no-repeat; clip-path: polygon(0 0, 94% 0, 100% 8%, 100% 100%, 7% 100%, 0 92%); }
.auth-card { width: 100%; max-width: 560px; display: flex; flex-direction: column; gap: var(--s4); padding: var(--s6) 0; border-top: 2px solid var(--ink); color: var(--ink); }
.auth-overline, .auth-title, .auth-lead, .auth-error { margin: 0; }
.auth-overline { color: var(--vermilion); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; }
.auth-title { font-family: var(--font-display); font-size: clamp(3rem, 4.5vw, 4.5rem); font-weight: 500; line-height: 0.98; text-transform: uppercase; }
.auth-title:focus-visible { outline: none; }
.auth-lead { color: var(--ink-soft); font-size: 0.9375rem; line-height: 1.6; }
.auth-form { display: grid; gap: var(--s3); margin-top: var(--s3); }
.auth-field-label { color: var(--ink-soft); font-size: 0.75rem; font-weight: 500; letter-spacing: 0.12em; text-transform: uppercase; }
.auth-field input { width: 100%; height: 56px; padding: 0 var(--s3); border: 1px solid var(--line); border-radius: 0; background: var(--field); color: var(--ink); font-size: 1rem; }
.auth-field input:focus-visible { outline: 3px solid var(--halftone); outline-offset: 2px; border-color: var(--halftone); }
.auth-error { min-height: 24px; color: #a63b27; font-size: 0.8125rem; line-height: 1.5; }
.auth-submit { min-height: 56px; display: flex; align-items: center; justify-content: space-between; gap: var(--s3); margin-top: var(--s2); padding: 0 var(--s5); border: 1px solid var(--vermilion); background: var(--vermilion); color: var(--ink); font-weight: 600; cursor: pointer; clip-path: var(--cut-corner); }
.auth-submit:hover:not(:disabled) { border-color: var(--halftone); background: var(--halftone); color: var(--paper); }
.auth-submit:disabled { border-color: #d2cec4; background: #d2cec4; color: #615e56; cursor: not-allowed; }
.auth-card--sent { min-height: 340px; }
.auth-sent-icon { color: var(--success); }
.auth-sent-icon svg { width: 32px; height: 32px; }
.auth-sent-icon path { stroke: var(--paper); }
.auth-home { min-height: 52px; display: flex; align-items: center; justify-content: center; gap: var(--s2); margin-top: auto; border: 1px solid var(--ink); color: var(--ink); text-decoration: none; }
.auth-home svg { flex: 0 0 18px; width: 18px; height: 18px; }
@media (max-width: 900px) {
  .auth-main { grid-template-columns: 1fr 1fr; gap: var(--s5); }
  .auth-main::before { min-height: 480px; }
}
@media (max-width: 700px) {
  .auth-header { flex-basis: 68px; height: 68px; padding: 0 16px; }
  .auth-header__login { display: none; }
  .auth-main { display: flex; flex-direction: column; gap: var(--s4); padding: var(--s5) 16px; }
  .auth-card { order: 1; max-width: none; padding: 0 0 var(--s4); }
  .auth-main::before { order: 2; width: 100%; min-height: 0; height: 240px; }
  .auth-title { font-size: 3rem; }
}
@media (max-width: 360px) {
  .auth-langs a:not([aria-current="page"]) { display: none; }
}
</style>
