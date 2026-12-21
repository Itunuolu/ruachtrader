import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ActorThrottlerGuard } from './actor-throttler.guard.js';

export const RATE_LIMIT_CATEGORY_KEY = 'ruach.rate-limit-category';

/**
 * Limits a route, or a whole controller, to `limit` requests per `ttl`
 * milliseconds for each signed-in user. Routes that share a category share
 * one budget; different categories never spend each other's.
 *
 * Values follow the baseline in docs/api-specification.md section 14, which is
 * provisional until security and load review.
 */
export function RateLimit(category: string, limit: number, ttl: number) {
  return applyDecorators(
    UseGuards(ActorThrottlerGuard),
    SetMetadata(RATE_LIMIT_CATEGORY_KEY, category),
    Throttle({ default: { limit, ttl } }),
  );
}

/** Commands that start or restart something: 30 a minute. */
export function CommandRateLimit() {
  return RateLimit('commands', 30, 60_000);
}

/**
 * Commands that stop trading: 30 a minute, in their own budget, so that
 * starting something can never make stopping it unavailable.
 */
export function SafetyControlRateLimit() {
  return RateLimit('safety-controls', 30, 60_000);
}

/** Asking for an upload URL: 10 an hour. The upload itself goes to storage. */
export function UploadIntentRateLimit() {
  return RateLimit('upload-intents', 10, 3_600_000);
}
