import { z } from 'zod';

export const allowedEx5Extensions = ['.ex5', '.EX5'];
export const allowedSetExtensions = ['.set', '.SET'];
export const MAX_EX5_SIZE = 52_428_800;
export const MAX_SET_SIZE = 1_048_576;

/**
 * Floor for a compiled MetaTrader 5 program. Even a trivial EA compiles to
 * several kilobytes, so this is set well below any real artifact: it exists to
 * reject stub and filler uploads, not to fingerprint a compiler build.
 */
export const MIN_EX5_SIZE = 1_024;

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

// ---------------------------------------------------------------------------
// Compiled EA (.ex5) content validation
//
// AGENTS.md requires that we accept only compiled MetaTrader 5 programs, reject
// DLL-enabled EAs, and never inspect an artifact in order to recover or
// reconstruct its source or logic. Every check below is therefore confined to
// container-level evidence: leading magic bytes, byte-frequency statistics, and
// imported module names. Nothing here interprets bytecode.
// ---------------------------------------------------------------------------

const EX5_ARCHIVE_REJECTION = 'Archive files are not accepted';
const EX5_EXECUTABLE_REJECTION = 'Windows executable files are not accepted';
const EX5_SOURCE_REJECTION = 'MetaTrader source files are not accepted';
const EX5_DLL_REJECTION = 'EAs that import DLLs are not accepted';
const EX5_TOO_SMALL_REJECTION = 'File is too small to be a compiled MetaTrader 5 program';
const EX5_SHAPE_REJECTION = 'File is not a compiled MetaTrader 5 program';

/**
 * Containers that must never be admitted under an `.ex5` name. The compressed
 * formats matter as much as the executable ones: their payloads are
 * high-entropy, so they would otherwise satisfy the packed-binary checks below.
 */
const rejectedEx5Signatures = [
  { magicHex: '504b0304', reason: EX5_ARCHIVE_REJECTION }, // zip local file header
  { magicHex: '504b0506', reason: EX5_ARCHIVE_REJECTION }, // zip end of central directory
  { magicHex: '504b0708', reason: EX5_ARCHIVE_REJECTION }, // zip spanned archive
  { magicHex: '1f8b', reason: EX5_ARCHIVE_REJECTION }, // gzip
  { magicHex: '425a68', reason: EX5_ARCHIVE_REJECTION }, // bzip2
  { magicHex: '377abcaf271c', reason: EX5_ARCHIVE_REJECTION }, // 7-zip
  { magicHex: '52617221', reason: EX5_ARCHIVE_REJECTION }, // rar
  { magicHex: 'fd377a585a00', reason: EX5_ARCHIVE_REJECTION }, // xz
  { magicHex: '4d5a', reason: EX5_EXECUTABLE_REJECTION }, // dos/pe "MZ"
  { magicHex: '7f454c46', reason: EX5_EXECUTABLE_REJECTION }, // elf
  { magicHex: 'cffaedfe', reason: EX5_EXECUTABLE_REJECTION }, // mach-o 64-bit
  { magicHex: 'cefaedfe', reason: EX5_EXECUTABLE_REJECTION }, // mach-o 32-bit
  { magicHex: 'd0cf11e0a1b11ae1', reason: EX5_EXECUTABLE_REJECTION }, // ole compound (msi/doc)
  { magicHex: '25504446', reason: EX5_SHAPE_REJECTION }, // pdf
].map((entry) => ({ magic: Buffer.from(entry.magicHex, 'hex'), reason: entry.reason }));

/**
 * Exact `.ex5` header magics, applied as an allowlist when populated.
 *
 * MetaQuotes does not publish the compiled-program format and the leading bytes
 * vary by compiler build, so this list is intentionally empty: shipping a
 * guessed magic would reject legitimate EAs, which is a worse failure than the
 * structural checks below. Populate it with lowercase hex prefixes taken from
 * real terminal-produced artifacts and it becomes an exact positive check with
 * no other code change.
 */
export const knownEx5HeaderSignatures: readonly string[] = [];

/**
 * Module names that indicate a native DLL import. A compiled EA stores the
 * module it imports as a literal string, so matching those literals is
 * sufficient and requires no bytecode parsing. Matching is case insensitive and
 * covers both ASCII and UTF-16LE, because MQL5 holds strings as UTF-16 while the
 * module table itself is byte oriented.
 */
const dllModuleNeedles: readonly string[] = [
  '.dll',
  'advapi32',
  'crypt32',
  'gdi32',
  'iphlpapi',
  'kernel32',
  'msvcrt',
  'netapi32',
  'ntdll',
  'ole32',
  'oleaut32',
  'psapi',
  'secur32',
  'shell32',
  'urlmon',
  'user32',
  'winhttp',
  'wininet',
  'winmm',
  'ws2_32',
  'wsock32',
];

/** Bytes sampled from the head of the file for the byte-frequency checks. */
const EX5_SAMPLE_BYTES = 65_536;

