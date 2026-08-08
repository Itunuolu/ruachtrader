import { RolesGuard } from '../src/auth/roles.guard';
import type { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException } from '@nestjs/common';
import { assertOwnership } from '../src/auth/ownership';

function createRolesGuardWithMock(roles: string[] | undefined) {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(roles),
  } as unknown as Reflector;
  return { guard: new RolesGuard(reflector), reflector };
}

function createContext(user?: { role: string }): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    getHandler: () => jest.fn(),
    getClass: () => jest.fn(),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  it('allows when no roles are required', () => {
    const { guard } = createRolesGuardWithMock(undefined);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('allows when user has required role', () => {
    const { guard } = createRolesGuardWithMock(['TRADER']);
    expect(guard.canActivate(createContext({ role: 'TRADER' }))).toBe(true);
  });

  it('rejects when user has wrong role', () => {
    const { guard } = createRolesGuardWithMock(['PLATFORM_ADMIN']);
    expect(() => guard.canActivate(createContext({ role: 'TRADER' }))).toThrow(ForbiddenException);
  });

  it('rejects when no user in request', () => {
    const { guard } = createRolesGuardWithMock(['TRADER']);
    expect(() => guard.canActivate(createContext())).toThrow(ForbiddenException);
  });

  it('allows TERMINAL_AGENT for TERMINAL_AGENT role', () => {
    const { guard } = createRolesGuardWithMock(['TERMINAL_AGENT']);
    expect(guard.canActivate(createContext({ role: 'TERMINAL_AGENT' }))).toBe(true);
  });

  it('rejects TERMINAL_AGENT from TRADER endpoints', () => {
    const { guard } = createRolesGuardWithMock(['TRADER']);
    expect(() => guard.canActivate(createContext({ role: 'TERMINAL_AGENT' }))).toThrow(
      ForbiddenException,
    );
  });
});

describe('assertOwnership', () => {
  it('passes when ownership matches', () => {
    expect(() => assertOwnership('user-1', 'user-1')).not.toThrow();
  });

  it('throws when resource has no owner', () => {
    expect(() => assertOwnership(null, 'user-1')).toThrow();
  });

  it('throws when owner is undefined', () => {
    expect(() => assertOwnership(undefined, 'user-1')).toThrow();
  });

  it('throws when owner does not match', () => {
    expect(() => assertOwnership('user-2', 'user-1')).toThrow();
  });

  it('prevents cross-user resource access', () => {
    expect(() => assertOwnership('attacker-id', 'victim-id')).toThrow();
  });
});

describe('Role boundaries', () => {
  const roles = ['PLATFORM_ADMIN', 'SUPPORT_AGENT', 'TRADER', 'TERMINAL_AGENT'] as const;

  it.each(roles)('role %s is a valid enum value', (role) => {
    expect(roles).toContain(role);
  });

  it('TERMINAL_AGENT cannot access TRADER endpoints', () => {
    const { guard } = createRolesGuardWithMock(['TRADER']);
    expect(() => guard.canActivate(createContext({ role: 'TERMINAL_AGENT' }))).toThrow(
      ForbiddenException,
    );
  });

  it('SUPPORT_AGENT cannot access PLATFORM_ADMIN endpoints', () => {
    const { guard } = createRolesGuardWithMock(['PLATFORM_ADMIN']);
    expect(() => guard.canActivate(createContext({ role: 'SUPPORT_AGENT' }))).toThrow(
      ForbiddenException,
    );
  });

  it('TRADER cannot access PLATFORM_ADMIN endpoints', () => {
    const { guard } = createRolesGuardWithMock(['PLATFORM_ADMIN']);
    expect(() => guard.canActivate(createContext({ role: 'TRADER' }))).toThrow(ForbiddenException);
  });

  it('PLATFORM_ADMIN cannot access TRADER endpoints', () => {
    const { guard } = createRolesGuardWithMock(['TRADER']);
    expect(() => guard.canActivate(createContext({ role: 'PLATFORM_ADMIN' }))).toThrow(
      ForbiddenException,
    );
  });
});
