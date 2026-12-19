<script setup lang="ts">
import type { AccountOrderRow } from "./types";

const props = defineProps<{ order: AccountOrderRow; number: number }>();
const emit = defineEmits<{ openReader: [orderId: string] }>();
const { t, locale } = useI18n();
const localePath = useLocalePath();

const STEP_PATHS: Record<string, string> = {
  occasion: "/create/occasion",
  style: "/create/style",
  heroes: "/create/heroes",
  story: "/create/story",
  preview: "/preview",
};

const resumePath = computed(() => {
  const order = props.order;
  const step = order.currentStep && STEP_PATHS[order.currentStep] ? order.currentStep : "occasion";
  const query = new URLSearchParams({
    o: order.occasion,
    s: order.styleId,
    ...(order.pageCount ? { p: String(order.pageCount) } : {}),
    f: order.productKind === "PRINT" ? "print" : "digital",
  });
  return `${localePath(STEP_PATHS[step]!)}?${query.toString()}`;
});
const format = computed(() => locale.value === "ru" && props.order.productKind === "PRINT" ? t("prices.print.title") : t("prices.digital.title"));
const formattedDate = computed(() => new Intl.DateTimeFormat(locale.value, { day: "numeric", month: "short" }).format(new Date(props.order.updatedAt)));
const noteKey = computed(() => {
  if (props.order.status === "DRAFT") return "draft";
  if (props.order.status === "PREVIEW_QUEUED") return "previewQueued";
  if (props.order.status === "PREVIEW_READY") return "previewReady";
  if (props.order.status === "FAILED") return "error";
  if (props.order.status === "READY") return "ready";
  return "progress";
});
const isReady = computed(() => props.order.status === "READY");
</script>

<template>
  <li class="pt-account-order order-row" :data-order-id="order.id">
    <div class="pt-account-order__cover">
      <button
        type="button"
        class="pt-account-order__cover-btn"
        :aria-label="t('account.reader.openCover')"
        @click="emit('openReader', order.id)"
      >
        <img
          src="/fake-comic/cover.png"
          :alt="t('account.reader.coverAlt', { title: order.title || t('account.untitled') })"
          width="276"
          height="422"
          loading="lazy"
        />
      </button>
    </div>
    <div class="pt-account-order__info">
      <p class="pt-account-order__kicker">{{ t("account.comicNumber", { number }) }} — {{ t("account.updated") }} {{ formattedDate }}</p>
      <h3 class="pt-account-order__title">
        <button
          type="button"
          class="pt-account-order__title-btn"
          :aria-label="t('account.reader.openTitle')"
          @click="emit('openReader', order.id)"
        >{{ order.title || t("account.untitled") }}</button>
      </h3>
      <p class="pt-account-order__params">
        {{ t(`occasions.items.${order.occasion}`) }}, {{ t(`styles.items.${order.styleId}.name`) }}, {{ format }}, {{ t("account.pages", { count: order.pageCount ?? 0 }) }}
      </p>
      <div class="pt-account-order__meta">
        <AccountStatusBadge :status="order.status" :revision-status="order.generation?.status" />
        <span class="pt-account-order__mobile-date">{{ formattedDate }}</span>
      </div>
      <div class="order-row__actions pt-account-order__actions">
        <UiButton v-if="order.status === 'DRAFT'" :to="resumePath" class="pt-account-continue">{{ t("account.continueBtn") }}</UiButton>
        <UiButton
          variant="secondary"
          class="pt-account-order-open"
          @click="emit('openReader', order.id)"
        >{{ t("account.openComic") }}<span aria-hidden="true">↗</span></UiButton>
        <UiButton
          v-if="isReady"
          variant="secondary"
          href="/fake-comic/paneltale-demo.pdf"
          download
          class="pt-account-order-download"
        >{{ t("account.downloadPdf") }}</UiButton>
      </div>
    </div>
    <p class="pt-account-order__note">{{ t(`account.rowNotes.${noteKey}`) }}</p>
  </li>
</template>
