import { ENCRYPTION_IMPLEMENTATION_STATUS } from '../src/index';

describe('encryption package foundation', () => {
  it('has no concrete provider in Milestone 1', () => {
    expect(ENCRYPTION_IMPLEMENTATION_STATUS).toBe('abstraction-only');
  });
});
