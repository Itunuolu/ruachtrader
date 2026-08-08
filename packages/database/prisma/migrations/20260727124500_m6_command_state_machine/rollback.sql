-- This rollback restores the pre-M6 schema. Statuses that did not exist before
-- M6 are conservatively mapped to FAILED, and the removed polledAt values cannot
-- be reconstructed.

DROP TABLE IF EXISTS "deployment_events";

DROP INDEX IF EXISTS "deployment_commands_idempotencyScope_idempotencyKeyHash_idx";
ALTER TABLE "deployment_commands"
  DROP CONSTRAINT IF EXISTS "deployment_commands_terminalInstanceId_fkey",
  DROP CONSTRAINT IF EXISTS "deployment_commands_idempotencyKeyHash_key";

ALTER TABLE "deployment_commands"
  RENAME COLUMN "idempotencyKeyHash" TO "idempotencyKey";
CREATE UNIQUE INDEX "deployment_commands_idempotencyKey_key"
  ON "deployment_commands"("idempotencyKey");

ALTER TABLE "deployment_commands"
  DROP COLUMN IF EXISTS "terminalInstanceId",
  DROP COLUMN IF EXISTS "actorType",
  DROP COLUMN IF EXISTS "actorUserId",
  DROP COLUMN IF EXISTS "payloadSchemaVersion",
  DROP COLUMN IF EXISTS "idempotencyScope",
  DROP COLUMN IF EXISTS "signatureAlgorithm",
  DROP COLUMN IF EXISTS "signingKeyId",
  DROP COLUMN IF EXISTS "nonce",
  DROP COLUMN IF EXISTS "controlPlaneEpoch",
  DROP COLUMN IF EXISTS "safetyEpoch",
  DROP COLUMN IF EXISTS "executionFence",
  DROP COLUMN IF EXISTS "brokerEffectIntentDigest",
  DROP COLUMN IF EXISTS "notBefore",
  DROP COLUMN IF EXISTS "claimOwnerId",
  DROP COLUMN IF EXISTS "claimLeaseExpiresAt",
  DROP COLUMN IF EXISTS "claimedAt",
  DROP COLUMN IF EXISTS "executingAt",
  DROP COLUMN IF EXISTS "outcomeUnknownAt",
  DROP COLUMN IF EXISTS "resultSafe",
  DROP COLUMN IF EXISTS "resultDigest",
  DROP COLUMN IF EXISTS "attemptCount",
  DROP COLUMN IF EXISTS "correlationId",
  ADD COLUMN "polledAt" TIMESTAMP(3);

DROP TYPE IF EXISTS "CommandStatus_old";
CREATE TYPE "CommandStatus_old" AS ENUM (
  'PENDING',
  'SIGNED',
  'DELIVERED',
  'ACCEPTED',
  'COMPLETED',
  'FAILED',
  'EXPIRED'
);

ALTER TABLE "deployment_commands" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "deployment_commands" ALTER COLUMN "status" TYPE "CommandStatus_old" USING (
  CASE "status"::text
    WHEN 'CREATED' THEN 'PENDING'::"CommandStatus_old"
    WHEN 'QUEUED' THEN 'SIGNED'::"CommandStatus_old"
    WHEN 'CLAIMED' THEN 'DELIVERED'::"CommandStatus_old"
    WHEN 'EXECUTING' THEN 'ACCEPTED'::"CommandStatus_old"
    WHEN 'SUCCEEDED' THEN 'COMPLETED'::"CommandStatus_old"
    WHEN 'EXPIRED' THEN 'EXPIRED'::"CommandStatus_old"
    ELSE 'FAILED'::"CommandStatus_old"
  END
);
DROP TYPE "CommandStatus";
ALTER TYPE "CommandStatus_old" RENAME TO "CommandStatus";
ALTER TABLE "deployment_commands"
  ALTER COLUMN "status" SET DEFAULT 'PENDING'::"CommandStatus";
