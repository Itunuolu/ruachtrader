import { z } from 'zod';

export const requestPasswordResetSchema = z.object({
  email: z.string().email(),
});

export const completePasswordResetSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(12).max(128),
});

export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;
export type CompletePasswordResetInput = z.infer<typeof completePasswordResetSchema>;
