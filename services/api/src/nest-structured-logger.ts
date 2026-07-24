import type { LoggerService } from '@nestjs/common';
import type { JsonLogger } from '@ruach/observability';

export class NestStructuredLogger implements LoggerService {
  public constructor(private readonly logger: JsonLogger) {}

  public log(message: unknown): void {
    this.logger.info('nest_framework_event', { messageType: typeof message });
  }

  public error(message: unknown): void {
    this.logger.error('nest_framework_error', { messageType: typeof message });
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
