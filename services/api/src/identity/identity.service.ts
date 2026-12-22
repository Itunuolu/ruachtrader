import {
  Inject,
  Injectable,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { PrismaClient, User, RevokeReason } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import { hashPassword, verifyPassword, generateToken, hashToken } from '@ruach/auth';
import type { AuditSink } from '@ruach/audit';
import { DI_TOKENS } from '../common/di-tokens.js';
import type { RegisterInput } from './dto/register.dto.js';
import type { LoginInput } from './dto/login.dto.js';
import type { RefreshInput } from './dto/refresh.dto.js';
import type { VerifyEmailInput } from './dto/verify-email.dto.js';
import type {
  RequestPasswordResetInput,
  CompletePasswordResetInput,
} from './dto/password-reset.dto.js';
import type { UpdateProfileInput } from './dto/update-profile.dto.js';
import type { ChangePasswordInput } from './dto/change-password.dto.js';
import type { DeviceWorkspaceInput } from './dto/device-workspace.dto.js';
import { VerificationEmailSender } from './verification-email.sender.js';

const EMAIL_VERIFICATION_EXPIRY_MS = 15 * 60 * 1000;

interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

@Injectable()
export class IdentityService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly jwtService: JwtService,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    private readonly verificationEmailSender: VerificationEmailSender,
  ) {}

  public async bootstrapDeviceWorkspace(
    input: DeviceWorkspaceInput,
    ipPrefixOrHash?: string,
    userAgentHash?: string,
    correlationId?: string,
  ): Promise<TokenPair> {
    const installationHash = hashToken(input.installationSecret);
    const workspaceAddress = `device-${installationHash}@workspace.ruachtrader.local`;
    const now = new Date();

    const workspace = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { emailNormalized: workspaceAddress },
        create: {
          emailNormalized: workspaceAddress,
          emailDisplay: workspaceAddress,
          passwordHash: null,
          role: 'TRADER',
          status: 'ACTIVE',
          emailVerifiedAt: now,
          traderProfile: {
            create: { displayName: 'Mobile Trader' },
          },
        },
        update: {},
      });

      if (user.status === 'DISABLED' || user.status === 'DELETED' || user.status === 'LOCKED') {
        throw new UnauthorizedException('Device workspace is unavailable');
      }

      const device = await tx.device.upsert({
        where: {
          one_active_device_per_user: {
            userId: user.id,
            status: 'ACTIVE',
          },
        },
        create: {
          userId: user.id,
          platform: 'android',
          status: 'ACTIVE',
          boundAt: now,
          deviceLabel: 'Android device',
          appInstallationIdHash: installationHash,
        },
        update: {
          appInstallationIdHash: installationHash,
          lastSeenAt: now,
        },
      });

      return { user, device };
    });

    const familyId = generateToken(16);
    const session = await this.createSession(
      workspace.user.id,
      workspace.device.id,
      familyId,
      ipPrefixOrHash,
      userAgentHash,
      'DEVICE_WORKSPACE',
    );
    const tokens = await this.issueTokenPair(workspace.user, session.id, familyId);

    await this.auditSink.append({
      action: 'DEVICE_WORKSPACE_BOOTSTRAPPED',
      actorType: 'SYSTEM',
      actorUserId: workspace.user.id,
      targetType: 'DEVICE',
      targetId: workspace.device.id,
      targetOwnerUserId: workspace.user.id,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      ...(ipPrefixOrHash !== undefined && { sourceIpPrefixOrHash: ipPrefixOrHash }),
      deviceId: workspace.device.id,
    });

    return tokens;
  }

  public async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { traderProfile: { select: { displayName: true } } },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      id: user.id,
      email: user.emailDisplay,
      displayName: user.traderProfile?.displayName ?? null,
      role: user.role,
      status: user.status,
      emailVerified: user.emailVerifiedAt !== null,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
    };
  }

  public async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    correlationId?: string,
  ): Promise<{ id: string; displayName: string | null }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { traderProfile: true },
    });
    if (!user) throw new NotFoundException('User not found');

    if (input.displayName !== undefined) {
      if (user.traderProfile) {
        await this.prisma.traderProfile.update({
          where: { userId },
          data: { displayName: input.displayName },
        });
      } else {
        await this.prisma.traderProfile.create({
          data: { userId, displayName: input.displayName },
        });
      }
    }

    await this.auditSink.append({
      action: 'PROFILE_UPDATED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'USER',
      targetId: userId,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });

    return {
      id: userId,
      displayName: input.displayName ?? user.traderProfile?.displayName ?? null,
    };
  }

  public async changePassword(
    userId: string,
    input: ChangePasswordInput,
    correlationId?: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.passwordHash) throw new UnauthorizedException('Invalid credentials');

    const valid = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Current password is incorrect');

    const passwordHash = await hashPassword(input.newPassword);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, passwordChangedAt: new Date() },
    });

    await this.auditSink.append({
      action: 'PASSWORD_CHANGED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'USER',
      targetId: userId,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  public async register(input: RegisterInput, correlationId?: string): Promise<{ userId: string }> {
    const emailNormalized = input.email.toLowerCase().trim();

    const existing = await this.prisma.user.findUnique({
      where: { emailNormalized },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await hashPassword(input.password);
    const emailVerificationToken = generateToken(6);
    const emailVerificationHash = hashToken(emailVerificationToken);
    const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_EXPIRY_MS);

    const user = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          emailNormalized,
          emailDisplay: input.email.trim(),
          passwordHash,
          role: 'TRADER',
          status: 'PENDING_VERIFICATION',
        },
      });

      await tx.traderProfile.create({
        data: {
          userId: createdUser.id,
          ...(input.displayName !== undefined && { displayName: input.displayName }),
        },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId: createdUser.id,
          tokenHash: emailVerificationHash,
          expiresAt,
        },
      });

      return createdUser;
    });

    await this.auditSink.append({
      action: 'USER_REGISTERED',
      actorType: 'SYSTEM',
      actorUserId: user.id,
      targetType: 'USER',
      targetId: user.id,
      targetOwnerUserId: user.id,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });

    await this.verificationEmailSender.send(user.emailDisplay, emailVerificationToken);

    await this.auditSink.append({
      action: 'EMAIL_VERIFICATION_REQUESTED',
      actorType: 'SYSTEM',
      actorUserId: user.id,
      targetType: 'EMAIL_VERIFICATION',
      targetId: user.id,
      targetOwnerUserId: user.id,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { expiresAt: expiresAt.toISOString() },
    });

    return { userId: user.id };
  }

  public async verifyEmail(input: VerifyEmailInput, correlationId?: string): Promise<void> {
    const tokenHash = hashToken(input.token.trim());
    const verification = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const now = new Date();
    if (
      !verification ||
      verification.consumedAt !== null ||
      verification.expiresAt <= now ||
      verification.user.status === 'DISABLED' ||
      verification.user.status === 'DELETED'
    ) {
      await this.auditSink.append({
        action: 'EMAIL_VERIFICATION_FAILED',
        actorType: 'SYSTEM',
        targetType: 'EMAIL_VERIFICATION',
        targetId: 'unknown',
        outcome: 'REJECTED',
        reasonCode: 'INVALID_OR_EXPIRED_TOKEN',
        ...(correlationId !== undefined && { correlationId }),
      });
      throw new BadRequestException('Invalid or expired verification code');
    }

    const verified = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.emailVerificationToken.updateMany({
        where: {
          id: verification.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });

      if (consumed.count !== 1) {
        return false;
      }

      await tx.user.update({
        where: { id: verification.userId },
        data: {
          emailVerifiedAt: verification.user.emailVerifiedAt ?? now,
          ...(verification.user.status === 'PENDING_VERIFICATION' && {
            status: 'ACTIVE' as const,
          }),
        },
      });

      await tx.emailVerificationToken.updateMany({
        where: {
          userId: verification.userId,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });

      return true;
    });

    if (!verified) {
      throw new BadRequestException('Invalid or expired verification code');
    }

    await this.auditSink.append({
      action: 'EMAIL_VERIFIED',
      actorType: 'USER',
      actorUserId: verification.userId,
      targetType: 'EMAIL_VERIFICATION',
      targetId: verification.userId,
      targetOwnerUserId: verification.userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  public async resendVerificationEmail(userId: string, correlationId?: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.emailVerifiedAt !== null) {
      return;
    }

    const emailVerificationToken = generateToken(6);
    const emailVerificationHash = hashToken(emailVerificationToken);
    const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_EXPIRY_MS);

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.emailVerificationToken.create({
        data: {
          userId,
          tokenHash: emailVerificationHash,
          expiresAt,
        },
      });
    });

    await this.verificationEmailSender.send(user.emailDisplay, emailVerificationToken);

    await this.auditSink.append({
      action: 'EMAIL_VERIFICATION_RESENT',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'EMAIL_VERIFICATION',
      targetId: userId,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { expiresAt: expiresAt.toISOString() },
    });
  }

  public async login(
    input: LoginInput,
    ipPrefixOrHash?: string,
    userAgentHash?: string,
    correlationId?: string,
  ): Promise<TokenPair> {
    const emailNormalized = input.email.toLowerCase().trim();

    const user = await this.prisma.user.findUnique({
      where: { emailNormalized },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status === 'LOCKED' && user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException('Account is temporarily locked');
    }

    if (user.status === 'DISABLED' || user.status === 'DELETED') {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordValid = await verifyPassword(input.password, user.passwordHash);

    if (!passwordValid) {
      const newCount = user.failedLoginCount + 1;
      const maxAttempts = parseInt(process.env['MAX_FAILED_LOGIN_ATTEMPTS'] ?? '5');
      const lockoutMinutes = parseInt(process.env['LOCKOUT_DURATION_MINUTES'] ?? '15');

      const updateData: {
        failedLoginCount: number;
        lockedUntil?: Date;
        status?: 'LOCKED';
      } = { failedLoginCount: newCount };

      if (newCount >= maxAttempts) {
        updateData.lockedUntil = new Date(Date.now() + lockoutMinutes * 60 * 1000);
        updateData.status = 'LOCKED';
      }

      await this.prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      await this.auditSink.append({
        action: 'LOGIN_FAILED',
        actorType: 'USER',
        actorUserId: user.id,
        targetType: 'USER',
        targetId: user.id,
        outcome: 'FAILED',
        reasonCode: 'INVALID_PASSWORD',
        ...(correlationId !== undefined && { correlationId }),
        ...(ipPrefixOrHash !== undefined && { sourceIpPrefixOrHash: ipPrefixOrHash }),
      });

      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status === 'LOCKED') {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { status: 'ACTIVE', failedLoginCount: 0, lockedUntil: null },
      });
    } else {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0 },
      });
    }

    if (input.deviceId !== undefined) {
      // A session may only name an active device of the signed-in account: it
      // is what a later revocation of that device ends the session by.
      const device = await this.prisma.device.findFirst({
        where: { id: input.deviceId, userId: user.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!device) {
        await this.auditSink.append({
          action: 'LOGIN_FAILED',
          actorType: 'USER',
          actorUserId: user.id,
          targetType: 'USER',
          targetId: user.id,
          outcome: 'FAILED',
          reasonCode: 'DEVICE_NOT_ACTIVE',
          ...(correlationId !== undefined && { correlationId }),
          ...(ipPrefixOrHash !== undefined && { sourceIpPrefixOrHash: ipPrefixOrHash }),
          deviceId: input.deviceId,
        });
        throw new BadRequestException('Device is not active for this account');
      }
    }

    const familyId = generateToken(16);
    const session = await this.createSession(
      user.id,
      input.deviceId,
      familyId,
      ipPrefixOrHash,
      userAgentHash,
    );

    const tokens = await this.issueTokenPair(user, session.id, familyId);

    await this.auditSink.append({
      action: 'LOGIN_SUCCEEDED',
      actorType: 'USER',
      actorUserId: user.id,
      targetType: 'USER',
      targetId: user.id,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      ...(ipPrefixOrHash !== undefined && { sourceIpPrefixOrHash: ipPrefixOrHash }),
      ...(input.deviceId !== undefined && { deviceId: input.deviceId }),
    });

    return tokens;
  }

  public async refresh(
    input: RefreshInput,
    ipPrefixOrHash?: string,
    correlationId?: string,
  ): Promise<TokenPair> {
    const tokenHash = hashToken(input.refreshToken);

    const refreshToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { session: { include: { user: true } } },
    });

    if (!refreshToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (refreshToken.consumedAt || refreshToken.revokedAt) {
      if (refreshToken.consumedAt) {
        await this.rejectRefreshTokenReuse(
          refreshToken.session.userId,
          refreshToken.familyId,
          ipPrefixOrHash,
          correlationId,
        );
      }
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (refreshToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    if (refreshToken.session.revokedAt) {
      throw new UnauthorizedException('Session revoked');
    }

    const user = refreshToken.session.user;
    if (user.status === 'DISABLED' || user.status === 'DELETED' || user.status === 'LOCKED') {
      throw new UnauthorizedException('Account not accessible');
    }

    const newTokenValue = generateToken(48);
    const newTokenHash = hashToken(newTokenValue);
    const expiryDays = parseInt(process.env['REFRESH_TOKEN_EXPIRY_DAYS'] ?? '30');
    const newExpiryMs = Date.now() + expiryDays * 24 * 60 * 60 * 1000;

    const consumedAt = new Date();
    const rotated = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.refreshToken.updateMany({
        where: {
          id: refreshToken.id,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: consumedAt },
        },
        data: { consumedAt },
      });
      if (consumed.count !== 1) return false;

      const newRefreshToken = await tx.refreshToken.create({
        data: {
          sessionId: refreshToken.sessionId,
          familyId: refreshToken.familyId,
          parentTokenId: refreshToken.id,
          tokenHash: newTokenHash,
          expiresAt: new Date(newExpiryMs),
        },
      });
      await tx.refreshToken.update({
        where: { id: refreshToken.id },
        data: { replacedByTokenId: newRefreshToken.id },
      });
      await tx.userSession.update({
        where: { id: refreshToken.sessionId },
        data: { lastSeenAt: consumedAt },
      });
      return true;
    });

    if (!rotated) {
      await this.rejectRefreshTokenReuse(
        refreshToken.session.userId,
        refreshToken.familyId,
        ipPrefixOrHash,
        correlationId,
      );
    }

    const accessToken = this.jwtService.sign({
      sub: user.id,
      role: user.role,
      sessionId: refreshToken.sessionId,
      type: 'access' as const,
    });

    return {
      accessToken,
      refreshToken: newTokenValue,
      expiresIn: 900,
    };
  }

  public async logout(userId: string, sessionId: string, correlationId?: string): Promise<void> {
    const session = await this.prisma.userSession.findFirst({
      where: { id: sessionId, userId },
    });

    if (!session) {
      throw new NotFoundException();
    }

    await this.prisma.$transaction([
      this.prisma.userSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT' },
      }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditSink.append({
      action: 'LOGOUT',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'USER_SESSION',
      targetId: sessionId,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  public async logoutAll(userId: string, correlationId?: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT_ALL' },
      }),
      this.prisma.refreshToken.updateMany({
        where: { session: { userId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditSink.append({
      action: 'LOGOUT_ALL',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'USER',
      targetId: userId,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  public async revokeSession(
    userId: string,
    sessionId: string,
    correlationId?: string,
  ): Promise<void> {
    const session = await this.prisma.userSession.findFirst({
      where: { id: sessionId, userId },
    });

    if (!session) {
      throw new NotFoundException();
    }

    await this.prisma.$transaction([
      this.prisma.userSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokeReason: 'USER_LOGOUT' },
      }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditSink.append({
      action: 'SESSION_REVOKED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'USER_SESSION',
      targetId: sessionId,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  public async listSessions(userId: string): Promise<
    Array<{
      id: string;
      createdAt: Date;
      lastSeenAt: Date;
    }>
  > {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        lastSeenAt: true,
      },
    });
  }

  public async requestPasswordReset(
    input: RequestPasswordResetInput,
    correlationId?: string,
  ): Promise<void> {
    const emailNormalized = input.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { emailNormalized },
      select: { id: true },
    });

    if (user) {
      const resetToken = generateToken(32);
      const resetHash = hashToken(resetToken);

      await this.auditSink.append({
        action: 'PASSWORD_RESET_REQUESTED',
        actorType: 'USER',
        actorUserId: user.id,
        targetType: 'USER',
        targetId: user.id,
        outcome: 'ACCEPTED',
        ...(correlationId !== undefined && { correlationId }),
        metadataSafe: { resetHash },
      });
    }

    await this.auditSink.append({
      action: 'PASSWORD_RESET_REQUESTED',
      actorType: 'SYSTEM',
      targetType: 'PASSWORD_RESET',
      targetId: 'abstract',
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  public async completePasswordReset(
    _input: CompletePasswordResetInput,
    correlationId?: string,
  ): Promise<void> {
    await this.auditSink.append({
      action: 'PASSWORD_RESET_COMPLETED',
      actorType: 'SYSTEM',
      targetType: 'PASSWORD_RESET',
      targetId: 'abstract',
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  private async createSession(
    userId: string,
    deviceId: string | undefined,
    familyId: string,
    ipPrefixOrHash?: string,
    userAgentHash?: string,
    sessionType: 'HUMAN_PASSWORD' | 'DEVICE_WORKSPACE' = 'HUMAN_PASSWORD',
  ) {
    const expiryDays = parseInt(process.env['REFRESH_TOKEN_EXPIRY_DAYS'] ?? '30');
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);

    return this.prisma.userSession.create({
      data: {
        userId,
        ...(deviceId !== undefined && { deviceId }),
        sessionType,
        authStrength: sessionType === 'DEVICE_WORKSPACE' ? 'device_workspace' : 'password',
        refreshFamilyId: familyId,
        ...(ipPrefixOrHash !== undefined && { ipPrefixOrHash }),
        ...(userAgentHash !== undefined && { userAgentHash }),
        expiresAt,
      },
    });
  }

  private async issueTokenPair(
    user: User,
    sessionId: string,
    familyId: string,
  ): Promise<TokenPair> {
    const accessToken = this.jwtService.sign({
      sub: user.id,
      role: user.role,
      sessionId,
      type: 'access' as const,
    });

    const refreshTokenValue = generateToken(48);
    const refreshTokenHash = hashToken(refreshTokenValue);
    const expiryDays = parseInt(process.env['REFRESH_TOKEN_EXPIRY_DAYS'] ?? '30');
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        sessionId,
        familyId,
        tokenHash: refreshTokenHash,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: refreshTokenValue,
      expiresIn: 900,
    };
  }

  private async revokeTokenFamily(familyId: string, reason: RevokeReason): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.userSession.updateMany({
        where: { refreshFamilyId: familyId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: reason },
      }),
    ]);
  }

  private async rejectRefreshTokenReuse(
    userId: string,
    familyId: string,
    ipPrefixOrHash?: string,
    correlationId?: string,
  ): Promise<never> {
    await this.revokeTokenFamily(familyId, 'TOKEN_REUSE_DETECTED');
    await this.auditSink.append({
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'USER',
      targetId: userId,
      outcome: 'REJECTED',
      reasonCode: 'TOKEN_REUSE_DETECTED',
      ...(correlationId !== undefined && { correlationId }),
      ...(ipPrefixOrHash !== undefined && { sourceIpPrefixOrHash: ipPrefixOrHash }),
    });
    throw new UnauthorizedException('Invalid refresh token');
  }
}