/**
 * Loose bounds on what a packed binary looks like. A compiled MQL5 program
 * spreads byte values widely and is not readable text; these thresholds are
 * generous so that padding-heavy real artifacts still pass.
 */
const EX5_MIN_DISTINCT_BYTES = 32;
const EX5_MAX_BYTE_DOMINANCE_RATIO = 0.9;
const EX5_MAX_PRINTABLE_RATIO = 0.95;

const ASCII_UPPERCASE_START = 0x41;
const ASCII_UPPERCASE_END = 0x5a;
const ASCII_CASE_OFFSET = 0x20;

function toLowerAsciiByte(byte: number): number {
  return byte >= ASCII_UPPERCASE_START && byte <= ASCII_UPPERCASE_END
    ? byte + ASCII_CASE_OFFSET
    : byte;
}

const dllNeedlesByFirstByte = ((): ReadonlyMap<number, readonly string[]> => {
  const index = new Map<number, string[]>();
  for (const needle of dllModuleNeedles) {
    const firstByte = needle.charCodeAt(0);
    const bucket = index.get(firstByte);
    if (bucket) bucket.push(needle);
    else index.set(firstByte, [needle]);
  }
  return index;
})();

/**
 * Case-insensitive needle match at a byte offset. `stride` is 1 for ASCII and 2
 * for UTF-16LE, where every second byte of a Latin-1 character is zero.
 */
function matchesNeedleAt(body: Buffer, index: number, needle: string, stride: number): boolean {
  if (index + needle.length * stride > body.length) return false;
  for (let position = 0; position < needle.length; position += 1) {
    const offset = index + position * stride;
    const byte = body[offset];
    if (byte === undefined || toLowerAsciiByte(byte) !== needle.charCodeAt(position)) return false;
    if (stride === 2 && body[offset + 1] !== 0x00) return false;
  }
  return true;
}

function importsNativeModule(body: Buffer): boolean {
  for (let index = 0; index < body.length; index += 1) {
    const byte = body[index];
    if (byte === undefined) continue;
    const candidates = dllNeedlesByFirstByte.get(toLowerAsciiByte(byte));
    if (!candidates) continue;
    for (const needle of candidates) {
      if (matchesNeedleAt(body, index, needle, 1) || matchesNeedleAt(body, index, needle, 2)) {
        return true;
      }
    }
  }
  return false;
}

function summarizeEx5Sample(sample: Buffer): {
  distinctBytes: number;
  dominanceRatio: number;
  printableRatio: number;
} {
  const histogram = new Uint32Array(256);
  let printableBytes = 0;
  for (const byte of sample) {
    histogram[byte] = (histogram[byte] ?? 0) + 1;
    const isPrintable = byte >= 0x20 && byte <= 0x7e;
    const isTextWhitespace = byte === 0x09 || byte === 0x0a || byte === 0x0d;
    if (isPrintable || isTextWhitespace) printableBytes += 1;
  }

  let distinctBytes = 0;
  let highestCount = 0;
  for (const count of histogram) {
    if (count > 0) distinctBytes += 1;
    if (count > highestCount) highestCount = count;
  }

  return {
    distinctBytes,
    dominanceRatio: highestCount / sample.length,
    printableRatio: printableBytes / sample.length,
  };
}

function findRejectedEx5Signature(body: Buffer): string | null {
  for (const { magic, reason } of rejectedEx5Signatures) {
    if (body.length >= magic.length && body.subarray(0, magic.length).equals(magic)) {
      return reason;
    }
  }
  return null;
}

function hasAllowedEx5Header(body: Buffer): boolean {
  if (knownEx5HeaderSignatures.length === 0) return true;
  return knownEx5HeaderSignatures.some((magicHex) => {
    const magic = Buffer.from(magicHex, 'hex');
    return body.length >= magic.length && body.subarray(0, magic.length).equals(magic);
  });
}

export function getEx5ContentRejectionReason(body: Buffer): string | null {
  const signatureRejection = findRejectedEx5Signature(body);
  if (signatureRejection) return signatureRejection;

  const prefix = body.subarray(0, EX5_SAMPLE_BYTES).toString('utf8').toLowerCase();
  if (
    prefix.includes('#property') ||
    prefix.includes('#import') ||
    prefix.includes('void ontick(') ||
    prefix.includes('int oninit(')
  ) {
    return EX5_SOURCE_REJECTION;
  }

  if (importsNativeModule(body)) {
    return EX5_DLL_REJECTION;
  }

  if (body.length < MIN_EX5_SIZE) {
    return EX5_TOO_SMALL_REJECTION;
  }

  const sample = summarizeEx5Sample(body.subarray(0, EX5_SAMPLE_BYTES));
  if (
    sample.printableRatio > EX5_MAX_PRINTABLE_RATIO ||
    sample.distinctBytes < EX5_MIN_DISTINCT_BYTES ||
    sample.dominanceRatio > EX5_MAX_BYTE_DOMINANCE_RATIO
  ) {
    return EX5_SHAPE_REJECTION;
  }

  return hasAllowedEx5Header(body) ? null : EX5_SHAPE_REJECTION;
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
