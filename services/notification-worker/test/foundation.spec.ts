import { NOTIFICATION_WORKER_QUEUE } from '../src/foundation';

describe('notification worker foundation', () => {
  it('has a dedicated queue name', () => {
    expect(NOTIFICATION_WORKER_QUEUE).toBe('ruach-notifications');
  });
});
