import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  demoAttestationEnvelopeSchema,
  type DemoAttestationEnvelope,
} from './dto/demo-verification.dto.js';
import { DemoVerificationService } from './demo-verification.service.js';
import { DemoVerifierGuard } from './demo-verifier.guard.js';

@Controller('v1/demo-verifier')
@UseGuards(DemoVerifierGuard)
export class DemoVerifierController {
  public constructor(private readonly demoVerificationService: DemoVerificationService) {}

  @Post('claims')
  @HttpCode(HttpStatus.OK)
  public async claimChallenge() {
    return this.demoVerificationService.claimIndependentChallenge();
  }

  @Post('attestations')
  @HttpCode(HttpStatus.ACCEPTED)
  public async receiveAttestation(
    @Body(new ZodValidationPipe(demoAttestationEnvelopeSchema))
    input: DemoAttestationEnvelope,
  ) {
    return this.demoVerificationService.receiveAttestation(input, 'INDEPENDENT_VERIFIER');
  }
}
