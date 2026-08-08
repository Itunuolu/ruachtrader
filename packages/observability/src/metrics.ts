import type { Attributes, Counter, Gauge, Histogram, Meter } from '@opentelemetry/api';
import { metrics } from '@opentelemetry/api';

export type MetricLabel = Record<string, string>;

function createMeter(serviceName: string): Meter {
  return metrics.getMeter(serviceName);
}

export class AppMetrics {
  private readonly meter: Meter;

  // HTTP
  public readonly httpRequestsTotal: Counter;
  public readonly httpRequestDuration: Histogram;
  public readonly httpRequestsActive: Gauge;

  // Queue / Jobs
  public readonly queueJobsTotal: Counter;
  public readonly queueJobDuration: Histogram;
  public readonly queueJobsActive: Gauge;
  public readonly queueDepth: Gauge;

  // Database
  public readonly dbQueryDuration: Histogram;
  public readonly dbConnectionsActive: Gauge;
  public readonly dbErrorsTotal: Counter;

  // Uploads
  public readonly uploadsTotal: Counter;
  public readonly uploadBytesTotal: Counter;
  public readonly uploadErrorsTotal: Counter;

  // Terminal host
  public readonly terminalHostsTotal: Gauge;
  public readonly terminalHostsOnline: Gauge;
  public readonly terminalHeartbeatAge: Histogram;

  // Commands
  public readonly commandExecutionDuration: Histogram;
  public readonly commandExecutionsTotal: Counter;
  public readonly commandFailuresTotal: Counter;

  // Snapshots
  public readonly snapshotFreshnessSeconds: Gauge;
  public readonly snapshotErrorsTotal: Counter;

  // Risk incidents
  public readonly riskIncidentsTotal: Counter;
  public readonly riskIncidentsOpen: Gauge;

  // Deployments
  public readonly deploymentStateChanges: Counter;
  public readonly deploymentReconciliationErrors: Counter;

  // Auth
  public readonly authAttemptsTotal: Counter;
  public readonly authFailuresTotal: Counter;

  // Artifact scanning
  public readonly scanRequestsTotal: Counter;
  public readonly scanErrorsTotal: Counter;

  // Object storage
  public readonly storageRequestsTotal: Counter;
  public readonly storageErrorsTotal: Counter;

  // Credential operations
  public readonly credentialOperationsTotal: Counter;
  public readonly credentialDecryptionErrors: Counter;

