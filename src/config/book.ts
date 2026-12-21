export const BOOK_STYLE_RULES = {
  superhero: { id: "superhero", minPages: 20, maxPages: 40, pageStep: 10, defaultPageCount: 20 },
  fairytale: { id: "fairytale", minPages: 20, maxPages: 40, pageStep: 10, defaultPageCount: 20 },
  manga: { id: "manga", minPages: 50, maxPages: 200, pageStep: 50, defaultPageCount: 50 },
  webtoon: { id: "webtoon", minPages: 100, maxPages: 300, pageStep: 100, defaultPageCount: 100 },
} as const;

export type ComicStyleId = keyof typeof BOOK_STYLE_RULES;
export type BookStyleRule = (typeof BOOK_STYLE_RULES)[ComicStyleId];

export const BOOK_STYLE_RULE_LIST: readonly BookStyleRule[] = [
  BOOK_STYLE_RULES.superhero,
  BOOK_STYLE_RULES.fairytale,
  BOOK_STYLE_RULES.manga,
  BOOK_STYLE_RULES.webtoon,
];

export function isComicStyleId(value: unknown): value is ComicStyleId {
  return typeof value === "string" && Object.hasOwn(BOOK_STYLE_RULES, value);
}

export function getBookStyleRule(styleId: string): BookStyleRule | null {
  return isComicStyleId(styleId) ? BOOK_STYLE_RULES[styleId] : null;
}

export function getAllowedPages(styleId: string): number[] {
  const rule = getBookStyleRule(styleId);
  if (!rule) return [];
  const rangedPages = Array.from({ length: (rule.maxPages - rule.minPages) / rule.pageStep + 1 }, (_, index) => rule.minPages + index * rule.pageStep);
  return [2, ...rangedPages];
}

export function getDefaultPageCount(styleId: string): number | null {
  return getBookStyleRule(styleId)?.defaultPageCount ?? null;
}

export function parsePageCount(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || !/^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) return null;
  return Number(value.trim());
}

export function isAllowedPageCount(styleId: string, pageCount: unknown): pageCount is number {
  return typeof pageCount === "number" && Number.isInteger(pageCount) && getAllowedPages(styleId).includes(pageCount);
}
