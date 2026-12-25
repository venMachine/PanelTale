<script setup lang="ts">
import "~/components/account/account.css";
import type { AccountGenerationState } from "~/components/account/types";

type OrderDetail = {
  id: string;
  status: string;
  pdfUrl: string | null;
  generation: AccountGenerationState | null;
  draft: {
    title: string | null;
    occasion: string;
    styleId: string;
    productKind: "PRINT" | "DIGITAL" | null;
    pageCount: number | null;
    story: { meeting: string; likes: string; funny: string };
    scenes: string[];
    heroes: Array<{ position: number; name: string; relation: string; appearance: string }>;
  };
};

type OrderPage = { number: number; url: string };

const { t, locale } = useI18n();
const localePath = useLocalePath();
const route = useRoute();
const { refreshMe, apiFetch, logout } = useAuth();
const orderId = String(route.params.id);
const order = ref<OrderDetail | null>(null);
const pages = ref<OrderPage[]>([]);
const loading = ref(true);
const failed = ref(false);
const notFound = ref(false);
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let disposed = false;

const isReady = computed(() => order.value?.status === "READY");
const pageCount = computed(() => order.value?.draft.pageCount ?? 0);
const progressValue = computed(() => {
  if (!order.value) return 0;
  if (isReady.value) return pageCount.value;
  return Math.min(pageCount.value, Math.max(0, order.value.generation?.lastSuccessPage ?? 0));
});
const progressPercent = computed(() => pageCount.value > 0 ? Math.round(progressValue.value / pageCount.value * 100) : 0);
const heroImage = computed(() => {
  if (order.value?.status === "FAILED" || order.value?.generation?.status === "interrupted") return "/img/account/order-error.webp";
  return isReady.value ? "/img/account/order-ready.webp" : "/img/account/order-progress.webp";
});
const generationTitle = computed(() => {
  if (!order.value?.generation) return t("account.generationNotStarted");
  if (order.value.generation.status === "interrupted") return t("account.generationInterrupted");
  if (order.value.status === "FAILED" || order.value.generation.status === "error") return t("account.generationError");
  if (isReady.value) return t("account.statusReady");
  if (order.value.status === "PREVIEW_READY") return t("account.previewReady");
  return t("account.generationInProgress");
});
const generationText = computed(() => {
  if (!order.value?.generation) return t("account.generationPending");
  if (order.value.generation.status === "interrupted") return t("account.generationInterruptedText", { count: progressValue.value });
  if (order.value.status === "FAILED" || order.value.generation.status === "error") return t("account.generationErrorText");
  if (isReady.value) return t("account.generationReadyText");
  if (order.value.status === "PREVIEW_READY") return t("account.previewReadyText");
  return t("account.generationPagesText");
});
const generationMode = computed(() => {
  const status = order.value?.generation?.status;
  return order.value?.status === "FAILED" || status === "error" || status === "interrupted" ? "error" : "progress";
});
const storyParagraphs = computed(() => {
  const story = order.value?.draft.story;
  return story ? [story.meeting, story.likes, story.funny].filter(Boolean) : [];
});
const shouldPoll = computed(() => !!order.value && ["PAYMENT_PENDING", "PAID", "GENERATING", "PREVIEW_QUEUED"].includes(order.value.status));

useHead({ title: () => `${order.value?.draft.title || t("account.untitled")} | PanelTale` });
useSeoMeta({ robots: "noindex, nofollow" });

async function load() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  const me = await refreshMe();
  if (disposed) return;
  if (!me) {
    const currentPath = localePath(`/account/orders/${orderId}`);
    await navigateTo(`${localePath("/login")}?next=${encodeURIComponent(currentPath)}`);
    return;
  }
  try {
    const response = await apiFetch(`/api/account/orders/${orderId}`);
    if (response.status === 404) {
      notFound.value = true;
      failed.value = false;
      return;
    }
    if (!response.ok) throw new Error(String(response.status));
    const data = (await response.json()) as { order: OrderDetail };
    order.value = data.order;
    notFound.value = false;
    failed.value = false;

    const pagesResponse = await apiFetch(`/api/account/orders/${orderId}/pages`);
    if (!pagesResponse.ok) throw new Error(String(pagesResponse.status));
    pages.value = ((await pagesResponse.json()) as { pages: OrderPage[] }).pages;
  } catch {
    if (!order.value) failed.value = true;
  } finally {
    loading.value = false;
  }
  if (!disposed && shouldPoll.value) pollTimer = setTimeout(() => void load(), 4000);
}

async function onLogout() {
  await logout();
  await navigateTo(localePath("/"));
}

onMounted(load);
onBeforeUnmount(() => {
  disposed = true;
  if (pollTimer) clearTimeout(pollTimer);
});
</script>

