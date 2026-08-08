-- Create new enum type
DROP TYPE IF EXISTS "CommandStatus_new";
CREATE TYPE "CommandStatus_new" AS ENUM ('CREATED', 'QUEUED', 'CLAIMED', 'EXECUTING', 'OUTCOME_UNKNOWN', 'RECONCILING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED');

-- Migrate existing records: PENDING→CREATED, SIGNED→QUEUED, DELIVERED→CLAIMED, ACCEPTED→EXECUTING, COMPLETED→SUCCEEDED
ALTER TABLE "deployment_commands" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "deployment_commands" ALTER COLUMN "status" TYPE "CommandStatus_new" USING (
  CASE "status"::text
    WHEN 'PENDING' THEN 'CREATED'::"CommandStatus_new"
    WHEN 'SIGNED' THEN 'QUEUED'::"CommandStatus_new"
    WHEN 'DELIVERED' THEN 'CLAIMED'::"CommandStatus_new"
    WHEN 'ACCEPTED' THEN 'EXECUTING'::"CommandStatus_new"
    WHEN 'COMPLETED' THEN 'SUCCEEDED'::"CommandStatus_new"
    WHEN 'EXPIRED' THEN 'EXPIRED'::"CommandStatus_new"
    ELSE 'FAILED'::"CommandStatus_new"
  END
);

DROP TYPE "CommandStatus";
ALTER TYPE "CommandStatus_new" RENAME TO "CommandStatus";
ALTER TABLE "deployment_commands" ALTER COLUMN "status" SET DEFAULT 'CREATED'::"CommandStatus";

-- Add new columns to deployment_commands
ALTER TABLE "deployment_commands"
  ADD COLUMN "terminalInstanceId" UUID,
  ADD COLUMN "actorType" TEXT,
  ADD COLUMN "actorUserId" UUID,
  ADD COLUMN "payloadSchemaVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "idempotencyScope" TEXT,
  ADD COLUMN "signatureAlgorithm" TEXT,
  ADD COLUMN "signingKeyId" TEXT,
  ADD COLUMN "nonce" TEXT,
  ADD COLUMN "controlPlaneEpoch" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "safetyEpoch" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "executionFence" INTEGER,
  ADD COLUMN "brokerEffectIntentDigest" TEXT,
  ADD COLUMN "notBefore" TIMESTAMP(3),
  ADD COLUMN "claimOwnerId" TEXT,
  ADD COLUMN "claimLeaseExpiresAt" TIMESTAMP(3),
  ADD COLUMN "claimedAt" TIMESTAMP(3),
  ADD COLUMN "executingAt" TIMESTAMP(3),
  ADD COLUMN "outcomeUnknownAt" TIMESTAMP(3),
  ADD COLUMN "resultSafe" TEXT,
  ADD COLUMN "resultDigest" TEXT,
  ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "correlationId" UUID;

-- Drop old columns
ALTER TABLE "deployment_commands" DROP COLUMN "polledAt";

-- Rename idempotencyKey to idempotencyKeyHash
DROP INDEX "deployment_commands_idempotencyKey_key";
ALTER TABLE "deployment_commands" RENAME COLUMN "idempotencyKey" TO "idempotencyKeyHash";
ALTER TABLE "deployment_commands" ADD CONSTRAINT "deployment_commands_idempotencyKeyHash_key" UNIQUE ("idempotencyKeyHash");

-- Add foreign keys
ALTER TABLE "deployment_commands" ADD CONSTRAINT "deployment_commands_terminalInstanceId_fkey"
  FOREIGN KEY ("terminalInstanceId") REFERENCES "terminal_instances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Create deployment_events table
CREATE TABLE "deployment_events" (
  "id" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "commandId" UUID,
  "terminalInstanceId" UUID,
  "eventType" TEXT NOT NULL,
  "sourceType" TEXT,
  "sourceId" TEXT,
  "sequence" INTEGER,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "correlationId" UUID,
  "safePayload" JSONB,
  "payloadDigest" TEXT,
  "signatureVerification" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "deployment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deployment_events_deploymentId_fkey"
    FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "deployment_events_commandId_fkey"
    FOREIGN KEY ("commandId") REFERENCES "deployment_commands"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "deployment_events_terminalInstanceId_fkey"
    FOREIGN KEY ("terminalInstanceId") REFERENCES "terminal_instances"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "deployment_events_deploymentId_createdAt_idx" ON "deployment_events"("deploymentId", "createdAt");
CREATE INDEX "deployment_events_commandId_idx" ON "deployment_events"("commandId");
CREATE INDEX "deployment_events_terminalInstanceId_sequence_idx" ON "deployment_events"("terminalInstanceId", "sequence");

-- Add indexes for new command columns
CREATE INDEX "deployment_commands_idempotencyScope_idempotencyKeyHash_idx" ON "deployment_commands"("idempotencyScope", "idempotencyKeyHash");
