import { mockNotifications } from '../src/lib/data';

describe('Mock notification data', () => {
  it('has at least one notification of each priority', () => {
    expect(mockNotifications.some((n) => n.priority === 'CRITICAL')).toBe(true);
    expect(mockNotifications.some((n) => n.priority === 'HIGH')).toBe(true);
    expect(mockNotifications.some((n) => n.priority === 'NORMAL')).toBe(true);
  });

  it('has some unread and some read notifications', () => {
    expect(mockNotifications.some((n) => n.read)).toBe(true);
    expect(mockNotifications.some((n) => !n.read)).toBe(true);
  });

  it('notifications have at least one delivery each', () => {
    for (const n of mockNotifications) {
      expect(n.deliveries.length).toBeGreaterThan(0);
    }
  });

  it('some notifications have deep links', () => {
    expect(mockNotifications.some((n) => n.deepLink !== undefined)).toBe(true);
  });

  it('notifications cover all key types', () => {
    const types = new Set(mockNotifications.map((n) => n.notificationType));
    expect(types.has('ACCOUNT_ADDED')).toBe(true);
    expect(types.has('EA_UPLOADED')).toBe(true);
    expect(types.has('SCAN_PASSED')).toBe(true);
    expect(types.has('SCAN_FAILED')).toBe(true);
    expect(types.has('TERMINAL_OFFLINE')).toBe(true);
    expect(types.has('RISK_LIMIT_BREACHED')).toBe(true);
  });

  it('notifications reference existing users', () => {
    const userIds = new Set(mockNotifications.map((n) => n.userId));
    expect(userIds.has('u1')).toBe(true);
    expect(userIds.has('u2')).toBe(true);
  });
});
