-- CreateTable
CREATE TABLE "StoryQuota" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoryQuota_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoryQuota_subject_createdAt_idx" ON "StoryQuota"("subject", "createdAt");
