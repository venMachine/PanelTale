<script setup lang="ts">
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const localePath = useLocalePath();
const { verify, claimDraft, refreshMe } = useAuth();
const failed = ref(false);

useHead({ title: () => `${t("account.verifyPending")} | PanelTale` });
useSeoMeta({ robots: "noindex, nofollow" });

onMounted(async () => {
  const token = typeof route.query.token === "string" ? route.query.token : "";
  // Токен сразу убираем из адресной строки
  await router.replace({ query: {} });
  if (!token) {
    failed.value = true;
    return;
  }
  try {
    const res = await verify(token);
    if (!res.ok) {
      failed.value = true;
      return;
    }
    await refreshMe();

    // Привязка локального гостевого черновика к аккаунту (один раз)
    try {
      const rawRef = localStorage.getItem("pt_draft_ref");
      if (rawRef) {
        const ref = JSON.parse(rawRef) as { id: string; token: string };
        if (ref.id && ref.token) {
          const claimRes = await claimDraft(ref.id, ref.token);
          if (claimRes.ok) {
            const { dropGuestToken } = useBookDraft();
            dropGuestToken();
          }
        }
      }
    } catch {
      // черновик привяжется при следующем входе
    }

    // Redirect to stored next path or default to /account
    let redirectPath = "/account";
    if (import.meta.client) {
      const stored = localStorage.getItem("pt_login_next");
      if (stored && stored.startsWith("/")) {
        redirectPath = stored;
      }
      localStorage.removeItem("pt_login_next");
    }

    await router.replace(localePath(redirectPath));
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <div class="verify-page">
    <SiteHeader compact />
    <main class="container verify">
      <div class="verify__card">
        <template v-if="!failed">
          <h1 role="status" aria-busy="true">{{ t("account.verifyPending") }}</h1>
        </template>
        <template v-else>
          <h1>{{ t("account.verifyFailed") }}</h1>
          <UiButton :to="localePath('/login')">{{ t("account.retry") }}</UiButton>
        </template>
      </div>
    </main>
  </div>
</template>

<style scoped>
.verify-page { min-height: 100vh; background: var(--paper); }
.verify { display: flex; justify-content: center; padding-top: clamp(48px, 8vw, 96px); }
.verify__card { display: grid; gap: var(--s6); justify-items: start; width: min(100%, 620px); padding: clamp(24px, 4vw, 48px) 0; border-top: 2px solid var(--ink); background: var(--paper); }
.verify__card h1 { font-size: clamp(2.5rem, 4vw, 4rem); letter-spacing: -0.035em; }
.verify__card h1[aria-busy="true"]::after { content: ""; display: block; width: 160px; height: 3px; margin-top: var(--s5); background: var(--vermilion); animation: verify-line 900ms ease-in-out infinite alternate; }
.verify__card :deep(.btn) { width: 100%; height: auto; min-height: 52px; padding-block: 14px; white-space: normal; text-align: center; }
@keyframes verify-line { from { transform: scaleX(0.25); transform-origin: left; } to { transform: scaleX(1); transform-origin: left; } }
@media (prefers-reduced-motion: reduce) { .verify__card h1[aria-busy="true"]::after { animation: none; transform: none; } }
</style>
