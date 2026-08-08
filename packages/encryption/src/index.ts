import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';

export interface EncryptionContext {
  readonly purpose: string;
  readonly tenantId: string;
}

export interface EncryptedEnvelope {
  readonly algorithm: string;
  readonly ciphertext: string;
  readonly keyVersion: string;
  readonly wrappedDataKey: string;
}

export interface EncryptionProvider {
  encrypt(plaintext: string, context: EncryptionContext): Promise<EncryptedEnvelope>;
  decrypt(envelope: EncryptedEnvelope, context: EncryptionContext): Promise<string>;
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

function getMockKek(): Buffer {
  const encoded = process.env['ENCRYPTION_MOCK_KEY'];
  if (!encoded || Buffer.byteLength(encoded, 'utf8') < 32) {
    throw new Error('ENCRYPTION_MOCK_KEY must contain at least 32 UTF-8 bytes');
  }
  return createHash('sha256').update(encoded, 'utf8').digest();
}

export class MockEncryptionProvider implements EncryptionProvider {
  private readonly kek: Buffer;
  public readonly keyVersion: string;

  public constructor(kek?: Buffer) {
    this.kek = kek ?? getMockKek();
    if (this.kek.length !== 32) {
      throw new Error('Mock encryption key must be exactly 32 bytes');
    }
    this.keyVersion = 'mock-v1';
  }

  public async encrypt(plaintext: string, context: EncryptionContext): Promise<EncryptedEnvelope> {
    const dek = randomBytes(32);
    const iv = randomBytes(IV_LENGTH);
    const aad = Buffer.from(JSON.stringify(context), 'utf8');

    const cipher = createCipheriv(ALGORITHM, dek, iv);
    cipher.setAAD(aad);
    const encrypted = Buffer.concat([
      cipher.update(Buffer.from(plaintext, 'utf8')),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    const wrapIv = randomBytes(IV_LENGTH);
    const wrapCipher = createCipheriv(ALGORITHM, this.kek, wrapIv);
    wrapCipher.setAAD(aad);
    const wrapped = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
    const wrapTag = wrapCipher.getAuthTag();

    return {
      algorithm: ALGORITHM,
      ciphertext: Buffer.concat([iv, tag, encrypted]).toString('base64'),
      keyVersion: this.keyVersion,
      wrappedDataKey: Buffer.concat([wrapIv, wrapTag, wrapped]).toString('base64'),
    };
  }

  public async decrypt(envelope: EncryptedEnvelope, context: EncryptionContext): Promise<string> {
    const ciphertextRaw = Buffer.from(envelope.ciphertext, 'base64');
    const wrappedRaw = Buffer.from(envelope.wrappedDataKey, 'base64');
    const aad = Buffer.from(JSON.stringify(context), 'utf8');

    const wrapIv = wrappedRaw.subarray(0, IV_LENGTH);
    const wrapTag = wrappedRaw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const wrappedDek = wrappedRaw.subarray(IV_LENGTH + TAG_LENGTH);

    const wrapDecipher = createDecipheriv(ALGORITHM, this.kek, wrapIv);
    wrapDecipher.setAAD(aad);
    wrapDecipher.setAuthTag(wrapTag);
    const dek = Buffer.concat([wrapDecipher.update(wrappedDek), wrapDecipher.final()]);

    const iv = ciphertextRaw.subarray(0, IV_LENGTH);
    const tag = ciphertextRaw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const encrypted = ciphertextRaw.subarray(IV_LENGTH + TAG_LENGTH);

    const decipher = createDecipheriv(ALGORITHM, dek, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return decipher.update(encrypted).toString('utf8') + decipher.final().toString('utf8');
  }
}

export const ENCRYPTION_IMPLEMENTATION_STATUS = 'mock-provider-implemented' as const;
