import { z } from 'zod';

// A deployment's risk policy does not exist yet when the deployment is
// created: it is created for the deployment afterwards, by
// `POST /v1/deployments/{id}/risk-policy` or `POST /v1/risk/policies`. The
// input is strict so that a client sending a policy reference or limits here
// is told they were not applied, instead of believing a deployment is
// monitored when nothing is.
export const createDeploymentSchema = z
  .object({
    accountId: z.string().uuid(),
    artifactId: z.string().uuid(),
    versionId: z.string().uuid().optional(),
    setFileName: z.string().max(255).optional(),
    symbol: z.string().min(1).max(20).default('EURUSD'),
    timeframe: z.string().min(1).max(10).default('H1'),
  })
  .strict();

export type CreateDeploymentInput = z.infer<typeof createDeploymentSchema>;
