import { Reflector } from '@nestjs/core';
import { ThrottlerException, type ThrottlerStorage } from '@nestjs/throttler';
import type { ExecutionContext } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { ActorThrottlerGuard } from '../src/common/actor-throttler.guard';
import { RateLimit } from '../src/common/rate-limits';
import { DeploymentsController } from '../src/deployments/deployments.controller';
import { ArtifactsController } from '../src/artifacts/artifacts.controller';

// The guard reads what the Throttle decorator stored. The package keeps its
// metadata keys to itself, so this is the one place they are spelled out.
const THROTTLE_LIMIT_KEY = 'THROTTLER:LIMITdefault';
const THROTTLE_TTL_KEY = 'THROTTLER:TTLdefault';

/**
 * Counts and never forgets, and arms no timer. The package's own in-memory
 * store schedules a timer for every request, which kept the test process
 * alive long after the tests had finished.
 */
class CountingStorage implements ThrottlerStorage {
  private readonly hits = new Map<string, number>();

  public async increment(key: string, ttl: number, limit: number, blockDuration: number) {
    const totalHits = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, totalHits);
    return {
      totalHits,
      timeToExpire: ttl,
      isBlocked: totalHits > limit,
      timeToBlockExpire: blockDuration,
    };
  }
}

// A stand-in controller: real decorators, a limit small enough to reach, and
// none of the real dependencies.
class Limited {
  @RateLimit('commands', 3, 60_000)
  public start(): string {
    return 'start';
  }

  @RateLimit('safety-controls', 3, 60_000)
  public stop(): string {
    return 'stop';
  }

  @RateLimit('commands', 3, 60_000)
  public restart(): string {
    return 'restart';
  }

  @RateLimit('upload-intents', 3, 60_000)
  public uploadIntent(): string {
    return 'uploadIntent';
  }
}

function request(userSub?: string, ip = '203.0.113.7'): Record<string, unknown> {
  return { ip, ...(userSub === undefined ? {} : { user: { sub: userSub } }) };
}

function contextFor(handler: keyof Limited, req: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => Limited.prototype[handler],
    getClass: () => Limited,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({ header: jest.fn() }),
    }),
  } as unknown as ExecutionContext;
}

async function admit(
  guard: ActorThrottlerGuard,
  handler: keyof Limited,
  req: Record<string, unknown>,
): Promise<true | 'limited'> {
  try {
    return (await guard.canActivate(contextFor(handler, req))) as true;
  } catch (error) {
    if (error instanceof ThrottlerException) return 'limited';
    throw error;
  }
}

describe('rate limits per signed-in user', () => {
  function guard(limit: number): ActorThrottlerGuard {
    const instance = new ActorThrottlerGuard(
      [{ ttl: 60_000, limit }],
      new CountingStorage(),
      new Reflector(),
    );
    void instance.onModuleInit();
    return instance;
  }

  async function exhaust(
    guard3: ActorThrottlerGuard,
    handler: keyof Limited,
    req: Record<string, unknown>,
  ) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await admit(guard3, handler, req)).toBe(true);
    }
  }

  it('lets a user reach the limit and refuses the next request', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'start', request('user-a'));

    expect(await admit(guard3, 'start', request('user-a'))).toBe('limited');
  });

  it('counts each user on their own', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'start', request('user-a'));

    expect(await admit(guard3, 'start', request('user-b'))).toBe(true);
    expect(await admit(guard3, 'start', request('user-a'))).toBe('limited');
  });

  it('gives stopping its own budget, so starting can never use it up', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'start', request('user-a'));

    expect(await admit(guard3, 'stop', request('user-a'))).toBe(true);
  });

  it('makes routes in one category share a budget', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'start', request('user-a'));

    expect(await admit(guard3, 'restart', request('user-a'))).toBe('limited');
  });

  it('keeps upload intents apart from commands', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'uploadIntent', request('user-a'));

    expect(await admit(guard3, 'start', request('user-a'))).toBe(true);
    expect(await admit(guard3, 'uploadIntent', request('user-a'))).toBe('limited');
  });

  it('counts an anonymous caller by address', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'start', request(undefined, '198.51.100.4'));

    expect(await admit(guard3, 'start', request(undefined, '198.51.100.4'))).toBe('limited');
    expect(await admit(guard3, 'start', request(undefined, '198.51.100.5'))).toBe(true);
  });

  it('does not let an address spend a signed-in user\u2019s budget or the reverse', async () => {
    const guard3 = guard(3);
    await exhaust(guard3, 'start', request(undefined, '203.0.113.7'));

    expect(await admit(guard3, 'start', request(undefined, '203.0.113.7'))).toBe('limited');
    // The same address, signed in, has a whole budget of its own.
    await exhaust(guard3, 'start', request('user-a', '203.0.113.7'));
    expect(await admit(guard3, 'start', request('user-a', '203.0.113.7'))).toBe('limited');
    // And spending it did not refill the address's.
    expect(await admit(guard3, 'start', request(undefined, '203.0.113.7'))).toBe('limited');
  });
});

