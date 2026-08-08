import { Catch, HttpException, HttpStatus } from '@nestjs/common';
import type { ExceptionFilter, ArgumentsHost } from '@nestjs/common';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
    readonly fields?: ReadonlyArray<{ readonly path: string; readonly message: string }>;
  };
  readonly requestId: string;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  public catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ headers: Record<string, string | string[] | undefined> }>();

    const requestId = (request.headers['x-correlation-id'] as string | undefined) ?? randomUUID();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exResponse = exception.getResponse();

      let message: string;
      let fields: ReadonlyArray<{ readonly path: string; readonly message: string }> | undefined;

      if (typeof exResponse === 'string') {
        message = exResponse;
      } else {
        const body = exResponse as Record<string, unknown>;
        message = (body['message'] as string) ?? 'Request failed';
        fields = body['fields'] as
          ReadonlyArray<{ readonly path: string; readonly message: string }> | undefined;
      }

      response.status(status).json({
        error: {
          code: this.getErrorCode(status),
          message: this.sanitizeMessage(message),
          retryable: status >= 500,
          ...(fields !== undefined && fields.length > 0 ? { fields } : {}),
        },
        requestId,
      } satisfies ErrorResponseBody);
      return;
    }

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
        retryable: false,
      },
      requestId,
    } satisfies ErrorResponseBody);
  }

  private getErrorCode(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'UNAUTHENTICATED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 409:
        return 'CONFLICT';
      case 422:
        return 'UNPROCESSABLE_ENTITY';
      case 429:
        return 'RATE_LIMITED';
      default:
        return 'HTTP_ERROR';
    }
  }

  private sanitizeMessage(message: string): string {
    if (/password|token|secret|credential/i.test(message)) {
      return 'Request failed';
    }
    return message;
  }
}
