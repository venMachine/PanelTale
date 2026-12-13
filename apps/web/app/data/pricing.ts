export type ComicStyleId = "superhero" | "fairytale" | "manga" | "webtoon";
export type BookFormat = "print" | "digital";

export const PRICING_STYLES: Array<{ id: ComicStyleId; pages: number[] }> = [
  { id: "superhero", pages: [20, 30, 40] },
  { id: "fairytale", pages: [20, 30, 40] },
  { id: "manga", pages: [50, 100, 150, 200] },
  { id: "webtoon", pages: [100, 200, 300] },
];

export const STARTING_RETAIL_PRICES: Record<BookFormat, number> = {
  digital: 1199,
  print: 3000,
};

export const RETAIL_PRICE_OVERRIDES: Partial<Record<string, Record<BookFormat, number>>> = {};

export function getAllowedPages(styleId: ComicStyleId) {
  return PRICING_STYLES.find((style) => style.id === styleId)?.pages ?? PRICING_STYLES[0]!.pages;
}

export function getRetailPrice(styleId: ComicStyleId, pageCount: number, format: BookFormat) {
  return RETAIL_PRICE_OVERRIDES[`${styleId}:${pageCount}`]?.[format] ?? STARTING_RETAIL_PRICES[format];
}

/** Цена с неразрывным пробелом перед знаком рубля. */
export function formatRetailPrice(value: number, locale = "ru") {
  return `${new Intl.NumberFormat(locale).format(value)} ₽`;
}
