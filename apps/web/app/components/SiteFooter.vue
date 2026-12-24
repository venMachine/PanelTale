<script setup lang="ts">
const { t } = useI18n();
const localePath = useLocalePath();
</script>

<template>
  <footer class="site-footer">
    <div class="container site-footer__row">
      <span class="logo">PanelTale</span>
      <nav :aria-label="t('footer.label')">
        <NuxtLink :to="localePath('/offer')">{{ t("footer.offer") }}</NuxtLink>
        <NuxtLink :to="localePath('/consent')">{{ t("footer.consent") }}</NuxtLink>
        <NuxtLink :to="localePath('/privacy')">{{ t("footer.privacy") }}</NuxtLink>
        <NuxtLink :to="localePath('/delivery')">{{ t("footer.delivery") }}</NuxtLink>
        <a href="mailto:taya.talks.studio@gmail.com">{{ t("footer.contact") }}</a>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  background: var(--ink);
  color: var(--paper-on-ink);
  padding-block: var(--s7);
  font-family: "Onest", "Noto Sans SC", sans-serif;
  font-size: var(--fs-small);
}
.site-footer__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s5);
  align-items: baseline;
  justify-content: space-between;
}
.logo {
  font: 500 1rem/1 "Unbounded", sans-serif;
  letter-spacing: 0.035em;
  color: var(--paper);
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s5);
}
a {
  color: inherit;
}
</style>
