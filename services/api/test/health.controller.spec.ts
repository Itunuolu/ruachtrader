import { HealthController } from '../src/health.controller';

describe('API foundation health', () => {
  const controller = new HealthController();

  it('returns minimal liveness', () => {
    expect(controller.live()).toEqual({ status: 'live' });
  });

  it('returns minimal readiness', () => {
    expect(controller.ready()).toEqual({ status: 'ready' });
  });
});
