<script setup lang="ts">
import "~/components/account/account.css";
import type { AccountOrderRow } from "~/components/account/types";

const { t, locale } = useI18n();
const localePath = useLocalePath();
const { email, refreshMe, apiFetch, logout } = useAuth();

const orders = ref<AccountOrderRow[]>([]);
const loading = ref(true);
const failed = ref(false);

const readerOpen = ref(false);
const readerPage = ref(0);
const readerOrderId = ref<string | null>(null);
const readerPages = ref(["/fake-comic/cover.png", "/fake-comic/page-1.png"]);
const readerTotal = computed(() => readerPages.value.length);
const readerImageStates = ref<Record<number, "loading" | "ready" | "error">>({});
const readerImageState = computed(() => {
  if (readerTotal.value === 0) return "empty";
  return readerImageStates.value[readerPage.value] ?? "loading";
});
const readerTitle = computed(() => {
  const order = orders.value.find((item) => item.id === readerOrderId.value);
  if (!order) return t("account.reader.dialogLabel");
  return `${order.title || t("account.untitled")} — ${t(`styles.items.${order.styleId}.name`)}`;
});
let previousActiveElement: HTMLElement | null = null;
let previousBodyOverflow = "";

function openReader(orderId: string) {
  previousActiveElement = document.activeElement as HTMLElement | null;
  previousBodyOverflow = document.body.style.overflow;
  readerOrderId.value = orderId;
  readerPage.value = 0;
  readerImageStates.value = readerTotal.value > 0 ? { 0: "loading" } : {};
  readerOpen.value = true;
  document.body.style.overflow = "hidden";
  document.getElementById("__nuxt")?.setAttribute("inert", "");
  nextTick(() => {
    const closeBtn = document.querySelector<HTMLElement>(".pt-reader__close");
    closeBtn?.focus();
  });
}

function closeReader() {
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
    orders.value = ((await res.json()) as { orders: AccountOrderRow[] }).orders;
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
        <NuxtLink :to="localePath('/create/occasion')" class="pt-account-create"><span aria-hidden="true">+</span>{{ t("account.create") }}</NuxtLink>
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
          <button
            type="button"
            class="pt-reader__close"
            :aria-label="t('account.reader.close')"
            @click="closeReader"
          >
            <span aria-hidden="true">&times;</span>
          </button>

          <div class="pt-reader__body">
            <h2 id="pt-reader-title" class="visually-hidden">{{ readerTitle }}</h2>
            <header class="pt-reader__mobile-header" aria-hidden="true">
              <span class="pt-reader__mobile-title">{{ readerTitle }}</span>
            </header>

            <div class="pt-reader__stage">
              <button
                type="button"
                class="pt-reader__arrow pt-reader__arrow--prev"
                :aria-label="t('account.reader.prev')"
                :disabled="readerTotal === 0 || readerPage === 0"
                @click="readerPrev"
              >
                <span class="pt-reader__arrow-icon" aria-hidden="true">&#8592;</span>
                <span class="pt-reader__arrow-label">{{ t("account.reader.prevShort") }}</span>
              </button>

              <div class="pt-reader__page">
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
                      :key="readerPages[readerPage]"
                      :src="readerPages[readerPage]"
                      :alt="t('account.reader.pageAlt', { page: readerPage + 1, total: readerTotal })"
                      class="pt-reader__image"
                      draggable="false"
                      @load="markReaderImage('ready')"
                      @error="markReaderImage('error')"
                    />
                  </template>
                </div>

                <div class="pt-reader__footer">
                  <span class="pt-reader__indicator" aria-live="polite">
                    {{ readerTotal === 0 ? 0 : readerPage + 1 }} / {{ readerTotal }}
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="pt-reader__arrow pt-reader__arrow--next"
                :aria-label="t('account.reader.next')"
                :disabled="readerTotal === 0 || readerPage === readerTotal - 1"
                @click="readerNext"
              >
                <span class="pt-reader__arrow-label">{{ t("account.reader.nextShort") }}</span>
                <span class="pt-reader__arrow-icon" aria-hidden="true">&#8594;</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
