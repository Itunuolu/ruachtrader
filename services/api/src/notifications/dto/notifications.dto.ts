import { z } from 'zod';

export const NOTIFICATION_TYPE_VALUES = [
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

export const NOTIFICATION_CHANNEL_VALUES = ['IN_APP', 'PUSH', 'EMAIL'] as const;

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPE_VALUES);
export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNEL_VALUES);
export const notificationPrioritySchema = z.enum(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']);

export const updatePreferencesSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  quietHoursStart: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  quietHoursEnd: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  quietHoursEnabled: z.boolean().optional(),
  highSeverityBypassQuiet: z.boolean().optional(),
  dailyDigestEnabled: z.boolean().optional(),
});

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

export const updateTypePreferenceSchema = z.object({
  notificationType: notificationTypeSchema,
  channel: notificationChannelSchema,
  enabled: z.boolean(),
});

export type UpdateTypePreferenceInput = z.infer<typeof updateTypePreferenceSchema>;

export const listNotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  unreadOnly: z.coerce.boolean().optional(),
  types: z.array(notificationTypeSchema).optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const markReadSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
});

export type MarkReadInput = z.infer<typeof markReadSchema>;

export const notificationIdParamSchema = z.object({
  id: z.string().uuid(),
});
