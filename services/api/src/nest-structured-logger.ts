import type { LoggerService } from '@nestjs/common';
import type { JsonLogger } from '@ruach/observability';

export class NestStructuredLogger implements LoggerService {
  public constructor(private readonly logger: JsonLogger) {}

  public log(message: unknown): void {
    this.logger.info('nest_framework_event', { messageType: typeof message });
  }

  public error(message: unknown, trace?: string, context?: string): void {
    const attributes: Record<string, unknown> = { messageType: typeof message };
    if (message instanceof Error) {
      attributes['errorMessage'] = message.message;
      attributes['errorName'] = message.name;
      attributes['stack'] = message.stack;
    } else if (typeof message === 'string') {
      attributes['errorMessage'] = message;
    }
    if (trace) attributes['trace'] = trace;
    if (context) attributes['context'] = context;
    this.logger.error('nest_framework_error', attributes);
  }

  public warn(message: unknown): void {
    this.logger.warn('nest_framework_warning', { messageType: typeof message });
  }

  public debug(message: unknown): void {
    this.logger.debug('nest_framework_debug', { messageType: typeof message });
  }

  public verbose(message: unknown): void {
    this.logger.debug('nest_framework_verbose', { messageType: typeof message });
  }

  public fatal(message: unknown): void {
    this.logger.error('nest_framework_fatal', { messageType: typeof message });
  }
}
