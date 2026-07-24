import { SUPERVISORY_RISK_IMPLEMENTATION_STATUS } from '../src/index';

describe('supervisory risk package foundation', () => {
  it('cannot be mistaken for an active safety control', () => {
    expect(SUPERVISORY_RISK_IMPLEMENTATION_STATUS).toBe('not-implemented');
  });
});
