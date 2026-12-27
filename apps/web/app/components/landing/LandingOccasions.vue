<script setup lang="ts">
import { OCCASIONS } from "~/data/catalog";
const { t } = useI18n();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);

useGsapReveal(root, (gsap, rootElement) => {
  gsap.from(rootElement.querySelectorAll(".tickets li"), {
    y: 34,
    opacity: 0,
    duration: 0.55,
    stagger: 0.07,
    ease: "power3.out",
    scrollTrigger: { trigger: rootElement.querySelector(".tickets"), start: "top 86%", once: true },
  });
});
</script>

<template>
  <section ref="root" class="section occasions" aria-labelledby="occasions-title">
    <div class="container">
      <div class="section-head">
        <span class="section-number" aria-hidden="true">01</span>
        <h2 id="occasions-title">{{ t("occasions.title") }}</h2>
        <p class="lead">{{ t("occasions.lead") }}</p>
      </div>
      <ul class="tickets">
        <li v-for="(o, index) in OCCASIONS" :key="o.id">
          <NuxtLink :to="`${localePath('/create/occasion')}?o=${o.id}`" class="ticket">
            <span class="ticket__image"><AppPicture :name="`occasion-${o.id}`" :widths="[320, 640]" :width="640" :height="960" sizes="(max-width: 640px) 45vw, 25vw" :eager="index === 0" :alt="t(`occasions.items.${o.id}`)" /></span>
            <span class="ticket__meta"><AppIcon :name="o.id" :size="20" /><span class="ticket__name">{{ t(`occasions.items.${o.id}`) }}</span><span class="ticket__index">0{{ index + 1 }}</span></span>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.occasions {
  padding-bottom: var(--section-gap);
  background: var(--ink);
  color: var(--paper);
}
.occasions .lead { color: var(--paper-on-ink); }
.tickets {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--s5) var(--s3);
  align-items: end;
}
.ticket {
  display: block;
  color: inherit;
  text-decoration: none;
}
.ticket__image {
  display: block;
  height: 270px;
  overflow: hidden;
  background: #252521;
  clip-path: polygon(0 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%);
}
.tickets li:nth-child(3n + 2) .ticket__image { height: 220px; }
.tickets li:nth-child(4n + 3) .ticket__image { height: 320px; }
.ticket__image :deep(picture),
.ticket__image :deep(img) {
  width: 100%;
  height: 100%;
}
.ticket__image :deep(img) {
  object-fit: cover;
  transition: transform 450ms ease;
}
.ticket:hover .ticket__image :deep(img) { transform: scale(1.04); }
.ticket__meta {
  min-height: 52px;
  display: grid;
  grid-template-columns: 24px 1fr auto;
  align-items: center;
  gap: var(--s2);
  margin-top: var(--s2);
  border-top: 1px solid rgb(243 240 232 / 0.4);
  font-size: 0.875rem;
}
.ticket__meta svg { color: var(--vermilion); }
.ticket__index {
  color: var(--vermilion);
  font-family: var(--font-display);
  font-size: 1.125rem;
}
.ticket:hover .ticket__name { text-decoration: underline; text-underline-offset: 5px; }
@media (max-width: 900px) {
  .tickets { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ticket__image, .tickets li:nth-child(n) .ticket__image { height: 240px; }
}
@media (max-width: 640px) {
  .tickets { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s4) var(--s2); }
  .tickets li:nth-child(even) { margin-top: var(--s5); }
  .ticket__image, .tickets li:nth-child(n) .ticket__image { height: 210px; }
  .ticket__meta { grid-template-columns: 1fr auto; min-height: 48px; font-size: 0.75rem; }
  .ticket__meta svg { display: none; }
}
</style>
