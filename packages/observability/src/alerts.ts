export type Severity = 'critical' | 'warning' | 'info';
export type AlertState = 'firing' | 'resolved';

export interface AlertRule {
  readonly name: string;
  readonly description: string;
  readonly severity: Severity;
  readonly condition: string;
  readonly duration: string;
  readonly summary: string;
}

export interface Alert {
  readonly ruleName: string;
  readonly state: AlertState;
  readonly firedAt: string;
  readonly resolvedAt?: string;
  readonly labels: Record<string, string>;
  readonly annotations: Record<string, string>;
}

export const ALERT_RULES: readonly AlertRule[] = [
  {
    name: 'TerminalOffline',
    description: 'A terminal instance has not sent a heartbeat within the expected interval',
    severity: 'critical',
    condition: 'terminal.heartbeat.age_seconds > 300',
    duration: '5m',
    summary: 'Terminal {{ $labels.deployment_id }} is offline',
  },
  {
    name: 'HostOffline',
    description: 'A terminal host has not reported any heartbeat from its instances',
    severity: 'critical',
    condition: 'terminal.hosts.online < terminal.hosts.total',
    duration: '10m',
    summary: 'Host {{ $labels.host_id }} is offline',
  },
  {
    name: 'HighCommandFailureRate',
    description: 'Command failure rate exceeds threshold over a 5-minute window',
    severity: 'warning',
    condition: 'rate(command.failures.total[5m]) / rate(command.executions.total[5m]) > 0.1',
    duration: '5m',
    summary:
      'Command failure rate {{ $value | humanizePercentage }} on {{ $labels.deployment_id }}',
  },
  {
    name: 'StaleAccountSnapshot',
    description: 'An account snapshot is older than the acceptable freshness threshold',
    severity: 'warning',
    condition: 'snapshot.freshness_seconds > 600',
    duration: '10m',
    summary: 'Snapshot for {{ $labels.deployment_id }} is {{ $value }}s old',
  },
  {
    name: 'QueueBacklog',
    description: 'A queue has accumulated more jobs than expected',
    severity: 'warning',
    condition: 'queue.depth > 100',
    duration: '5m',
    summary: 'Queue {{ $labels.queue_name }} depth is {{ $value }}',
  },
  {
    name: 'ReconciliationFailure',
    description: 'Deployment reconciliation has failed repeatedly',
    severity: 'critical',
    condition: 'rate(deployment.reconciliation.errors.total[5m]) > 0',
    duration: '5m',
    summary: 'Reconciliation errors on {{ $labels.deployment_id }}',
  },
  {
    name: 'RepeatedAuthFailure',
    description: 'Authentication failures exceed threshold within a time window',
    severity: 'warning',
    condition: 'rate(auth.failures.total[5m]) > 10',
    duration: '5m',
    summary: 'High auth failure rate: {{ $value }} per second',
  },
  {
    name: 'ArtifactScanFailure',
    description: 'Artifact scanning has failed repeatedly',
    severity: 'warning',
    condition: 'rate(scan.errors.total[5m]) > 0',
    duration: '10m',
    summary: 'Artifact scan errors detected',
  },
  {
    name: 'ObjectStorageFailure',
    description: 'Object storage operations are failing',
    severity: 'critical',
    condition: 'rate(storage.errors.total[5m]) > 0',
    duration: '5m',
    summary: 'Object storage is unavailable',
  },
  {
    name: 'DatabaseFailure',
    description: 'Database queries are failing or latency is elevated',
    severity: 'critical',
    condition: 'rate(db.errors.total[5m]) > 0',
    duration: '2m',
    summary: 'Database connectivity issues',
  },
  {
    name: 'CredentialDecryptionFailure',
    description: 'Credential decryption has failed repeatedly',
    severity: 'critical',
    condition: 'rate(credential.decryption.errors.total[5m]) > 0',
    duration: '5m',
    summary: 'Credential decryption failures detected',
  },
];
