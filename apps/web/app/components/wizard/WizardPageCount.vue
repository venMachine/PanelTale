<script setup lang="ts">
import { getAllowedPages, getBookStyleRule, isAllowedPageCount } from "../../../../../src/config/book";

const props = defineProps<{ modelValue: number; styleId: string }>();
const emit = defineEmits<{ select: [value: number] }>();
const { t } = useI18n();
const rule = computed(() => getBookStyleRule(props.styleId));
const allowedPages = computed(() => getAllowedPages(props.styleId));
const valid = computed(() => isAllowedPageCount(props.styleId, props.modelValue));

function onChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value);
  if (isAllowedPageCount(props.styleId, value)) emit("select", value);
}
</script>

<template>
  <div class="page-count" :class="{ 'page-count--invalid': !valid }">
    <label for="page-count-select">{{ t("create.style.pagesLabel") }}</label>
    <div class="page-count__select-wrap">
      <select id="page-count-select" :value="valid ? String(modelValue) : 'invalid'" @change="onChange">
        <option v-if="!valid" value="invalid" disabled>{{ t("create.style.pagesInvalidOption") }}</option>
        <option v-for="pages in allowedPages" :key="pages" :value="String(pages)">{{ t("prices.pagesOption", { count: pages }) }}</option>
      </select>
      <span class="page-count__chevron" aria-hidden="true"></span>
    </div>
    <p v-if="rule" class="page-count__range">{{ t("create.style.pagesRange", { min: rule.minPages, max: rule.maxPages, step: rule.pageStep }) }}</p>
    <p
      v-if="rule"
      class="page-count__error"
      :style="{ visibility: valid ? 'hidden' : 'visible' }"
      :role="valid ? undefined : 'alert'"
      :aria-hidden="valid"
    >{{ t("create.style.pagesInvalid") }}</p>
  </div>
</template>

<style scoped>
.page-count { display: flex; flex-direction: column; gap: var(--s2); margin-top: var(--s5); }
.page-count label { color: var(--paper-on-ink); font-size: 0.75rem; font-weight: 500; letter-spacing: 0.12em; text-transform: uppercase; }
.page-count__select-wrap { position: relative; width: 100%; }
.page-count select { width: 100%; min-height: 52px; padding: 0 44px 0 var(--s4); border: 1px solid rgb(243 240 232 / 0.4); border-radius: 0; background: var(--ink); color: var(--paper); font: 500 1rem/1.2 var(--font-text); cursor: pointer; appearance: none; }
.page-count__chevron { position: absolute; top: 50%; right: 18px; width: 12px; height: 12px; border-left: 2px solid var(--acid); border-bottom: 2px solid var(--acid); transform: translateY(-70%) rotate(-45deg); pointer-events: none; }
.page-count select:focus-visible { border-color: var(--acid); outline-color: var(--acid); }
.page-count__range, .page-count__error { margin: 0; font-size: 0.75rem; line-height: 1.5; }
.page-count__range { color: var(--paper-on-ink); }
.page-count__error { display: none; min-height: 24px; color: #ffb49f; }
.page-count--invalid .page-count__error { display: block; }
.page-count--invalid .page-count__select-wrap select { border-color: #ffb49f; }
@media (max-width: 760px) {
  .page-count { margin-top: var(--s4); }
  .page-count select { min-height: 48px; }
}
</style>
