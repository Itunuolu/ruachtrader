import { z } from 'zod';

export const allowedEx5Extensions = ['.ex5', '.EX5'];
export const allowedSetExtensions = ['.set', '.SET'];
export const MAX_EX5_SIZE = 52_428_800;
export const MAX_SET_SIZE = 1_048_576;

export function normalizeFilename(filename: string): string {
  const normalized = filename.replace(/[/\\<>:"|?*\x00-\x1f]/gu, '_').trim();
  if (normalized.length === 0) return 'unnamed';
  if (normalized.length > 255) return normalized.slice(0, 255);
  return normalized;
}

export function hasAllowedExtension(filename: string, allowed: readonly string[]): boolean {
  const lower = filename.toLowerCase();
  return allowed.some((ext) => lower.endsWith(ext.toLowerCase()));
}

export function isPathTraversalSafe(filename: string): boolean {
  const decoded = filename.replace(/%[0-9a-fA-F]{2}/gu, '').toLowerCase();
  return !decoded.includes('..') && !decoded.includes('/') && !decoded.includes('\\');
}

export function getEx5ContentRejectionReason(body: Buffer): string | null {
  const signature = body.subarray(0, 4).toString('hex');
  if (signature === '504b0304' || signature === '504b0506' || signature === '504b0708') {
    return 'Archive files are not accepted';
  }
  if (body.subarray(0, 2).toString('ascii') === 'MZ') {
    return 'Windows executable files are not accepted';
  }

  const prefix = body.subarray(0, 8192).toString('utf8').toLowerCase();
  if (
    prefix.includes('#property') ||
    prefix.includes('void ontick(') ||
    prefix.includes('int oninit(')
  ) {
    return 'MetaTrader source files are not accepted';
  }
  return null;
}

function decodeSetFile(body: Buffer): string | null {
  try {
    if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
      if ((body.length - 2) % 2 !== 0) return null;
      return new TextDecoder('utf-16le', { fatal: true }).decode(body.subarray(2));
    }
    if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(
      body.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? body.subarray(3) : body,
    );
  } catch {
    return null;
  }
}

export function getSetContentRejectionReason(body: Buffer): string | null {
  if (body.length === 0 || body.length > MAX_SET_SIZE) return 'Settings file size is invalid';
  const signature = body.subarray(0, 4).toString('hex');
  if (
    signature === '504b0304' ||
    signature === '504b0506' ||
    signature === '504b0708' ||
    body.subarray(0, 2).toString('ascii') === 'MZ'
  ) {
    return 'Binary or archive settings files are not accepted';
  }
  const text = decodeSetFile(body);
  if (text === null) return 'Settings file encoding is not supported';
  if (/\p{Cc}/u.test(text.replace(/[\t\r\n]/gu, ''))) {
    return 'Settings file contains unsupported control characters';
  }
  const lines = text.split(/\r?\n/u);
  if (lines.length > 5_000) return 'Settings file contains too many entries';
  let entryCount = 0;
  for (const rawLine of lines) {
    if (rawLine.length > 2_048) return 'Settings entry is too long';
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith(';') || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    const key = separator > 0 ? line.slice(0, separator).trim() : '';
    const value = separator > 0 ? line.slice(separator + 1).trim() : '';
    if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/u.test(key)) {
      return 'Settings file contains a malformed entry';
    }
    if (
      /(?:^|[\\/])\.\.(?:[\\/]|$)/u.test(value) ||
      /^(?:[A-Za-z]:[\\/]|\\\\|\/)/u.test(value) ||
      /\b(?:https?|ftp):\/\//iu.test(value)
    ) {
      return 'Settings file contains an unsupported external path or URL';
    }
    entryCount += 1;
  }
  return entryCount === 0 ? 'Settings file contains no parameter entries' : null;
}

export const createArtifactSchema = z.object({
  displayName: z.string().min(1).max(100),
  originalFilename: z.string().min(1).max(255),
  declarationAccepted: z.literal(true, {
    message: 'You must declare that you own or have rights to use this EA',
  }),
  fileSizeBytes: z.number().int().min(1).max(MAX_EX5_SIZE),
});

export type CreateArtifactInput = z.infer<typeof createArtifactSchema>;

export const createSettingsSchema = z.object({
  originalFilename: z.string().min(1).max(255),
  fileSizeBytes: z.number().int().min(1).max(MAX_SET_SIZE),
});

export type CreateSettingsInput = z.infer<typeof createSettingsSchema>;

export const verifyArtifactSchema = z.object({
  storageKey: z.string().min(1),
  expectedSizeBytes: z.number().int().positive(),
  expectedSha256: z.string().length(64),
});

export type VerifyArtifactInput = z.infer<typeof verifyArtifactSchema>;
