import { PrismaClient } from './generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';

export { PrismaClient, Prisma } from './generated/prisma/client.js';
export type {
  User,
  TraderProfile,
  UserSession,
  RefreshToken,
  Device,
  AuditEvent,
  Broker,
  BrokerServer,
  TradingAccount,
  TradingAccountCredential,
  TradingAccountCredentialAccessGrant,
  DemoVerificationChallenge,
  DemoAttestation,
  EaArtifact,
  EaVersion,
  EaSettingsArtifact,
  ArtifactScan,
  ChartAnalysis,
  RiskPolicy,
  RiskEvaluation,
  RiskIncident,
  RiskAction,
  Notification,
  NotificationDelivery,
  NotificationPreference,
  NotificationTypePreference,
  Deployment,
  DeploymentCommand,
  DeploymentEvent,
  AccountSnapshot,
  PositionSnapshot,
  OrderSnapshot,
  DealSnapshot,
  TerminalHost,
  TerminalInstance,
  TerminalHeartbeat,
  OutboxMessage,
} from './generated/prisma/client.js';
export type {
  UserRole,
  UserStatus,
  DeviceStatus,
  SessionType,
  RevokeReason,
  AuditActorType,
  AuditOutcome,
  DeploymentStatus,
  TerminalStatus,
  EaRuntimeStatus,
  HostStatus,
  CommandStatus,
  DemoVerificationStatus,
  DemoVerificationChallengeStatus,
  DemoAttestationSource,
  ChartAnalysisStatus,
  ChartSignal,
} from './generated/prisma/client.js';
export {
  BrokerStatus,
  TradingAccountStatus,
  EaArtifactStatus,
  ArtifactScanResult,
  RiskPolicyStatus,
  RiskSeverity,
  RiskIncidentStatus,
  RiskActionType,
  RiskActionStatus,
  NotificationType,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationPriority,
  OutboxStatus,
} from './generated/prisma/client.js';

let cachedClient: PrismaClient | undefined;

export function getPrismaClient(): PrismaClient {
  if (!cachedClient) {
    const url = process.env['DATABASE_URL'];
    if (!url) {
      throw new Error('DATABASE_URL is required');
    }
    const adapter = new PrismaPg({ connectionString: url });
    cachedClient = new PrismaClient({ adapter });
  }
  return cachedClient;
}

export function createTestPrismaClient(): PrismaClient {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    throw new Error('DATABASE_URL is required');
  }
  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaClient({ adapter });
}

export const DATABASE_SCHEMA_STATUS = 'foundation-empty' as const;
export type DatabaseSchemaStatus = typeof DATABASE_SCHEMA_STATUS;

/**
 * The key the database keeps unique while a risk incident is open, acknowledged
 * or escalated, so a policy has at most one active incident per rule. It is
 * cleared when the incident is resolved. Matches the migration that backfilled
 * existing incidents, 20261221130000_add_risk_incident_active_key.
 */
export function riskIncidentActiveKey(policyId: string, incidentType: string): string {
  return `${policyId}:${incidentType}`;
}
