import { z } from 'zod';

export const createBrokerServerSchema = z.object({
  name: z.string().min(1).max(100),
  isDemo: z.boolean().default(true),
});

export type CreateBrokerServerInput = z.infer<typeof createBrokerServerSchema>;
