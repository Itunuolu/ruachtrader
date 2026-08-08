import { z } from 'zod';

export const replaceCredentialsSchema = z.object({
  password: z.string().min(1).max(128),
});

export type ReplaceCredentialsInput = z.infer<typeof replaceCredentialsSchema>;
