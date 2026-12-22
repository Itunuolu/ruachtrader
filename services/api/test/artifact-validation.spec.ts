import {
  getEx5ContentRejectionReason,
  getSetContentRejectionReason,
} from '../src/artifacts/dto/artifact.dto';
import { buildSyntheticEx5, buildSyntheticEx5WithModuleReference } from './helpers/synthetic-ex5';

describe('EA artifact content validation', () => {
  it('accepts a packed binary that imports no native module', () => {
    expect(getEx5ContentRejectionReason(buildSyntheticEx5())).toBeNull();
  });

  it('rejects archives disguised with an .ex5 filename', () => {
    expect(getEx5ContentRejectionReason(Buffer.from('504b030400000000', 'hex'))).toBe(
      'Archive files are not accepted',
    );
  });

  it('rejects Windows executables disguised with an .ex5 filename', () => {
    expect(getEx5ContentRejectionReason(Buffer.from('MZ executable'))).toBe(
      'Windows executable files are not accepted',
    );
  });

  it('rejects MetaTrader source disguised with an .ex5 filename', () => {
    expect(
      getEx5ContentRejectionReason(Buffer.from('#property strict\nvoid OnTick() { /* source */ }')),
    ).toBe('MetaTrader source files are not accepted');
  });

  it('rejects source that declares a DLL import', () => {
    expect(
      getEx5ContentRejectionReason(Buffer.from('#import "kernel32.dll"\nint GetLastError();')),
    ).toBe('MetaTrader source files are not accepted');
  });

  // Compressed containers are high-entropy, so they would satisfy the
  // packed-binary checks if their magic bytes were not matched explicitly.
  it.each([
    ['gzip', '1f8b08000000000000ff'],
    ['bzip2', '425a683931415926535900'],
    ['7-zip', '377abcaf271c0004'],
    ['rar', '526172211a0700cf'],
    ['xz', 'fd377a585a000004e6d6b4'],
  ])('rejects a %s container', (_description, magicHex) => {
    const body = Buffer.concat([Buffer.from(magicHex, 'hex'), buildSyntheticEx5()]);
    expect(getEx5ContentRejectionReason(body)).toBe('Archive files are not accepted');
  });

  it.each([
    ['elf', '7f454c4602010100'],
    ['mach-o', 'cffaedfe0c000001'],
    ['ole compound', 'd0cf11e0a1b11ae1'],
  ])('rejects a %s executable container', (_description, magicHex) => {
    const body = Buffer.concat([Buffer.from(magicHex, 'hex'), buildSyntheticEx5()]);
    expect(getEx5ContentRejectionReason(body)).toBe('Windows executable files are not accepted');
  });

  describe('DLL import detection', () => {
    it.each([
      ['kernel32.dll', 'utf16le' as const],
      ['kernel32.dll', 'ascii' as const],
      ['KERNEL32.DLL', 'ascii' as const],
      ['MyStrategyBridge.dll', 'utf16le' as const],
      ['ws2_32', 'utf16le' as const],
      ['wininet', 'ascii' as const],
    ])('rejects a compiled EA referencing %s as %s', (moduleName, encoding) => {
      expect(
        getEx5ContentRejectionReason(buildSyntheticEx5WithModuleReference(moduleName, encoding)),
      ).toBe('EAs that import DLLs are not accepted');
    });

    it('does not reject an EA that only references another .ex5 module', () => {
      expect(
        getEx5ContentRejectionReason(buildSyntheticEx5WithModuleReference('SharedLibrary.ex5')),
      ).toBeNull();
    });
  });

  describe('positive compiled-program checks', () => {
    it('rejects uniform filler that carries no compiled structure', () => {
      expect(getEx5ContentRejectionReason(Buffer.alloc(2_048, 0xeb))).toBe(
        'File is not a compiled MetaTrader 5 program',
      );
    });

    it('rejects filler sparsely seeded with random bytes', () => {
      const body = Buffer.alloc(4_096, 0xeb);
      for (let index = 0; index < body.length; index += 64) {
        body[index] = index % 251;
      }
      expect(getEx5ContentRejectionReason(body)).toBe(
        'File is not a compiled MetaTrader 5 program',
      );
    });

    it('rejects plain text that avoids every source token', () => {
      const body = Buffer.from(
        'lorem ipsum dolor sit amet, consectetur adipiscing elit\n'.repeat(64),
      );
      expect(getEx5ContentRejectionReason(body)).toBe(
        'File is not a compiled MetaTrader 5 program',
      );
    });

    it('rejects a truncated stub too small to be a compiled program', () => {
      expect(getEx5ContentRejectionReason(Buffer.from([0x11, 0xa3, 0x00, 0xff, 0x7c]))).toBe(
        'File is too small to be a compiled MetaTrader 5 program',
      );
    });
  });
});

describe('EA settings content validation', () => {
  it('accepts bounded data-only MetaTrader settings', () => {
    expect(
      getSetContentRejectionReason(
        Buffer.from('; synthetic settings\nLots=0.10||0.01||0.01||1.00||N\nUseStopLoss=true'),
      ),
    ).toBeNull();
  });

  it.each([
    ['archive', Buffer.from('504b030400000000', 'hex')],
    ['executable', Buffer.from('MZ executable')],
    ['malformed entry', Buffer.from('not-an-assignment')],
    ['external URL', Buffer.from('Endpoint=https://attacker.example.test/collect')],
    ['traversal path', Buffer.from('Companion=../outside/file.dat')],
  ])('rejects %s content', (_description, body) => {
    expect(getSetContentRejectionReason(body)).not.toBeNull();
  });
});
