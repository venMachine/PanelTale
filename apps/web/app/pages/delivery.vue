<script setup lang="ts">
import type { Section } from "~/components/LegalDocumentPage.vue";
import SiteHeader from "~/components/SiteHeader.vue";
import SiteFooter from "~/components/SiteFooter.vue";
import LegalDocumentPage from "~/components/LegalDocumentPage.vue";

const { t, tm, rt } = useI18n();

const documentTitle = computed(() => t("legal.delivery.title"));
const sections = computed(() => (tm("legal.delivery.sections") as unknown as Section[]).map((section) => ({
  heading: rt(section.heading),
  text: section.text ? rt(section.text) : undefined,
  texts: section.texts?.map((text) => rt(text)),
})));

useHead({
  title: () => `${documentTitle.value} | PanelTale`,
});
</script>

<template>
  <div class="legal-layout">
    <SiteHeader />
    <LegalDocumentPage :title="documentTitle" :sections="sections" />
    <SiteFooter />
  </div>
</template>

<style scoped>
.legal-layout {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}
</style>
