import { z } from 'zod';

const ALLOWED_COMMAND_TYPES = [
  'PROVISION',
  'INSTALL_EA',
  'START_EA',
  'STOP_EA',
  'RESTART_TERMINAL',
  'DISABLE_AUTOMATED_TRADING',
  'ENABLE_AUTOMATED_TRADING',
  'CANCEL_PENDING_ORDERS',
  'CLOSE_POSITION',
  'CLOSE_ALL',
  'COLLECT_SNAPSHOT',
  'TERMINATE_DEPLOYMENT',
] as const;

export const admitCommandSchema = z.object({
  type: z.enum(ALLOWED_COMMAND_TYPES),
  parameters: z.record(z.string(), z.unknown()).optional().default({}),
  expectedVersion: z.number().int().positive().optional(),
});

export type AdmitCommandInput = z.infer<typeof admitCommandSchema>;
