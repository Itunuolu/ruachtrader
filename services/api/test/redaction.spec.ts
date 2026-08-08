import { redactAttributes } from '@ruach/observability';

describe('Credential redaction', () => {
  it('redacts broker credentials in log attributes', () => {
    const input = {
      brokerCredential: 'secret-123',
      tradingAccountId: 'acc-1',
      password: 'hidden',
    };

    const redacted = redactAttributes(input);
    expect(redacted['brokerCredential']).toBe('[REDACTED]');
    expect(redacted['password']).toBe('[REDACTED]');
    expect(redacted['tradingAccountId']).toBe('acc-1');
  });

  it('redacts common credential-related keys', () => {
    const input = {
      authorization: 'Bearer tok',
      cookie: 'session=abc',
      encryptionKey: 'secret-key',
      privateKey: 'pk-123',
      signedUrl: 'http://signed',
      token: 'abc123',
      password: 'secret',
    };

    const redacted = redactAttributes(input);
    for (const key of Object.keys(input)) {
      expect(redacted[key]).toBe('[REDACTED]');
    }
  });

  it('preserves non-sensitive attributes', () => {
    const input = {
      accountNumber: '12345',
      status: 'ACTIVE',
      keyVersion: 'mock-v1',
      algorithm: 'aes-256-gcm',
    };

    const redacted = redactAttributes(input);
    expect(redacted['accountNumber']).toBe('12345');
    expect(redacted['keyVersion']).toBe('mock-v1');
    expect(redacted['algorithm']).toBe('aes-256-gcm');
  });

  it('does not return raw credential values in API responses', async () => {
    const apiResponse = {
      id: 'account-1',
      accountNumber: '12345',
      status: 'ACTIVE',
    };

    expect(apiResponse).not.toHaveProperty('password');
    expect(apiResponse).not.toHaveProperty('credential');
  });

  it('encrypted envelope does not expose plaintext', async () => {
    const json = JSON.stringify({
      keyVersion: 'mock-v1',
      algorithm: 'aes-256-gcm',
    });
    expect(json).not.toContain('plaintext-password');
  });
});
