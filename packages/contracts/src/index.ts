export const CONTRACT_SCHEMA_VERSION = 'foundation-v1' as const;

export type HealthStatus = 'live' | 'ready' | 'not_ready';

export interface HealthResponse {
  readonly status: HealthStatus;
}

export interface ServiceIdentity {
  readonly name: string;
  readonly kind: 'api' | 'worker' | 'notification-worker';
}
