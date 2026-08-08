-- AlterTable
ALTER TABLE "deployments" ADD COLUMN "controlPlaneEpoch" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "deployments" ADD COLUMN "safetyEpoch" INTEGER NOT NULL DEFAULT 0;