type Controller = typeof DeploymentsController | typeof ArtifactsController;
/** A controller method, seen only as something metadata can be read from. */
type Handler = (...args: never[]) => unknown;

function route(controller: Controller, method: string): () => Handler {
  return () => (controller.prototype as unknown as Record<string, Handler>)[method] as Handler;
}

describe('every command and upload route is limited', () => {
  const reflector = new Reflector();
  // [route, how to reach its handler, category, limit, window in milliseconds]
  const limited: Array<[string, () => Handler, string, number, number]> = [
    [
      'DeploymentsController.admitCommand',
      route(DeploymentsController, 'admitCommand'),
      'commands',
      30,
      60_000,
    ],
    ['DeploymentsController.start', route(DeploymentsController, 'start'), 'commands', 30, 60_000],
    [
      'DeploymentsController.restartTerminal',
      route(DeploymentsController, 'restartTerminal'),
      'commands',
      30,
      60_000,
    ],
    [
      'DeploymentsController.stop',
      route(DeploymentsController, 'stop'),
      'safety-controls',
      30,
      60_000,
    ],
    [
      'DeploymentsController.terminate',
      route(DeploymentsController, 'terminate'),
      'safety-controls',
      30,
      60_000,
    ],
    [
      'DeploymentsController.disableAutomatedTrading',
      route(DeploymentsController, 'disableAutomatedTrading'),
      'safety-controls',
      30,
      60_000,
    ],
    [
      'DeploymentsController.closePosition',
      route(DeploymentsController, 'closePosition'),
      'safety-controls',
      30,
      60_000,
    ],
    [
      'DeploymentsController.closeAllPositions',
      route(DeploymentsController, 'closeAllPositions'),
      'safety-controls',
      30,
      60_000,
    ],
    [
      'ArtifactsController.createEx5Upload',
      route(ArtifactsController, 'createEx5Upload'),
      'upload-intents',
      10,
      3_600_000,
    ],
    [
      'ArtifactsController.createSettingsUpload',
      route(ArtifactsController, 'createSettingsUpload'),
      'upload-intents',
      10,
      3_600_000,
    ],
  ];

  it.each(limited)('%s', (_name, handler, category, limit, ttl) => {
    const target = handler();
    if (target === undefined) throw new Error('the route does not exist');

    expect(reflector.get<(typeof ActorThrottlerGuard)[]>(GUARDS_METADATA, target)).toContain(
      ActorThrottlerGuard,
    );
    expect(reflector.get<string>('ruach.rate-limit-category', target)).toBe(category);
    expect(reflector.get<number>(THROTTLE_LIMIT_KEY, target)).toBe(limit);
    expect(reflector.get<number>(THROTTLE_TTL_KEY, target)).toBe(ttl);
  });

  it('lists every POST route on the deployment controller that admits a command', () => {
    // A new command route has to be added to the table above, which is where
    // its limit is decided.
    const prototype = DeploymentsController.prototype as unknown as Record<string, unknown>;
    const postRoutes = Object.getOwnPropertyNames(prototype).filter((name) => {
      const handler = prototype[name];
      return (
        typeof handler === 'function' &&
        reflector.get<RequestMethod>(METHOD_METADATA, handler) === RequestMethod.POST
      );
    });

    expect(postRoutes.sort()).toEqual([
      'admitCommand',
      'closeAllPositions',
      'closePosition',
      'create',
      'createRiskPolicy',
      'disableAutomatedTrading',
      'restartTerminal',
      'start',
      'stop',
      'terminate',
      'updateRiskPolicy',
    ]);
  });
});
