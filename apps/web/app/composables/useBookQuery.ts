import { computed } from "vue";
import { useNuxtApp } from "nuxt/app";
import { useRoute, type LocationQueryRaw } from "vue-router";
import { OCCASIONS, STYLES } from "../data/catalog";
import { getAllowedPages, type BookFormat, type ComicStyleId } from "../data/pricing";

export function useBookQuery() {
  const route = useRoute();
  const localePath = useNuxtApp().$localePath as (target: { path: string; query: LocationQueryRaw }) => string;

  const occasionId = computed(() => {
    const value = route.query.o;
    return typeof value === "string" && OCCASIONS.some((item) => item.id === value) ? value : "anniversary";
  });
  const styleId = computed<ComicStyleId>(() => {
    const value = route.query.s;
    return typeof value === "string" && STYLES.some((item) => item.id === value) ? (value as ComicStyleId) : "manga";
  });
  const pageCount = computed(() => {
    const allowed = getAllowedPages(styleId.value);
    const value = Number(route.query.p);
    return Number.isInteger(value) && allowed.includes(value) ? value : allowed[0]!;
  });
  const format = computed<BookFormat>(() => (route.query.f === "digital" ? "digital" : "print"));

  function bookPath(path: string, query: LocationQueryRaw = {}) {
    return localePath({
      path,
      query: {
        ...route.query,
        o: occasionId.value,
        s: styleId.value,
        p: pageCount.value,
        f: format.value,
        ...query,
      },
    });
  }

  return { occasionId, styleId, pageCount, format, bookPath };
}
