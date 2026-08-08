import { z } from 'zod';

export const deviceWorkspaceSchema = z.object({
  installationSecret: z.string().regex(/^[a-f0-9]{64}$/u),
});

export type DeviceWorkspaceInput = z.infer<typeof deviceWorkspaceSchema>;
