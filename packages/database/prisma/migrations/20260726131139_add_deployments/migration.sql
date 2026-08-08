-- CreateEnum
CREATE TYPE "BrokerStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "TradingAccountStatus" AS ENUM ('PENDING', 'ACTIVE', 'ERROR', 'REMOVED');

-- CreateEnum
CREATE TYPE "EaArtifactStatus" AS ENUM ('PENDING', 'UPLOADING', 'SCANNING', 'READY', 'QUARANTINED', 'REJECTED', 'DELETED');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('PENDING', 'PROVISIONING', 'RUNNING', 'STOPPED', 'FAILED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "TerminalStatus" AS ENUM ('OFFLINE', 'ONLINE', 'RESTARTING');

-- CreateEnum
CREATE TYPE "EaRuntimeStatus" AS ENUM ('STOPPED', 'STARTING', 'RUNNING', 'DISABLED');

-- CreateEnum
CREATE TYPE "ArtifactScanResult" AS ENUM ('CLEAN', 'MALICIOUS', 'ERROR');

-- CreateEnum
CREATE TYPE "RiskPolicyStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "RiskSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "RiskIncidentStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'ESCALATED', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "RiskActionType" AS ENUM ('WARN', 'PAUSE_DEPLOYMENT', 'DISABLE_AUTOMATED_TRADING', 'CLOSE_POSITION', 'CLOSE_ALL', 'STOP_TERMINAL', 'QUARANTINE_DEPLOYMENT', 'NOTIFY_USER', 'NOTIFY_ADMIN');

-- CreateEnum
CREATE TYPE "RiskActionStatus" AS ENUM ('PENDING', 'EXECUTED', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('ACCOUNT_ADDED', 'EA_UPLOADED', 'SCAN_PASSED', 'SCAN_FAILED', 'DEPLOYMENT_PROVISIONED', 'EA_STARTED', 'EA_STOPPED', 'TERMINAL_RESTARTED', 'TERMINAL_OFFLINE', 'TERMINAL_RECOVERED', 'POSITION_OPENED', 'POSITION_CLOSED', 'RISK_WARNING', 'RISK_LIMIT_BREACHED', 'AUTOMATED_TRADING_DISABLED', 'CLOSE_ALL_REQUESTED', 'CLOSE_ALL_COMPLETED', 'DEPLOYMENT_QUARANTINED', 'CREDENTIAL_REPLACEMENT_REQUIRED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'PUSH', 'EMAIL');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED', 'SUPPRESSED', 'READ');

-- CreateEnum
CREATE TYPE "NotificationPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'CRITICAL');

-- CreateTable
CREATE TABLE "brokers" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "BrokerStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "brokers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "broker_servers" (
    "id" UUID NOT NULL,
    "brokerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "broker_servers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trading_accounts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "brokerServerId" UUID NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "accountLabel" TEXT,
    "status" "TradingAccountStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "trading_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trading_account_credentials" (
    "id" UUID NOT NULL,
    "tradingAccountId" UUID NOT NULL,
    "encryptedPassword" TEXT NOT NULL,
    "keyVersion" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL,
    "wrappedDataKey" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "trading_account_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trading_account_credential_access_grants" (
    "id" UUID NOT NULL,
    "credentialId" UUID NOT NULL,
    "terminalAgentId" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "trading_account_credential_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ea_artifacts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" TEXT,
    "fileSizeBytes" INTEGER,
    "mimeType" TEXT,
    "declarationAccepted" BOOLEAN NOT NULL DEFAULT false,
    "status" "EaArtifactStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ea_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ea_versions" (
    "id" UUID NOT NULL,
    "eaArtifactId" UUID NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ea_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ea_settings_artifacts" (
    "id" UUID NOT NULL,
    "eaArtifactId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" TEXT,
    "fileSizeBytes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ea_settings_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artifact_scans" (
    "id" UUID NOT NULL,
    "eaVersionId" UUID NOT NULL,
    "scannerName" TEXT NOT NULL,
    "result" "ArtifactScanResult",
    "evidence" JSONB,
    "scannedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artifact_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "artifactId" UUID NOT NULL,
    "versionId" UUID,
    "setFileName" TEXT,
    "symbol" TEXT NOT NULL DEFAULT 'EURUSD',
    "timeframe" TEXT NOT NULL DEFAULT 'H1',
    "status" "DeploymentStatus" NOT NULL DEFAULT 'PENDING',
    "riskPolicyId" UUID,
    "lastError" TEXT,
    "terminalStatus" "TerminalStatus",
    "eaStatus" "EaRuntimeStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "deployments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_policies" (
    "id" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "maxDailyLoss" DECIMAL(20,6),
    "maxAccountDrawdown" DECIMAL(20,6),
    "maxTotalOpenVolume" DECIMAL(20,6),
    "maxPositionCount" INTEGER,
    "equityFloor" DECIMAL(20,6),
    "marginLevelFloor" DECIMAL(20,6),
    "allowedSymbols" TEXT[],
    "terminalOfflineThreshold" INTEGER NOT NULL DEFAULT 120,
    "evaluationIntervalSec" INTEGER NOT NULL DEFAULT 60,
    "status" "RiskPolicyStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "risk_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_evaluations" (
    "id" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshotAge" INTEGER,
    "dailyLoss" DECIMAL(20,6),
    "currentDrawdown" DECIMAL(20,6),
    "totalOpenVolume" DECIMAL(20,6),
    "positionCount" INTEGER,
    "equity" DECIMAL(20,6),
    "marginLevel" DECIMAL(20,6),
    "balance" DECIMAL(20,6),
    "isStale" BOOLEAN NOT NULL DEFAULT false,
    "violations" JSONB,
    "passed" BOOLEAN NOT NULL,

    CONSTRAINT "risk_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_incidents" (
    "id" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "incidentType" TEXT NOT NULL,
    "severity" "RiskSeverity" NOT NULL DEFAULT 'HIGH',
    "status" "RiskIncidentStatus" NOT NULL DEFAULT 'OPEN',
    "message" TEXT NOT NULL,
    "details" JSONB,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedBy" UUID,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "risk_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_actions" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "actionType" "RiskActionType" NOT NULL,
    "status" "RiskActionStatus" NOT NULL DEFAULT 'PENDING',
    "targetId" TEXT,
    "result" JSONB,
    "executedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "inAppEnabled" BOOLEAN NOT NULL DEFAULT true,
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "quietHoursStart" VARCHAR(5),
    "quietHoursEnd" VARCHAR(5),
    "quietHoursEnabled" BOOLEAN NOT NULL DEFAULT false,
    "highSeverityBypassQuiet" BOOLEAN NOT NULL DEFAULT true,
    "dailyDigestEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_type_preferences" (
    "id" UUID NOT NULL,
    "preferenceId" UUID NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "notification_type_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "notificationType" "NotificationType" NOT NULL,
    "priority" "NotificationPriority" NOT NULL DEFAULT 'NORMAL',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "dedupKey" TEXT,
    "dedupExpiresAt" TIMESTAMP(3),
    "deepLink" TEXT,
    "metadataSafe" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "notificationId" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "suppressReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "brokers_name_key" ON "brokers"("name");

-- CreateIndex
CREATE UNIQUE INDEX "broker_servers_brokerId_name_key" ON "broker_servers"("brokerId", "name");

-- CreateIndex
CREATE INDEX "trading_accounts_userId_idx" ON "trading_accounts"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "trading_accounts_userId_accountNumber_key" ON "trading_accounts"("userId", "accountNumber");

-- CreateIndex
CREATE UNIQUE INDEX "trading_account_credentials_tradingAccountId_key" ON "trading_account_credentials"("tradingAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "trading_account_credential_access_grants_operationId_key" ON "trading_account_credential_access_grants"("operationId");

-- CreateIndex
CREATE INDEX "trading_account_credential_access_grants_terminalAgentId_idx" ON "trading_account_credential_access_grants"("terminalAgentId");

-- CreateIndex
CREATE INDEX "trading_account_credential_access_grants_credentialId_idx" ON "trading_account_credential_access_grants"("credentialId");

-- CreateIndex
CREATE UNIQUE INDEX "ea_artifacts_storageKey_key" ON "ea_artifacts"("storageKey");

-- CreateIndex
CREATE INDEX "ea_artifacts_userId_idx" ON "ea_artifacts"("userId");

-- CreateIndex
CREATE INDEX "ea_artifacts_sha256_idx" ON "ea_artifacts"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "ea_versions_storageKey_key" ON "ea_versions"("storageKey");

-- CreateIndex
CREATE INDEX "ea_versions_eaArtifactId_idx" ON "ea_versions"("eaArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "ea_settings_artifacts_eaArtifactId_key" ON "ea_settings_artifacts"("eaArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "ea_settings_artifacts_storageKey_key" ON "ea_settings_artifacts"("storageKey");

-- CreateIndex
CREATE INDEX "artifact_scans_eaVersionId_idx" ON "artifact_scans"("eaVersionId");

-- CreateIndex
CREATE INDEX "deployments_userId_idx" ON "deployments"("userId");

-- CreateIndex
CREATE INDEX "deployments_accountId_idx" ON "deployments"("accountId");

-- CreateIndex
CREATE INDEX "deployments_artifactId_idx" ON "deployments"("artifactId");

-- CreateIndex
CREATE UNIQUE INDEX "risk_policies_deploymentId_key" ON "risk_policies"("deploymentId");

-- CreateIndex
CREATE INDEX "risk_evaluations_policyId_evaluatedAt_idx" ON "risk_evaluations"("policyId", "evaluatedAt" DESC);

-- CreateIndex
CREATE INDEX "risk_incidents_policyId_status_idx" ON "risk_incidents"("policyId", "status");

-- CreateIndex
CREATE INDEX "risk_incidents_deploymentId_status_idx" ON "risk_incidents"("deploymentId", "status");

-- CreateIndex
CREATE INDEX "risk_incidents_severity_status_idx" ON "risk_incidents"("severity", "status");

-- CreateIndex
CREATE INDEX "risk_actions_incidentId_idx" ON "risk_actions"("incidentId");

-- CreateIndex
CREATE INDEX "risk_actions_actionType_status_idx" ON "risk_actions"("actionType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_userId_key" ON "notification_preferences"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_type_preferences_preferenceId_notificationType_key" ON "notification_type_preferences"("preferenceId", "notificationType", "channel");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "notification_dedup_idx" ON "notifications"("dedupKey");

-- CreateIndex
CREATE INDEX "notification_deliveries_notificationId_idx" ON "notification_deliveries"("notificationId");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_retryCount_idx" ON "notification_deliveries"("status", "retryCount");

-- AddForeignKey
ALTER TABLE "broker_servers" ADD CONSTRAINT "broker_servers_brokerId_fkey" FOREIGN KEY ("brokerId") REFERENCES "brokers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trading_accounts" ADD CONSTRAINT "trading_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trading_accounts" ADD CONSTRAINT "trading_accounts_brokerServerId_fkey" FOREIGN KEY ("brokerServerId") REFERENCES "broker_servers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trading_account_credentials" ADD CONSTRAINT "trading_account_credentials_tradingAccountId_fkey" FOREIGN KEY ("tradingAccountId") REFERENCES "trading_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trading_account_credential_access_grants" ADD CONSTRAINT "trading_account_credential_access_grants_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "trading_account_credentials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ea_artifacts" ADD CONSTRAINT "ea_artifacts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ea_versions" ADD CONSTRAINT "ea_versions_eaArtifactId_fkey" FOREIGN KEY ("eaArtifactId") REFERENCES "ea_artifacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ea_settings_artifacts" ADD CONSTRAINT "ea_settings_artifacts_eaArtifactId_fkey" FOREIGN KEY ("eaArtifactId") REFERENCES "ea_artifacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artifact_scans" ADD CONSTRAINT "artifact_scans_eaVersionId_fkey" FOREIGN KEY ("eaVersionId") REFERENCES "ea_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "trading_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_artifactId_fkey" FOREIGN KEY ("artifactId") REFERENCES "ea_artifacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_evaluations" ADD CONSTRAINT "risk_evaluations_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "risk_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_incidents" ADD CONSTRAINT "risk_incidents_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "risk_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_actions" ADD CONSTRAINT "risk_actions_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "risk_incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_type_preferences" ADD CONSTRAINT "notification_type_preferences_preferenceId_fkey" FOREIGN KEY ("preferenceId") REFERENCES "notification_preferences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
