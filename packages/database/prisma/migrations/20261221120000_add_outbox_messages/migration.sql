-- Delivery records for committed domain actions (data-model.md section 5).
-- A row is written in the same transaction as the action it announces and is
-- published to BullMQ by the API or by the worker's outbox relay until the
-- queue accepts the job. Redis carries delivery only; this table is the record.
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PUBLISHING', 'PUBLISHED');

CREATE TABLE "outbox_messages" (
  "id" UUID NOT NULL,
  "aggregateType" TEXT NOT NULL,
  "aggregateId" TEXT NOT NULL,
  "aggregateVersion" INTEGER NOT NULL,
  "eventType" TEXT NOT NULL,
  "queueName" TEXT NOT NULL,
  "jobName" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "jobOptions" JSONB NOT NULL,
  "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),

  CONSTRAINT "outbox_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "outbox_messages_jobId_key" ON "outbox_messages"("jobId");

CREATE INDEX "outbox_messages_status_availableAt_idx" ON "outbox_messages"("status", "availableAt");

CREATE INDEX "outbox_messages_aggregateType_aggregateId_idx" ON "outbox_messages"("aggregateType", "aggregateId");
