import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import { withCorrelationId } from '@ruach/observability';
import type { NextFunction, Request, Response } from 'express';

const correlationIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  public use(request: Request, response: Response, next: NextFunction): void {
    const candidate = request.header('x-correlation-id');
    const correlationId =
      typeof candidate === 'string' && correlationIdPattern.test(candidate)
        ? candidate.toLowerCase()
        : randomUUID();

    response.setHeader('x-correlation-id', correlationId);
    request.headers['x-correlation-id'] = correlationId;
    withCorrelationId(correlationId, next);
  }
}
