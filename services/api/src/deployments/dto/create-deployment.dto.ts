import { z } from 'zod';

export const createDeploymentSchema = z.object({
  accountId: z.string().uuid(),
  artifactId: z.string().uuid(),
  versionId: z.string().uuid().optional(),
  setFileName: z.string().max(255).optional(),
  symbol: z.string().min(1).max(20).default('EURUSD'),
  timeframe: z.string().min(1).max(10).default('H1'),
  riskPolicyId: z.string().uuid().optional(),
  maxDrawdown: z.string().optional(),
  maxDailyLoss: z.string().optional(),
});

export type CreateDeploymentInput = z.infer<typeof createDeploymentSchema>;
