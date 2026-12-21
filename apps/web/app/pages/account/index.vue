<script setup lang="ts">
import "~/components/account/account.css";
import type { AccountOrderRow } from "~/components/account/types";
import { clearStoredBookDraft } from "~/composables/useBookDraft";

const { t, locale } = useI18n();
const localePath = useLocalePath();
const { email, refreshMe, apiFetch, logout } = useAuth();
const config = useRuntimeConfig();
const apiBase = (config.public.apiBase as string) || "";

function startNewComic() {
  clearStoredBookDraft(localStorage);
  window.location.assign(localePath("/create/occasion"));
}

function withApiBase(url?: string | null) {
  return url ? `${apiBase}${url}` : null;
}

const orders = ref<AccountOrderRow[]>([]);
const loading = ref(true);
const failed = ref(false);

type ReaderPage = { number: number; url: string };

const readerOpen = ref(false);
const readerPage = ref(0);
const readerOrderId = ref<string | null>(null);
const readerPages = ref<ReaderPage[]>([]);
const readerPagesLoading = ref(false);
const readerPagesFailed = ref(false);
const readerTotal = computed(() => readerPages.value.length);
const readerImageStates = ref<Record<number, "loading" | "ready" | "error">>({});
const readerZoomLevel = ref(1);
const readerImageState = computed(() => {
  if (readerPagesLoading.value) return "loading";
  if (readerPagesFailed.value) return "error";
  if (readerTotal.value === 0) return "empty";
  return readerImageStates.value[readerPage.value] ?? "loading";
});
let readerPagesReq = 0;
const readerTitle = computed(() => {
  const order = orders.value.find((item) => item.id === readerOrderId.value);
  if (!order) return t("account.reader.dialogLabel");
  return `${order.title || t("account.untitled")} — ${t(`styles.items.${order.styleId}.name`)}`;
});
let previousActiveElement: HTMLElement | null = null;
let previousBodyOverflow = "";
let touchStartX = 0;
let touchStartY = 0;

function openReader(orderId: string) {
  previousActiveElement = document.activeElement as HTMLElement | null;
  previousBodyOverflow = document.body.style.overflow;
  readerOrderId.value = orderId;
  readerPage.value = 0;
  readerZoomLevel.value = 1;
  readerPages.value = [];
  readerImageStates.value = {};
  readerPagesFailed.value = false;
  readerPagesLoading.value = true;
  readerOpen.value = true;
  document.body.style.overflow = "hidden";
  document.getElementById("__nuxt")?.setAttribute("inert", "");
  nextTick(() => {
    const closeBtn = document.querySelector<HTMLElement>(".pt-reader__close");
    closeBtn?.focus();
  });
  void loadReaderPages(orderId);
}

async function loadReaderPages(orderId: string) {
  const req = ++readerPagesReq;
  try {
    const res = await apiFetch(`/api/account/orders/${orderId}/pages`);
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { pages: ReaderPage[] };
    if (req !== readerPagesReq) return;
    readerPages.value = data.pages.map((page) => ({ ...page, url: withApiBase(page.url) || page.url }));
    readerImageStates.value = data.pages.length > 0 ? { 0: "loading" } : {};
  } catch {
    if (req !== readerPagesReq) return;
    readerPagesFailed.value = true;
  } finally {
    if (req === readerPagesReq) readerPagesLoading.value = false;
  }
}

function closeReader() {
  readerPagesReq++;
  readerOpen.value = false;
  document.body.style.overflow = previousBodyOverflow;
  document.getElementById("__nuxt")?.removeAttribute("inert");
  nextTick(() => {
    previousActiveElement?.focus();
    previousActiveElement = null;
  });
}

function readerPrev() {
  if (readerPage.value > 0) readerPage.value--;
}

function readerNext() {
  if (readerPage.value < readerTotal.value - 1) readerPage.value++;
}

function markReaderImage(state: "ready" | "error") {
  readerImageStates.value[readerPage.value] = state;
}

function resetReaderZoom() {
  readerZoomLevel.value = 1;
  const img = document.querySelector<HTMLImageElement>(".pt-reader__image");
  if (img) img.style.width = "";
}

function toggleReaderZoom() {
  if (readerZoomLevel.value > 1) {
    resetReaderZoom();
    return;
  }
  const img = document.querySelector<HTMLImageElement>(".pt-reader__image");
  const fitWidth = img?.getBoundingClientRect().width ?? 0;
  readerZoomLevel.value = 2;
  if (img && fitWidth > 0) img.style.width = `${fitWidth * 2}px`;
}

