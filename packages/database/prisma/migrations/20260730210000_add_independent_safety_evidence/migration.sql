-- M7-C1 persists signed independent host-guard evidence bound to current telemetry.
ALTER TABLE "terminal_instances"
  ADD COLUMN "lastSafetyEvidenceAt" TIMESTAMP(3),
  ADD COLUMN "lastSafetyEvidenceId" UUID,
  ADD COLUMN "lastSafetyEvidenceSequence" INTEGER,
  ADD COLUMN "lastSafetyTelemetryDigest" TEXT,
  ADD COLUMN "lastSafetyManifestDigest" TEXT,
  ADD COLUMN "lastSafetyEpoch" INTEGER,
  ADD COLUMN "lastSafetyEvidenceStatus" TEXT;

ALTER TABLE "terminal_instances"
  ADD CONSTRAINT "terminal_instances_safety_evidence_check"
  CHECK (
    (
      "lastSafetyEvidenceAt" IS NULL
      AND "lastSafetyEvidenceId" IS NULL
      AND "lastSafetyEvidenceSequence" IS NULL
      AND "lastSafetyTelemetryDigest" IS NULL
      AND "lastSafetyManifestDigest" IS NULL
      AND "lastSafetyEpoch" IS NULL
      AND "lastSafetyEvidenceStatus" IS NULL
    )
    OR
    (
      "lastSafetyEvidenceAt" IS NOT NULL
      AND "lastSafetyEvidenceId" IS NOT NULL
      AND "lastSafetyEvidenceSequence" > 0
      AND "lastSafetyTelemetryDigest" ~ '^[0-9a-f]{64}$'
      AND "lastSafetyManifestDigest" ~ '^[0-9a-f]{64}$'
      AND "lastSafetyEpoch" >= 0
      AND "lastSafetyEvidenceStatus" IN ('HEALTHY', 'CONTAINED', 'UNSAFE')
    )
  );

CREATE TABLE "safety_guard_evidence" (
  "id" UUID NOT NULL,
  "hostId" UUID NOT NULL,
  "terminalInstanceId" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "runtimeManifestDigest" TEXT NOT NULL,
  "safetyEpoch" INTEGER NOT NULL,
  "telemetrySequence" INTEGER NOT NULL,
  "telemetryDigest" TEXT NOT NULL,
  "evidenceSequence" INTEGER NOT NULL,
  "guardStatus" TEXT NOT NULL,
  "runtimeState" TEXT NOT NULL,
  "automatedTradingDisabled" BOOLEAN NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "validUntil" TIMESTAMP(3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payloadDigest" TEXT NOT NULL,
  "signature" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "safety_guard_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safety_guard_evidence_payload_check" CHECK (
    "runtimeManifestDigest" ~ '^[0-9a-f]{64}$'
    AND "safetyEpoch" >= 0
    AND "telemetrySequence" > 0
    AND "telemetryDigest" ~ '^[0-9a-f]{64}$'
    AND "evidenceSequence" > 0
    AND "guardStatus" IN ('HEALTHY', 'CONTAINED', 'UNSAFE')
    AND "runtimeState" IN ('STOPPED', 'RUNNING', 'UNKNOWN')
    AND "reasonCode" ~ '^[A-Z][A-Z0-9_]{2,63}$'
    AND "validUntil" > "observedAt"
    AND "validUntil" <= "observedAt" + INTERVAL '15 seconds'
    AND "payloadDigest" ~ '^[0-9a-f]{64}$'
    AND "signature" ~ '^[0-9a-f]{64}$'
  )
);

CREATE UNIQUE INDEX "safety_guard_evidence_deploymentId_evidenceSequence_key"
  ON "safety_guard_evidence"("deploymentId", "evidenceSequence");
CREATE INDEX "safety_guard_evidence_terminalInstanceId_observedAt_idx"
  ON "safety_guard_evidence"("terminalInstanceId", "observedAt" DESC);
CREATE INDEX "safety_guard_evidence_hostId_observedAt_idx"
  ON "safety_guard_evidence"("hostId", "observedAt" DESC);
CREATE INDEX "safety_guard_evidence_payloadDigest_idx"
  ON "safety_guard_evidence"("payloadDigest");

ALTER TABLE "safety_guard_evidence"
  ADD CONSTRAINT "safety_guard_evidence_hostId_fkey"
  FOREIGN KEY ("hostId") REFERENCES "terminal_hosts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safety_guard_evidence"
  ADD CONSTRAINT "safety_guard_evidence_terminalInstanceId_fkey"
  FOREIGN KEY ("terminalInstanceId") REFERENCES "terminal_instances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "safety_guard_evidence"
  ADD CONSTRAINT "safety_guard_evidence_deploymentId_fkey"
  FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
