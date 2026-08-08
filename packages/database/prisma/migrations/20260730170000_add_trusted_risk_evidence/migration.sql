-- M7-B binds risk decisions to authenticated snapshots and durable containment.
ALTER TYPE "DeploymentStatus" ADD VALUE IF NOT EXISTS 'QUARANTINED';
ALTER TYPE "RiskActionType" ADD VALUE IF NOT EXISTS 'CANCEL_PENDING_ORDERS';

ALTER TABLE "terminal_instances"
  ADD COLUMN "lastPassedRiskEvaluationAt" TIMESTAMP(3),
  ADD COLUMN "lastPassedRiskEvaluationId" UUID,
  ADD COLUMN "lastPassedRiskSnapshotDigest" TEXT,
  ADD COLUMN "lastPassedRiskPolicyVersion" INTEGER;

ALTER TABLE "terminal_instances"
  ADD CONSTRAINT "terminal_instances_passed_risk_evidence_check"
  CHECK (
    (
      "lastPassedRiskEvaluationAt" IS NULL
      AND "lastPassedRiskEvaluationId" IS NULL
      AND "lastPassedRiskSnapshotDigest" IS NULL
      AND "lastPassedRiskPolicyVersion" IS NULL
    )
    OR
    (
      "lastPassedRiskEvaluationAt" IS NOT NULL
      AND "lastPassedRiskEvaluationId" IS NOT NULL
      AND "lastPassedRiskSnapshotDigest" ~ '^[0-9a-f]{64}$'
      AND "lastPassedRiskPolicyVersion" > 0
    )
  );

ALTER TABLE "risk_policies"
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "maxPendingOrderCount" INTEGER,
  ADD COLUMN "maxPendingOrderVolume" DECIMAL(20,6),
  ALTER COLUMN "terminalOfflineThreshold" SET DEFAULT 15,
  ALTER COLUMN "evaluationIntervalSec" SET DEFAULT 5;

ALTER TABLE "risk_policies"
  ADD CONSTRAINT "risk_policies_currency_check"
  CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z0-9]{3,8}$');

ALTER TABLE "risk_evaluations"
  ADD COLUMN "deploymentId" UUID,
  ADD COLUMN "accountSnapshotId" UUID,
  ADD COLUMN "snapshotSequence" INTEGER,
  ADD COLUMN "snapshotPayloadDigest" TEXT,
  ADD COLUMN "policyVersion" INTEGER,
  ADD COLUMN "evidenceKey" TEXT,
  ADD COLUMN "inputTrusted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "pendingOrderCount" INTEGER,
  ADD COLUMN "pendingOrderVolume" DECIMAL(20,6);

ALTER TABLE "risk_evaluations"
  ADD CONSTRAINT "risk_evaluations_currency_check"
  CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z0-9]{3,8}$');

UPDATE "risk_evaluations" AS evaluation
SET
  "deploymentId" = policy."deploymentId",
  "policyVersion" = policy."version",
  "evidenceKey" = 'legacy:' || evaluation."id"::text
FROM "risk_policies" AS policy
WHERE policy."id" = evaluation."policyId";

ALTER TABLE "risk_evaluations"
  ALTER COLUMN "deploymentId" SET NOT NULL,
  ALTER COLUMN "policyVersion" SET NOT NULL,
  ALTER COLUMN "evidenceKey" SET NOT NULL;

ALTER TABLE "risk_evaluations"
  ADD CONSTRAINT "risk_evaluations_trusted_snapshot_check"
  CHECK (
    (
      "inputTrusted" = false
      AND "accountSnapshotId" IS NULL
      AND "snapshotSequence" IS NULL
      AND "snapshotPayloadDigest" IS NULL
    )
    OR
    (
      "inputTrusted" = true
      AND "accountSnapshotId" IS NOT NULL
      AND "snapshotSequence" > 0
      AND "snapshotPayloadDigest" ~ '^[0-9a-f]{64}$'
    )
  );

ALTER TABLE "risk_incidents"
  ADD COLUMN "accountSnapshotId" UUID;

CREATE UNIQUE INDEX "risk_evaluations_evidenceKey_key"
  ON "risk_evaluations"("evidenceKey");

CREATE INDEX "risk_evaluations_deploymentId_evaluatedAt_idx"
  ON "risk_evaluations"("deploymentId", "evaluatedAt" DESC);

CREATE INDEX "risk_evaluations_accountSnapshotId_idx"
  ON "risk_evaluations"("accountSnapshotId");
