import { z } from 'zod';

export const renameDeviceSchema = z.object({
  deviceLabel: z.string().min(1).max(100),
});

export type RenameDeviceInput = z.infer<typeof renameDeviceSchema>;
