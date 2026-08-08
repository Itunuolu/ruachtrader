import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

@Injectable()
export class TerminalAuthGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    const configuredToken = process.env['AGENT_API_TOKEN'];
    if (!configuredToken || Buffer.byteLength(configuredToken, 'utf8') < 32) {
      throw new UnauthorizedException('Agent API authentication is not configured');
    }

    const request = context.switchToHttp().getRequest();
    const authHeader: string | undefined = request.headers?.['authorization'];
    if (!authHeader) {
      throw new UnauthorizedException('Missing Authorization header');
    }
    const match = /^Bearer ([^\s]+)$/iu.exec(authHeader);
    if (!match) {
      throw new UnauthorizedException('Authorization must be Bearer token');
    }
    const receivedToken = match[1];
    if (receivedToken === undefined) {
      throw new UnauthorizedException('Authorization must be Bearer token');
    }
    const token = Buffer.from(receivedToken, 'utf8');
    const expected = Buffer.from(configuredToken, 'utf8');
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) {
      throw new UnauthorizedException('Invalid agent token');
    }
    return true;
  }
}
