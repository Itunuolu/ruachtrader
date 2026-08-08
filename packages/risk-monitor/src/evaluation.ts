import type { Decimal } from './decimal.js';

export interface Violation {
  readonly rule: string;
  readonly limit: string;
  readonly actual: string;
  readonly severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  readonly message: string;
}

export interface EvaluationInput {
  readonly dailyLoss: Decimal | null;
  readonly currentDrawdown: Decimal | null;
  readonly totalOpenVolume: Decimal | null;
  readonly positionCount: number | null;
  readonly pendingOrderCount: number | null;
  readonly pendingOrderVolume: Decimal | null;
  readonly equity: Decimal | null;
  readonly marginLevel: Decimal | null;
  readonly balance: Decimal | null;
  readonly openPositions: ReadonlyArray<{ symbol: string; volume: Decimal }>;
  readonly snapshotAgeSeconds: number | null;
}

export interface PolicyLimits {
  readonly maxDailyLoss: Decimal | null;
  readonly maxAccountDrawdown: Decimal | null;
  readonly maxTotalOpenVolume: Decimal | null;
  readonly maxPositionCount: number | null;
  readonly maxPendingOrderCount: number | null;
  readonly maxPendingOrderVolume: Decimal | null;
  readonly equityFloor: Decimal | null;
  readonly marginLevelFloor: Decimal | null;
  readonly allowedSymbols: readonly string[];
  readonly terminalOfflineThresholdSeconds: number;
}

export interface EvaluationOutput {
  readonly passed: boolean;
  readonly violations: readonly Violation[];
  readonly isStale: boolean;
}

