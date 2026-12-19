import { isAllowedPageCount, isComicStyleId, type ComicStyleId } from "../config/book";
import { OCCASIONS } from "../occasions";

const OCCASION_IDS = new Set(OCCASIONS.map((occasion) => occasion.id));
const CHECKOUT_STATUSES = new Set(["DRAFT", "PREVIEW_READY"]);

export type OrderConfigurationInput = {
  status?: string | null;
  locale?: string | null;
  occasion?: string | null;
  styleId?: string | null;
  pageCount?: number | null;
  productKind?: string | null;
};

export type OrderConfigurationFailure =
  | "MISSING_REQUIRED"
  | "INVALID_STATUS"
  | "UNKNOWN_OCCASION"
  | "INVALID_LOCALE"
  | "UNKNOWN_STYLE"
  | "INVALID_PAGE_COUNT"
  | "INVALID_FORMAT"
  | "REGION_FORMAT_FORBIDDEN";

export type OrderConfigurationCheck =
  | { ok: true; styleId: ComicStyleId; pageCount: number; productKind: "DIGITAL" | "PRINT" }
  | { ok: false; reason: OrderConfigurationFailure };

export function checkOrderConfiguration(input: OrderConfigurationInput): OrderConfigurationCheck {
  if (!input.status) return { ok: false, reason: "MISSING_REQUIRED" };
  if (!CHECKOUT_STATUSES.has(input.status)) return { ok: false, reason: "INVALID_STATUS" };
  if (!input.locale || !input.occasion || !input.styleId || input.pageCount === null || input.pageCount === undefined || !input.productKind) {
    return { ok: false, reason: "MISSING_REQUIRED" };
  }
  if (!OCCASION_IDS.has(input.occasion)) return { ok: false, reason: "UNKNOWN_OCCASION" };
  if (!["ru", "en", "zh"].includes(input.locale)) return { ok: false, reason: "INVALID_LOCALE" };
  if (!isComicStyleId(input.styleId)) return { ok: false, reason: "UNKNOWN_STYLE" };
  if (!isAllowedPageCount(input.styleId, input.pageCount)) return { ok: false, reason: "INVALID_PAGE_COUNT" };
  if (input.productKind !== "DIGITAL" && input.productKind !== "PRINT") return { ok: false, reason: "INVALID_FORMAT" };
  if (input.productKind === "PRINT" && input.locale !== "ru") return { ok: false, reason: "REGION_FORMAT_FORBIDDEN" };
  return { ok: true, styleId: input.styleId, pageCount: input.pageCount, productKind: input.productKind };
}
