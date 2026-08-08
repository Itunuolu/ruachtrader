CREATE TYPE "DemoVerificationStatus" AS ENUM (
    'PENDING',
    'VERIFYING',
    'VERIFIED_DEMO',
    'REJECTED',
    'STALE'
);

CREATE TYPE "DemoVerificationChallengeStatus" AS ENUM (
    'PENDING',
    'VERIFIED',
    'REJECTED',
    'EXPIRED'
);

CREATE TYPE "DemoAttestationSource" AS ENUM (
    'ASSIGNED_TERMINAL',
    'INDEPENDENT_VERIFIER'
);

ALTER TABLE "trading_accounts"
    ADD COLUMN "verificationStatus" "DemoVerificationStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "verifiedTradeMode" TEXT,
    ADD COLUMN "verifiedAccountMode" TEXT,
    ADD COLUMN "verifiedCurrency" TEXT,
    ADD COLUMN "assignedTerminalAttestationDigest" TEXT,
    ADD COLUMN "independentAttestationDigest" TEXT,
    ADD COLUMN "verifiedAt" TIMESTAMP(3),
    ADD COLUMN "lastAttestedAt" TIMESTAMP(3),
    ADD COLUMN "rejectedReasonCode" TEXT;

CREATE TABLE "demo_verification_challenges" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "terminalInstanceId" UUID NOT NULL,
    "assignedHostId" UUID NOT NULL,
    "requestedBy" UUID NOT NULL,
    "status" "DemoVerificationChallengeStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKeyHash" TEXT NOT NULL,
    "challengeNonce" TEXT NOT NULL,
    "telemetrySequence" INTEGER,
    "telemetryDigest" TEXT,
    "independentVerifierId" UUID,
    "independentVerifierHostId" UUID,
    "claimedAt" TIMESTAMP(3),
    "credentialDisclosedAt" TIMESTAMP(3),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "rejectedReasonCode" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "demo_verification_challenges_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "demo_attestations" (
    "id" UUID NOT NULL,
    "challengeId" UUID NOT NULL,
    "sourceType" "DemoAttestationSource" NOT NULL,
    "sourceId" UUID NOT NULL,
    "sourceHostId" UUID NOT NULL,
    "serverName" TEXT NOT NULL,
    "brokerName" TEXT NOT NULL,
    "accountLoginDigest" TEXT NOT NULL,
    "environmentType" TEXT NOT NULL,
    "tradeMode" TEXT NOT NULL,
    "accountMode" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "capabilityProfile" TEXT NOT NULL,
    "connected" BOOLEAN NOT NULL,
    "telemetrySequence" INTEGER NOT NULL,
    "telemetryDigest" TEXT NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payloadDigest" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "demo_attestations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "demo_verification_challenges_idempotencyKeyHash_key"
    ON "demo_verification_challenges"("idempotencyKeyHash");
CREATE UNIQUE INDEX "demo_verification_challenges_challengeNonce_key"
    ON "demo_verification_challenges"("challengeNonce");
CREATE INDEX "demo_verification_challenges_accountId_status_idx"
    ON "demo_verification_challenges"("accountId", "status");
CREATE INDEX "demo_verification_challenges_deploymentId_status_idx"
    ON "demo_verification_challenges"("deploymentId", "status");
CREATE INDEX "demo_verification_challenges_terminalInstanceId_status_idx"
    ON "demo_verification_challenges"("terminalInstanceId", "status");
CREATE INDEX "demo_verification_challenges_expiresAt_status_idx"
    ON "demo_verification_challenges"("expiresAt", "status");
CREATE UNIQUE INDEX "demo_verification_challenges_one_pending_per_account"
    ON "demo_verification_challenges"("accountId")
    WHERE "status" = 'PENDING';

CREATE UNIQUE INDEX "demo_attestations_challengeId_sourceType_key"
    ON "demo_attestations"("challengeId", "sourceType");
CREATE INDEX "demo_attestations_sourceHostId_observedAt_idx"
    ON "demo_attestations"("sourceHostId", "observedAt" DESC);
CREATE INDEX "demo_attestations_payloadDigest_idx"
    ON "demo_attestations"("payloadDigest");

ALTER TABLE "demo_verification_challenges"
    ADD CONSTRAINT "demo_verification_challenges_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "trading_accounts"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "demo_verification_challenges"
    ADD CONSTRAINT "demo_verification_challenges_deploymentId_fkey"
    FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "demo_verification_challenges"
    ADD CONSTRAINT "demo_verification_challenges_terminalInstanceId_fkey"
    FOREIGN KEY ("terminalInstanceId") REFERENCES "terminal_instances"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "demo_verification_challenges"
    ADD CONSTRAINT "demo_verification_challenges_requestedBy_fkey"
    FOREIGN KEY ("requestedBy") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "demo_attestations"
    ADD CONSTRAINT "demo_attestations_challengeId_fkey"
    FOREIGN KEY ("challengeId") REFERENCES "demo_verification_challenges"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