  public constructor(serviceName: string) {
    this.meter = createMeter(serviceName);

    this.httpRequestsTotal = this.meter.createCounter('http.requests.total', {
      description: 'Total HTTP requests',
    });
    this.httpRequestDuration = this.meter.createHistogram('http.request.duration_ms', {
      description: 'HTTP request duration in milliseconds',
      unit: 'ms',
    });
    this.httpRequestsActive = this.meter.createGauge('http.requests.active', {
      description: 'Active HTTP requests',
    });

    this.queueJobsTotal = this.meter.createCounter('queue.jobs.total', {
      description: 'Total queue jobs processed',
    });
    this.queueJobDuration = this.meter.createHistogram('queue.job.duration_ms', {
      description: 'Queue job duration in milliseconds',
      unit: 'ms',
    });
    this.queueJobsActive = this.meter.createGauge('queue.jobs.active', {
      description: 'Active queue jobs',
    });
    this.queueDepth = this.meter.createGauge('queue.depth', {
      description: 'Current queue depth per queue name',
    });

    this.dbQueryDuration = this.meter.createHistogram('db.query.duration_ms', {
      description: 'Database query duration in milliseconds',
      unit: 'ms',
    });
    this.dbConnectionsActive = this.meter.createGauge('db.connections.active', {
      description: 'Active database connections',
    });
    this.dbErrorsTotal = this.meter.createCounter('db.errors.total', {
      description: 'Total database errors',
    });

    this.uploadsTotal = this.meter.createCounter('uploads.total', {
      description: 'Total artifact uploads',
    });
    this.uploadBytesTotal = this.meter.createCounter('uploads.bytes_total', {
      description: 'Total bytes uploaded',
      unit: 'bytes',
    });
    this.uploadErrorsTotal = this.meter.createCounter('uploads.errors.total', {
      description: 'Total upload errors',
    });

    this.terminalHostsTotal = this.meter.createGauge('terminal.hosts.total', {
      description: 'Total terminal hosts',
    });
    this.terminalHostsOnline = this.meter.createGauge('terminal.hosts.online', {
      description: 'Online terminal hosts',
    });
    this.terminalHeartbeatAge = this.meter.createHistogram('terminal.heartbeat.age_seconds', {
      description: 'Seconds since last heartbeat per host',
      unit: 's',
    });

    this.commandExecutionDuration = this.meter.createHistogram('command.execution.duration_ms', {
      description: 'Command execution duration in milliseconds',
      unit: 'ms',
    });
    this.commandExecutionsTotal = this.meter.createCounter('command.executions.total', {
      description: 'Total command executions',
    });
    this.commandFailuresTotal = this.meter.createCounter('command.failures.total', {
      description: 'Total command failures',
    });

    this.snapshotFreshnessSeconds = this.meter.createGauge('snapshot.freshness_seconds', {
      description: 'Seconds since last successful snapshot per deployment',
      unit: 's',
    });
    this.snapshotErrorsTotal = this.meter.createCounter('snapshot.errors.total', {
      description: 'Total snapshot errors',
    });

    this.riskIncidentsTotal = this.meter.createCounter('risk.incidents.total', {
      description: 'Total risk incidents created',
    });
    this.riskIncidentsOpen = this.meter.createGauge('risk.incidents.open', {
      description: 'Open risk incidents',
    });

    this.deploymentStateChanges = this.meter.createCounter('deployment.state_changes.total', {
      description: 'Total deployment state changes',
    });
    this.deploymentReconciliationErrors = this.meter.createCounter(
      'deployment.reconciliation.errors.total',
      {
        description: 'Total deployment reconciliation errors',
      },
    );

    this.authAttemptsTotal = this.meter.createCounter('auth.attempts.total', {
      description: 'Total authentication attempts',
    });
    this.authFailuresTotal = this.meter.createCounter('auth.failures.total', {
      description: 'Total authentication failures',
    });

    this.scanRequestsTotal = this.meter.createCounter('scan.requests.total', {
      description: 'Total artifact scan requests',
    });
    this.scanErrorsTotal = this.meter.createCounter('scan.errors.total', {
      description: 'Total artifact scan errors',
    });

    this.storageRequestsTotal = this.meter.createCounter('storage.requests.total', {
      description: 'Total object storage requests',
    });
    this.storageErrorsTotal = this.meter.createCounter('storage.errors.total', {
      description: 'Total object storage errors',
    });

    this.credentialOperationsTotal = this.meter.createCounter('credential.operations.total', {
      description: 'Total credential operations',
    });
    this.credentialDecryptionErrors = this.meter.createCounter(
      'credential.decryption.errors.total',
      {
        description: 'Total credential decryption failures',
      },
    );
  }

  // Convenience helpers

  public recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
  ): void {
    const attrs: Attributes = {
      'http.method': method,
      'http.route': route,
      'http.status_code': statusCode,
    };
    this.httpRequestsTotal.add(1, attrs);
    this.httpRequestDuration.record(durationMs, attrs);
  }

  public recordQueueJob(
    queueName: string,
    jobName: string,
    durationMs: number,
    failed: boolean,
  ): void {
    const attrs: Attributes = { 'queue.name': queueName, 'job.name': jobName };
    this.queueJobsTotal.add(1, { ...attrs, 'queue.job.failed': failed });
    this.queueJobDuration.record(durationMs, attrs);
  }

  public recordCommand(durationMs: number, failed: boolean): void {
    const attrs: Attributes = {};
    this.commandExecutionDuration.record(durationMs, attrs);
    this.commandExecutionsTotal.add(1, attrs);
    if (failed) this.commandFailuresTotal.add(1, attrs);
  }

  public recordAuthAttempt(success: boolean): void {
    this.authAttemptsTotal.add(1);
    if (!success) this.authFailuresTotal.add(1);
  }
}
