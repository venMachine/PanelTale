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
  margin-top: var(--section-gap);
  padding-block: var(--s7);
  background: var(--ink);
  color: var(--paper);
}
.site-footer__row {
  display: grid;
  grid-template-columns: 4fr 8fr;
  gap: var(--s7);
  align-items: start;
}
.logo {
  font-size: clamp(2rem, 3.4vw, 3.75rem);
}
.logo::before {
  width: 32px;
  height: 40px;
}
.logo::after {
  left: 19px;
  top: 8px;
  width: 10px;
  height: 10px;
}
nav {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-top: 1px solid rgb(243 240 232 / 0.45);
}
a {
  min-height: 52px;
  display: flex;
  align-items: center;
  padding-right: var(--s3);
  border-bottom: 1px solid rgb(243 240 232 / 0.2);
  color: inherit;
  font-size: var(--fs-small);
  text-decoration: none;
}
a:hover {
  color: var(--acid);
}
@media (max-width: 760px) {
  .site-footer__row {
    grid-template-columns: 1fr;
    gap: var(--s5);
  }
  nav {
    grid-template-columns: 1fr;
  }
}
</style>
