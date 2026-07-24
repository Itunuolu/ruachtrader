import { z, type ZodType } from 'zod';

export const baseRuntimeEnvironmentSchema = z.object({
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export class EnvironmentValidationError extends Error {
  public constructor(readonly invalidKeys: readonly string[]) {
    super(`Invalid environment configuration: ${invalidKeys.join(', ')}`);
    this.name = 'EnvironmentValidationError';
  }
}

export function parseEnvironment<TSchema extends ZodType>(
  schema: TSchema,
  source: NodeJS.ProcessEnv,
): z.output<TSchema> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const invalidKeys = result.error.issues.map((issue) => issue.path.join('.') || 'environment');
    throw new EnvironmentValidationError([...new Set(invalidKeys)].sort());
  }
  return result.data;
}

export const tcpPortSchema = z.coerce.number().int().min(1).max(65_535);
