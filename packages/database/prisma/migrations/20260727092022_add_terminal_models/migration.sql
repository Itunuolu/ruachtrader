-- CreateEnum
CREATE TYPE "HostStatus" AS ENUM ('ONLINE', 'OFFLINE', 'DRAINING', 'QUARANTINED', 'RETIRED');

-- CreateEnum
CREATE TYPE "CommandStatus" AS ENUM ('PENDING', 'DELIVERED', 'ACCEPTED', 'COMPLETED', 'FAILED', 'EXPIRED');

-- AlterTable
ALTER TABLE "deployments" ADD COLUMN     "terminalInstanceId" UUID;

-- CreateTable
CREATE TABLE "terminal_hosts" (
    "id" UUID NOT NULL,
    "hostname" TEXT NOT NULL,
    "agentVersion" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "signingKeySha" TEXT,
    "status" "HostStatus" NOT NULL DEFAULT 'OFFLINE',
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "terminal_hosts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terminal_instances" (
    "id" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "deploymentId" UUID,
    "label" TEXT,
    "status" "TerminalStatus" NOT NULL DEFAULT 'OFFLINE',
    "mt5Port" INTEGER,
    "dataPath" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "terminal_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terminal_heartbeats" (
    "id" UUID NOT NULL,
    "instanceId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "tradeAllowed" BOOLEAN NOT NULL DEFAULT false,
    "automatedTrading" BOOLEAN NOT NULL DEFAULT false,
    "cpuUsage" DOUBLE PRECISION,
    "memoryUsage" DOUBLE PRECISION,
    "diskUsage" DOUBLE PRECISION,
    "payload" JSONB,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "terminal_heartbeats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployment_commands" (
    "id" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "commandType" TEXT NOT NULL,
    "status" "CommandStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB,
    "signature" TEXT,
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "result" JSONB,
    "errorMessage" TEXT,
    "polledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "deployment_commands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "terminal_hosts_agentId_key" ON "terminal_hosts"("agentId");

-- CreateIndex
CREATE INDEX "terminal_hosts_status_idx" ON "terminal_hosts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "terminal_instances_deploymentId_key" ON "terminal_instances"("deploymentId");

-- CreateIndex
CREATE INDEX "terminal_instances_hostId_idx" ON "terminal_instances"("hostId");

-- CreateIndex
CREATE INDEX "terminal_heartbeats_instanceId_receivedAt_idx" ON "terminal_heartbeats"("instanceId", "receivedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "deployment_commands_idempotencyKey_key" ON "deployment_commands"("idempotencyKey");

-- CreateIndex
CREATE INDEX "deployment_commands_deploymentId_status_idx" ON "deployment_commands"("deploymentId", "status");

-- CreateIndex
CREATE INDEX "deployment_commands_status_createdAt_idx" ON "deployment_commands"("status", "createdAt");

-- CreateIndex
CREATE INDEX "deployments_terminalInstanceId_idx" ON "deployments"("terminalInstanceId");

-- AddForeignKey
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_terminalInstanceId_fkey" FOREIGN KEY ("terminalInstanceId") REFERENCES "terminal_instances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terminal_instances" ADD CONSTRAINT "terminal_instances_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "terminal_hosts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terminal_heartbeats" ADD CONSTRAINT "terminal_heartbeats_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "terminal_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;
