import { getNotificationDefaults, computeDedupKey, NOTIFICATION_TYPES } from '../src/index.js';

describe('Notification defaults', () => {
  for (const ntype of NOTIFICATION_TYPES) {
    it(`has defaults for ${ntype}`, () => {
      const defs = getNotificationDefaults(ntype);
      expect(defs.title).toBeTruthy();
      expect(defs.body).toBeTruthy();
      expect(['LOW', 'NORMAL', 'HIGH', 'CRITICAL']).toContain(defs.priority);
      expect(defs.defaultChannels.length).toBeGreaterThan(0);
    });
  }
});

describe('computeDedupKey', () => {
  it('generates a global key when no deployment', () => {
    expect(computeDedupKey('u1', 'EA_UPLOADED')).toBe('u1:EA_UPLOADED:global');
  });

  it('includes deployment id when provided', () => {
    expect(computeDedupKey('u1', 'EA_STARTED', 'dep1')).toBe('u1:EA_STARTED:dep1');
  });

  it('produces different keys for different users', () => {
    const a = computeDedupKey('u1', 'RISK_WARNING', 'dep1');
    const b = computeDedupKey('u2', 'RISK_WARNING', 'dep1');
    expect(a).not.toBe(b);
  });

  it('produces different keys for different types', () => {
    const a = computeDedupKey('u1', 'RISK_WARNING', 'dep1');
    const b = computeDedupKey('u1', 'RISK_LIMIT_BREACHED', 'dep1');
    expect(a).not.toBe(b);
  });
});

describe('Priority ordering', () => {
  it('critical notifications include email by default', () => {
    for (const ntype of NOTIFICATION_TYPES) {
      const defs = getNotificationDefaults(ntype);
      if (defs.priority === 'CRITICAL') {
        expect(defs.defaultChannels).toContain('EMAIL');
      }
    }
  });
});