function readerGoTo(page: number) {
  if (page >= 0 && page < readerTotal.value) {
    resetReaderZoom();
    readerPage.value = page;
  }
}

function onReaderTouchStart(e: TouchEvent) {
  if (readerZoomLevel.value > 1) return;
  touchStartX = e.touches[0]!.clientX;
  touchStartY = e.touches[0]!.clientY;
}

function onReaderTouchEnd(e: TouchEvent) {
  if (readerZoomLevel.value > 1) return;
  const dx = e.changedTouches[0]!.clientX - touchStartX;
  const dy = e.changedTouches[0]!.clientY - touchStartY;
  if (Math.abs(dx) > 50 && Math.abs(dy) < Math.abs(dx) * 0.6) {
    if (dx > 0) readerPrev();
    else readerNext();
  }
}

function trapFocus(e: KeyboardEvent) {
  if (e.key !== "Tab") return;
  const dialog = document.querySelector<HTMLElement>(".pt-reader");
  if (!dialog) return;
  const focusable = dialog.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  if (focusable.length === 0) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function onDocumentKeydown(e: KeyboardEvent) {
  if (!readerOpen.value) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeReader();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    readerPrev();
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    readerNext();
  } else if (e.key === "Tab") {
    trapFocus(e);
  }
}

watch(readerPage, (page) => {
  resetReaderZoom();
  if (readerTotal.value > 0 && !readerImageStates.value[page]) {
    readerImageStates.value[page] = "loading";
  }
});

watch(readerOpen, (isOpen) => {
  if (isOpen) {
    document.addEventListener("keydown", onDocumentKeydown);
  } else {
    document.removeEventListener("keydown", onDocumentKeydown);
  }
});

useHead({ title: () => `${t("account.title")} | PanelTale` });
useSeoMeta({ robots: "noindex, nofollow" });

