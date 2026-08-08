CREATE TYPE "SafetyReconciliationStatus" AS ENUM (
  'PENDING',
  'ISSUED',
  'COMPLETED',
  'EXPIRED',
  'REJECTED'
);

CREATE TABLE "safety_reconciliations" (
  "id" UUID NOT NULL,
  "requestedIncidentId" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "terminalInstanceId" UUID NOT NULL,
  "hostId" UUID NOT NULL,
  "requestedBy" UUID NOT NULL,
  "status" "SafetyReconciliationStatus" NOT NULL DEFAULT 'PENDING',
  "idempotencyKeyHash" TEXT NOT NULL,
  "runtimeManifestDigest" TEXT NOT NULL,
  "safetyEpoch" INTEGER NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "requestExpiresAt" TIMESTAMP(3) NOT NULL,
  "telemetrySequence" INTEGER,
  "telemetryDigest" TEXT,
  "authorizationIssuedAt" TIMESTAMP(3),
  "authorizationExpiresAt" TIMESTAMP(3),
  "authorizationNonce" TEXT,
  "authorizationPayloadDigest" TEXT,
  "resultEvidenceId" UUID,
  "completedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT "safety_reconciliations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "safety_reconciliations_idempotencyKeyHash_key"
  ON "safety_reconciliations"("idempotencyKeyHash");
CREATE UNIQUE INDEX "safety_reconciliations_resultEvidenceId_key"
  ON "safety_reconciliations"("resultEvidenceId");
CREATE UNIQUE INDEX "safety_reconciliations_one_active_per_deployment"
  ON "safety_reconciliations"("deploymentId")
  WHERE "status" IN ('PENDING', 'ISSUED');
CREATE INDEX "safety_reconciliations_deploymentId_status_idx"
  ON "safety_reconciliations"("deploymentId", "status");
CREATE INDEX "safety_reconciliations_terminalInstanceId_status_idx"
  ON "safety_reconciliations"("terminalInstanceId", "status");
CREATE INDEX "safety_reconciliations_requestExpiresAt_status_idx"
  ON "safety_reconciliations"("requestExpiresAt", "status");

ALTER TABLE "safety_reconciliations"
  ADD CONSTRAINT "safety_reconciliations_requestedIncidentId_fkey"
  FOREIGN KEY ("requestedIncidentId") REFERENCES "risk_incidents"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safety_reconciliations"
  ADD CONSTRAINT "safety_reconciliations_deploymentId_fkey"
  FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "safety_reconciliations"
  ADD CONSTRAINT "safety_reconciliations_terminalInstanceId_fkey"
  FOREIGN KEY ("terminalInstanceId") REFERENCES "terminal_instances"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safety_reconciliations"
  ADD CONSTRAINT "safety_reconciliations_hostId_fkey"
  FOREIGN KEY ("hostId") REFERENCES "terminal_hosts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safety_reconciliations"
  ADD CONSTRAINT "safety_reconciliations_requestedBy_fkey"
  FOREIGN KEY ("requestedBy") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safety_reconciliations"
  ADD CONSTRAINT "safety_reconciliations_resultEvidenceId_fkey"
  FOREIGN KEY ("resultEvidenceId") REFERENCES "safety_guard_evidence"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
