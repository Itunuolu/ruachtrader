export type AdminRole = 'admin' | 'support' | 'none';

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  sessionExpiresAt: number;
}

export interface AppUser {
  id: string;
  email: string;
  displayName: string;
  status: 'active' | 'suspended' | 'inactive';
  emailVerified: boolean;
  deviceRegistered: boolean;
  deviceCount: number;
  accountCount: number;
  deploymentCount: number;
  createdAt: string;
  suspendedReason?: string;
}

export interface DeviceInfo {
  id: string;
  name: string;
  platform: string;
  lastSeen: string;
  userId: string;
  userEmail: string;
}

export interface BrokerInfo {
  id: string;
  name: string;
  servers: string[];
  requiresDemo: boolean;
  supported: boolean;
}

export interface AccountMeta {
  id: string;
  userId: string;
  userEmail: string;
  label: string;
  mt5AccountNumber: number;
  broker: string;
  server: string;
  accountType: string;
  accountStatus: string;
  currency: string;
  isDemo: boolean;
  createdAt: string;
}

export interface AdminArtifact {
  id: string;
  userId: string;
  userEmail: string;
  name: string;
  fileName: string;
  fileSize: number;
  scanStatus: 'pending' | 'scanning' | 'clean' | 'infected' | 'error';
  scanResult?: string;
  scanError?: string;
  quarantineReason?: string;
  versionCount: number;
  createdAt: string;
}

export interface AdminDeployment {
  id: string;
  userId: string;
  userEmail: string;
  accountId: string;
  accountLabel: string;
  artifactId: string;
  artifactName: string;
  status: string;
  symbol: string;
  timeframe: string;
  terminalStatus?: string;
  eaStatus?: string;
  lastError?: string;
  createdAt: string;
}

export interface TerminalHost {
  id: string;
  name: string;
  hostname: string;
  status: 'online' | 'offline' | 'degraded';
  capacity: number;
  activeInstances: number;
  cpuUsage: number;
  memoryUsage: number;
  lastHeartbeat: string;
}

export interface TerminalInstance {
  id: string;
  hostId: string;
  hostName: string;
  userId: string;
  userEmail: string;
  deploymentId: string;
  deploymentName: string;
  mt5AccountNumber: number;
  status: string;
  lastHeartbeat: string;
}

export interface RiskIncident {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  incidentType: string;
  status: 'open' | 'acknowledged' | 'resolved';
  description: string;
  userId?: string;
  userEmail?: string;
  deploymentId?: string;
  thresholdValue?: string;
  actualValue?: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  target: string;
  targetId?: string;
  outcome: 'success' | 'failure' | 'blocked';
  metadata?: Record<string, string>;
  ipAddress?: string;
  createdAt: string;
}

export interface SecurityEvent {
  id: string;
  eventType: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  description: string;
  userId?: string;
  userEmail?: string;
  ipAddress?: string;
  createdAt: string;
}

export interface FailedCommand {
  id: string;
  deploymentId: string;
  commandType: string;
  error: string;
  attemptedAt: string;
}

export interface TroubleshootingNote {
  id: string;
  authorId: string;
  authorEmail: string;
  content: string;
  createdAt: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface EmergencyState {
  engaged: boolean;
  engagedAt?: string;
  engagedBy?: string;
  reason?: string;
  deploymentsStopped: number;
  terminalsAffected: number;
}

export type NotificationType =
  | 'ACCOUNT_ADDED'
  | 'EA_UPLOADED'
  | 'SCAN_PASSED'
  | 'SCAN_FAILED'
  | 'DEPLOYMENT_PROVISIONED'
  | 'EA_STARTED'
  | 'EA_STOPPED'
  | 'TERMINAL_RESTARTED'
  | 'TERMINAL_OFFLINE'
  | 'TERMINAL_RECOVERED'
  | 'POSITION_OPENED'
  | 'POSITION_CLOSED'
  | 'RISK_WARNING'
  | 'RISK_LIMIT_BREACHED'
  | 'AUTOMATED_TRADING_DISABLED'
  | 'CLOSE_ALL_REQUESTED'
  | 'CLOSE_ALL_COMPLETED'
  | 'DEPLOYMENT_QUARANTINED'
  | 'CREDENTIAL_REPLACEMENT_REQUIRED';

export type NotificationPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';

export interface AdminNotification {
  id: string;
  userId: string;
  userEmail: string;
  notificationType: NotificationType;
  priority: NotificationPriority;
  title: string;
  body: string;
  deepLink?: string;
  read: boolean;
  createdAt: string;
  deliveries: AdminNotificationDelivery[];
}

export interface AdminNotificationDelivery {
  id: string;
  channel: 'IN_APP' | 'PUSH' | 'EMAIL';
  status: 'PENDING' | 'DELIVERED' | 'FAILED' | 'SUPPRESSED' | 'READ';
  deliveredAt?: string;
  readAt?: string;
  lastError?: string;
  suppressReason?: string;
}
