import { z } from 'zod';

const adminEnvironmentSchema = z.object({
  NEXT_PUBLIC_API_BASE_URL: z.url().default('http://127.0.0.1:3001'),
  NEXT_PUBLIC_APP_NAME: z.string().trim().min(1).max(80).default('RuachTrader Admin'),
});

export type AdminEnvironment = z.output<typeof adminEnvironmentSchema>;

export function loadAdminEnvironment(
  source: Record<string, string | undefined> = process.env,
): AdminEnvironment {
  const result = adminEnvironmentSchema.safeParse(source);
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join('.') || 'environment');
    throw new Error(
      `Invalid admin environment configuration: ${[...new Set(keys)].sort().join(', ')}`,
    );
  }
  return result.data;
}
