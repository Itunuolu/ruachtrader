export interface RiskMonitorBoundary {
  readonly implementationStatus: 'implemented';
}

export const SUPERVISORY_RISK_IMPLEMENTATION_STATUS = 'implemented' as const;

export {
  EvaluationEngine,
  type EvaluationInput,
  type EvaluationOutput,
  type Violation,
  type PolicyLimits,
} from './evaluation.js';
export { IncidentManager, type IncidentInput } from './incident.js';
export { ActionExecutor } from './actions.js';
export { SimpleDecimal, type Decimal } from './decimal.js';
