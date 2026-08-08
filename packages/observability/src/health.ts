export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';
export type HealthComponent =
  'database' | 'redis' | 'object_storage' | 'clamav' | 'queue' | 'terminal_host' | 'mailpit';

export interface HealthCheckResult {
  readonly component: HealthComponent;
  readonly status: HealthStatus;
  readonly message?: string;
  readonly latencyMs: number | undefined;
  readonly lastCheckedAt: string;
}

export interface HealthReport {
  readonly status: HealthStatus;
  readonly checks: readonly HealthCheckResult[];
  readonly timestamp: string;
}

export type HealthCheckFn = () => Promise<HealthCheckResult>;

export function aggregateHealth(checks: readonly HealthCheckResult[]): HealthReport {
  const worst = checks.reduce<HealthStatus>((prev, curr) => {
    if (curr.status === 'unhealthy' || prev === 'unhealthy') return 'unhealthy';
    if (curr.status === 'degraded' || prev === 'degraded') return 'degraded';
    return 'healthy';
  }, 'healthy');

  return {
    status: worst,
    checks,
    timestamp: new Date().toISOString(),
  };
}

export function ok(component: HealthComponent, latencyMs?: number): HealthCheckResult {
  return {
    component,
    status: 'healthy',
    latencyMs,
    lastCheckedAt: new Date().toISOString(),
  };
}

export function degraded(
  component: HealthComponent,
  message: string,
  latencyMs?: number,
): HealthCheckResult {
  return {
    component,
    status: 'degraded',
    message,
    latencyMs,
    lastCheckedAt: new Date().toISOString(),
  };
}

export function unhealthy(
  component: HealthComponent,
  message: string,
  latencyMs?: number,
): HealthCheckResult {
  return {
    component,
    status: 'unhealthy',
    message,
    latencyMs,
    lastCheckedAt: new Date().toISOString(),
  };
}
