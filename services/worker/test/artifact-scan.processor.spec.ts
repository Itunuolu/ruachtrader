import { createHash } from 'node:crypto';
import { Prisma } from '@ruach/database';
import {
  artifactDigestMatches,
  buildIntegrityMismatchRow,
  buildScanRowUpdate,
  type ArtifactScanRowUpdate,
} from '../src/artifact-scan.processor.js';

describe('artifact scan integrity', () => {
  it('accepts the exact queued SHA-256 digest', () => {
    const body = Buffer.from('opaque ex5 test bytes');
    const digest = createHash('sha256').update(body).digest('hex');

    expect(artifactDigestMatches(body, digest)).toBe(true);
  });

  it('rejects content changed after verification', () => {
    const originalDigest = createHash('sha256').update('original').digest('hex');

    expect(artifactDigestMatches(Buffer.from('changed'), originalDigest)).toBe(false);
  });
});

describe('artifact scan row payloads', () => {
  const scannedAt = new Date('2026-01-01T00:00:00.000Z');
  // Generated from schema.prisma, so it cannot drift from the real table.
  const columns = new Set(Object.keys(Prisma.ArtifactScanScalarFieldEnum));
  const scannedSha256 = 'a'.repeat(64);

  const clean = { engineVersion: 'clamav-local', result: 'clean', scannedSha256 } as const;
  const malicious = {
    engineVersion: 'clamav-local',
    result: 'malicious',
    scannedSha256,
    virusName: 'Ruach.Test.ScannerProof.UNOFFICIAL',
  } as const;
  const scanError = { engineVersion: 'clamav-local', result: 'error', scannedSha256 } as const;

  const rows: readonly (readonly [string, ArtifactScanRowUpdate])[] = [
    ['a clean verdict', buildScanRowUpdate(clean, scannedAt)],
    ['a detection', buildScanRowUpdate(malicious, scannedAt)],
    ['a scanner error', buildScanRowUpdate(scanError, scannedAt)],
    ['an integrity mismatch', buildIntegrityMismatchRow(scannedAt)],
  ];

  // Prisma types `updateMany` as `<T extends Args>(args: SelectSubset<T, Args>)`,
  // so `data` is inferred generically and its contents are never excess-property
  // checked: a field that is not a column typechecks and fails only when the
  // query runs. A detection wrote `virusName`, which this table has no column
  // for, so every malicious verdict aborted its transaction and left the
  // artifact short of a terminal state. Neither tsc nor the always-clean mock
  // scanner could see it, which leaves this assertion as the only guard.
  it.each(rows)('writes only real columns for %s', (_description, row) => {
    expect(Object.keys(row).filter((column) => !columns.has(column))).toStrictEqual([]);
  });

  it('records the signature name as evidence on a detection', () => {
    const row = buildScanRowUpdate(malicious, scannedAt);

    expect(row.result).toBe('MALICIOUS');
    expect(row.evidence).toStrictEqual({ virusName: 'Ruach.Test.ScannerProof.UNOFFICIAL' });
  });

  // clamd answers a z-prefixed command with a NUL-terminated reply, and a name
  // carrying that terminator cannot be stored or audited.
  it('keeps a detection name free of control bytes', () => {
    const row = buildScanRowUpdate(malicious, scannedAt);

    expect(row.evidence?.['virusName']).not.toMatch(/\p{Cc}/u);
  });

  it('names an unidentified detection rather than dropping it', () => {
    const row = buildScanRowUpdate(
      { engineVersion: 'clamav-local', result: 'malicious', scannedSha256 },
      scannedAt,
    );

    // A detection with no evidence at all reads like a clean scan in the record.
    expect(row.evidence).toStrictEqual({ virusName: 'unknown' });
  });

  it('does not record a signature name when no detection was made', () => {
    expect(buildScanRowUpdate(clean, scannedAt).evidence).toBeUndefined();
    expect(buildScanRowUpdate(scanError, scannedAt).evidence).not.toHaveProperty('virusName');
  });
});
