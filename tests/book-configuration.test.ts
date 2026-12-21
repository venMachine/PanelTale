import { describe, expect, it } from "vitest";
import {
  BOOK_STYLE_RULE_LIST,
  getAllowedPages,
  getDefaultPageCount,
  isAllowedPageCount,
  parsePageCount,
} from "../src/config/book";
import { validateConfig } from "../src/lib/draft";
import { checkOrderConfiguration, type OrderConfigurationInput } from "../src/lib/order-configuration";
import { PRICING_STYLES, STARTING_RETAIL_PRICES } from "../apps/web/app/data/pricing";

function config(styleId: string, pageCount: number) {
  return { locale: "ru", occasion: "birthday", styleId, pageCount, productKind: "DIGITAL" as const };
}

describe.each(BOOK_STYLE_RULE_LIST)("$id: общие диапазоны", ({ id, minPages, maxPages, pageStep, defaultPageCount }) => {
  it("принимает тестовый объём 2 страницы", () => {
    expect(getAllowedPages(id)).toContain(2);
    expect(isAllowedPageCount(id, 2)).toBe(true);
    expect(() => validateConfig(config(id, 2))).not.toThrow();
    expect(checkOrderConfiguration({ status: "DRAFT", ...config(id, 2) })).toEqual({
      ok: true,
      styleId: id,
      pageCount: 2,
      productKind: "DIGITAL",
    });
    expect(isAllowedPageCount(id, 1)).toBe(false);
    expect(isAllowedPageCount(id, 3)).toBe(false);
  });

  it(`принимает ${minPages}, ${maxPages} и default ${defaultPageCount}`, () => {
    expect(getAllowedPages(id)[0]).toBe(2);
    expect(getAllowedPages(id)[1]).toBe(minPages);
    expect(getAllowedPages(id).at(-1)).toBe(maxPages);
    expect(getDefaultPageCount(id)).toBe(defaultPageCount);
    for (const pageCount of [minPages, maxPages, defaultPageCount]) {
      expect(isAllowedPageCount(id, pageCount)).toBe(true);
      expect(() => validateConfig(config(id, pageCount))).not.toThrow();
    }
  });

  it(`отклоняет ${minPages - pageStep} и ${maxPages + pageStep}`, () => {
    expect(isAllowedPageCount(id, minPages - pageStep)).toBe(false);
    expect(isAllowedPageCount(id, maxPages + pageStep)).toBe(false);
    expect(() => validateConfig(config(id, minPages - pageStep))).toThrow("pageCount not allowed");
    expect(() => validateConfig(config(id, maxPages + pageStep))).toThrow("pageCount not allowed");
  });

  it("сохраняет существующий шаг и отклоняет дробные значения", () => {
    expect(getAllowedPages(id)[2]).toBe(minPages + pageStep);
    expect(isAllowedPageCount(id, minPages + 1)).toBe(false);
    expect(isAllowedPageCount(id, minPages + 0.5)).toBe(false);
    expect(() => validateConfig(config(id, minPages + 0.5))).toThrow();
  });

  it("отклоняет NaN, Infinity и отрицательные значения", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -minPages]) {
      expect(isAllowedPageCount(id, value)).toBe(false);
      expect(() => validateConfig(config(id, value))).toThrow();
    }
  });
});

describe("строки query и единый источник", () => {
  it("преобразует только числовые строки и не теряет дробную часть", () => {
    expect(parsePageCount("20")).toBe(20);
    expect(parsePageCount("20.0")).toBe(20);
    expect(parsePageCount("20.5")).toBe(20.5);
    for (const value of ["", "abc", "NaN", "Infinity", "0x14", "2e1", [], null, undefined]) {
      expect(parsePageCount(value)).toBeNull();
    }
    expect(isAllowedPageCount("superhero", parsePageCount("20"))).toBe(true);
    expect(isAllowedPageCount("superhero", parsePageCount("20.5"))).toBe(false);
  });

  it("неизвестный стиль не получает чужой диапазон", () => {
    expect(getAllowedPages("unknown")).toEqual([]);
    expect(getDefaultPageCount("unknown")).toBeNull();
    expect(isAllowedPageCount("unknown", 20)).toBe(false);
    expect(() => validateConfig(config("unknown", 20))).toThrow("unknown style");
  });

  it("frontend pricing использует те же значения, что сервер", () => {
    expect(PRICING_STYLES.map((style) => ({ id: style.id, pages: [...style.pages] }))).toEqual(
      BOOK_STYLE_RULE_LIST.map((style) => ({ id: style.id, pages: getAllowedPages(style.id) })),
    );
  });

  it("стартовые цены не изменились", () => {
    expect(STARTING_RETAIL_PRICES).toEqual({ digital: 1199, print: 3000 });
  });
});

describe("проверка конфигурации перед будущим оформлением", () => {
  const valid: OrderConfigurationInput = {
    status: "DRAFT",
    locale: "ru",
    occasion: "birthday",
    styleId: "manga",
    pageCount: 100,
    productKind: "DIGITAL",
  };

  it("принимает DRAFT и PREVIEW_READY с валидной конфигурацией", () => {
    expect(checkOrderConfiguration(valid)).toEqual({ ok: true, styleId: "manga", pageCount: 100, productKind: "DIGITAL" });
    expect(checkOrderConfiguration({ ...valid, status: "PREVIEW_READY" }).ok).toBe(true);
  });

  it("отличает отсутствующие данные и недопустимый объём", () => {
    expect(checkOrderConfiguration({ ...valid, pageCount: null })).toEqual({ ok: false, reason: "MISSING_REQUIRED" });
    expect(checkOrderConfiguration({ ...valid, occasion: "" })).toEqual({ ok: false, reason: "MISSING_REQUIRED" });
    expect(checkOrderConfiguration({ ...valid, pageCount: 25 })).toEqual({ ok: false, reason: "INVALID_PAGE_COUNT" });
    expect(checkOrderConfiguration({ ...valid, pageCount: 100.5 })).toEqual({ ok: false, reason: "INVALID_PAGE_COUNT" });
  });

  it("отличает неизвестные стиль, повод и формат", () => {
    expect(checkOrderConfiguration({ ...valid, styleId: "old-style" })).toEqual({ ok: false, reason: "UNKNOWN_STYLE" });
    expect(checkOrderConfiguration({ ...valid, occasion: "old-occasion" })).toEqual({ ok: false, reason: "UNKNOWN_OCCASION" });
    expect(checkOrderConfiguration({ ...valid, locale: "fr" })).toEqual({ ok: false, reason: "INVALID_LOCALE" });
    expect(checkOrderConfiguration({ ...valid, productKind: "PDF" })).toEqual({ ok: false, reason: "INVALID_FORMAT" });
  });

  it("запрещает print для EN/ZH и разрешает для RU", () => {
    expect(checkOrderConfiguration({ ...valid, locale: "en", productKind: "PRINT" })).toEqual({ ok: false, reason: "REGION_FORMAT_FORBIDDEN" });
    expect(checkOrderConfiguration({ ...valid, locale: "zh", productKind: "PRINT" })).toEqual({ ok: false, reason: "REGION_FORMAT_FORBIDDEN" });
    expect(checkOrderConfiguration({ ...valid, productKind: "PRINT" }).ok).toBe(true);
  });

  it("отклоняет статусы, для которых новое оформление недопустимо", () => {
    for (const status of ["PREVIEW_QUEUED", "PAYMENT_PENDING", "PAID", "READY", "FAILED"]) {
      expect(checkOrderConfiguration({ ...valid, status })).toEqual({ ok: false, reason: "INVALID_STATUS" });
    }
  });
});
