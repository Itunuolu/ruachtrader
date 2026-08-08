import { z } from 'zod';

export const createBrokerSchema = z.object({
  name: z.string().min(1).max(100),
});

export type CreateBrokerInput = z.infer<typeof createBrokerSchema>;
