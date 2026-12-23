-- Exact start of the READY retention window. Legacy rows intentionally stay NULL.
ALTER TABLE "Order" ADD COLUMN "readyAt" TIMESTAMP(3);

CREATE INDEX "Order_status_readyAt_idx" ON "Order"("status", "readyAt");
