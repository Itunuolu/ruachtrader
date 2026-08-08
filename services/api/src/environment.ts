import { z } from 'zod';
import { baseRuntimeEnvironmentSchema, parseEnvironment, tcpPortSchema } from '@ruach/config';

const apiEnvironmentSchema = baseRuntimeEnvironmentSchema
  .extend({
    API_PORT: tcpPortSchema.default(3001),
    AGENT_API_TOKEN: z.string().min(32),
    TELEMETRY_SIGNING_KEY: z.string().min(32),
    SAFETY_LEASE_SIGNING_KEY: z.string().min(32),
    SAFETY_RECONCILIATION_SIGNING_KEY: z.string().min(32),
    SAFETY_EVIDENCE_SIGNING_KEY: z.string().min(32),
    DEMO_VERIFIER_API_TOKEN: z.string().min(32),
    DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY: z.string().min(32),
    INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY: z.string().min(32),
    ACCOUNT_ATTESTATION_LOOKUP_KEY: z.string().min(32),
    INDEPENDENT_DEMO_VERIFIER_ID: z.string().uuid(),
    INDEPENDENT_DEMO_VERIFIER_HOST_ID: z.string().uuid(),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRY: z.string().default('15m'),
    REFRESH_TOKEN_EXPIRY_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
    MAX_FAILED_LOGIN_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    LOCKOUT_DURATION_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
    COOKIE_DOMAIN: z.string().optional(),
    ENCRYPTION_MOCK_KEY: z.string().min(32),
    AUDIT_INTEGRITY_KEY: z.string().min(32),
    S3_ENDPOINT: z.string().url(),
    S3_REGION: z.string().min(1),
    S3_API_ACCESS_KEY: z.string().min(3),
    S3_API_SECRET_KEY: z.string().min(16),
    MINIO_BUCKET: z.string().min(3),
    GEMINI_API_KEY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(20).optional(),
    ),
    GEMINI_CHART_MODEL: z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/)
      .default('gemini-2.5-flash'),
    GEMINI_CHART_TIMEOUT_MS: z.coerce.number().int().min(5000).max(120000).default(60000),
  })
  .superRefine((environment, context) => {
    const purposeKeys = [
      environment.TELEMETRY_SIGNING_KEY,
      environment.SAFETY_LEASE_SIGNING_KEY,
      environment.SAFETY_RECONCILIATION_SIGNING_KEY,
      environment.SAFETY_EVIDENCE_SIGNING_KEY,
      environment.DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY,
      environment.INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY,
      environment.ACCOUNT_ATTESTATION_LOOKUP_KEY,
    ];
    if (new Set(purposeKeys).size !== purposeKeys.length) {
      context.addIssue({
        code: 'custom',
        path: ['SAFETY_EVIDENCE_SIGNING_KEY'],
        message:
          'Telemetry, safety, demo-attestation, and account-lookup keys must be purpose-specific',
      });
    }
    if (environment.DEMO_VERIFIER_API_TOKEN === environment.AGENT_API_TOKEN) {
      context.addIssue({
        code: 'custom',
        path: ['DEMO_VERIFIER_API_TOKEN'],
        message: 'Demo verifier and terminal agent API tokens must be distinct',
      });
    }
    if (
      environment.INDEPENDENT_DEMO_VERIFIER_ID === environment.INDEPENDENT_DEMO_VERIFIER_HOST_ID
    ) {
      context.addIssue({
        code: 'custom',
        path: ['INDEPENDENT_DEMO_VERIFIER_HOST_ID'],
        message: 'Demo verifier process and host identities must be distinct',
      });
    }
  });

export type ApiEnvironment = ReturnType<typeof loadApiEnvironment>;

export function loadApiEnvironment(source: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(apiEnvironmentSchema, source);
}
