-- CreateTable
CREATE TABLE "GuestDraftQuota" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestDraftQuota_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GuestDraftQuota_subject_createdAt_idx" ON "GuestDraftQuota"("subject", "createdAt");
