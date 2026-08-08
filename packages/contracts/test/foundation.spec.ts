import { createHmac } from 'node:crypto';
import {
  CONTRACT_SCHEMA_VERSION,
  RT_COMMAND_SCHEMA_VERSION,
  buildRtCommandSignaturePayload,
  canonicalizeRtCommandJson,
  computeRtCommandPayloadDigest,
  computeRtTelemetryPayloadDigest,
  buildRtTelemetrySignaturePayload,
  buildRtSafetyEvidenceSignaturePayload,
  buildRtSafetyLeaseSignaturePayload,
  computeRtSafetyPayloadDigest,
  buildRtSafetyReconciliationSignaturePayload,
  RT_SAFETY_RECONCILIATION_AUTHENTICATION_DOMAIN,
  buildRtDemoAttestationSignaturePayload,
  computeRtDemoAttestationPayloadDigest,
  RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN,
} from '../src/index';

describe('contracts foundation', () => {
  it('exposes the foundation contract version', () => {
    expect(CONTRACT_SCHEMA_VERSION).toBe('foundation-v1');
  });

  it('canonicalizes command payloads deterministically', () => {
    const payload = {
      symbol: 'EURUSD',
      enabled: false,
      nested: { z: null, a: [3, 'é', true] },
    };
    expect(canonicalizeRtCommandJson(payload)).toBe(
      '{"enabled":false,"nested":{"a":[3,"é",true],"z":null},"symbol":"EURUSD"}',
    );
    expect(computeRtCommandPayloadDigest(payload)).toBe(
      '422021cf45de98cc169f9ab8c9ac3a93d07fdee4fe5774eb6c0a9b8940a76e09',
    );
  });

  it('builds the fixed RT-CMD-1 signature representation', () => {
    expect(RT_COMMAND_SCHEMA_VERSION).toBe('RT-CMD-1');
    expect(
      buildRtCommandSignaturePayload({
        commandId: '11111111-1111-4111-8111-111111111111',
        commandType: 'START_EA',
        deploymentId: '22222222-2222-4222-8222-222222222222',
        terminalId: '33333333-3333-4333-8333-333333333333',
        issuedAtMs: 1_700_000_000_000,
        expiresAtMs: 1_700_000_060_000,
        payloadDigest: 'a'.repeat(64),
        manifestDigest: 'b'.repeat(64),
        controlPlaneEpoch: 7,
        safetyEpoch: 9,
        nonce: '44444444-4444-4444-8444-444444444444',
        idempotencyKey: 'start-1',
        signingKeyId: 'local-hmac-v1',
      }),
    ).toBe(
      '{"command_id":"11111111-1111-4111-8111-111111111111",' +
        '"command_type":"START_EA","control_plane_epoch":7,' +
        '"deployment_id":"22222222-2222-4222-8222-222222222222",' +
        '"expires_at_ms":1700000060000,"idempotency_key":"start-1",' +
        '"issued_at_ms":1700000000000,"manifest_digest":"' +
        'b'.repeat(64) +
        '","nonce":"44444444-4444-4444-8444-444444444444",' +
        '"payload_digest":"' +
        'a'.repeat(64) +
        '","safety_epoch":9,"schema_version":"RT-CMD-1",' +
        '"signature_algorithm":"HMAC-SHA256-RT-CMD-1",' +
        '"signing_key_id":"local-hmac-v1",' +
        '"terminal_id":"33333333-3333-4333-8333-333333333333"}',
    );
  });

  it('builds a deterministic RT-TELEMETRY-1 digest and signature representation', () => {
    const payload = {
      schemaVersion: 'RT-TELEMETRY-1',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
      sequence: 7,
      capturedAt: '2030-01-01T00:00:00.000Z',
      isDemo: true,
      account: { balance: '10000.50' },
    };
    const digest = computeRtTelemetryPayloadDigest(payload);
    expect(digest).toBe('9164747767cc283cdcf1f5d2df22d9441660f8062eea37f84c8ca0f23cb94e77');
    expect(
      buildRtTelemetrySignaturePayload({
        terminalId: payload.terminalInstanceId,
        deploymentId: payload.deploymentId,
        sequence: payload.sequence,
        capturedAt: payload.capturedAt,
        payloadDigest: digest,
        signingKeyId: 'local-telemetry-hmac-v1',
      }),
    ).toBe(
      `{"captured_at":"2030-01-01T00:00:00.000Z",` +
        `"deployment_id":"22222222-2222-4222-8222-222222222222",` +
        `"payload_digest":"${digest}","schema_version":"RT-TELEMETRY-1",` +
        `"sequence":7,"signature_algorithm":"HMAC-SHA256-RT-TELEMETRY-1",` +
        `"signing_key_id":"local-telemetry-hmac-v1",` +
        `"terminal_id":"33333333-3333-4333-8333-333333333333"}`,
    );
  });

  it('builds purpose-separated safety lease and evidence representations', () => {
    const leasePayload = {
      schemaVersion: 'RT-SAFETY-LEASE-1',
      hostId: '11111111-1111-4111-8111-111111111111',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      safetyEpoch: 9,
    };
    const digest = computeRtSafetyPayloadDigest(leasePayload);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(
      buildRtSafetyLeaseSignaturePayload({
        hostId: leasePayload.hostId,
        terminalInstanceId: leasePayload.terminalInstanceId,
        deploymentId: leasePayload.deploymentId,
        issuedAt: '2030-01-01T00:00:00.000Z',
        expiresAt: '2030-01-01T00:00:15.000Z',
        payloadDigest: digest,
        signingKeyId: 'local-safety-lease-hmac-v1',
      }),
    ).toContain('"schema_version":"RT-SAFETY-LEASE-1"');
    expect(
      buildRtSafetyEvidenceSignaturePayload({
        hostId: leasePayload.hostId,
        terminalInstanceId: leasePayload.terminalInstanceId,
        deploymentId: leasePayload.deploymentId,
        evidenceSequence: 4,
        observedAt: '2030-01-01T00:00:01.000Z',
        payloadDigest: digest,
        signingKeyId: 'local-safety-evidence-hmac-v1',
      }),
    ).toContain('"schema_version":"RT-SAFETY-EVIDENCE-1"');
  });

  it('matches the cross-language RT-SAFETY-RECONCILIATION-1 golden vector', () => {
    const payload = {
      schemaVersion: 'RT-SAFETY-RECONCILIATION-1',
      reconciliationId: '88888888-8888-4888-8888-888888888888',
      hostId: 'cd6546a2-26e6-4d94-91bd-1f0d3c9246be',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
      deploymentId: 'ea43d3c5-b49c-4a18-bc3e-d94a1445112a',
      runtimeManifestDigest: 'a'.repeat(64),
      safetyEpoch: 4,
      telemetrySequence: 8,
      telemetryDigest: '8'.padStart(64, '0'),
      issuedAt: '2026-07-30T12:00:12.000Z',
      expiresAt: '2026-07-30T12:00:22.000Z',
      nonce: 'safety_reconciliation_nonce_123',
      connected: true,
      isDemo: true,
      accountMode: 'HEDGING',
      automatedTradingDisabled: true,
      pendingOrderCount: 0,
      safetyActionsConfirmed: true,
      authorizedTargetState: 'STOPPED',
    };
    const payloadDigest = computeRtSafetyPayloadDigest(payload);
    const signaturePayload = buildRtSafetyReconciliationSignaturePayload({
      reconciliationId: payload.reconciliationId,
      hostId: payload.hostId,
      terminalInstanceId: payload.terminalInstanceId,
      deploymentId: payload.deploymentId,
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      payloadDigest,
      signingKeyId: 'local-safety-reconciliation-hmac-v1',
    });
    const signature = createHmac('sha256', 'r'.repeat(32))
      .update(RT_SAFETY_RECONCILIATION_AUTHENTICATION_DOMAIN, 'utf8')
      .update(signaturePayload, 'utf8')
      .digest('hex');

    expect(payloadDigest).toBe('fb4f98ea350c1757175103ac4bb79e2d85bdba2db65daf4bf7a26b3e81997a63');
    expect(signature).toBe('a017f102a1d23afc5697c2fc88a768f60ae246f2391e31bd94d53c9876d688b9');
  });

  it('matches the cross-language assigned RT-DEMO-ATTESTATION-1 golden vector', () => {
    const payload = {
      schemaVersion: 'RT-DEMO-ATTESTATION-1',
      challengeId: '77777777-7777-4777-8777-777777777777',
      challengeNonce: 'challenge_nonce_value_with_at_least_32_chars',
      sourceType: 'ASSIGNED_TERMINAL',
      sourceId: '33333333-3333-4333-8333-333333333333',
      sourceHostId: '44444444-4444-4444-8444-444444444444',
      accountId: '11111111-1111-4111-8111-111111111111',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
      serverName: 'Deriv-Demo',
      brokerName: 'Deriv',
      accountLoginDigest: '9b84f7db9b8118ea3f3e4afdb9e396484872382f84481fb83de12e5e209a187e',
      environmentType: 'DEMO',
      tradeMode: 'DEMO',
      accountMode: 'HEDGING',
      currency: 'USD',
      capabilityProfile: 'DERIV_MT5_HEDGING_DEMO_V1',
      connected: true,
      telemetrySequence: 8,
      telemetryDigest: 'a'.repeat(64),
      observedAt: '2030-01-01T00:00:00.000Z',
      validUntil: '2030-01-01T00:00:25.000Z',
    };
    const payloadDigest = computeRtDemoAttestationPayloadDigest(payload);
    const signaturePayload = buildRtDemoAttestationSignaturePayload({
      challengeId: payload.challengeId,
      sourceType: 'ASSIGNED_TERMINAL',
      sourceId: payload.sourceId,
      sourceHostId: payload.sourceHostId,
      accountId: payload.accountId,
      deploymentId: payload.deploymentId,
      terminalInstanceId: payload.terminalInstanceId,
      observedAt: payload.observedAt,
      payloadDigest,
      signingKeyId: 'local-demo-terminal-hmac-v1',
    });
    const signature = createHmac('sha256', 'assigned-demo-attestation-test-key-0001')
      .update(RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN, 'utf8')
      .update(signaturePayload, 'utf8')
      .digest('hex');

    expect(payloadDigest).toBe('12a086a31087565e39486504c7bfa768b203f0d61ee31f4de55b68b9c82894ec');
    expect(signature).toBe('01aa4b9d178b0442b722683ffaf4f11818616d8cd84ddd01535c9dd0f89ae424');
  });
});
