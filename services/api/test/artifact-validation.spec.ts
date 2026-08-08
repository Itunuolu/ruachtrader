import {
  getEx5ContentRejectionReason,
  getSetContentRejectionReason,
} from '../src/artifacts/dto/artifact.dto';

describe('EA artifact content validation', () => {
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

  it('allows opaque binary content to continue to malware scanning', () => {
    expect(getEx5ContentRejectionReason(Buffer.from([0x11, 0xa3, 0x00, 0xff, 0x7c]))).toBeNull();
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
