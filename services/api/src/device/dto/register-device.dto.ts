import { z } from 'zod';

export const registerDeviceSchema = z.object({
  platform: z.enum(['android', 'ios']).default('android'),
  publicKey: z.string().min(1).max(2048).optional(),
  keyAlgorithm: z.string().max(50).optional(),
  deviceLabel: z.string().min(1).max(100).optional(),
  appVersion: z.string().max(20).optional(),
  osVersion: z.string().max(50).optional(),
  appInstallationId: z.string().max(255).optional(),
});

export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
