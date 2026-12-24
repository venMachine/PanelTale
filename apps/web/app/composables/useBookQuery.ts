import { computed } from "vue";
import { useNuxtApp } from "nuxt/app";
import { useRoute, type LocationQueryRaw } from "vue-router";
import { getDefaultPageCount, isAllowedPageCount, parsePageCount } from "../../../../src/config/book";
import { OCCASIONS, STYLES } from "../data/catalog";
import { type BookFormat, type ComicStyleId } from "../data/pricing";

export function useBookQuery() {
  const route = useRoute();
  const config = useRuntimeConfig();
  const { locale } = useI18n();
  const localePath = useNuxtApp().$localePath as (target: { path: string; query: LocationQueryRaw }) => string;

  const occasionQueryValid = computed(() => route.query.o === undefined || (typeof route.query.o === "string" && OCCASIONS.some((item) => item.id === route.query.o)));
  const occasionId = computed(() => {
    const value = route.query.o;
    return typeof value === "string" && OCCASIONS.some((item) => item.id === value) ? value : "anniversary";
  });
  const styleQueryValid = computed(() => route.query.s === undefined || (typeof route.query.s === "string" && STYLES.some((item) => item.id === route.query.s)));
  const styleId = computed<ComicStyleId>(() => {
    const value = route.query.s;
    return typeof value === "string" && STYLES.some((item) => item.id === value) ? (value as ComicStyleId) : "manga";
  });
  const pageCount = computed(() => {
    if (!styleQueryValid.value) return Number.NaN;
    if (route.query.p === undefined) return getDefaultPageCount(styleId.value)!;
    return parsePageCount(route.query.p) ?? Number.NaN;
  });
  const pageCountValid = computed(() => styleQueryValid.value && isAllowedPageCount(styleId.value, pageCount.value));
  const printAvailable = computed(() => locale.value === "ru" && config.public.printEnabled === true);
  const format = computed<BookFormat>(() => (route.query.f === "print" && printAvailable.value ? "print" : "digital"));
  const configurationValid = computed(() => occasionQueryValid.value && styleQueryValid.value && pageCountValid.value);

  function bookPath(path: string, query: LocationQueryRaw = {}) {
    return localePath({
      path,
      query: {
        ...route.query,
        o: occasionQueryValid.value ? occasionId.value : route.query.o,
        s: styleQueryValid.value ? styleId.value : route.query.s,
        p: pageCountValid.value ? pageCount.value : route.query.p,
        f: format.value,
        ...query,
      },
    });
  }

  return { occasionId, styleId, pageCount, pageCountValid, configurationValid, format, printAvailable, bookPath };
}
