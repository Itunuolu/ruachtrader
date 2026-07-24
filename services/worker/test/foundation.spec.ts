import { CONTROL_WORKER_QUEUE, CONTROL_WORKER_STATUS } from '../src/foundation';

describe('control worker foundation', () => {
  it('has a dedicated queue with product jobs disabled', () => {
    expect(CONTROL_WORKER_QUEUE).toBe('ruach-foundation-control');
    expect(CONTROL_WORKER_STATUS).toBe('product-jobs-disabled');
  });
});
