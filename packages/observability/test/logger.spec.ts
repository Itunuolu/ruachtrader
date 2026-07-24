import { JsonLogger, withCorrelationId } from '../src/index';

describe('structured logger', () => {
  it('adds correlation context and redacts secret-bearing attributes', () => {
    const lines: string[] = [];
    const logger = new JsonLogger('test-service', (line) => lines.push(line));

    withCorrelationId('b5d63842-bfed-4a41-88d9-11f4bbfcb71a', () => {
      logger.info('foundation test', {
        brokerPassword: 'sentinel-broker-password',
        safeValue: 'visible',
      });
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('b5d63842-bfed-4a41-88d9-11f4bbfcb71a');
    expect(lines[0]).toContain('[REDACTED]');
    expect(lines[0]).not.toContain('sentinel-broker-password');
  });
});
