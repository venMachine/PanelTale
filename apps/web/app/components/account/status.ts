const PRINT_STATUSES = new Set(["SENT_TO_PRINT", "PRINTED", "SHIPPED"]);

export function accountStatusKey(status: string, previewStatus?: string, locale = "ru", revisionStatus?: string) {
  if (revisionStatus === "interrupted") return "statusInterrupted";
  if (status === "FAILED" || previewStatus === "error") return "statusError";
  if (status === "DRAFT") return "statusDraft";
  if (status === "PREVIEW_QUEUED") return "statusPreviewQueued";
  if (status === "PREVIEW_READY") return "statusPreviewReady";
  if (status === "PAYMENT_PENDING") return "statusPaymentPending";
  if (status === "PAID") return "statusPaid";
  if (status === "GENERATING") return "statusGenerating";
  if (status === "READY") return "statusReady";
  if (status === "DELIVERED") return locale === "ru" ? "statusDelivered" : "statusReady";
  if (locale !== "ru" && PRINT_STATUSES.has(status)) return "statusProgress";
  if (status === "SENT_TO_PRINT") return "statusSentToPrint";
  if (status === "PRINTED") return "statusPrinted";
  if (status === "SHIPPED") return "statusShipped";
  if (status === "CANCELLED") return "statusCancelled";
  if (status === "REFUNDED") return "statusRefunded";
  return "statusProgress";
}

export function accountStatusTone(status: string, previewStatus?: string, revisionStatus?: string) {
  if (revisionStatus === "interrupted") return "error";
  if (status === "FAILED" || previewStatus === "error") return "error";
  if (status === "READY" || status === "DELIVERED" || status === "PREVIEW_READY") return "ready";
  if (status === "DRAFT" || status === "CANCELLED" || status === "REFUNDED") return "draft";
  return "progress";
}