async function load() {
  loading.value = true;
  failed.value = false;
  const me = await refreshMe();
  if (!me) {
    await navigateTo(localePath("/login") + "?next=/account");
    return;
  }
  try {
    const res = await apiFetch("/api/account/orders");
    if (!res.ok) throw new Error(String(res.status));
    const rows = ((await res.json()) as { orders: AccountOrderRow[] }).orders;
    orders.value = rows.map((order) => ({
      ...order,
      coverUrl: withApiBase(order.coverUrl),
      pageUrls: order.pageUrls?.map((url) => `${apiBase}${url}`),
      pdfUrl: withApiBase(order.pdfUrl),
    }));
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

async function onLogout() {
  await logout();
  await navigateTo(localePath("/"));
}

onMounted(load);
onBeforeUnmount(() => {
  readerPagesReq++;
  document.removeEventListener("keydown", onDocumentKeydown);
  if (readerOpen.value) {
    document.body.style.overflow = previousBodyOverflow;
    document.getElementById("__nuxt")?.removeAttribute("inert");
  }
});
</script>

<template>
  <div class="pt-account-page" :data-locale="locale">
    <AccountHeader @logout="onLogout" />

    <main v-if="loading" class="pt-account-state" aria-busy="true">
      <p>{{ t("account.loading") }}</p>
    </main>

    <main v-else-if="failed" class="pt-account-state">
      <p>{{ t("account.error") }}</p>
      <button type="button" class="pt-account-button pt-account-button--secondary" @click="load">{{ t("account.retryLoad") }}</button>
    </main>

    <main v-else-if="orders.length === 0" class="pt-account-empty">
      <img class="pt-account-empty__image" src="/img/account/empty-cabinet.webp" alt="" width="1600" height="1000" />
      <div class="pt-account-empty__content">
        <p class="pt-account-overline">{{ t("account.emptyLabel") }}</p>
        <h1 class="pt-account-empty__title">{{ t("account.emptyTitle") }}</h1>
        <NuxtLink :to="localePath('/create/occasion')" class="pt-account-create" @click.prevent="startNewComic"><span aria-hidden="true">+</span>{{ t("account.create") }}</NuxtLink>
      </div>
    </main>

    <main v-else>
      <AccountHero :email="email || ''" :count="orders.length" />
      <section class="pt-account-orders">
        <h2 class="pt-account-section-label">{{ t("account.ordersLabel") }}</h2>
        <ul class="pt-account-order-list">
          <AccountOrderRowCard
            v-for="(order, index) in orders"
            :key="order.id"
            :order="order"
            :number="index + 1"
            @open-reader="openReader"
          />
        </ul>
      </section>
      <AccountPromoStrip />
    </main>

    <Teleport to="body">
      <Transition name="pt-reader-fade">
        <div
          v-if="readerOpen"
          class="pt-reader"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pt-reader-title"
        >
          <div class="pt-reader__backdrop" aria-hidden="true" @click="closeReader" />
          <div class="pt-reader__shell">
            <header class="pt-reader__header">
              <h2 id="pt-reader-title" class="pt-reader__title">{{ readerTitle }}</h2>
              <div class="pt-reader__header-controls">
                <span class="pt-reader__page-count" aria-live="polite">
                  {{ readerTotal === 0 ? 0 : readerPage + 1 }}&thinsp;/&thinsp;{{ readerTotal }}
                </span>
                <button
                  v-if="readerImageState === 'ready'"
                  type="button"
                  class="pt-reader__zoom"
                  :aria-label="readerZoomLevel > 1 ? t('account.reader.zoomFit') : t('account.reader.zoomIn')"
                  @click="toggleReaderZoom"
                >
                  <span aria-hidden="true">{{ readerZoomLevel > 1 ? "⊖" : "⊕" }}</span>
                </button>
                <button
                  type="button"
                  class="pt-reader__close"
                  :aria-label="t('account.reader.close')"
                  @click="closeReader"
                >
                  <span aria-hidden="true">&times;</span>
                </button>
              </div>
            </header>

            <div class="pt-reader__body">
              <div class="pt-reader__stage">
                <div
                  class="pt-reader__page-wrapper"
                  :class="{ 'pt-reader__page-wrapper--zoomed': readerZoomLevel > 1 }"
                  @touchstart.passive="onReaderTouchStart"
                  @touchend="onReaderTouchEnd"
                >
                  <div class="pt-reader__viewport" :aria-busy="readerImageState === 'loading'">
                    <div v-if="readerImageState === 'empty'" class="pt-reader__state" role="status">
                      {{ t("account.reader.empty") }}
                    </div>
                    <template v-else>
                      <div v-if="readerImageState === 'loading'" class="pt-reader__state" role="status">
                        <span class="pt-reader__loader" aria-hidden="true" />
                        <span>{{ t("account.reader.loading") }}</span>
                      </div>
                      <div v-else-if="readerImageState === 'error'" class="pt-reader__state" role="alert">
                        {{ t("account.reader.imageError") }}
                      </div>
                      <img
                        v-show="readerImageState === 'ready'"
                        :key="readerPages[readerPage]?.url"
                        :src="readerPages[readerPage]?.url"
                        :alt="t('account.reader.pageAlt', { page: readerPage + 1, total: readerTotal })"
                        class="pt-reader__image"
                        draggable="false"
                        @load="markReaderImage('ready')"
                        @error="markReaderImage('error')"
                        @dblclick="toggleReaderZoom"
                      />
                    </template>
                  </div>
                </div>
              </div>
            </div>

            <footer class="pt-reader__footer">
              <div class="pt-reader__nav-row">
                <button
                  type="button"
                  class="pt-reader__nav-btn"
                  :aria-label="t('account.reader.prev')"
                  :disabled="readerTotal === 0 || readerPage === 0"
                  @click="readerPrev"
                >
                  {{ t("account.reader.prevShort") }}
                </button>
                <span class="pt-reader__indicator">
                  {{ readerTotal === 0 ? 0 : readerPage + 1 }} / {{ readerTotal }}
                </span>
                <button
                  type="button"
                  class="pt-reader__nav-btn"
                  :aria-label="t('account.reader.next')"
                  :disabled="readerTotal === 0 || readerPage === readerTotal - 1"
                  @click="readerNext"
                >
                  {{ t("account.reader.nextShort") }}
                </button>
              </div>
              <div
                v-if="readerTotal > 4"
                class="pt-reader__thumbnails"
                role="listbox"
                :aria-label="t('account.reader.thumbnails')"
              >
                <button
                  v-for="(page, idx) in readerPages"
                  :key="page.number"
                  type="button"
                  class="pt-reader__thumb"
                  :class="{ 'pt-reader__thumb--active': idx === readerPage }"
                  :aria-label="t('account.reader.pageAlt', { page: idx + 1, total: readerTotal })"
                  :aria-selected="idx === readerPage"
                  role="option"
                  @click="readerGoTo(idx)"
                >
                  <img :src="page.url" alt="" loading="lazy" />
                </button>
              </div>
            </footer>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
