import { z } from 'zod';

export const createAccountSchema = z.object({
  brokerServerId: z.string().uuid(),
  accountNumber: z
    .string()
    .regex(/^[1-9][0-9]{4,19}$/, 'MT5 account number must contain 5 to 20 digits'),
  accountLabel: z.string().trim().min(1).max(100).optional(),
  password: z.string().min(1).max(128),
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;
