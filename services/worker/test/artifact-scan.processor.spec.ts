import { createHash } from 'node:crypto';
import { artifactDigestMatches } from '../src/artifact-scan.processor.js';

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
