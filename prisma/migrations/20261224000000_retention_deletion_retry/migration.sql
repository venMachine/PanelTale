ALTER TABLE "RetentionDeletion"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "RetentionDeletion_nextAttemptAt_idx" ON "RetentionDeletion"("nextAttemptAt");
