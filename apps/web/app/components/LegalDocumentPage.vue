<script lang="ts">
export interface Section {
  heading: string;
  text?: string;
  texts?: Array<string>;
}
</script>

<script setup lang="ts">

const props = defineProps<{
  title: string;
  sections: Array<Section>;
}>();
</script>

<template>
  <main class="legal-page">
    <div class="container legal-content">
      <h1 class="legal-title">{{ title }}</h1>
      <section v-for="(section, index) in sections" :key="index" class="legal-section">
        <h2 class="legal-section__heading">{{ section.heading }}</h2>
        <p v-if="section.text" class="legal-section__text">{{ section.text }}</p>
        <template v-if="section.texts">
          <p v-for="(paragraph, pIndex) in section.texts" :key="pIndex" class="legal-section__text">
            {{ paragraph }}
          </p>
        </template>
      </section>
    </div>
  </main>
</template>

<style scoped>
.legal-page {
  flex: 1;
  display: flex;
  padding-block: var(--s9);
}
.legal-content {
  max-width: 72ch;
  width: 100%;
  margin-inline: auto;
}
.legal-title {
  margin-bottom: var(--s7);
}
.legal-section {
  margin-bottom: var(--s7);
}
.legal-section:last-child {
  margin-bottom: 0;
}
.legal-section__heading {
  margin-top: var(--s6);
  margin-bottom: var(--s3);
}
.legal-section:first-child .legal-section__heading {
  margin-top: 0;
}
.legal-section__text {
  margin-bottom: var(--s3);
  color: var(--ink);
}
.legal-section__text:last-child {
  margin-bottom: 0;
}
</style>
