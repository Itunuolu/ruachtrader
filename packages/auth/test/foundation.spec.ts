import { AUTHENTICATION_CAPABILITY_STATUS } from '../src/index';

describe('authentication package foundation', () => {
  it('remains explicitly unimplemented in Milestone 1', () => {
    expect(AUTHENTICATION_CAPABILITY_STATUS).toBe('not-implemented');
  });
});
