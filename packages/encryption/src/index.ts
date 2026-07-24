export interface EncryptionContext {
  readonly purpose: string;
  readonly tenantId: string;
}

export interface EncryptedEnvelope {
  readonly algorithm: string;
  readonly ciphertext: Uint8Array;
  readonly keyVersion: string;
  readonly wrappedDataKey: Uint8Array;
}

export interface EncryptionProvider {
  encrypt(plaintext: Uint8Array, context: EncryptionContext): Promise<EncryptedEnvelope>;
  decrypt(envelope: EncryptedEnvelope, context: EncryptionContext): Promise<Uint8Array>;
}

export const ENCRYPTION_IMPLEMENTATION_STATUS = 'abstraction-only' as const;
