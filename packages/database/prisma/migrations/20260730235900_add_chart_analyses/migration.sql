CREATE TYPE "ChartAnalysisStatus" AS ENUM (
  'PENDING',
  'ANALYZING',
  'COMPLETED',
  'FAILED',
  'REJECTED'
);

CREATE TYPE "ChartSignal" AS ENUM ('BUY', 'SELL', 'WAIT');

CREATE TABLE "chart_analyses" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "originalFilename" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "declaredFileSizeBytes" INTEGER NOT NULL,
  "fileSizeBytes" INTEGER,
  "mimeType" TEXT NOT NULL,
  "sha256" TEXT,
  "status" "ChartAnalysisStatus" NOT NULL DEFAULT 'PENDING',
  "schemaVersion" TEXT,
  "model" TEXT,
  "providerResponseId" TEXT,
  "isForexChart" BOOLEAN,
  "instrument" TEXT,
  "timeframe" TEXT,
  "signal" "ChartSignal",
  "confidence" INTEGER,
  "summary" TEXT,
  "result" JSONB,
  "failureCode" TEXT,
  "analyzedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT "chart_analyses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chart_analyses_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "chart_analyses_declared_size_check"
    CHECK ("declaredFileSizeBytes" > 0 AND "declaredFileSizeBytes" <= 10485760),
  CONSTRAINT "chart_analyses_actual_size_check"
    CHECK ("fileSizeBytes" IS NULL OR ("fileSizeBytes" > 0 AND "fileSizeBytes" <= 10485760)),
  CONSTRAINT "chart_analyses_confidence_check"
    CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 100))
);

CREATE UNIQUE INDEX "chart_analyses_storageKey_key"
  ON "chart_analyses"("storageKey");

CREATE INDEX "chart_analyses_userId_createdAt_idx"
  ON "chart_analyses"("userId", "createdAt" DESC);

CREATE INDEX "chart_analyses_userId_status_idx"
  ON "chart_analyses"("userId", "status");

CREATE INDEX "chart_analyses_sha256_idx"
  ON "chart_analyses"("sha256");