export class EvaluationEngine {
  public evaluate(input: EvaluationInput, limits: PolicyLimits): EvaluationOutput {
    const violations: Violation[] = [];
    const isStale = this.checkStaleness(input, limits);

    if (isStale) {
      violations.push({
        rule: 'snapshot_freshness',
        limit: `${limits.terminalOfflineThresholdSeconds.toString()}s`,
        actual:
          input.snapshotAgeSeconds !== null
            ? `${input.snapshotAgeSeconds.toString()}s`
            : 'no_snapshot',
        severity: 'CRITICAL',
        message: 'Account snapshot is stale or missing — risk evaluation cannot proceed',
      });
    }

    const requiredInputs: ReadonlyArray<{
      field: string;
      value: Decimal | number | null;
      required: boolean;
    }> = [
      { field: 'balance', value: input.balance, required: true },
      { field: 'equity', value: input.equity, required: true },
      { field: 'total_open_volume', value: input.totalOpenVolume, required: true },
      { field: 'position_count', value: input.positionCount, required: true },
      { field: 'pending_order_count', value: input.pendingOrderCount, required: true },
      { field: 'pending_order_volume', value: input.pendingOrderVolume, required: true },
      {
        field: 'margin_level',
        value: input.marginLevel,
        required: limits.marginLevelFloor !== null,
      },
      { field: 'daily_loss', value: input.dailyLoss, required: limits.maxDailyLoss !== null },
      {
        field: 'current_drawdown',
        value: input.currentDrawdown,
        required: limits.maxAccountDrawdown !== null,
      },
    ];
    for (const requiredInput of requiredInputs) {
      if (requiredInput.required && requiredInput.value === null) {
        violations.push({
          rule: `risk_input_missing_${requiredInput.field}`,
          limit: 'required',
          actual: 'missing',
          severity: 'CRITICAL',
          message: `Required risk input ${requiredInput.field} is missing`,
        });
      }
    }

    if (input.equity !== null && limits.equityFloor !== null) {
      if (input.equity.lessThan(limits.equityFloor)) {
        violations.push({
          rule: 'equity_floor',
          limit: limits.equityFloor.toString(),
          actual: input.equity.toString(),
          severity: 'CRITICAL',
          message: `Equity ${input.equity.toString()} is below floor ${limits.equityFloor.toString()}`,
        });
      }
    }

    if (input.marginLevel !== null && limits.marginLevelFloor !== null) {
      if (input.marginLevel.lessThan(limits.marginLevelFloor)) {
        violations.push({
          rule: 'margin_level_floor',
          limit: limits.marginLevelFloor.toString(),
          actual: input.marginLevel.toString(),
          severity: 'HIGH',
          message: `Margin level ${input.marginLevel.toString()} is below floor ${limits.marginLevelFloor.toString()}`,
        });
      }
    }

    if (input.dailyLoss !== null && limits.maxDailyLoss !== null) {
      const actualLoss = input.dailyLoss.absolute();
      const lossLimit = limits.maxDailyLoss.absolute();
      if (actualLoss.greaterThan(lossLimit)) {
        violations.push({
          rule: 'max_daily_loss',
          limit: lossLimit.toString(),
          actual: actualLoss.toString(),
          severity: 'HIGH',
          message: `Daily loss magnitude ${actualLoss.toString()} exceeds limit ${lossLimit.toString()}`,
        });
      }
    }

    if (input.currentDrawdown !== null && limits.maxAccountDrawdown !== null) {
      const actualDrawdown = input.currentDrawdown.absolute();
      const drawdownLimit = limits.maxAccountDrawdown.absolute();
      if (actualDrawdown.greaterThan(drawdownLimit)) {
        violations.push({
          rule: 'max_account_drawdown',
          limit: drawdownLimit.toString(),
          actual: actualDrawdown.toString(),
          severity: 'HIGH',
          message: `Drawdown magnitude ${actualDrawdown.toString()} exceeds limit ${drawdownLimit.toString()}`,
        });
      }
    }

    if (input.totalOpenVolume !== null && limits.maxTotalOpenVolume !== null) {
      if (input.totalOpenVolume.greaterThan(limits.maxTotalOpenVolume)) {
        violations.push({
          rule: 'max_total_open_volume',
          limit: limits.maxTotalOpenVolume.toString(),
          actual: input.totalOpenVolume.toString(),
          severity: 'MEDIUM',
          message: `Open volume ${input.totalOpenVolume.toString()} exceeds limit ${limits.maxTotalOpenVolume.toString()}`,
        });
      }
    }

    if (input.positionCount !== null && limits.maxPositionCount !== null) {
      if (input.positionCount > limits.maxPositionCount) {
        violations.push({
          rule: 'max_position_count',
          limit: limits.maxPositionCount.toString(),
          actual: input.positionCount.toString(),
          severity: 'MEDIUM',
          message: `Position count ${input.positionCount.toString()} exceeds limit ${limits.maxPositionCount.toString()}`,
        });
      }
    }

    if (input.pendingOrderCount !== null && limits.maxPendingOrderCount !== null) {
      if (input.pendingOrderCount > limits.maxPendingOrderCount) {
        violations.push({
          rule: 'max_pending_order_count',
          limit: limits.maxPendingOrderCount.toString(),
          actual: input.pendingOrderCount.toString(),
          severity: 'HIGH',
          message: `Pending order count ${input.pendingOrderCount.toString()} exceeds limit ${limits.maxPendingOrderCount.toString()}`,
        });
      }
    }

    if (input.pendingOrderVolume !== null && limits.maxPendingOrderVolume !== null) {
      if (input.pendingOrderVolume.greaterThan(limits.maxPendingOrderVolume)) {
        violations.push({
          rule: 'max_pending_order_volume',
          limit: limits.maxPendingOrderVolume.toString(),
          actual: input.pendingOrderVolume.toString(),
          severity: 'HIGH',
          message: `Pending order volume ${input.pendingOrderVolume.toString()} exceeds limit ${limits.maxPendingOrderVolume.toString()}`,
        });
      }
    }

    if (limits.allowedSymbols.length > 0 && input.openPositions.length > 0) {
      const allowedSet = new Set(limits.allowedSymbols.map((s) => s.toUpperCase()));
      for (const pos of input.openPositions) {
        if (!allowedSet.has(pos.symbol.toUpperCase())) {
          violations.push({
            rule: 'allowed_symbols',
            limit: limits.allowedSymbols.join(', '),
            actual: pos.symbol,
            severity: 'MEDIUM',
            message: `Symbol ${pos.symbol} is not in the allowed list`,
          });
        }
      }
    }

    return {
      passed: violations.length === 0,
      violations,
      isStale,
    };
  }

  private checkStaleness(input: EvaluationInput, limits: PolicyLimits): boolean {
    if (input.snapshotAgeSeconds === null) {
      return true;
    }
    return (
      input.snapshotAgeSeconds < -5 ||
      input.snapshotAgeSeconds > limits.terminalOfflineThresholdSeconds
    );
  }
}
