import {
  context,
  propagation,
  trace,
  diag,
  DiagConsoleLogger,
  DiagLogLevel,
} from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

export { context, propagation, trace };

export function initOpenTelemetrySdk(config: {
  serviceName: string;
  serviceVersion?: string;
  exporterEndpoint?: string;
  logLevel?: 'debug' | 'info' | 'warn' | 'error' | 'none';
}): void {
  if (config.logLevel === 'debug') {
    diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.DEBUG);
  }

  const traceExporter = new OTLPTraceExporter({
    ...(config.exporterEndpoint !== undefined && {
      url: `${config.exporterEndpoint}/v1/traces`,
    }),
  });

  const metricReader = new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter({
      ...(config.exporterEndpoint !== undefined && {
        url: `${config.exporterEndpoint}/v1/metrics`,
      }),
    }),
    exportIntervalMillis: 30_000,
  });

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: config.serviceName,
      [ATTR_SERVICE_VERSION]: config.serviceVersion ?? '0.1.0',
    }),
    traceExporter,
    metricReader,
    instrumentations: [getNodeAutoInstrumentations()],
  });

  sdk.start();
}
