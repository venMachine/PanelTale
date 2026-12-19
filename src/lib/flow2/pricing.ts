import { getRetailPrice, type BookFormat } from "../../../apps/web/app/data/pricing";
import { isComicStyleId, type ComicStyleId } from "../../config/book";

export interface OrderPricingInput {
  styleId: string;
  pageCount: number | null;
  productKind: string | null;
}

export interface OrderPrice {
  amountMinor: number;
  currency: "RUB";
}

export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PricingError";
  }
}

export function computeOrderPriceMinor(order: OrderPricingInput): OrderPrice {
  if (!order.pageCount || order.pageCount <= 0) {
    throw new PricingError("pageCount required");
  }
  if (!isComicStyleId(order.styleId)) {
    throw new PricingError("invalid styleId");
  }
  const format: BookFormat = order.productKind === "PRINT" ? "print" : "digital";
  const priceRub = getRetailPrice(order.styleId as ComicStyleId, order.pageCount, format);
  return { amountMinor: priceRub * 100, currency: "RUB" };
}
