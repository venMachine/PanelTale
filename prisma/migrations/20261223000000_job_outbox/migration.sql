-- Durable story/cover queue delivery. Consumers remain idempotent: delivery is at-least-once.
CREATE TABLE "JobOutbox" (
    "id" TEXT NOT NULL,
    "queue" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "singletonKey" TEXT,
    "retryLimit" INTEGER NOT NULL DEFAULT 0,
    "expireInSeconds" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "jobId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "JobOutbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "JobOutbox_status_createdAt_idx" ON "JobOutbox"("status", "createdAt");
