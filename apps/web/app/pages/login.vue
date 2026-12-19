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

watch(sent, async (isSent) => {
  if (!isSent) return;
  await nextTick();
  sentTitle.value?.focus();
});
const languages = [
  { code: "ru", label: "RU" },
  { code: "en", label: "EN" },
  { code: "zh", label: "中文" },
] as const;
const nextPath = computed(() => {
  const next = route.query.next;
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/";
});

useHead({ title: () => `${t("account.loginTitle")} | PanelTale` });
useSeoMeta({ robots: "noindex, nofollow" });

if (import.meta.client && nextPath.value !== "/") {
  localStorage.setItem("pt_login_next", nextPath.value);
}

async function onSubmit() {
  if (pending.value || !email.value.trim()) return;
  pending.value = true;
  failed.value = false;
  try {
    const response = await login(email.value);
    if (!response.ok) throw new Error("Login request failed");
    sent.value = true;
  } catch {
    failed.value = true;
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div class="auth-login">
    <header class="auth-header">
      <NuxtLink :to="localePath('/')" class="auth-logo" aria-label="PanelTale">PanelTale</NuxtLink>
      <div class="auth-header__nav">
        <NuxtLink class="auth-header__login" :to="localePath('/login')">{{ t("nav.login") }}</NuxtLink>
        <nav class="auth-langs" :aria-label="t('nav.language')">
          <a
            v-for="language in languages"
            :key="language.code"
            :href="switchLocalePath(language.code)"
            :lang="language.code"
            :aria-current="locale === language.code ? 'page' : undefined"
            @click.prevent="setLocale(language.code)"
          >{{ language.label }}</a>
        </nav>
      </div>
    </header>

    <main class="auth-main">
      <section v-if="!sent" class="auth-card" aria-labelledby="login-title">
        <p class="auth-overline">{{ t("account.loginLabel") }}</p>
        <h1 id="login-title" class="auth-title">{{ t("account.loginTitle") }}</h1>
        <p class="auth-lead">{{ t("account.loginLead") }}</p>
        <form class="auth-form" :aria-busy="pending" @submit.prevent="onSubmit">
          <label class="auth-field-label" for="login-email">{{ t("account.emailLabel") }}</label>
          <div class="auth-field">
            <input
              id="login-email"
              v-model="email"
              type="email"
              autocomplete="email"
              placeholder="you@email.com"
              aria-describedby="login-error"
              :aria-invalid="failed || undefined"
              required
              @input="failed = false"
            />
          </div>
          <p v-show="failed" id="login-error" class="auth-error" role="alert">{{ t("account.loginError") }}</p>
          <button class="auth-submit" type="submit" :disabled="pending">
            <AppIcon name="arrow-right" :size="15" />
            <span>{{ t("account.submit") }}</span>
          </button>
        </form>
      </section>

      <section v-else class="auth-card auth-card--sent" role="status" aria-live="polite" aria-labelledby="sent-title">
        <div class="auth-sent-icon">
          <svg viewBox="0 0 22 22" aria-hidden="true">
            <circle cx="11" cy="11" r="11" fill="currentColor" />
            <path d="m6.5 11.2 3 3 6-6.4" fill="none" stroke="#f3eadb" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <h1 id="sent-title" ref="sentTitle" class="auth-title" tabindex="-1">{{ t("account.sentTitle") }}</h1>
        <p class="auth-lead">{{ t("account.sentText") }}</p>
        <NuxtLink :to="localePath('/')" class="auth-home">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="m2 7 6-5 6 5v7H9.5v-4h-3v4H2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" />
          </svg>
          <span>{{ t("account.backHome") }}</span>
        </NuxtLink>
      </section>
    </main>
  </div>
</template>

<style scoped>
:global(body:has(.auth-login)) {
  display: flex;
  flex-direction: column;
}
.auth-login {
  --auth-paper: #f3eadb;
  --auth-ink: #1b1f36;
  --auth-accent: #e0522d;
  --auth-navy: #141a30;
  --auth-serif: "PanelTale Garamond", "Noto Serif SC", "Songti SC", SimSun, serif;
  --auth-ui: "PanelTale Liter", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100svh;
  background-color: var(--auth-navy);
  background-image:
    linear-gradient(180deg, rgb(20 26 48 / 0.902) 0%, rgb(20 26 48 / 0.9686) 100%),
    url("/img/account/login-background.png");
  background-position: center;
  background-size: 100% 100%;
  color: var(--auth-paper);
  font-family: var(--auth-ui);
  font-weight: 400;
}
.auth-login button,
.auth-login input {
  font-family: var(--auth-ui);
}
.auth-header {
  position: relative;
  z-index: 1;
  display: flex;
  flex: 0 0 88px;
  align-items: center;
  justify-content: space-between;
  height: 88px;
  padding: 0 64px;
}
.auth-logo {
  color: var(--auth-paper);
  font: 400 26px/24px var(--auth-serif);
  letter-spacing: 0.5px;
  text-decoration: none;
}
.auth-header__nav,
.auth-langs {
  display: flex;
  align-items: center;
}
.auth-header__nav {
  gap: 32px;
}
.auth-header__login,
.auth-langs a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  color: var(--auth-paper);
  font-size: 13px;
  font-weight: 400;
  line-height: 24px;
  text-decoration: none;
}
.auth-langs a {
  min-width: 32px;
}
.auth-langs {
  gap: 16px;
}
.auth-langs a {
  opacity: 0.6;
}
.auth-langs a[aria-current="page"] {
  opacity: 1;
}
.auth-header a:focus-visible,
.auth-submit:focus-visible,
.auth-home:focus-visible {
  outline: 2px solid var(--auth-accent);
  outline-offset: 4px;
}
.auth-main {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
}
.auth-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(560px, 100%);
  padding: 48px 56px;
  background: var(--auth-paper);
  box-shadow: 0 24px 48px rgb(0 0 0 / 0.4);
  color: var(--auth-ink);
}
.auth-overline,
.auth-title,
.auth-lead,
.auth-error {
  margin: 0;
}
.auth-overline {
  color: var(--auth-accent);
  font-size: 12px;
  line-height: 24px;
  letter-spacing: 4px;
  text-transform: uppercase;
}
.auth-title {
  font-family: var(--auth-serif);
  font-size: 48px;
  font-weight: 400;
  line-height: 1.1;
  letter-spacing: 0;
  text-wrap: balance;
}
.auth-title:focus-visible {
  outline: none;
}
.auth-lead {
  color: rgb(27 31 54 / 0.74);
  font-size: 15px;
  line-height: 24px;
}
.auth-form {
  display: grid;
  gap: 10px;
  margin-top: 8px;
}
.auth-field-label {
  color: rgb(27 31 54 / 0.74);
  font-size: 12px;
  line-height: 24px;
  letter-spacing: 2px;
  text-transform: uppercase;
}
.auth-field input {
  width: 100%;
  height: 56px;
  padding: 0;
  border: 0;
  border-bottom: 1px solid rgb(27 31 54 / 0.55);
  border-radius: 0;
  outline: 0;
  background: transparent;
  color: var(--auth-ink);
  font-size: 16px;
  line-height: 24px;
}
.auth-field input::placeholder {
  color: rgb(27 31 54 / 0.74);
  opacity: 1;
}
.auth-field input:focus-visible {
  border-bottom: 2px solid var(--auth-accent);
}
.auth-error {
  min-height: 24px;
  color: #b23624;
  font-size: 13px;
  line-height: 24px;
}
.auth-submit {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 60px;
  margin-top: 8px;
  padding: 0 20px;
  border: 0;
  border-radius: 0;
  background: #e85336;
  color: var(--auth-ink);
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
  cursor: pointer;
}
.auth-submit:hover:not(:disabled) {
  background: #f05e41;
}
.auth-submit:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
.auth-card--sent {
  min-height: 340px;
}
.auth-sent-icon {
  display: flex;
  align-items: center;
  height: 32px;
  color: var(--auth-accent);
}
.auth-sent-icon svg {
  width: 24px;
  height: 24px;
}
.auth-home {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 56px;
  margin-top: auto;
  padding: 12px 16px;
  border-bottom: 1px solid var(--auth-ink);
  color: var(--auth-ink);
  font-size: 16px;
  line-height: 24px;
  text-decoration: none;
}
.auth-home svg {
  width: 14px;
  height: 14px;
}
@media (max-width: 767px) {
  .auth-login {
    background-image: none;
  }
  .auth-header {
    flex-basis: 64px;
    height: 64px;
    padding: 0 20px;
  }
  .auth-logo {
    font-size: 20px;
    line-height: 24px;
    letter-spacing: 0.5px;
  }
  .auth-header__login {
    display: none;
  }
  .auth-langs {
    gap: 8px;
  }
  .auth-langs a {
    min-width: 44px;
    font-size: 12px;
  }
  .auth-main {
    padding: 24px 20px;
  }
  .auth-card {
    gap: 10px;
    max-width: 350px;
    padding: 32px;
  }
  .auth-overline {
    font-size: 11px;
    letter-spacing: 3px;
  }
  .auth-title {
    font-size: 34px;
    line-height: 1.15;
  }
  .auth-lead {
    font-size: 14px;
    line-height: 22px;
  }
  .auth-field-label {
    font-size: 11px;
  }
  .auth-field input {
    height: 52px;
    font-size: 16px;
  }
  .auth-submit {
    height: 56px;
    margin-top: 4px;
    font-size: 15px;
  }
  .auth-submit :deep(svg) {
    width: 14px;
    height: 14px;
  }
  .auth-home {
    font-size: 15px;
  }
}
@media (max-width: 374px) {
  .auth-main {
    padding-inline: 16px;
  }
  .auth-card {
    padding: 24px;
  }
}
</style>
