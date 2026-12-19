import { BOOK_STYLE_RULE_LIST, getAllowedPages as getBookPages, type ComicStyleId } from "../../../../src/config/book";

export type { ComicStyleId } from "../../../../src/config/book";
export type BookFormat = "print" | "digital";

export const PRICING_STYLES: ReadonlyArray<{ id: ComicStyleId; pages: readonly number[] }> = BOOK_STYLE_RULE_LIST.map((style) => ({
  id: style.id,
  pages: getBookPages(style.id),
}));

export const STARTING_RETAIL_PRICES: Record<BookFormat, number> = {
  digital: 1199,
  print: 3000,
};

export const RETAIL_PRICE_OVERRIDES: Partial<Record<string, Record<BookFormat, number>>> = {};

export function getAllowedPages(styleId: ComicStyleId) {
  return getBookPages(styleId);
}

export function getRetailPrice(styleId: ComicStyleId, pageCount: number, format: BookFormat) {
  return RETAIL_PRICE_OVERRIDES[`${styleId}:${pageCount}`]?.[format] ?? STARTING_RETAIL_PRICES[format];
}

/** Цена с неразрывным пробелом перед знаком рубля. */
export function formatRetailPrice(value: number, locale = "ru") {
  return `${new Intl.NumberFormat(locale).format(value)} ₽`;
}
