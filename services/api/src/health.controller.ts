import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@ruach/contracts';

@Controller('health')
export class HealthController {
  // Explicitly public: minimal liveness only; never include dependency or environment details.
  @Get('live')
  public live(): HealthResponse {
    return { status: 'live' };
  }

  // Explicitly public in M1: readiness has no dependency detail.
  @Get('ready')
  public ready(): HealthResponse {
    return { status: 'ready' };
  }
}
