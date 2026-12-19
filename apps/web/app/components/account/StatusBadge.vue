<script setup lang="ts">
import { accountStatusKey, accountStatusTone } from "./status";

const props = defineProps<{ status: string; previewStatus?: string; revisionStatus?: string }>();
const { t, locale } = useI18n();
const statusKey = computed(() => accountStatusKey(props.status, props.previewStatus, locale.value, props.revisionStatus));
const tone = computed(() => accountStatusTone(props.status, props.previewStatus, props.revisionStatus));
</script>

<template>
  <span class="pt-account-status" :class="`pt-account-status--${tone}`" :data-status="status">
    <span class="pt-account-status__dot" aria-hidden="true"></span>{{ t(`account.${statusKey}`) }}
  </span>
</template>
