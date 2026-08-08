import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

@Injectable()
export class DemoVerifierGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    const configuredToken = process.env['DEMO_VERIFIER_API_TOKEN'];
    if (!configuredToken || Buffer.byteLength(configuredToken, 'utf8') < 32) {
      throw new UnauthorizedException('Demo verifier authentication is not configured');
    }
    const request = context.switchToHttp().getRequest();
    const authHeader: string | undefined = request.headers?.['authorization'];
    const match = authHeader ? /^Bearer ([^\s]+)$/u.exec(authHeader) : null;
    const received = match?.[1];
    if (!received) {
      throw new UnauthorizedException('Demo verifier Bearer token is required');
    }
    const actual = Buffer.from(received, 'utf8');
    const expected = Buffer.from(configuredToken, 'utf8');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException('Invalid demo verifier token');
    }
    return true;
  }
}
