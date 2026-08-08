import { z } from 'zod';

const decimal = z
  .string()
  .regex(/^-?(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/, 'Must use canonical Decimal(20,6) precision');
const nonNegativeDecimal = decimal.refine((value) => !value.startsWith('-'), {
  message: 'Must be non-negative',
});
const nullable = <T extends z.ZodTypeAny>(schema: T) => schema.nullable().optional();

const policyFields = {
  currency: nullable(z.string().regex(/^[A-Z0-9]{3,8}$/)),
  maxDailyLoss: nullable(decimal),
  maxAccountDrawdown: nullable(decimal),
  maxTotalOpenVolume: nullable(nonNegativeDecimal),
  maxPositionCount: nullable(z.number().int().min(0)),
  maxPendingOrderCount: nullable(z.number().int().min(0)),
  maxPendingOrderVolume: nullable(nonNegativeDecimal),
  equityFloor: nullable(nonNegativeDecimal),
  marginLevelFloor: nullable(nonNegativeDecimal),
  allowedSymbols: z
    .array(z.string().regex(/^[A-Za-z0-9._-]{1,32}$/))
    .max(256)
    .optional(),
  terminalOfflineThreshold: z.number().int().min(5).max(15).optional(),
  evaluationIntervalSec: z.number().int().min(5).max(15).optional(),
};

export const updateRiskPolicySchema = z
  .object({
    ...policyFields,
    status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']).optional(),
  })
  .strict();

export const createRiskPolicySchema = z.object(policyFields).strict();

export type UpdateRiskPolicyInput = z.infer<typeof updateRiskPolicySchema>;
export type CreateRiskPolicyInput = z.infer<typeof createRiskPolicySchema>;
