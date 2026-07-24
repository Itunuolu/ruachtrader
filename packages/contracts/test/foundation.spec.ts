import { CONTRACT_SCHEMA_VERSION } from '../src/index';

describe('contracts foundation', () => {
  it('exposes the foundation contract version', () => {
    expect(CONTRACT_SCHEMA_VERSION).toBe('foundation-v1');
  });
});
