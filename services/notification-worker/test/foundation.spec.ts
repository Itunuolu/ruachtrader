import { NOTIFICATION_DELIVERY_STATUS, NOTIFICATION_WORKER_QUEUE } from '../src/foundation';

describe('notification worker foundation', () => {
  it('has a dedicated queue with delivery disabled', () => {
    expect(NOTIFICATION_WORKER_QUEUE).toBe('ruach-foundation-notifications');
    expect(NOTIFICATION_DELIVERY_STATUS).toBe('not-implemented');
  });
});
