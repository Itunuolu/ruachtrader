import { ExecutionContext, Injectable } from '@nestjs/common';
import {
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { RATE_LIMIT_CATEGORY_KEY } from './rate-limits.js';

type RequestWithActor = {
  ip?: string;
  user?: { sub?: string };
};

/**
 * Counts requests per signed-in user and per limit category.
 *
 * The stock guard counts per IP and per route: one account could spend
 * another's budget, everyone behind one address would share a single budget,
 * and routes that should draw on one budget, such as every way of stopping a
 * deployment, would each get their own. This guard keys by actor and by
 * category instead. An anonymous caller is still counted, by address.
 *
 * Counts live in the memory of one API instance, so the limit is exact for one
 * instance and approximate behind several.
 */
@Injectable()
export class ActorThrottlerGuard extends ThrottlerGuard {
  public constructor(
    options: ThrottlerModuleOptions,
    storageService: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storageService, reflector);
  }

  protected override async getTracker(
    req: Record<string, unknown>,
    context?: ExecutionContext,
  ): Promise<string> {
    const request = req as RequestWithActor;
    const actor = request.user?.sub ?? `ip:${request.ip ?? 'unknown'}`;
    const category =
      context === undefined
        ? 'uncategorised'
        : (this.reflector.getAllAndOverride<string>(RATE_LIMIT_CATEGORY_KEY, [
            context.getHandler(),
            context.getClass(),
          ]) ?? `${context.getClass().name}.${context.getHandler().name}`);
    return `${actor}|${category}`;
  }

  protected override generateKey(_context: ExecutionContext, suffix: string, name: string): string {
    // The stock key names the route, which would give every route its own
    // budget even inside one category. The category is in the tracker.
    return createHash('sha256').update(`${name}-${suffix}`).digest('hex');
  }
}
