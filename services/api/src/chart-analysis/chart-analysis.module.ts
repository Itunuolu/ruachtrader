import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { StorageService } from '../artifacts/storage.service.js';
import { ChartAnalysisController } from './chart-analysis.controller.js';
import { ChartAnalysisService } from './chart-analysis.service.js';
import { GeminiChartScanner } from './gemini-chart-scanner.js';

@Module({
  imports: [AuthModule],
  controllers: [ChartAnalysisController],
  providers: [ChartAnalysisService, GeminiChartScanner, StorageService],
})
export class ChartAnalysisModule {}
