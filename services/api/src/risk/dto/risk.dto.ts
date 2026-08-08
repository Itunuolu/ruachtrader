import { z } from 'zod';

const decimal = z
  .string()
  .regex(/^-?(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/, 'Must use canonical Decimal(20,6) precision');
const nonNegativeDecimal = decimal.refine((value) => !value.startsWith('-'), {
  message: 'Must be non-negative',
});

export const createPolicySchema = z
  .object({
    deploymentId: z.string().uuid(),
    currency: z
      .string()
      .regex(/^[A-Z0-9]{3,8}$/)
      .optional(),
    maxDailyLoss: decimal.optional(),
    maxAccountDrawdown: decimal.optional(),
    maxTotalOpenVolume: nonNegativeDecimal.optional(),
    maxPositionCount: z.number().int().positive().optional(),
    maxPendingOrderCount: z.number().int().nonnegative().optional(),
    maxPendingOrderVolume: nonNegativeDecimal.optional(),
    equityFloor: nonNegativeDecimal.optional(),
    marginLevelFloor: nonNegativeDecimal.optional(),
    allowedSymbols: z
      .array(z.string().regex(/^[A-Za-z0-9._-]{1,32}$/))
      .max(256)
      .default([]),
    terminalOfflineThreshold: z.number().int().min(5).max(15).default(15),
    evaluationIntervalSec: z.number().int().min(5).max(15).default(5),
  })
  .strict();

export type CreatePolicyInput = z.infer<typeof createPolicySchema>;

export const updatePolicySchema = createPolicySchema.partial().omit({ deploymentId: true });
export type UpdatePolicyInput = z.infer<typeof updatePolicySchema>;

export const acknowledgeIncidentSchema = z.object({
  userId: z.string().uuid(),
});

export type AcknowledgeIncidentInput = z.infer<typeof acknowledgeIncidentSchema>;

export const resolveIncidentSchema = z.object({
  userId: z.string().uuid(),
});

export type ResolveIncidentInput = z.infer<typeof resolveIncidentSchema>;
