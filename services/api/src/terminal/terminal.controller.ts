import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { TerminalService } from './terminal.service.js';
import {
  registerHostSchema,
  heartbeatSchema,
  commandResultSchema,
  snapshotSchema,
  safetyEvidenceEnvelopeSchema,
  trustedSnapshotEnvelopeSchema,
  demoAttestationEnvelopeSchema,
} from './dto/terminal.dto.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { StorageService } from '../artifacts/storage.service.js';
import { TerminalAuthGuard } from './terminal-auth.guard.js';
import { DemoVerificationService } from '../trading-accounts/demo-verification.service.js';

@Controller('v1/terminal')
@UseGuards(TerminalAuthGuard)
export class TerminalController {
  public constructor(
    private readonly terminalService: TerminalService,
    private readonly storageService: StorageService,
    private readonly demoVerificationService: DemoVerificationService,
  ) {}

  @Post('hosts')
  @HttpCode(HttpStatus.CREATED)
  public async registerHost(@Body(new ZodValidationPipe(registerHostSchema)) input: unknown) {
    const parsed = registerHostSchema.parse(input);
    return this.terminalService.registerHost(parsed);
  }

  @Patch('hosts/:hostId/heartbeat')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async heartbeat(
    @Param('hostId') _hostId: string,
    @Body(new ZodValidationPipe(heartbeatSchema)) input: unknown,
  ) {
    const parsed = heartbeatSchema.parse(input);
    await this.terminalService.processHeartbeat(parsed);
  }

  @Get('hosts/:hostId/commands')
  @HttpCode(HttpStatus.OK)
  public async pollCommands(
    @Param('hostId') hostId: string,
    @Query('instanceId') instanceId?: string,
  ) {
    return this.terminalService.pollCommands(hostId, instanceId);
  }

  @Post('commands/claims')
  @HttpCode(HttpStatus.OK)
  public async claimCommand(@Body() body: { hostId: string; instanceId: string }) {
    return this.terminalService.claimCommand(body.hostId, body.instanceId);
  }

  @Post('commands/:commandId/result')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async reportResult(
    @Param('commandId') commandId: string,
    @Body(new ZodValidationPipe(commandResultSchema)) input: unknown,
  ) {
    const parsed = commandResultSchema.parse(input);
    await this.terminalService.reportResult(commandId, parsed);
  }

  @Post('snapshots')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async receiveSnapshot(@Body(new ZodValidationPipe(snapshotSchema)) input: unknown) {
    const parsed = snapshotSchema.parse(input);
    await this.terminalService.receiveSnapshot(parsed);
  }

  @Post('telemetry/snapshots')
  @HttpCode(HttpStatus.ACCEPTED)
  public async receiveTrustedSnapshot(
    @Body(new ZodValidationPipe(trustedSnapshotEnvelopeSchema)) input: unknown,
  ) {
    const parsed = trustedSnapshotEnvelopeSchema.parse(input);
    const result = await this.terminalService.receiveTrustedSnapshot(parsed);
    const demoAttestationChallenge = await this.demoVerificationService.bindAssignedTelemetry({
      deploymentId: parsed.payload.deploymentId,
      terminalInstanceId: parsed.payload.terminalInstanceId,
      sequence: parsed.payload.sequence,
      payloadDigest: parsed.payloadDigest,
    });
    return {
      ...result,
      ...(demoAttestationChallenge !== null && { demoAttestationChallenge }),
    };
  }

  @Post('demo-attestations')
  @HttpCode(HttpStatus.ACCEPTED)
  public async receiveDemoAttestation(
    @Body(new ZodValidationPipe(demoAttestationEnvelopeSchema)) input: unknown,
  ) {
    const parsed = demoAttestationEnvelopeSchema.parse(input);
    return this.demoVerificationService.receiveAttestation(parsed, 'ASSIGNED_TERMINAL');
  }

  @Post('safety/evidence')
  @HttpCode(HttpStatus.ACCEPTED)
  public async receiveSafetyEvidence(
    @Body(new ZodValidationPipe(safetyEvidenceEnvelopeSchema)) input: unknown,
  ) {
    const parsed = safetyEvidenceEnvelopeSchema.parse(input);
    return this.terminalService.receiveSafetyEvidence(parsed);
  }

  @Get('deployments/:deploymentId/snapshots/account')
  @HttpCode(HttpStatus.OK)
  public async getAccountSnapshots(
    @Param('deploymentId') deploymentId: string,
    @Query('limit') limit?: string,
  ) {
    return this.terminalService.getAccountSnapshots(deploymentId, limit ? Number(limit) : 20);
  }

  @Get('deployments/:deploymentId/snapshots/positions')
  @HttpCode(HttpStatus.OK)
  public async getPositionSnapshots(
    @Param('deploymentId') deploymentId: string,
    @Query('limit') limit?: string,
  ) {
    return this.terminalService.getPositionSnapshots(deploymentId, limit ? Number(limit) : 50);
  }

  @Get('deployments/:deploymentId/snapshots/positions/latest')
  @HttpCode(HttpStatus.OK)
  public async getLatestPositions(@Param('deploymentId') deploymentId: string) {
    return this.terminalService.getLatestPositions(deploymentId);
  }

  @Get('deployments/:deploymentId/snapshots/account/latest')
  @HttpCode(HttpStatus.OK)
  public async getLatestAccountSnapshot(@Param('deploymentId') deploymentId: string) {
    return this.terminalService.getLatestAccountSnapshot(deploymentId);
  }

  @Get('deployments/:deploymentId/credentials')
  public async getCredentials(
    @Param('deploymentId') deploymentId: string,
    @Query('instanceId') instanceId: string,
  ) {
    if (!instanceId) {
      throw new BadRequestException('instanceId query parameter is required');
    }
    return this.terminalService.getCredentialPackage(instanceId, deploymentId);
  }

  @Get('storage/download-url')
  public async getDownloadUrl(
    @Query('key') key: string,
    @Query('deploymentId') deploymentId: string,
    @Query('instanceId') instanceId: string,
  ) {
    if (!key || !deploymentId || !instanceId) {
      throw new BadRequestException(
        'key, deploymentId, and instanceId query parameters are required',
      );
    }
    await this.terminalService.authorizeArtifactDownload(instanceId, deploymentId, key);
    const url = await this.storageService.createPresignedGetUrl(key, 300);
    return { url };
  }
}
