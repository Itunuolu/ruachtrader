import { CONTROL_WORKER_QUEUE, CONTROL_WORKER_STATUS } from '../src/foundation.js';
import { loadWorkerEnvironment } from '../src/environment.js';

describe('control worker foundation', () => {
  it('has a dedicated queue with product jobs enabled', () => {
    expect(CONTROL_WORKER_QUEUE).toBe('ruach-foundation-control');
    expect(CONTROL_WORKER_STATUS).toBe('product-jobs-enabled');
  });
});

describe('worker security configuration', () => {
  const baseEnvironment = {
    NODE_ENV: 'test',
    REDIS_URL: 'redis://127.0.0.1:6379',
    COMMAND_SIGNING_KEY: 'c'.repeat(32),
    S3_WORKER_ACCESS_KEY: 'worker-user',
    S3_WORKER_SECRET_KEY: 'w'.repeat(32),
    AUDIT_INTEGRITY_KEY: 'a'.repeat(32),
  };

  it('requires scoped worker object-storage credentials', () => {
    const withoutScopedAccess: Record<string, string | undefined> = { ...baseEnvironment };
    delete withoutScopedAccess['S3_WORKER_ACCESS_KEY'];
    expect(() => loadWorkerEnvironment(withoutScopedAccess)).toThrow('S3_WORKER_ACCESS_KEY');
  });

  it('rejects disabled malware scanning in production', () => {
    expect(() =>
      loadWorkerEnvironment({
        ...baseEnvironment,
        NODE_ENV: 'production',
        S3_ENDPOINT: 'https://storage.example.test',
        CLAMAV_DISABLE: 'true',
      }),
    ).toThrow('CLAMAV_DISABLE');
  });
});
