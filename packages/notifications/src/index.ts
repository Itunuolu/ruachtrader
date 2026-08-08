import type {
  NotificationType,
  NotificationChannel,
  NotificationPriority,
  NotificationDeliveryStatus,
} from '@ruach/database';

export const NOTIFICATION_QUEUE = 'ruach-notifications' as const;

export const NOTIFICATION_TYPES: readonly NotificationType[] = [
  'ACCOUNT_ADDED',
  'EA_UPLOADED',
  'SCAN_PASSED',
  'SCAN_FAILED',
  'DEPLOYMENT_PROVISIONED',
  'EA_STARTED',
  'EA_STOPPED',
  'TERMINAL_RESTARTED',
  'TERMINAL_OFFLINE',
  'TERMINAL_RECOVERED',
  'POSITION_OPENED',
  'POSITION_CLOSED',
  'RISK_WARNING',
  'RISK_LIMIT_BREACHED',
  'AUTOMATED_TRADING_DISABLED',
  'CLOSE_ALL_REQUESTED',
  'CLOSE_ALL_COMPLETED',
  'DEPLOYMENT_QUARANTINED',
  'CREDENTIAL_REPLACEMENT_REQUIRED',
] as const;

export const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  'IN_APP',
  'PUSH',
  'EMAIL',
] as const;

export interface CreateNotificationInput {
  userId: string;
  notificationType: NotificationType;
  title: string;
  body: string;
  dedupKey?: string;
  dedupWindowMs?: number;
  deepLink?: string;
  metadataSafe?: Record<string, unknown>;
  channels?: NotificationChannel[];
}

export interface NotificationDefaults {
  title: string;
  body: string;
  priority: NotificationPriority;
  defaultChannels: NotificationChannel[];
}

const notificationDefaultsMap: Record<NotificationType, NotificationDefaults> = {
  ACCOUNT_ADDED: {
    title: 'Trading Account Added',
    body: 'Your trading account has been successfully linked.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  EA_UPLOADED: {
    title: 'EA Uploaded',
    body: 'Your Expert Advisor has been uploaded successfully.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  SCAN_PASSED: {
    title: 'Security Scan Passed',
    body: 'Your EA passed the security scan and is ready for deployment.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  SCAN_FAILED: {
    title: 'Security Scan Failed',
    body: 'Your EA did not pass the security scan. Please review and re-upload.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  DEPLOYMENT_PROVISIONED: {
    title: 'Deployment Provisioned',
    body: 'Your EA deployment has been provisioned on the terminal.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  EA_STARTED: {
    title: 'EA Started',
    body: 'Your Expert Advisor has started trading.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  EA_STOPPED: {
    title: 'EA Stopped',
    body: 'Your Expert Advisor has been stopped.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  TERMINAL_RESTARTED: {
    title: 'Terminal Restarted',
    body: 'Your trading terminal has been restarted.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  TERMINAL_OFFLINE: {
    title: 'Terminal Offline',
    body: 'Your trading terminal is offline.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  TERMINAL_RECOVERED: {
    title: 'Terminal Recovered',
    body: 'Your trading terminal is back online.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  POSITION_OPENED: {
    title: 'Position Opened',
    body: 'A new trading position has been opened.',
    priority: 'LOW',
    defaultChannels: ['IN_APP'],
  },
  POSITION_CLOSED: {
    title: 'Position Closed',
    body: 'A trading position has been closed.',
    priority: 'LOW',
    defaultChannels: ['IN_APP'],
  },
  RISK_WARNING: {
    title: 'Risk Warning',
    body: 'Your deployment is approaching a risk threshold.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  RISK_LIMIT_BREACHED: {
    title: 'Risk Limit Breached',
    body: 'Your deployment has breached a risk limit.',
    priority: 'CRITICAL',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  AUTOMATED_TRADING_DISABLED: {
    title: 'Automated Trading Disabled',
    body: 'Automated trading has been disabled due to risk policy.',
    priority: 'CRITICAL',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  CLOSE_ALL_REQUESTED: {
    title: 'Close All Requested',
    body: 'All positions are being closed.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  CLOSE_ALL_COMPLETED: {
    title: 'Close All Completed',
    body: 'All positions have been closed.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  DEPLOYMENT_QUARANTINED: {
    title: 'Deployment Quarantined',
    body: 'Your deployment has been quarantined due to risk policy.',
    priority: 'CRITICAL',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  CREDENTIAL_REPLACEMENT_REQUIRED: {
    title: 'Credential Replacement Required',
    body: 'Your broker credentials need to be updated for continued operation.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
};

export function getNotificationDefaults(type: NotificationType): NotificationDefaults {
  return notificationDefaultsMap[type];
}

export function computeDedupKey(
  userId: string,
  type: NotificationType,
  deploymentId?: string,
): string {
  return `${userId}:${type}:${deploymentId ?? 'global'}`;
}

export type {
  NotificationType,
  NotificationChannel,
  NotificationPriority,
  NotificationDeliveryStatus,
};
