/**
 * Deterministic stand-in for a compiled MetaTrader 5 program.
 *
 * The `.ex5` format is proprietary, so this reproduces only the properties the
 * API's content validator actually checks: a packed binary of plausible length
 * whose byte values are spread across the full range and which references no
 * native module. Bytes come from a fixed linear congruential generator so that
 * every run — and every failure — is reproducible.
 *
 * Kept deliberately in step with `services/api/test/helpers/synthetic-ex5.ts`;
 * the two test scopes build separately, so the generator is duplicated rather
 * than shared across packages.
 */
export function buildSyntheticEx5(sizeBytes = 4_096): Buffer {
  const body = Buffer.alloc(sizeBytes);
  let state = 0x9e3779b9;
  for (let index = 0; index < sizeBytes; index += 1) {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    body[index] = (state >>> 24) & 0xff;
  }
  return body;
}

/**
 * A synthetic artifact that embeds a native module name, standing in for a
 * compiled EA built with DLL imports enabled. MQL5 holds strings as UTF-16, so
 * that is the default encoding here.
 */
export function buildSyntheticEx5WithModuleReference(
  moduleName: string,
  encoding: 'ascii' | 'utf16le' = 'utf16le',
): Buffer {
  const body = buildSyntheticEx5();
  Buffer.from(moduleName, encoding).copy(body, 512);
  return body;
}
