import {
  SUPERVISORY_RISK_IMPLEMENTATION_STATUS,
  EvaluationEngine,
  SimpleDecimal,
} from '../src/index';
import type { EvaluationInput, PolicyLimits } from '../src/evaluation';

describe('supervisory risk package', () => {
  it('has implemented status', () => {
    expect(SUPERVISORY_RISK_IMPLEMENTATION_STATUS).toBe('implemented');
  });
});

describe('EvaluationEngine', () => {
  const engine = new EvaluationEngine();

  const D = SimpleDecimal.fromNumber;

  const baseInput: EvaluationInput = {
    dailyLoss: D(0),
    currentDrawdown: D(0),
    totalOpenVolume: D(0),
    positionCount: 0,
    pendingOrderCount: 0,
    pendingOrderVolume: D(0),
    equity: D(10000),
    marginLevel: D(500),
    balance: D(10000),
    openPositions: [],
    snapshotAgeSeconds: 10,
  };

  const baseLimits: PolicyLimits = {
    maxDailyLoss: D(-500),
    maxAccountDrawdown: D(-2000),
    maxTotalOpenVolume: D(10),
    maxPositionCount: 10,
    maxPendingOrderCount: 10,
    maxPendingOrderVolume: D(5),
    equityFloor: D(5000),
    marginLevelFloor: D(100),
    allowedSymbols: [],
    terminalOfflineThresholdSeconds: 120,
  };

  it('passes when no violations', () => {
    const result = engine.evaluate(baseInput, baseLimits);
    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);
    expect(result.isStale).toBe(false);
  });

  it('fails on stale snapshot', () => {
    const input: EvaluationInput = { ...baseInput, snapshotAgeSeconds: 300 };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.isStale).toBe(true);
    expect(result.violations.at(0)?.rule).toBe('snapshot_freshness');
  });

  it('fails on missing snapshot', () => {
    const input: EvaluationInput = { ...baseInput, snapshotAgeSeconds: null };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.isStale).toBe(true);
  });

  it('fails on unsafe future clock skew', () => {
    const result = engine.evaluate({ ...baseInput, snapshotAgeSeconds: -6 }, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.isStale).toBe(true);
  });

  it('fails on equity below floor', () => {
    const input: EvaluationInput = { ...baseInput, equity: D(4000) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'equity_floor')).toBe(true);
  });

  it('passes on equity exactly at floor', () => {
    const input: EvaluationInput = { ...baseInput, equity: D(5000) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(true);
  });

  it('fails on margin below floor', () => {
    const input: EvaluationInput = { ...baseInput, marginLevel: D(50) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'margin_level_floor')).toBe(true);
  });

  it('passes on margin exactly at floor', () => {
    const input: EvaluationInput = { ...baseInput, marginLevel: D(100) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(true);
  });

  it('fails on daily loss exceeding limit', () => {
    const input: EvaluationInput = { ...baseInput, dailyLoss: D(-600) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'max_daily_loss')).toBe(true);
  });

  it('treats positive and negative loss limits as the same explicit magnitude', () => {
    const limits: PolicyLimits = { ...baseLimits, maxDailyLoss: D(500) };
    const result = engine.evaluate({ ...baseInput, dailyLoss: D(-600) }, limits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'max_daily_loss')).toBe(true);
  });

  it('passes on daily loss exactly at limit', () => {
    const input: EvaluationInput = { ...baseInput, dailyLoss: D(-500) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(true);
  });

  it('fails on drawdown exceeding limit', () => {
    const input: EvaluationInput = { ...baseInput, currentDrawdown: D(-2500) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'max_account_drawdown')).toBe(true);
  });

  it('passes on drawdown exactly at limit', () => {
    const input: EvaluationInput = { ...baseInput, currentDrawdown: D(-2000) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(true);
  });

  it('fails on volume exceeding limit', () => {
    const input: EvaluationInput = { ...baseInput, totalOpenVolume: D(15) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'max_total_open_volume')).toBe(true);
  });

  it('passes on volume exactly at limit', () => {
    const input: EvaluationInput = { ...baseInput, totalOpenVolume: D(10) };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(true);
  });

  it('fails on position count exceeding limit', () => {
    const input: EvaluationInput = { ...baseInput, positionCount: 15 };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'max_position_count')).toBe(true);
  });

  it('passes on position count exactly at limit', () => {
    const input: EvaluationInput = { ...baseInput, positionCount: 10 };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(true);
  });

  it('fails on disallowed symbol', () => {
    const limits: PolicyLimits = { ...baseLimits, allowedSymbols: ['EURUSD'] };
    const input: EvaluationInput = {
      ...baseInput,
      openPositions: [{ symbol: 'GBPUSD', volume: D(0.1) }],
    };
    const result = engine.evaluate(input, limits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'allowed_symbols')).toBe(true);
  });

  it('passes with allowed symbols', () => {
    const limits: PolicyLimits = { ...baseLimits, allowedSymbols: ['EURUSD', 'GBPUSD'] };
    const input: EvaluationInput = {
      ...baseInput,
      openPositions: [
        { symbol: 'EURUSD', volume: D(0.1) },
        { symbol: 'GBPUSD', volume: D(0.2) },
      ],
    };
    const result = engine.evaluate(input, limits);
    expect(result.passed).toBe(true);
  });

  it('fails closed when required equity is missing', () => {
    const input: EvaluationInput = { ...baseInput, equity: null };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'risk_input_missing_equity')).toBe(true);
  });

  it('fails closed when configured margin input is missing', () => {
    const input: EvaluationInput = { ...baseInput, marginLevel: null };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.some((v) => v.rule === 'risk_input_missing_margin_level')).toBe(true);
  });

  it('rejects values that would require silent rounding', () => {
    expect(() => SimpleDecimal.fromString('1.1234567')).toThrow('Decimal(20,6)');
    expect(() => SimpleDecimal.fromNumber(Number.NaN)).toThrow('finite');
  });

  it('multiple violations at once', () => {
    const input: EvaluationInput = {
      ...baseInput,
      equity: D(4000),
      marginLevel: D(50),
      dailyLoss: D(-600),
      currentDrawdown: D(-2500),
      totalOpenVolume: D(15),
      positionCount: 15,
      snapshotAgeSeconds: 300,
    };
    const result = engine.evaluate(input, baseLimits);
    expect(result.passed).toBe(false);
    expect(result.violations.length).toBeGreaterThanOrEqual(6);
  });

  it('recovery from violation passes again', () => {
    const failingInput: EvaluationInput = { ...baseInput, equity: D(4000) };
    const failingResult = engine.evaluate(failingInput, baseLimits);
    expect(failingResult.passed).toBe(false);

    const passingInput: EvaluationInput = { ...baseInput, equity: D(10000) };
    const passingResult = engine.evaluate(passingInput, baseLimits);
    expect(passingResult.passed).toBe(true);
  });

  it('drawdown recovery passes again', () => {
    const failingInput: EvaluationInput = { ...baseInput, currentDrawdown: D(-3000) };
    expect(engine.evaluate(failingInput, baseLimits).passed).toBe(false);

    const recoveredInput: EvaluationInput = { ...baseInput, currentDrawdown: D(-1000) };
    expect(engine.evaluate(recoveredInput, baseLimits).passed).toBe(true);
  });
});
