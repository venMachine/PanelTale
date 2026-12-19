import { db } from "../db";
import { storage } from "../storage";

export class ComicCompletenessError extends Error {
  constructor(
    public code: string,
    public pageNumber?: number,
  ) {
    super(pageNumber === undefined ? code : `${code}: page ${pageNumber}`);
    this.name = "ComicCompletenessError";
  }
}

function revisionOf(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const meta = value as Record<string, unknown>;
  return { revision: meta.revision, pageNumber: meta.pageNumber };
}

async function pageFailure(orderId: string, revision: number, pageNumber: number, modelId: string) {
  const key = `orders/${orderId}/full/r${revision}/page-${pageNumber}.png`;
  const page = await db.page.findUnique({ where: { orderId_number: { orderId, number: pageNumber } } });
  if (!page?.renderKey || page.renderKey !== key) return pageNumber === 0 ? "missing_cover" : "missing_page";

  const generations = await db.generation.findMany({ where: { orderId, status: "SUCCEEDED" } });
  const matching = generations.filter((generation) => {
    const meta = revisionOf(generation.requestMeta);
    return meta?.revision === revision && meta.pageNumber === pageNumber;
  });
  if (!matching.length) return "wrong_revision";
  if (!matching.some((generation) => generation.model === modelId)) return "wrong_model";
  const image = await storage().get(key);
  if (!image?.length) return "missing_image";
  return null;
}

export async function isPageResultValid(orderId: string, revision: number, pageNumber: number, modelId: string) {
  return (await pageFailure(orderId, revision, pageNumber, modelId)) === null;
}

export async function assertComicRevisionComplete(orderId: string, revision: number) {
  const [order, revisionRow, pages] = await Promise.all([
    db.order.findUnique({ where: { id: orderId }, select: { pageCount: true } }),
    db.comicRevision.findUnique({ where: { orderId_revision: { orderId, revision } } }),
    db.page.findMany({ where: { orderId }, select: { number: true } }),
  ]);
  if (!order?.pageCount || !revisionRow) throw new ComicCompletenessError("incomplete_revision");
  const numbers = pages.map((page) => page.number);
  if (new Set(numbers).size !== numbers.length) throw new ComicCompletenessError("duplicate_page");

  for (let pageNumber = 0; pageNumber <= order.pageCount; pageNumber += 1) {
    const failure = await pageFailure(orderId, revision, pageNumber, revisionRow.modelId);
    if (failure) throw new ComicCompletenessError(failure, pageNumber);
  }
}
