export { withCorrelationId, getCorrelationId } from './correlation.js';
export { JsonLogger, redactAttributes } from './logger.js';
export type { LogLevel, LogAttributes, LogSink } from './logger.js';
export { AppMetrics } from './metrics.js';
export type { MetricLabel } from './metrics.js';
export { createFoundationHealthServer } from './foundation.js';
export type { FoundationHealthServerOptions } from './foundation.js';
export { aggregateHealth, ok, degraded, unhealthy } from './health.js';
export type {
  HealthStatus,
  HealthComponent,
  HealthCheckResult,
  HealthReport,
  HealthCheckFn,
} from './health.js';
export { ALERT_RULES } from './alerts.js';
export type { Severity, AlertState, AlertRule, Alert } from './alerts.js';
export { initOpenTelemetrySdk, context, propagation, trace } from './opentelemetry.js';
