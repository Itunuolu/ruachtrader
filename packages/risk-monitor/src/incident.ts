import type { RiskIncidentStatus, RiskSeverity } from '@ruach/database' with {
  'resolution-mode': 'import',
};

export interface IncidentInput {
  readonly policyId: string;
  readonly deploymentId: string;
  readonly incidentType: string;
  readonly severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  readonly message: string;
  readonly details: Record<string, unknown> | null;
}

export interface IncidentRecord {
  readonly id: string;
  readonly policyId: string;
  readonly deploymentId: string;
  readonly incidentType: string;
  readonly severity: RiskSeverity;
  readonly status: RiskIncidentStatus;
  readonly message: string;
  readonly details: Record<string, unknown> | null;
  readonly acknowledgedAt: Date | null;
  readonly resolvedAt: Date | null;
  readonly createdAt: Date;
}

export interface IncidentStore {
  create(input: IncidentInput): Promise<IncidentRecord>;
  findOpenByType(policyId: string, incidentType: string): Promise<IncidentRecord | null>;
  acknowledge(incidentId: string, userId: string): Promise<IncidentRecord>;
  resolve(incidentId: string, userId: string): Promise<IncidentRecord>;
  escalate(incidentId: string): Promise<IncidentRecord>;
  dismiss(incidentId: string, userId: string): Promise<IncidentRecord>;
  findActiveByDeployment(deploymentId: string): Promise<readonly IncidentRecord[]>;
}

export class IncidentManager {
  public constructor(private readonly store: IncidentStore) {}

  public async openOrUpdate(input: IncidentInput): Promise<IncidentRecord> {
    const existing = await this.store.findOpenByType(input.policyId, input.incidentType);

    if (existing !== null) {
      return existing;
    }

    return this.store.create(input);
  }

  public async acknowledge(incidentId: string, userId: string): Promise<IncidentRecord> {
    return this.store.acknowledge(incidentId, userId);
  }

  public async resolve(incidentId: string, userId: string): Promise<IncidentRecord> {
    return this.store.resolve(incidentId, userId);
  }

  public async escalate(incidentId: string): Promise<IncidentRecord> {
    return this.store.escalate(incidentId);
  }

  public async dismiss(incidentId: string, userId: string): Promise<IncidentRecord> {
    return this.store.dismiss(incidentId, userId);
  }

  public getEscalationSeverityThreshold(): RiskSeverity {
    return 'HIGH' as RiskSeverity;
  }
}
