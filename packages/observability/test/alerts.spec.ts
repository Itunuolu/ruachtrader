import { ALERT_RULES } from '../src/index';

describe('alert rules', () => {
  it('defines all expected alert rules', () => {
    const names = ALERT_RULES.map((r) => r.name).sort();
    expect(names).toEqual([
      'ArtifactScanFailure',
      'CredentialDecryptionFailure',
      'DatabaseFailure',
      'HighCommandFailureRate',
      'HostOffline',
      'ObjectStorageFailure',
      'QueueBacklog',
      'ReconciliationFailure',
      'RepeatedAuthFailure',
      'StaleAccountSnapshot',
      'TerminalOffline',
    ]);
  });

  it('all rules have required fields', () => {
    for (const rule of ALERT_RULES) {
      expect(rule.name).toBeTruthy();
      expect(rule.description).toBeTruthy();
      expect(rule.severity).toMatch(/^(critical|warning|info)$/);
      expect(rule.condition).toBeTruthy();
      expect(rule.duration).toMatch(/^\d+[mhs]$/);
      expect(rule.summary).toBeTruthy();
    }
  });

  it('has at least one critical severity rule', () => {
    const critical = ALERT_RULES.filter((r) => r.severity === 'critical');
    expect(critical.length).toBeGreaterThanOrEqual(1);
  });
});
