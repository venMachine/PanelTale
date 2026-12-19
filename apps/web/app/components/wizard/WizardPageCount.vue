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
.page-count {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 28px;
}
.page-count label {
  font-family: "PanelTale Liter", "Noto Sans SC", sans-serif;
  font-size: 12px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: rgb(243 234 219 / 0.6);
}
.page-count__select-wrap {
  position: relative;
  width: 100%;
}
.page-count select {
  width: 100%;
  min-height: 56px;
  padding: 16px 40px 16px 20px;
  border: 1px solid rgb(243 234 219 / 0.24);
  border-radius: 0;
  background: #0d1226;
  color: var(--paper);
  font-family: "PanelTale Garamond", "Noto Serif SC", serif;
  font-size: 1.25rem;
  font-weight: 400;
  line-height: 24px;
  cursor: pointer;
  appearance: none;
}
.page-count__chevron {
  position: absolute;
  right: 20px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
  width: 13px;
  height: 13px;
  border-left: 2px solid rgb(243 234 219 / 0.6);
  border-bottom: 2px solid rgb(243 234 219 / 0.6);
  transform: translateY(-70%) rotate(-45deg);
}
.page-count select:focus-visible {
  border-color: var(--vermilion);
  outline: 2px solid var(--vermilion);
  outline-offset: 2px;
}
.page-count__range,
.page-count__error {
  font-size: 12px;
  line-height: 24px;
  margin: 0;
}
.page-count__range { color: rgb(243 234 219 / 0.6); }
.page-count__error {
  display: none;
  min-height: 24px;
  color: #ffb49f;
}
.page-count--invalid .page-count__error {
  display: block;
}
.page-count--invalid .page-count__select-wrap select {
  border-color: #ffb49f;
}
@media (max-width: 760px) {
  .page-count {
    margin-top: 12px;
  }
  .page-count select {
    min-height: 44px;
    padding: 10px 36px 10px 12px;
    font-size: 0.875rem;
  }
}
</style>