<template>
  <div class="pt-account-page" :data-locale="locale">
    <AccountHeader @logout="onLogout" />

    <main v-if="loading" class="pt-account-state" aria-busy="true">
      <p>{{ t("account.loading") }}</p>
    </main>

    <main v-else-if="notFound" class="pt-account-state">
      <h1>{{ t("account.notFound") }}</h1>
      <NuxtLink :to="localePath('/account')" class="pt-account-button pt-account-button--secondary">{{ t("account.backToAccount") }}</NuxtLink>
    </main>

    <main v-else-if="failed || !order" class="pt-account-state">
      <p>{{ t("account.error") }}</p>
      <button type="button" class="pt-account-button pt-account-button--secondary" @click="load">{{ t("account.retryLoad") }}</button>
    </main>

    <main v-else>
      <section class="pt-account-order-hero">
        <img class="pt-account-order-hero__image" :src="heroImage" alt="" width="1600" height="1000" />
        <div class="pt-account-order-hero__content">
          <NuxtLink :to="localePath('/account')" class="pt-account-back"><span aria-hidden="true">←</span>{{ t("account.backToAccount") }}</NuxtLink>
          <div class="pt-account-order-hero__title-row">
            <h1>{{ order.draft.title || t("account.untitled") }}</h1>
            <AccountStatusBadge :status="order.status" :revision-status="order.generation?.status" />
          </div>
          <div class="pt-account-order-tools">
            <a v-if="pages.length" href="#reader" class="pt-account-text-button">{{ t("account.openComic") }}</a>
            <a v-if="isReady && order.pdfUrl" :href="order.pdfUrl" class="pt-account-text-button" download>{{ t("account.downloadPdf") }}</a>
          </div>
          <div class="pt-account-generation" :data-mode="generationMode">
            <h2>{{ generationTitle }}</h2>
            <p>{{ generationText }}</p>
            <div
              v-if="pageCount"
              class="pt-account-generation__bar order-progress"
              role="progressbar"
              :aria-valuenow="progressValue"
              aria-valuemin="0"
              :aria-valuemax="pageCount"
              :aria-valuetext="`${progressValue} / ${pageCount}`"
            >
              <span :style="{ width: `${progressPercent}%` }" />
            </div>
          </div>
        </div>
      </section>

      <div class="pt-account-order-body">
        <section class="pt-account-section" aria-labelledby="order-params">
          <h2 id="order-params" class="pt-account-section-label">{{ t("account.detailParams") }}</h2>
          <dl class="pt-account-params">
            <div><dt>{{ t("account.occasionLabel") }}</dt><dd>{{ t(`occasions.items.${order.draft.occasion}`) }}</dd></div>
            <div><dt>{{ t("account.styleLabel") }}</dt><dd>{{ t(`styles.items.${order.draft.styleId}.name`) }}</dd></div>
            <div><dt>{{ t("account.formatLabel") }}</dt><dd>{{ t(order.draft.productKind === "PRINT" ? "prices.print.title" : "prices.digital.title") }}</dd></div>
            <div><dt>{{ t("account.pagesLabel") }}</dt><dd>{{ t("account.pages", { count: order.draft.pageCount ?? 0 }) }}</dd></div>
          </dl>
        </section>

        <section v-if="order.draft.heroes.length" class="pt-account-section" aria-labelledby="order-heroes">
          <h2 id="order-heroes" class="pt-account-section-label">{{ t("account.heroes") }}</h2>
          <ul class="pt-account-heroes">
            <li v-for="hero in order.draft.heroes" :key="hero.position" class="pt-account-hero-card">
              <h3>{{ hero.name || t("account.noName") }}</h3>
              <p v-if="hero.relation" class="pt-account-hero-card__relation">{{ hero.relation }}</p>
              <p v-if="hero.appearance" class="pt-account-hero-card__appearance">{{ hero.appearance }}</p>
            </li>
          </ul>
        </section>

        <section v-if="storyParagraphs.length || order.draft.scenes.length" class="pt-account-section" aria-labelledby="order-story">
          <h2 id="order-story" class="pt-account-section-label">{{ t("account.story") }}</h2>
          <div class="pt-account-story">
            <p v-for="paragraph in storyParagraphs" :key="paragraph">{{ paragraph }}</p>
            <ul v-if="order.draft.scenes.length" class="pt-account-story__scenes">
              <li v-for="scene in order.draft.scenes" :key="scene">{{ scene }}</li>
            </ul>
          </div>
        </section>

        <section v-if="pages.length" id="reader" class="pt-account-section order-reader" aria-labelledby="order-reader">
          <h2 id="order-reader" class="pt-account-section-label">{{ t("account.reader.dialogLabel") }}</h2>
          <div class="order-reader__pages">
            <figure v-for="page in pages" :key="page.number">
              <img :src="page.url" :alt="t('account.reader.pageAlt', { page: page.number + 1, total: pages.length })" loading="lazy" />
              <figcaption>{{ t("account.pageNumber", { number: page.number }) }}</figcaption>
            </figure>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<style scoped>
.pt-account-generation__bar span {
  width: 0;
  transition: width 240ms ease;
}
.order-reader {
  scroll-margin-top: var(--s5);
}
.order-reader__pages {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s6);
  margin-top: var(--s5);
}
.order-reader figure {
  min-width: 0;
  margin: 0;
}
.order-reader img {
  width: 100%;
  height: auto;
  border: 1px solid rgb(28 27 46 / 0.18);
  border-radius: var(--radius);
  background: var(--paper-deep);
  object-fit: contain;
}
.order-reader figcaption {
  margin-top: var(--s3);
  font: italic 400 20px/24px var(--acc-display, "Tenor Sans", "Noto Sans SC", sans-serif);
}
@media (max-width: 767px) {
  .order-reader__pages {
    grid-template-columns: 1fr;
    gap: var(--s5);
  }
  .order-reader figcaption {
    font-size: 16px;
  }
}
</style>
