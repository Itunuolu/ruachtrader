import argon2 from 'argon2';
import { randomBytes, createHash } from 'node:crypto';

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return argon2.verify(hash, password);
}

export function generateToken(bytes = 48): string {
  return randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export const AUTHENTICATION_CAPABILITY_STATUS = 'implemented' as const;
export type AuthenticationCapabilityStatus = typeof AUTHENTICATION_CAPABILITY_STATUS;
