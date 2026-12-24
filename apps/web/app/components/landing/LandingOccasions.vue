<script setup lang="ts">
import { OCCASIONS } from "~/data/catalog";
const { t } = useI18n();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);

useGsapReveal(root, (gsap, rootElement) => {
  const media = gsap.matchMedia();
  media.add("(min-width: 1024px)", () => {
    const head = rootElement.querySelector(".section-head");
    const rows = [
      rootElement.querySelectorAll(".tickets li:nth-child(-n + 4)"),
      rootElement.querySelectorAll(".tickets li:nth-child(n + 5):nth-child(-n + 8)"),
      rootElement.querySelectorAll(".tickets li:nth-child(n + 9)"),
    ];
    const leftEdge = rootElement.querySelectorAll(".tickets li:nth-child(4n + 1)");
    const rightEdge = rootElement.querySelectorAll(".tickets li:nth-child(4n)");
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement,
        start: "top 88%",
        end: "center 55%",
        scrub: 0.7,
      },
    });
    timeline
      .fromTo(head, { y: -18 }, { y: 0, ease: "none" }, 0)
      .fromTo(rows[0]!, { y: 44 }, { y: 0, ease: "none" }, 0)
      .fromTo(rows[1]!, { y: 24 }, { y: 0, ease: "none" }, 0)
      .fromTo(rows[2]!, { y: 10 }, { y: 0, ease: "none" }, 0)
      .fromTo(leftEdge, { x: -18 }, { x: 0, ease: "none" }, 0)
      .fromTo(rightEdge, { x: 18 }, { x: 0, ease: "none" }, 0);
  });
  media.add("(max-width: 1023px)", () => {
    const head = rootElement.querySelector(".section-head");
    const rows = [
      rootElement.querySelectorAll(".tickets li:nth-child(-n + 4)"),
      rootElement.querySelectorAll(".tickets li:nth-child(n + 5):nth-child(-n + 8)"),
      rootElement.querySelectorAll(".tickets li:nth-child(n + 9)"),
    ];
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement,
        start: "top 90%",
        end: "center 60%",
        scrub: 0.7,
      },
    });
    timeline
      .fromTo(head, { y: -14 }, { y: 0, ease: "none" }, 0)
      .fromTo(rows[0]!, { y: 36 }, { y: 0, ease: "none" }, 0)
      .fromTo(rows[1]!, { y: 20 }, { y: 0, ease: "none" }, 0)
      .fromTo(rows[2]!, { y: 8 }, { y: 0, ease: "none" }, 0);
  });
  return () => media.revert();
});
</script>

<template>
  <section ref="root" class="section" aria-labelledby="occasions-title">
    <div class="container">
      <div class="section-head">
        <h2 id="occasions-title" class="h1">{{ t("occasions.title") }}</h2>
        <p class="lead">{{ t("occasions.lead") }}</p>
      </div>
      <ul class="tickets">
        <li v-for="o in OCCASIONS" :key="o.id">
          <NuxtLink :to="`${localePath('/create/occasion')}?o=${o.id}`" class="ticket">
            <AppIcon :name="o.id" :size="22" />
            <span class="ticket__name">{{ t(`occasions.items.${o.id}`) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
}
.tickets {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border-top: 1px solid rgb(28 27 46 / 0.28);
  border-bottom: 1px solid rgb(28 27 46 / 0.28);
}
.tickets li {
  border-bottom: 1px solid rgb(28 27 46 / 0.16);
}
.tickets li:nth-last-child(-n + 4) {
  border-bottom: 0;
}
.ticket {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-height: 76px;
  padding: 18px 20px 18px 0;
  color: var(--ink);
  text-decoration: none;
  font-size: 0.9375rem;
  font-weight: 500;
}
.ticket :deep(svg) {
  color: var(--vermilion);
  flex: none;
}
.ticket:hover .ticket__name {
  text-decoration: underline;
  text-underline-offset: 5px;
}
@media (max-width: 640px) {
  .tickets {
    grid-template-columns: repeat(2, 1fr);
  }
  .tickets li:nth-last-child(-n + 4) {
    border-bottom: 1px solid rgb(28 27 46 / 0.16);
  }
  .tickets li:nth-last-child(-n + 2) {
    border-bottom: 0;
  }
  .ticket {
    min-height: 72px;
    padding-right: 8px;
  }
}
</style>
