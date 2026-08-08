import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import { DI_TOKENS } from '../common/di-tokens.js';

export interface JwtPayload {
  sub: string;
  role: string;
  sessionId: string;
  type: 'access';
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  public constructor(@Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env['JWT_ACCESS_SECRET'] ?? '',
      passReqToCallback: true,
    });
  }

  public async validate(_request: Request, payload: JwtPayload): Promise<JwtPayload> {
    if (payload.type !== 'access') {
      throw new UnauthorizedException();
    }
    const session = await this.prisma.userSession.findFirst({
      where: {
        id: payload.sessionId,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: { select: { id: true, role: true, status: true } } },
    });
    if (
      !session ||
      session.user.id !== payload.sub ||
      session.user.status !== 'ACTIVE' ||
      session.user.role !== payload.role
    ) {
      throw new UnauthorizedException();
    }
    return { ...payload, role: session.user.role };
  }
}
