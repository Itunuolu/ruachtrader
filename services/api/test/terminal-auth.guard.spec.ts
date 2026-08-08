import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { TerminalAuthGuard } from '../src/terminal/terminal-auth.guard';

const TOKEN = 'synthetic-agent-api-token-32-bytes-minimum';

function contextWithAuthorization(authorization?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: authorization === undefined ? {} : { authorization },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('TerminalAuthGuard', () => {
  const previousToken = process.env['AGENT_API_TOKEN'];
  const guard = new TerminalAuthGuard();

  afterAll(() => {
    if (previousToken === undefined) {
      delete process.env['AGENT_API_TOKEN'];
    } else {
      process.env['AGENT_API_TOKEN'] = previousToken;
    }
  });

  it('fails closed when agent authentication is not configured', () => {
    delete process.env['AGENT_API_TOKEN'];

    expect(() => guard.canActivate(contextWithAuthorization(`Bearer ${TOKEN}`))).toThrow(
      new UnauthorizedException('Agent API authentication is not configured'),
    );
  });

  it('rejects malformed and incorrect bearer tokens', () => {
    process.env['AGENT_API_TOKEN'] = TOKEN;

    expect(() => guard.canActivate(contextWithAuthorization(`Basic ${TOKEN}`))).toThrow(
      'Authorization must be Bearer token',
    );
    expect(() =>
      guard.canActivate(contextWithAuthorization('Bearer different-agent-api-token-32-bytes')),
    ).toThrow('Invalid agent token');
  });

  it('accepts the configured bearer token', () => {
    process.env['AGENT_API_TOKEN'] = TOKEN;

    expect(guard.canActivate(contextWithAuthorization(`Bearer ${TOKEN}`))).toBe(true);
  });
});
