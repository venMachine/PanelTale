<script setup lang="ts">
import type { AccountOrderRow } from "./types";
import { selectStoredBookDraft } from "~/composables/useBookDraft";

const props = defineProps<{ order: AccountOrderRow; number: number }>();
const emit = defineEmits<{ openReader: [orderId: string] }>();
const { t, locale } = useI18n();
const localePath = useLocalePath();

const resumePath = computed(() => {
  const order = props.order;
  const query = new URLSearchParams({
    o: order.occasion,
    s: order.styleId,
    ...(order.pageCount ? { p: String(order.pageCount) } : {}),
    f: order.productKind === "PRINT" ? "print" : "digital",
  });
  return `${localePath("/preview")}?${query.toString()}`;
});

function continueDraft() {
  selectStoredBookDraft(localStorage, props.order.id);
  window.location.assign(resumePath.value);
}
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
const canResume = computed(() => ["DRAFT", "PREVIEW_QUEUED", "PREVIEW_READY"].includes(props.order.status));
const canRead = computed(() => Boolean(props.order.pageUrls?.length || props.order.coverUrl));
</script>

<template>
  <li class="pt-account-order order-row" :data-order-id="order.id">
    <div class="pt-account-order__cover">
      <button
        type="button"
        class="pt-account-order__cover-btn"
        :aria-label="t('account.reader.openCover')"
        :disabled="!canRead"
        @click="emit('openReader', order.id)"
      >
        <img
          v-if="order.coverUrl"
          :src="order.coverUrl"
          :alt="t('account.reader.coverAlt', { title: order.title || t('account.untitled') })"
          width="276"
          height="422"
          loading="lazy"
        />
        <span v-else class="pt-account-order__cover-empty" aria-hidden="true"></span>
      </button>
    </div>
    <div class="pt-account-order__info">
      <p class="pt-account-order__kicker">{{ t("account.comicNumber", { number }) }} — {{ t("account.updated") }} {{ formattedDate }}</p>
      <h3 class="pt-account-order__title">
        <button
          type="button"
          class="pt-account-order__title-btn"
          :aria-label="t('account.reader.openTitle')"
          :disabled="!canRead"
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
      <p class="pt-account-order__note">{{ t(`account.rowNotes.${noteKey}`) }}</p>
      <div class="order-row__actions pt-account-order__actions">
        <UiButton v-if="canResume" :to="resumePath" class="pt-account-continue" @click.prevent="continueDraft">{{ t("account.continueBtn") }}</UiButton>
        <UiButton
          variant="secondary"
          class="pt-account-order-open"
          v-if="canRead"
          :disabled="!canRead"
          @click="emit('openReader', order.id)"
        >{{ t("account.openComic") }}</UiButton>
        <UiButton
          v-if="isReady && order.pdfUrl"
          variant="secondary"
          :href="order.pdfUrl"
          download
          class="pt-account-order-download"
        >{{ t("account.downloadPdf") }}</UiButton>
      </div>
    </div>
  </li>
</template>
