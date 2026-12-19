<script setup lang="ts">
const { t } = useI18n();
</script>

<template>
  <section class="pt-account-promo">
    <img class="pt-account-promo__image" src="/img/account/promo-strip.webp" alt="" width="1120" height="800" loading="lazy" />
    <div class="pt-account-promo__content">
      <p class="pt-account-overline">{{ t("account.promoLabel") }}</p>
      <h2 class="pt-account-promo__title">{{ t("account.promoTitle") }}</h2>
      <p class="pt-account-promo__text">{{ t("account.promoText") }}</p>
    </div>
  </section>
</template>
