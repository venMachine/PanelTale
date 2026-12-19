<script setup lang="ts">
const { t } = useI18n();
const localePath = useLocalePath();
const root = ref<HTMLElement | null>(null);
const activePage = ref("manga");
const pages = [
  { id: "manga", image: "style-manga", detail: "/img/story-manga-detail.webp", reaction: "/img/story-manga-reaction.webp", nameKey: "styles.items.manga.name" },
  { id: "superhero", image: "style-superhero", detail: "/img/story-superhero-detail.webp", reaction: "/img/story-superhero-reaction.webp", nameKey: "styles.items.superhero.name" },
];

useGsapReveal(root, (gsap, rootElement) => {
  const media = gsap.matchMedia();
  media.add("(min-width: 1024px)", () => {
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement.querySelector(".examples"),
        start: "top 92%",
        end: "center 52%",
        scrub: 0.8,
      },
    });
    timeline
      .fromTo(rootElement.querySelector(".spread"),
        { scale: 0.92, rotateX: 5, transformPerspective: 1300, transformOrigin: "50% 55%", y: 28 },
        { scale: 1, rotateX: 0, y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".examples__text"),
        { y: -26 },
        { y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelectorAll(".spread .panel--detail"),
        { y: 12 },
        { y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelectorAll(".spread .panel--reaction"),
        { y: -12 },
        { y: 0, ease: "none" }, 0);
  });
  media.add("(max-width: 1023px)", () => {
    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: rootElement.querySelector(".examples"),
        start: "top 92%",
        end: "center 58%",
        scrub: 0.8,
      },
    });
    timeline
      .fromTo(rootElement.querySelector(".spread"),
        { scale: 0.94, y: 24, transformOrigin: "50% 30%" },
        { scale: 1, y: 0, ease: "none" }, 0)
      .fromTo(rootElement.querySelector(".examples__text"),
        { y: -18 },
        { y: 0, ease: "none" }, 0);
  });
  return () => media.revert();
});
</script>

<template>
  <section ref="root" class="section" aria-labelledby="examples-title">
    <div class="container">
      <div class="examples">
        <div class="examples__text">
          <h2 id="examples-title" class="h1">{{ t("examples.title") }}</h2>
          <p class="lead">{{ t("examples.lead") }}</p>
          <UiButton :to="localePath('/create/occasion')">{{ t("examples.cta") }}</UiButton>
        </div>
        <div class="examples__tabs" role="tablist" :aria-label="t('examples.title')">
          <button
            v-for="page in pages"
            :key="page.id"
            type="button"
            role="tab"
            :aria-selected="activePage === page.id"
            :aria-controls="`example-${page.id}`"
            :class="{ 'is-active': activePage === page.id }"
            @click="activePage = page.id"
          >{{ t(page.nameKey) }}</button>
        </div>
        <div class="spread" :aria-label="t('examples.spreadAlt')">
          <article
            v-for="page in pages"
            :id="`example-${page.id}`"
            :key="page.id"
            class="page"
            :class="[`page--${page.id}`, { 'is-current': activePage === page.id }]"
            role="tabpanel"
          >
            <h3>{{ t(page.nameKey) }}</h3>
            <div class="page__panels">
              <div class="panel panel--wide">
                <AppPicture :name="page.image" :widths="[320, 640]" :width="640" :height="960" sizes="300px" :alt="t('examples.spreadAlt')" />
                <p class="panel__caption">{{ t("examples.panelCaption") }}</p>
              </div>
              <div class="panel panel--detail">
                <img :src="page.detail" width="260" height="300" loading="lazy" decoding="async" :alt="t('examples.spreadAlt')" />
                <p class="panel__caption">{{ t("examples.detailCaption") }}</p>
              </div>
              <div class="panel panel--reaction">
                <img :src="page.reaction" width="220" height="620" loading="lazy" decoding="async" :alt="t('examples.spreadAlt')" />
                <p class="panel__caption">{{ t("examples.speech") }}</p>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.h1 {
  font-size: var(--fs-h1);
  line-height: 1.08;
}
.examples {
  display: grid;
  grid-template-columns: 4fr 8fr;
  gap: var(--s7);
  min-height: 82svh;
  align-items: center;
  background: var(--ink);
  padding: var(--s7);
}
.examples__text {
  display: grid;
  gap: var(--s5);
  justify-items: start;
  color: var(--paper);
}
.examples__text .lead {
  color: rgb(243 234 219 / 0.74);
  line-height: 1.7;
}
.examples__tabs {
  display: none;
}
.spread {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s3);
  padding: var(--s3);
  background: var(--paper-deep);
  box-shadow: 0 24px 48px rgb(0 0 0 / 0.28);
  transform: rotate(1deg);
}
.page {
  min-width: 0;
  padding: var(--s3);
  background: var(--field);
  color: var(--ink);
}
.page h3 {
  margin-bottom: var(--s3);
  font-family: var(--font-text);
  font-size: 0.875rem;
  font-weight: 600;
}
.page__panels {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--s2);
}
.panel {
  display: flex;
  flex-direction: column;
  height: 230px;
  overflow: hidden;
  border: 1px solid var(--ink);
  background: var(--paper-deep);
}
.panel--wide {
  grid-column: 1 / -1;
  height: 320px;
}
.panel :deep(picture),
.panel > img {
  flex: 1;
  display: block;
  width: 100%;
  height: auto;
  min-height: 0;
}
.panel :deep(img),
.panel > img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.panel--wide :deep(img) {
  object-position: 50% 42%;
}
.panel--detail > img {
  object-position: 50% 50%;
}
.panel--reaction > img {
  object-position: 50% 30%;
}
.panel__caption {
  flex: none;
  min-height: 40px;
  margin: 0;
  padding: 6px var(--s2);
  background: var(--field);
  font-size: 0.75rem;
  line-height: 1.4;
}
@media (max-width: 1100px) {
  .examples {
    grid-template-columns: 1fr;
  }
  .examples__text {
    max-width: 560px;
  }
}
@media (max-width: 767px) {
  .examples {
    gap: var(--s6);
    min-height: 0;
    padding: var(--s6) 20px;
  }
  .examples__tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .examples__tabs button {
    min-height: 48px;
    padding: 0 var(--s3);
    border: 0;
    border-bottom: 2px solid rgb(243 234 219 / 0.28);
    background: transparent;
    color: var(--paper);
    font: 600 1rem/1.2 var(--font-text);
    cursor: pointer;
  }
  .examples__tabs button.is-active {
    border-bottom-color: var(--vermilion);
    color: var(--paper);
  }
  .spread {
    grid-template-columns: 1fr;
    gap: var(--s2);
    padding: var(--s2);
    transform: none;
  }
  .page {
    display: none;
    padding: var(--s3);
  }
  .page.is-current {
    display: block;
  }
  .page h3 {
    margin-bottom: var(--s2);
    font-size: 0.75rem;
  }
  .panel {
    height: 240px;
  }
  .panel--wide {
    height: 280px;
  }
  .panel__caption {
    min-height: 48px;
    font-size: 0.9375rem;
  }
}
</style>
