import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceId: z.string().uuid().optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
