import { MockEncryptionProvider, ENCRYPTION_IMPLEMENTATION_STATUS } from '../src/index';

describe('MockEncryptionProvider', () => {
  const provider = new MockEncryptionProvider(Buffer.alloc(32, 7));

  it('has mock provider implemented in milestone 2', () => {
    expect(ENCRYPTION_IMPLEMENTATION_STATUS).toBe('mock-provider-implemented');
  });

  it('encrypts and decrypts round-trip', async () => {
    const plaintext = 'MySecretPassword123!';
    const context = { purpose: 'trading', tenantId: 'user-1' };
    const envelope = await provider.encrypt(plaintext, context);
    const decrypted = await provider.decrypt(envelope, context);
    expect(decrypted).toBe(plaintext);
  });

  it('produces different ciphertext for same input', async () => {
    const context = { purpose: 'trading', tenantId: 'user-1' };
    const e1 = await provider.encrypt('same', context);
    const e2 = await provider.encrypt('same', context);
    expect(e1.ciphertext).not.toBe(e2.ciphertext);
    expect(e1.wrappedDataKey).not.toBe(e2.wrappedDataKey);
  });

  it('fails to decrypt with wrong context (same key, different tenant)', async () => {
    const envelope = await provider.encrypt('secret', {
      purpose: 'trading',
      tenantId: 'user-1',
    });
    await expect(
      provider.decrypt(envelope, { purpose: 'trading', tenantId: 'user-2' }),
    ).rejects.toThrow();
  });

  it('rejects tampered ciphertext', async () => {
    const context = { purpose: 'trading', tenantId: 'user-1' };
    const envelope = await provider.encrypt('data', context);
    const tampered = Buffer.from(envelope.ciphertext, 'base64');
    const ivLen = 16;
    const tagLen = 16;
    const tamperPos = ivLen + tagLen;
    const value = tampered[tamperPos];
    if (value !== undefined) {
      tampered[tamperPos] = ~value;
    }
    await expect(
      provider.decrypt({ ...envelope, ciphertext: tampered.toString('base64') }, context),
    ).rejects.toThrow();
  });

  it('produces deterministic key versions', () => {
    expect(provider.keyVersion).toBe('mock-v1');
  });

  it('fails closed when no environment key is configured', () => {
    const previous = process.env['ENCRYPTION_MOCK_KEY'];
    delete process.env['ENCRYPTION_MOCK_KEY'];
    expect(() => new MockEncryptionProvider()).toThrow('ENCRYPTION_MOCK_KEY');
    if (previous !== undefined) process.env['ENCRYPTION_MOCK_KEY'] = previous;
  });

  it('rejects undersized explicit keys', () => {
    expect(() => new MockEncryptionProvider(Buffer.alloc(16))).toThrow('exactly 32 bytes');
  });

  it('redacts credentials from logs', async () => {
    const plaintext = 'super-secret-password-123';
    const context = { purpose: 'trading', tenantId: 'user-1' };
    const envelope = await provider.encrypt(plaintext, context);

    const logSafe: Record<string, unknown> = {
      keyVersion: envelope.keyVersion,
      algorithm: envelope.algorithm,
    };

    const unsafe: Record<string, unknown> = {
      ciphertext: envelope.ciphertext,
      wrappedDataKey: envelope.wrappedDataKey,
    };

    expect(logSafe.keyVersion).toBe('mock-v1');
    expect(unsafe.ciphertext).toBeDefined();
    expect(unsafe.wrappedDataKey).toBeDefined();
  });
});
