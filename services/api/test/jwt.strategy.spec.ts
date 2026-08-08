import type { Request } from 'express';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import { JwtStrategy, type JwtPayload } from '../src/auth/jwt.strategy';

function payload(): JwtPayload {
  return {
    sub: '11111111-1111-4111-8111-111111111111',
    sessionId: '22222222-2222-4222-8222-222222222222',
    role: 'TRADER',
    type: 'access',
  };
}

describe('JWT session validation', () => {
  beforeAll(() => {
    process.env['JWT_ACCESS_SECRET'] = 'synthetic-test-jwt-secret-value-32-bytes';
  });

  it('accepts only a current active session whose user and role match the token', async () => {
    const prisma = {
      userSession: {
        findFirst: jest.fn().mockResolvedValue({
          user: {
            id: payload().sub,
            role: 'TRADER',
            status: 'ACTIVE',
          },
        }),
      },
    } as unknown as PrismaClient;
    const strategy = new JwtStrategy(prisma);

    await expect(strategy.validate({} as Request, payload())).resolves.toEqual(payload());
    expect(prisma.userSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: payload().sessionId,
          userId: payload().sub,
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
        }),
      }),
    );
  });

  it.each([
    ['revoked or expired session', null],
    ['disabled user', { user: { id: payload().sub, role: 'TRADER', status: 'DISABLED' } }],
    [
      'role changed after token issuance',
      { user: { id: payload().sub, role: 'SUPPORT_AGENT', status: 'ACTIVE' } },
    ],
  ])('rejects %s', async (_caseName, storedSession) => {
    const prisma = {
      userSession: { findFirst: jest.fn().mockResolvedValue(storedSession) },
    } as unknown as PrismaClient;
    const strategy = new JwtStrategy(prisma);

    await expect(strategy.validate({} as Request, payload())).rejects.toThrow();
  });
});
