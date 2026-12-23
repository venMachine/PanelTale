-- Post-commit storage deletion intents survive Order deletion and retry until removed.
CREATE TABLE "RetentionDeletion" (
  "key" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RetentionDeletion_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "RetentionDeletion_createdAt_idx" ON "RetentionDeletion"("createdAt");
