import { z } from 'zod';

export const requestAccessSchema = z.object({
  tradingAccountId: z.string().uuid(),
  operationId: z.string().uuid(),
});

export type RequestAccessInput = z.infer<typeof requestAccessSchema>;
