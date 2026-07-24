import { EnvironmentValidationError, parseEnvironment, tcpPortSchema } from '../src/index';
import { z } from 'zod';

describe('environment validation', () => {
  const schema = z.object({ PORT: tcpPortSchema });

  it('parses a valid port', () => {
    expect(parseEnvironment(schema, { PORT: '3001' }).PORT).toBe(3001);
  });

  it('reports only invalid keys', () => {
    expect(() => parseEnvironment(schema, { PORT: 'not-a-port' })).toThrow(
      EnvironmentValidationError,
    );
  });
});
