import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { JsonLogger } from '@ruach/observability';
import { AppModule } from './app.module';
import { createApiCorsOptions } from './cors';
import { loadApiEnvironment } from './environment';
import { NestStructuredLogger } from './nest-structured-logger';

async function bootstrap(): Promise<void> {
  const environment = loadApiEnvironment();
  const structuredLogger = new JsonLogger('ruach-api');
  const application = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  application.useLogger(new NestStructuredLogger(structuredLogger));
  application.enableShutdownHooks();
  application.enableCors(createApiCorsOptions(environment.NODE_ENV));
  await application.listen(environment.API_PORT, '127.0.0.1');
  structuredLogger.info('service_started', { port: environment.API_PORT });
}

void bootstrap();
