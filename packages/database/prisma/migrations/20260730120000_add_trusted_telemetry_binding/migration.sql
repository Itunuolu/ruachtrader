-- Store only cryptographically authenticated, assignment-bound telemetry as activation evidence.
-- Snapshot tables were introduced in the Prisma model before a deployable migration
-- existed; create their compatibility baseline before adding the trusted envelope.
CREATE TABLE "account_snapshots" (
  "id" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "sequence" INTEGER NOT NULL DEFAULT 1,
  "balance" DECIMAL(20,6),
  "equity" DECIMAL(20,6),
  "margin" DECIMAL(20,6),
  "marginLevel" DECIMAL(20,6),
  "freeMargin" DECIMAL(20,6),
  "dailyLoss" DECIMAL(20,6),
  "dailyProfit" DECIMAL(20,6),
  "currentDrawdown" DECIMAL(20,6),
  "totalOpenVolume" DECIMAL(20,6),
  "positionCount" INTEGER,
  "pendingOrderCount" INTEGER,
  "isDemo" BOOLEAN NOT NULL DEFAULT true,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "account_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "account_snapshots_deploymentId_fkey"
    FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "position_snapshots" (
  "id" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "sequence" INTEGER NOT NULL DEFAULT 1,
  "symbol" TEXT NOT NULL,
  "volume" DECIMAL(20,6) NOT NULL,
  "priceOpen" DECIMAL(20,6) NOT NULL,
  "priceCurrent" DECIMAL(20,6),
  "profit" DECIMAL(20,6),
  "swap" DECIMAL(20,6),
  "type" TEXT NOT NULL,
  "comment" TEXT,
  "magic" INTEGER,
  "ticket" TEXT,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "position_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "position_snapshots_deploymentId_fkey"
    FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "order_snapshots" (
  "id" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "sequence" INTEGER NOT NULL DEFAULT 1,
  "symbol" TEXT NOT NULL,
  "volume" DECIMAL(20,6) NOT NULL,
  "priceOpen" DECIMAL(20,6) NOT NULL,
  "priceCurrent" DECIMAL(20,6),
  "stopLoss" DECIMAL(20,6),
  "takeProfit" DECIMAL(20,6),
  "type" TEXT NOT NULL,
  "comment" TEXT,
  "magic" INTEGER,
  "ticket" TEXT,
  "expiration" TIMESTAMP(3),
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_snapshots_deploymentId_fkey"
    FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "deal_snapshots" (
  "id" UUID NOT NULL,
  "deploymentId" UUID NOT NULL,
  "sequence" INTEGER NOT NULL DEFAULT 1,
  "symbol" TEXT NOT NULL,
  "volume" DECIMAL(20,6) NOT NULL,
  "price" DECIMAL(20,6) NOT NULL,
  "profit" DECIMAL(20,6),
  "swap" DECIMAL(20,6),
  "commission" DECIMAL(20,6),
  "type" TEXT NOT NULL,
  "entry" TEXT NOT NULL,
  "ticket" TEXT,
  "dealTicket" TEXT,
  "comment" TEXT,
  "magic" INTEGER,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "deal_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deal_snapshots_deploymentId_fkey"
    FOREIGN KEY ("deploymentId") REFERENCES "deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "account_snapshots_deploymentId_sequence_key"
  ON "account_snapshots"("deploymentId", "sequence");
CREATE INDEX "account_snapshots_deploymentId_capturedAt_idx"
  ON "account_snapshots"("deploymentId", "capturedAt" DESC);
CREATE INDEX "position_snapshots_deploymentId_capturedAt_idx"
  ON "position_snapshots"("deploymentId", "capturedAt" DESC);
CREATE INDEX "order_snapshots_deploymentId_capturedAt_idx"
  ON "order_snapshots"("deploymentId", "capturedAt" DESC);
CREATE INDEX "deal_snapshots_deploymentId_capturedAt_idx"
  ON "deal_snapshots"("deploymentId", "capturedAt" DESC);

ALTER TABLE "terminal_instances"
  ADD COLUMN "lastValidTelemetryAt" TIMESTAMP(3),
  ADD COLUMN "lastValidTelemetrySequence" INTEGER,
  ADD COLUMN "lastValidTelemetryDigest" TEXT;

ALTER TABLE "terminal_instances"
  ADD CONSTRAINT "terminal_instances_trusted_telemetry_check"
  CHECK (
    (
      "lastValidTelemetryAt" IS NULL
      AND "lastValidTelemetrySequence" IS NULL
      AND "lastValidTelemetryDigest" IS NULL
    )
    OR
    (
      "lastValidTelemetryAt" IS NOT NULL
      AND "lastValidTelemetrySequence" IS NOT NULL
      AND "lastValidTelemetrySequence" > 0
      AND "lastValidTelemetryDigest" ~ '^[0-9a-f]{64}$'
    )
  );

ALTER TABLE "account_snapshots"
  ADD COLUMN "terminalInstanceId" UUID,
  ADD COLUMN "schemaVersion" TEXT,
  ADD COLUMN "payloadDigest" TEXT,
  ADD COLUMN "accountMode" TEXT,
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "connected" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "tradeAllowed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "automatedTrading" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "account_snapshots"
  ADD CONSTRAINT "account_snapshots_trusted_envelope_check"
  CHECK (
    (
      "schemaVersion" IS NULL
      AND "payloadDigest" IS NULL
      AND "terminalInstanceId" IS NULL
    )
    OR
    (
      "schemaVersion" = 'RT-TELEMETRY-1'
      AND "payloadDigest" ~ '^[0-9a-f]{64}$'
      AND "terminalInstanceId" IS NOT NULL
      AND "accountMode" IN ('HEDGING', 'NETTING')
      AND "currency" ~ '^[A-Z0-9]{3,8}$'
    )
  );

CREATE INDEX "account_snapshots_terminalInstanceId_sequence_idx"
  ON "account_snapshots"("terminalInstanceId", "sequence" DESC);

CREATE INDEX "account_snapshots_payloadDigest_idx"
  ON "account_snapshots"("payloadDigest");
