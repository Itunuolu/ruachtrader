import { aggregateHealth, ok, degraded, unhealthy } from '../src/index';

describe('health aggregation', () => {
  it('returns healthy when all checks pass', () => {
    const result = aggregateHealth([ok('database'), ok('redis')]);
    expect(result.status).toBe('healthy');
  });

  it('returns degraded when one check is degraded', () => {
    const result = aggregateHealth([ok('database'), degraded('redis', 'high latency')]);
    expect(result.status).toBe('degraded');
  });

  it('returns unhealthy when any check is unhealthy', () => {
    const result = aggregateHealth([ok('database'), unhealthy('redis', 'connection refused')]);
    expect(result.status).toBe('unhealthy');
  });

  it('includes all check results', () => {
    const result = aggregateHealth([ok('database'), unhealthy('object_storage', 'timeout')]);
    expect(result.checks).toHaveLength(2);
  });
});
