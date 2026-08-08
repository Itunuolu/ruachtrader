import { getPrismaClient } from '../dist/src/index.js';
import crypto from 'node:crypto';

const prisma = getPrismaClient();

async function seed() {
  let recordsCreated = 0;

  // 1. Ensure demo user exists
  const existingUser = await prisma.user.findUnique({
    where: { emailNormalized: 'demo@trader.com' },
  });
  let userId = existingUser?.id;
  if (!userId) {
    const user = await prisma.user.create({
      data: {
        emailNormalized: 'demo@trader.com',
        emailDisplay: 'demo@trader.com',
        passwordHash: null,
        role: 'TRADER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    userId = user.id;
    recordsCreated++;
  } else if (existingUser.passwordHash !== null) {
    await prisma.user.update({
      where: { id: existingUser.id },
      data: { passwordHash: null },
    });
  }

  // 2. Ensure the approved Deriv MT5 demo broker catalog exists.
  let broker = await prisma.broker.findFirst({ where: { name: 'Deriv' } });
  if (!broker) {
    broker = await prisma.broker.create({
      data: { name: 'Deriv', status: 'ACTIVE' },
    });
    recordsCreated++;
  } else if (broker.status !== 'ACTIVE') {
    broker = await prisma.broker.update({
      where: { id: broker.id },
      data: { status: 'ACTIVE' },
    });
  }

  // 3. Deriv documents one MT5 demo server: Deriv-Demo.
  let server = await prisma.brokerServer.findFirst({
    where: { brokerId: broker.id, name: 'Deriv-Demo' },
  });
  if (!server) {
    server = await prisma.brokerServer.create({
      data: {
        brokerId: broker.id,
        name: 'Deriv-Demo',
        isDemo: true,
      },
    });
    recordsCreated++;
  }

  // 4. Find or create trading account
  let account = await prisma.tradingAccount.findFirst({
    where: { userId, accountNumber: '123456789' },
  });
  if (!account) {
    account = await prisma.tradingAccount.create({
      data: {
        userId,
        brokerServerId: server.id,
        accountNumber: '123456789',
        accountLabel: 'Deriv Demo',
        status: 'ACTIVE',
      },
    });
    recordsCreated++;
  }

  // 5. Find or create an artifact
  let artifact = await prisma.eaArtifact.findFirst({ where: { userId, displayName: 'Demo EA' } });
  if (!artifact) {
    artifact = await prisma.eaArtifact.create({
      data: {
        userId,
        displayName: 'Demo EA',
        originalFilename: 'demo_ea.ex5',
        storageKey: `artifacts/${userId}/demo_ea.ex5`,
        mimeType: 'application/octet-stream',
        sha256: crypto.createHash('sha256').update('demo-ea-content').digest('hex'),
        fileSizeBytes: 1024,
        status: 'READY',
      },
    });
    recordsCreated++;
  }

  // 6. Find or create a deployment (PENDING, no PROVISION command yet)
  let deployment = await prisma.deployment.findFirst({ where: { userId, status: 'PENDING' } });
  if (!deployment) {
    deployment = await prisma.deployment.create({
      data: {
        userId,
        accountId: account.id,
        artifactId: artifact.id,
        symbol: 'EURUSD',
        timeframe: 'H1',
        status: 'PENDING',
      },
    });

    // Create a PROVISION command + enqueue
    await prisma.deploymentCommand.create({
      data: {
        deploymentId: deployment.id,
        commandType: 'PROVISION',
        status: 'CREATED',
        payload: { artifactId: artifact.id },
        issuedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600000),
        idempotencyScope: `PROVISION:${deployment.id}`,
        idempotencyKeyHash: `provision-${deployment.id}`,
      },
    });

    // Emit a deployment event
    await prisma.deploymentEvent.create({
      data: {
        deploymentId: deployment.id,
        eventType: 'DEPLOYMENT_CREATED',
        sourceType: 'SYSTEM',
        occurredAt: new Date(),
        safePayload: { artifactId: artifact.id, accountId: account.id },
      },
    });

    recordsCreated++;
  }

  // 7. Create a risk policy for the deployment
  const existingPolicy = await prisma.riskPolicy.findUnique({
    where: { deploymentId: deployment.id },
  });
  if (!existingPolicy) {
    await prisma.riskPolicy.create({
      data: {
        deploymentId: deployment.id,
        maxDailyLoss: '-500',
        maxAccountDrawdown: '-1000',
        maxTotalOpenVolume: '10',
        maxPositionCount: 5,
        equityFloor: '100',
        marginLevelFloor: '200',
        allowedSymbols: ['EURUSD'],
        terminalOfflineThreshold: 300,
        evaluationIntervalSec: 30,
      },
    });
    recordsCreated++;
  }

  process.stdout.write(
    `${JSON.stringify({
      body: 'database_seed_complete',
      records_created: recordsCreated,
      deployment_id: deployment.id,
      severity_text: 'INFO',
      timestamp: new Date().toISOString(),
    })}\n`,
  );

  await prisma.$disconnect();
}

seed().catch((err) => {
  process.stderr.write(`Seed error: ${err.message}\n`);
  process.exit(1);
});
