import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(12).max(128),
  displayName: z.string().min(1).max(100).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
