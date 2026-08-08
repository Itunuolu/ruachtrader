# RuachTrader MVP Data Model

**Status:** Draft logical model; not a Prisma schema  
**System of record:** PostgreSQL  
**Identifiers/time:** Opaque UUIDs and UTC timestamps

## 1. Modeling principles and assumptions

- This document specifies concepts, constraints, and transitions; it does not implement a database schema.
- Shared assumptions A-01 through A-31 in [product-requirements.md](./product-requirements.md) apply.
- Every tenant-owned row carries or resolves unambiguously to `userId`. Authorization never trusts a caller-provided owner value.
- Financial quantities use fixed-precision Decimal-compatible columns. API serialization uses decimal strings. Over-precision is rejected or handled by an explicit named rounding rule; there is no silent rounding.
- Lifecycle writes use transactions and optimistic `version` checks. Timestamps alone are not concurrency controls.
- Secrets are stored only as authenticated ciphertext plus wrapped per-record DEKs and key metadata. Lookup uses a non-reversible keyed digest where necessary. Token values are stored only as hashes.
- Artifact versions, command envelopes/results, deployment events, incidents, and audit events are immutable after finalization. Corrections append superseding records.
- Soft deletion/status changes preserve referential and audit history. Physical deletion follows approved retention and legal-hold policy.
- PostgreSQL row-level security may be defense in depth, but application authorization and ownership checks remain mandatory.

`ChartAnalysis` is owned directly by `User` and stores only a server-generated private
object key, declared/actual metadata, SHA-256, lifecycle status, safe provider/model
identifiers, and a validated `RT-CHART-ANALYSIS-1` result. Its lifecycle is
`PENDING -> ANALYZING -> COMPLETED`; provider failure permits
`ANALYZING -> FAILED -> ANALYZING`, while invalid upload bytes terminate at `REJECTED`.
Only a compare-and-update from `PENDING` or `FAILED` admits a provider call.

## 2. Relationship overview

```mermaid
erDiagram
    User ||--o| TraderProfile : has
    User ||--o{ UserSession : opens
    UserSession ||--o{ RefreshToken : rotates
    User ||--o{ Device : binds
    Device ||--o{ UserSession : binds
    Broker ||--o{ BrokerServer : exposes
    User ||--o{ TradingAccount : owns
    BrokerServer ||--o{ TradingAccount : verifies_on
    User ||--o{ EAArtifact : owns
    User ||--o{ ChartAnalysis : owns
    EAArtifact ||--o{ EAVersion : versions
    EAVersion ||--o{ EASettingsArtifact : optionally_uses
    User ||--o{ EADeployment : owns
    TradingAccount o|--o{ EADeployment : runs
    EAVersion o|--o{ EADeployment : installs
    EASettingsArtifact o|--o{ EADeployment : configures
    RiskPolicy o|--o{ EADeployment : supervises
    TerminalHost ||--o{ TerminalInstance : hosts
    EADeployment ||--o| TerminalInstance : assigned
    TerminalInstance ||--o{ TerminalHeartbeat : reports
    EADeployment ||--o{ DeploymentCommand : receives
    EADeployment ||--o{ DeploymentEvent : emits
    EADeployment ||--o{ AccountSnapshot : records
    AccountSnapshot ||--o{ PositionSnapshot : contains
    AccountSnapshot ||--o{ OrderSnapshot : contains
    AccountSnapshot ||--o{ DealSnapshot : contains
    EADeployment ||--o{ RiskIncident : raises
    User ||--o{ Notification : receives
    User ||--o{ AuditEvent : concerns
```

Cardinality constraints in the database enforce the MVP's one-active-device/account/deployment limits; history remains one-to-many.

## 3. Common field conventions

Unless explicitly immutable or append-only, aggregate roots include:

- `id`: UUID primary key.
- `createdAt`, `updatedAt`: timezone-aware UTC.
- `version`: monotonically increasing integer for optimistic concurrency.
- `status`: explicit enum, never inferred from nulls.
- `userId`: tenant owner where applicable.

Append-only records use `id`, `createdAt`, and immutable payload fields, but no general `updatedAt`. External/broker identifiers are strings, not integers, because range and formatting are outside platform control.

Safe reason codes are stable enums; human detail is redacted and length-limited. Raw terminal or broker output is not persisted without a reviewed sanitization path.

## 4. Required entities

### 4.1 `User`

Identity and global authorization subject.

Key fields: `id`, `emailNormalized`, `emailDisplay`, `passwordHash`, `role`, `status`, `emailVerifiedAt`, `failedLoginCount`, `lockedUntil`, `passwordChangedAt`, `createdAt`, `updatedAt`, `version`.

Constraints:

- Unique normalized email.
- Role is one of `PLATFORM_ADMIN`, `SUPPORT_AGENT`, `TRADER`, `TERMINAL_AGENT`. Human users and machine users follow distinct authentication paths; a `TERMINAL_AGENT` user cannot hold a password session.
- Passwords use an approved adaptive password hash; no reversible password field.
- Status: `PENDING_VERIFICATION`, `ACTIVE`, `LOCKED`, `DISABLED`, `DELETION_PENDING`, `DELETED`.

### 4.2 `TraderProfile`

One-to-one profile for a `TRADER`.

Key fields: `userId`, `displayName`, `locale`, `timezone`, `termsVersion`, `termsAcceptedAt`, `privacyVersion`, `privacyAcceptedAt`, `riskDisclosureVersion`, `riskDisclosureAcceptedAt`, `pilotEnabledAt`, `createdAt`, `updatedAt`, `version`.

Do not place financial claims, strategy performance, or broker secrets in the profile.

### 4.3 `UserSession`

Server-side login/session boundary.

Key fields: `id`, `userId`, `deviceId` nullable only for approved staff browser sessions, `sessionType`, `refreshFamilyId`, `authStrength`, `lastAuthenticatedAt`, `lastSeenAt`, `ipPrefixOrHash`, `userAgentHash`, `expiresAt`, `revokedAt`, `revokeReason`, `createdAt`, `version`.

Constraints: active trader sessions require an active bound device; disabled user/device revokes associated sessions.

### 4.4 `RefreshToken`

One rotation node; plaintext is returned once and never stored.

Key fields: `id`, `sessionId`, `familyId`, `parentTokenId`, `tokenHash`, `issuedAt`, `expiresAt`, `consumedAt`, `revokedAt`, `replacedByTokenId`, `reuseDetectedAt`.

Constraints: unique `tokenHash`; single consumption; presenting an already consumed token triggers family/session revocation transactionally.

### 4.5 `Device`

Bound Android installation.

Key fields: `id`, `userId`, `platform`, `publicKey`, `keyAlgorithm`, `keyAttestationLevel`, `attestationEvaluatedAt`, `appInstallationIdHash`, `deviceLabel`, `appVersion`, `osVersion`, `pushTokenCiphertext`, `pushTokenKeyMetadata`, `status`, `boundAt`, `lastSeenAt`, `revokedAt`, `version`.

Constraints: partial unique index permits one `ACTIVE` device per trader; public key/install digest uniqueness prevents accidental cross-account binding; status is `PENDING`, `ACTIVE`, `REVOKED`, or `COMPROMISED`.

### 4.6 `Broker`

Admin-curated broker identity.

Key fields: `id`, `slug`, `displayName`, `status`, `supportMetadata`, `createdBy`, `createdAt`, `updatedAt`, `version`.

No marketing claim implies broker endorsement. Status is `ACTIVE`, `DISABLED`, or `MAINTENANCE`.

### 4.7 `BrokerServer`

One immutable approved MT5 server configuration version. Changing endpoint, certificate/DNS expectations, terminal-build range, verification method, or egress data creates a new `BrokerServer` row and never mutates a referenced row.

Key fields: `id`, `brokerId`, `logicalServerKey`, `serverName`, `environmentType`, `endpointAllowlist`, `endpointIdentityPolicy`, `terminalBuildMin`, `terminalBuildMax`, `executionCapabilityProfile`, `assignedTerminalAttestationMethod`, `independentAttestationMethod`, `configurationVersion`, `supersedesBrokerServerId` nullable, `status`, `createdAt`.

Constraints: unique `(logicalServerKey, configurationVersion)`; `environmentType` must be `DEMO`; referenced records are immutable; disabling a version prevents new assignment but does not rewrite historical evidence.

### 4.8 `TradingAccount`

One trader-owned MT5 demo account and encrypted credential version.

Key fields: `id`, `userId`, `brokerServerId`, `loginCiphertext`, `passwordCiphertext`, `wrappedDek`, `encryptionAlgorithm`, `keyVersion`, `credentialAadVersion`, `externalAccountLookupDigest`, `loginMask`, `credentialVersion`, `verificationStatus`, `verifiedTradeMode`, `verifiedMarginMode`, `verifiedFifoClose`, `verifiedHedgingAllowed`, `verifiedCurrency`, `verifiedLeverage`, `assignedTerminalAttestationDigest`, `independentAttestationDigest`, `attestationChallengeId`, `verifiedAt`, `lastAttestedAt`, `rejectedReasonCode`, `status`, `createdAt`, `updatedAt`, `version`.

Constraints:

- Partial unique index permits one non-removed account per trader.
- A global partial unique index on `externalAccountLookupDigest` permits one active tenant claim for the normalized `(broker, immutable server configuration, login)` tuple. The digest is keyed and comparison/error behavior is non-enumerating.
- `verificationStatus`: `PENDING`, `VERIFYING`, `VERIFIED_DEMO`, `REJECTED`, `STALE`.
- `VERIFIED_DEMO` requires fresh matching evidence from the assigned terminal and an independent verifier in a different trust/failure domain. A single host/agent cannot produce both attestations.
- Only `VERIFIED_DEMO` may be referenced by start/provision guards; configuration-version or account-mode drift makes it `STALE`.
- Associated-data binding includes record ID, user ID, immutable broker-server ID, credential version, and purpose to prevent ciphertext swapping.
- Full login/password are never returned or logged.

### 4.9 `EAArtifact`

Trader-owned logical EA container.

Key fields: `id`, `userId`, `displayName`, `status`, `currentVersionId`, `createdAt`, `updatedAt`, `version`.

Constraints: partial unique index permits one current non-removed EA artifact per trader. Status: `ACTIVE`, `REJECTED`, `REMOVAL_PENDING`, `REMOVED`.

### 4.10 `EAVersion`

Immutable compiled `.ex5` object and distinct observable-policy, malware, and compatibility evidence.

Key fields: `id`, `eaArtifactId`, `versionNumber`, `originalFilenameSafe`, `objectBucket`, `objectKey`, `objectVersionId`, `byteSize`, `mediaTypeObserved`, `sha256`, `uploadStatus`, `artifactPolicyStatus`, `artifactPolicyEvidenceVersion`, `malwareStatus`, `scannerName`, `scannerVersion`, `scanDefinitionVersion`, `scanCompletedAt`, `compatibilityStatus`, `compatibilityProfileId`, `terminalBuildTested`, `compatibilityEvidenceDigest`, `eligibilityStatus`, `rejectionReasonCode`, `createdAt`, `readyAt`.

Constraints:

- Object key is generated, opaque, and tenant-scoped; never derived directly from filename.
- Unique `(eaArtifactId, versionNumber)` and unique immutable `(bucket, key, objectVersionId)`.
- Expected extension is `.ex5`; size is within the approved limit; artifact policy must be `OBSERVED_CONFORMING`, malware status `CLEAN`, compatibility status `COMPATIBLE`, and eligibility `ELIGIBLE` before use.
- `compatibilityStatus`: `PENDING`, `RUNNING`, `COMPATIBLE`, `INCOMPATIBLE`, `ERROR`; uncertainty never becomes eligible.
- Observable processing may establish media/structure facts but does not prove EA behavior, absence of future DLL/WebRequest attempts, symbol confinement, or risk safety. Content is never decompiled or reverse engineered.
- Eligibility requires the self-contained MVP profile: no Market/account activation, DLL, WebRequest, companion executable/library, extra file, or custom external-indicator dependency.

### 4.11 `EASettingsArtifact`

Optional immutable `.set` object associated with an EA version.

Key fields: `id`, `userId`, `eaVersionId`, `originalFilenameSafe`, `objectBucket`, `objectKey`, `objectVersionId`, `byteSize`, `sha256`, `scanStatus`, `scannerEvidence`, `createdAt`, `readyAt`.

Constraints: at most one current settings artifact per EA version; `.set` only; approved size; observable-policy and malware gates required, with the exact EA/settings pair covered by compatibility evidence. Treat settings as untrusted data; bounded parsing may validate syntax/encoding but cannot prove semantic safety.

### 4.12 `EADeployment`

Lifecycle aggregate joining owner, account, artifact, settings, risk, and isolated runtime.

Key fields: `id`, `userId`, `tradingAccountId` nullable until configuration, `brokerServerId` nullable until configuration, `eaVersionId` nullable until upload intent, `settingsArtifactId` nullable, `riskPolicyId` nullable until configuration, `terminalInstanceId` nullable, `chartSymbolRequested` nullable until configuration, `chartSymbolConfirmed` nullable until provisioning, `chartTimeframe` nullable until configuration, `controlPlaneEpoch`, `safetyEpoch`, `state`, `stateReasonCode`, `failedPhase` nullable, `stateChangedAt`, `startedAt`, `stoppedAt`, `terminatedAt`, `lastHealthyAt`, `version`, `createdAt`, `updatedAt`.

Constraints:

- Partial unique index permits one deployment not in `TERMINATED` per trader.
- Referenced account/artifacts/risk policy must belong to the same user. State-specific checks require artifact references by `UPLOAD_PENDING`/`SCANNING`; `READY` means every artifact eligibility gate passed, while complete account/artifact/risk/chart configuration is required before `PROVISIONING`.
- State changes must follow section 6 and occur in the same transaction as event/audit/outbox records.
- Broker-server configuration, chart symbol, and chart timeframe cannot change while installed/running. Chart metadata selects the attachment context only and does not confine an opaque EA; monitoring and risk remain account-wide across all symbols.

### 4.13 `DeploymentCommand`

Immutable command intent with mutable state constrained by the command state machine.

Key fields: `id`, `deploymentId`, `terminalInstanceId`, `actorType`, `actorUserId` nullable, `commandType`, `status`, `idempotencyScope`, `idempotencyKeyHash`, `payloadCanonical`, `payloadSchemaVersion`, `canonicalizationVersion`, `payloadDigest`, `signatureAlgorithm`, `signingKeyId`, `signature`, `nonce`, `controlPlaneEpoch`, `safetyEpoch`, `issuedAt`, `notBefore`, `expiresAt`, `claimOwnerId` nullable, `claimLeaseExpiresAt` nullable, `executionFence` nullable, `brokerEffectIntentDigest` nullable, `claimedAt`, `executingAt`, `outcomeUnknownAt` nullable, `completedAt`, `resultCode`, `resultSafe`, `resultDigest`, `attemptCount`, `correlationId`, `version`, `createdAt`.

Constraints:

- Command type is one of the twelve required commands, including `CANCEL_PENDING_ORDERS`.
- Unique `(idempotencyScope, idempotencyKeyHash)`; duplicate input with a different payload digest is a conflict.
- `idempotencyScope` uses stable actor/deployment/command identity and excludes session/token IDs so a refreshed login cannot create a second intent.
- Payload never contains broker credentials, signed URLs, private keys, or unrestricted shell/MT5 instructions.
- Target, expiry, nonce, payload/canonicalization version, policy/configuration versions, control/safety epochs, and command ID are inside the signature. Claims use a bounded lease and monotonic execution fence.
- A final result is immutable; corrections append deployment events.

### 4.14 `DeploymentEvent`

Append-only lifecycle, agent, and reconciliation event.

Key fields: `id`, `deploymentId`, `terminalInstanceId` nullable, `commandId` nullable, `eventType`, `sourceType`, `sourceId`, `sequence` nullable, `occurredAt`, `receivedAt`, `correlationId`, `safePayload`, `payloadDigest`, `signatureVerification`, `createdAt`.

Constraints: unique agent stream sequence where present; safe payload only; event insertion is idempotent.

### 4.14a `SafetyReconciliation`

Durable, owner-authorized request to clear an independently latched contained state without resuming trading.

Key fields: `id`, `requestedIncidentId`, `deploymentId`, `terminalInstanceId`, `hostId`, `requestedBy`, `status`, `idempotencyKeyHash`, `runtimeManifestDigest`, `safetyEpoch`, `requestedAt`, `requestExpiresAt`, `telemetrySequence` nullable, `telemetryDigest` nullable, `authorizationIssuedAt` nullable, `authorizationExpiresAt` nullable, `authorizationNonce` nullable, `authorizationPayloadDigest` nullable, `resultEvidenceId` nullable, `completedAt` nullable, `version`.

Constraints: at most one `PENDING` or `ISSUED` request per deployment; idempotency hash and result evidence are unique; issuance binds one current safe telemetry snapshot; completion requires matching signed host evidence before resolving incidents; expired/rejected requests cannot be reused; successful completion leaves the deployment `STOPPED` and advances the safety epoch.

### 4.15 `TerminalHost`

Platform-operated hardened Windows machine and agent identity.

Key fields: `id`, `hostnameOpaque`, `environment`, `region`, `status`, `agentVersion`, `hostControlVersion`, `safetyGuardVersion`, `osBuild`, `imageVersion`, `certificateFingerprint`, `certificateNotAfter`, `attestationStatus`, `capabilities`, `capacity`, `activeInstanceCount`, `controlPlaneEpoch`, `safetyEpoch`, `lastSeenAt`, `drainReason`, `version`, `createdAt`, `updatedAt`.

Status: `REGISTERING`, `ACTIVE`, `DRAINING`, `MAINTENANCE`, `QUARANTINED`, `OFFLINE`, `RETIRED`. MVP `capacity` is exactly `1` and a database exclusion/allocator transaction prevents overlapping active tenant assignments. Hostnames and internal addresses are admin-only.

### 4.16 `TerminalInstance`

Per-deployment isolated MT5 runtime assignment.

Key fields: `id`, `terminalHostId`, `deploymentId`, `instanceRef`, `osIdentityRef`, `profileRef`, `hiddenDesktopRef`, `encryptedVolumeRef`, `jobObjectRef`, `manifestDigest`, `terminalBuild`, `compatibilityProfileId`, `brokerServerId`, `installedEaSha256`, `installedSettingsSha256`, `accountCredentialVersion`, `controlPlaneEpoch`, `safetyEpoch`, `automationEnabled`, `reportedTradeMode`, `reportedMarginMode`, `reportedChartSymbol`, `reportedChartTimeframe`, `status`, `allocatedAt`, `lastAttestedAt`, `destroyedAt`, `cleanupEvidenceDigest`, `version`.

References are opaque, not commands or client-visible paths. Unique active deployment assignment, unique active `(hostId, instanceRef)`, and at most one non-destroyed tenant instance per host. Status: `ALLOCATED`, `PREPARING`, `READY`, `ACTIVE`, `STOPPED`, `UNHEALTHY`, `DESTROYING`, `DESTROYED`.

### 4.17 `TerminalHeartbeat`

Append-only signed liveness/attestation observation.

Key fields: `id`, `terminalInstanceId`, `sequence`, `capturedAt`, `receivedAt`, `agentVersion`, `terminalProcessState`, `terminalConnectionState`, `eaRuntimeState`, `automationEnabled`, `reportedTradeMode`, `clockOffsetMs`, `safeHealthCodes`, `signatureKeyId`, `payloadDigest`, `signatureValid`.

Constraints: unique `(terminalInstanceId, sequence)`; out-of-window or invalid signatures do not refresh health and create security/health events.

### 4.18 `AccountSnapshot`

Immutable account observation and parent for exposure/history observations in the same capture batch.

Key fields: `id`, `deploymentId`, `terminalInstanceId`, `sequence`, `snapshotVersion`, `capturedAt`, `receivedAt`, `brokerServerId`, `externalAccountLookupDigest`, `currency`, `balance`, `equity`, `margin`, `freeMargin`, `marginLevel` nullable, `profit`, `tradeMode`, `marginMode`, `fifoClose`, `hedgingAllowed`, `connectionState`, `policyVersion`, `controlPlaneEpoch`, `safetyEpoch`, `sourceDigest`, `signatureValid`.

All financial fields are Decimal with documented precision/scale. `marginLevel` has explicit percent units. Unique `(terminalInstanceId, sequence)`.

### 4.19 `PositionSnapshot`

Position observation within an account snapshot.

Key fields: `id`, `accountSnapshotId`, `brokerPositionIdentifier`, `brokerPositionTicket`, `positionVersion`, `symbol`, `side`, `volume`, `openPrice`, `currentPrice`, `stopLoss` nullable, `takeProfit` nullable, `profit`, `swap`, `commission` nullable, `openedAt`, `lastBrokerUpdateAt`, `magicNumber` nullable, `commentSafe` nullable.

Unique `(accountSnapshotId, brokerPositionIdentifier)`. MT5's stable position identifier is the command identity; the ticket is mutable evidence. `CLOSE_POSITION` requires the stable identifier plus an expected snapshot/version/side/symbol/volume fingerprint and reconciles account-mode behavior. Comments are sanitized and length-limited.

### 4.20 `OrderSnapshot`

Pending/historical order observation within a capture.

Key fields: `id`, `accountSnapshotId`, `brokerOrderTicket`, `orderVersion`, `symbol`, `orderType`, `state`, `volumeInitial`, `volumeCurrent`, `latentVolume`, `priceOpen`, `stopLoss` nullable, `takeProfit` nullable, `createdBrokerAt`, `lastBrokerUpdateAt`, `expiresBrokerAt` nullable, `magicNumber` nullable, `commentSafe` nullable.

Unique `(accountSnapshotId, brokerOrderTicket)`.

### 4.21 `DealSnapshot`

Executed-deal observation used for history and daily-loss computation.

Key fields: `id`, `accountSnapshotId`, `brokerDealTicket`, `revision`, `supersedesDealSnapshotId` nullable, `correctionReasonCode` nullable, `brokerOrderTicket` nullable, `brokerPositionIdentifier` nullable, `brokerPositionTicketObserved` nullable, `symbol`, `entryType`, `dealType`, `volume`, `price`, `profit`, `commission`, `swap`, `fee`, `executedBrokerAt`, `reportedAt`, `magicNumber` nullable, `commentSafe` nullable.

Unique `(deploymentId via accountSnapshot, brokerDealTicket, revision)`; exactly one current revision per deployment/ticket. Corrections append and supersede, then deterministically recompute affected risk windows without double-counting.

### 4.22 `RiskPolicy`

Immutable version of supervisory account-level limits.

Key fields: `id`, `userId`, `versionNumber`, `formulaSemanticsVersion`, `currency`, `maxEquityDrawdownAmount` nullable, `maxEquityDrawdownPercent` nullable, `minimumEquity` nullable, `maximumMarginUsed` nullable, `minimumMarginLevelPercent` nullable, `maximumAggregateOpenVolume` nullable, `maximumOpenPositions` nullable, `maximumPendingOrders` nullable, `maximumPendingLatentVolume` nullable, `maximumDailyLoss` nullable, `drawdownBaselineRule`, `dailyBaselineRule`, `depositWithdrawalRule`, `dealCorrectionRule`, `dailyBoundaryTimezone`, `closeAllOnBreach`, `acknowledgedSupervisoryLimitAt`, `effectiveAt`, `supersedesRiskPolicyId` nullable, `createdAt`.

Constraints:

- At least the approved required thresholds are present; values are positive and exact.
- Amount values require matching account currency; percent and volume units are explicit.
- Daily-loss and drawdown formula, fees/swaps/unrealized P&L inclusion, high-water/baseline reset, deposits/withdrawals, broker corrections, pending-order count/latent volume, and boundary timezone are explicit versioned policy semantics.
- A deployment points to one immutable version; updates create a replacement and explicit reconfiguration.

### 4.23 `RiskIncident`

Append-oriented record of a breach, monitoring failure, or unexplained unsafe condition.

Key fields: `id`, `deploymentId`, `riskPolicyId`, `accountSnapshotId` nullable, `incidentType`, `severity`, `status`, `deduplicationKey`, `thresholdValue` nullable, `observedValue` nullable, `unit`, `detectedAt`, `safetyCommandId` nullable, `closeAllCommandId` nullable, `resolvedAt` nullable, `resolvedByUserId` nullable, `resolutionCode` nullable, `safeDetails`, `version`, `createdAt`.

Status: `OPEN`, `ACTION_PENDING`, `CONTAINED`, `RESOLUTION_PENDING`, `RESOLVED`. “Contained” means automated trading is confirmed disabled, not that exposure is closed.

### 4.24 `Notification`

Durable user-visible alert and delivery state.

Key fields: `id`, `userId`, `type`, `severity`, `titleSafe`, `bodySafe`, `resourceType`, `resourceId`, `deduplicationKey`, `createdAt`, `readAt`, `pushStatus`, `pushAttemptCount`, `pushLastAttemptAt`, `pushProviderMessageIdHash`.

Notification content is redacted and cannot be the only record of a safety event. Unique active deduplication key prevents alert storms.

### 4.25 `AuditEvent`

Immutable evidence of sensitive activity.

Key fields: `id`, `occurredAt`, `actorType`, `actorUserId` nullable, `actorMachineId` nullable, `action`, `targetType`, `targetId`, `targetOwnerUserId` nullable, `outcome`, `reasonCode`, `correlationId`, `requestId`, `sourceIpPrefixOrHash` nullable, `deviceId` nullable, `authContextSafe`, `metadataSafe`, `previousEventHash` nullable, `eventHash`, `exportBatchId` nullable, `createdAt`.

Constraints:

- Database application roles have insert/select as appropriate but no update/delete.
- Metadata schema allowlists safe fields; no arbitrary request/response dumps.
- Hash chaining/integrity export is defense in depth and must not be presented as a complete anti-tamper control without protected storage and independent monitoring.
- The `action` registry is versioned and exhaustive for sensitive-proof decisions, credential/lease use, global account collisions, both demo attestations, artifact gates/leases, host privileged operations, command claim/fence/effect/unknown/reconciliation, epoch changes, broker cancel/close results, risk incidents, identity/certificate changes, and backup/restore/re-enrollment. Contract tests fail when a sensitive route/state transition lacks both success and denial/failure audit outcomes.

## 5. Supporting persistence records

These are internal reliability records, not additional product features:

- **`OutboxMessage`:** aggregate type/ID/version, event type, safe payload/reference, creation, publish attempts, published time. Created transactionally with domain writes.
- **`InboxReceipt`:** consumer, external message ID/digest, first processed time, outcome. Prevents duplicate consumer effects.
- **Upload intent fields/table:** opaque upload ID, user/object/version, expected size/hash/type, expiry, finalized time. Never grants cross-object access.
- **Credential lease record:** instance/account/credential/server-configuration/control-epoch/purpose, issued/expiry/consumed/revoked timestamps and audit correlation; no plaintext. Verification and execution purpose grants are distinct.
- **Account attestation evidence:** challenge, exact immutable server configuration, source (`ASSIGNED_TERMINAL` or `INDEPENDENT_VERIFIER`), source identity/trust domain, account-mode fields, evidence digest, capture/expiry, match result, and audit correlation; no password.
- **Implemented M7-C3 records:** `DemoVerificationChallenge` owns the account/deployment/terminal/assigned-host binding, idempotency hash, random nonce, trusted-telemetry sequence/digest, independent verifier process/host claim, credential-disclosure time, expiry, outcome, and optimistic version. `DemoAttestation` stores one immutable row per challenge/source with server/broker, keyed login digest, environment/trade/account modes, currency, capability, connection state, telemetry binding, freshness, payload digest, and signature. A partial unique index permits only one `PENDING` challenge per account. `TradingAccount.verificationStatus` is `PENDING`, `VERIFYING`, `VERIFIED_DEMO`, `REJECTED`, or `STALE`; successful matching stores both evidence digests and verification time. No record stores the challenge credential plaintext.
- **Broker effect intent:** command/fence/epoch, stable broker target and expected snapshot fingerprint, operation digest, durable-before-dispatch time, dispatch acknowledgment, reconciliation state, and terminal result. It never authorizes an automatic retry of an uncertain effect.
- **External control-plane epoch:** monotonic authority value held outside database backup/restore scope. Database/host copies are observations only and cannot lower it.

## 6. EA deployment state machine

The state machine belongs to `EADeployment`. Upload/scanning states represent initial artifact preparation; `EAVersion.artifactPolicyStatus`, `malwareStatus`, `compatibilityStatus`, and `eligibilityStatus` retain the distinct detailed results.

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> UPLOAD_PENDING: create upload intent
    UPLOAD_PENDING --> SCANNING: finalize exact objects
    UPLOAD_PENDING --> REJECTED: validation/expiry failure
    SCANNING --> READY: policy + malware + compatibility gates pass
    SCANNING --> REJECTED: malware/policy/incompatibility rejection
    SCANNING --> FAILED: non-policy processing failure
    REJECTED --> UPLOAD_PENDING: explicit replacement upload
    READY --> PROVISIONING: PROVISION admitted
    PROVISIONING --> INSTALLING: isolated instance allocated
    INSTALLING --> CONFIGURING: hashes verified and files installed
    CONFIGURING --> STOPPED: configured, demo-attested, trading disabled
    STARTING --> RUNNING: EA and monitoring confirmed
    STOPPED --> STARTING: START_EA admitted
    RUNNING --> STOPPING: STOP_EA or safety stop
    STOPPING --> STOPPED: trading disabled, EA stopped, pending orders zero
    RUNNING --> RESTARTING: restart admitted
    STOPPED --> RESTARTING: restart admitted
    RESTARTING --> STOPPED: healthy restart; no auto-resume
    RUNNING --> DEGRADED: partial health failure
    STARTING --> DEGRADED: outcome uncertain
    STOPPING --> DEGRADED: stop unconfirmed
    DEGRADED --> STOPPING: retry safety stop
    DEGRADED --> STOPPED: safe state confirmed
    CREATED --> TERMINATED: abandon
    READY --> TERMINATED: remove
    STOPPED --> TERMINATED: cleanup confirmed
    REJECTED --> TERMINATED: remove rejected upload
    FAILED --> PROVISIONING: authorized clean retry
    FAILED --> SCANNING: retry failed artifact-gate infrastructure
    FAILED --> TERMINATED: cleanup
    DEGRADED --> QUARANTINED: unsafe/untrusted
    RUNNING --> QUARANTINED: risk/monitoring/security failure
    STARTING --> QUARANTINED: safety guard failure
    QUARANTINED --> STOPPED: incident resolved + safe confirmation
    QUARANTINED --> TERMINATED: cleanup confirmed
    PROVISIONING --> FAILED: allocation failure
    PROVISIONING --> QUARANTINED: security/isolation failure
    INSTALLING --> FAILED: install failure
    INSTALLING --> QUARANTINED: hash/tamper/isolation failure
    CONFIGURING --> FAILED: config/attestation failure
    CONFIGURING --> QUARANTINED: demo/security failure
    STARTING --> FAILED: confirmed non-safety failure
    STOPPING --> FAILED: unrecoverable cleanup failure
    RESTARTING --> DEGRADED: health uncertain
    RESTARTING --> FAILED: confirmed restart failure
    TERMINATED --> [*]
```

### Transition rules

| Source | Allowed destination | Required evidence/guard |
| --- | --- | --- |
| `CREATED` | `UPLOAD_PENDING`, `TERMINATED` | Owner and quota validated; upload intent exact and expiring |
| `UPLOAD_PENDING` | `SCANNING`, `REJECTED` | Exact objects finalized, or validation/expiry rejected |
| `SCANNING` | `READY`, `REJECTED`, `FAILED` | Exact-hash observable-policy, malware, and isolated compatibility evidence; uncertainty is never eligible |
| `REJECTED` | `UPLOAD_PENDING`, `TERMINATED` | Explicit replacement/removal; rejected object cannot be reused |
| `READY` | `PROVISIONING`, `TERMINATED` | Dual-source verified demo account, immutable server configuration, policy, chart metadata, eligible artifact |
| `PROVISIONING` | `INSTALLING`, `FAILED`, `QUARANTINED` | Exclusive one-tenant host reservation, compatible adapter/build, or security failure |
| `INSTALLING` | `CONFIGURING`, `FAILED`, `QUARANTINED` | Local verified hashes and correct ACLs; any tamper signal quarantines |
| `CONFIGURING` | `STOPPED`, `FAILED`, `QUARANTINED` | Matching dual demo attestation, credential saving/DLL/trading off, chart attachment and account-wide monitoring valid |
| `STOPPED` | `STARTING`, `RESTARTING`, `TERMINATED`, `QUARANTINED` | Start guards, maintenance/cleanup, or new security evidence |
| `STARTING` | `RUNNING`, `STOPPED`, `DEGRADED`, `QUARANTINED`, `FAILED` | Confirmed runtime plus fresh risk path for `RUNNING`; never inferred from command delivery |
| `RUNNING` | `STOPPING`, `RESTARTING`, `DEGRADED`, `QUARANTINED` | User/safety command or health/risk evidence |
| `STOPPING` | `STOPPED`, `DEGRADED`, `QUARANTINED`, `FAILED` | Safety epoch advanced, automation off, EA stopped, pending-order cancellation confirmed for `STOPPED` |
| `RESTARTING` | `STOPPED`, `DEGRADED`, `QUARANTINED`, `FAILED` | Re-attestation and trading disabled; no automatic `RUNNING` |
| `DEGRADED` | `STOPPING`, `STOPPED`, `QUARANTINED`, `FAILED`, `TERMINATED` | Only safety/recovery actions; start/enable forbidden |
| `QUARANTINED` | `STOPPED`, `TERMINATED` | Blocking incident resolved, fresh matching dual demo proof, safety state and zero pending orders confirmed; or complete cleanup |
| `FAILED` | `SCANNING`, `PROVISIONING`, `TERMINATED`, `QUARANTINED` | `failedPhase` controls retry: gate-infrastructure failures retry the exact immutable object/profile; only post-`READY` provisioning failures with still-eligible artifacts may retry; cleanup/exclusivity and authorization are required |
| `TERMINATED` | none | Final; create a new deployment for future use |

Any state may move to `QUARANTINED` on a security, demo-mode, credential, ownership, monitoring, or risk safety failure. Any state with a possible live instance must advance the safety epoch, disable/stop the EA, cancel pending orders, reconcile positions/orders, and run manifest-based cleanup before `TERMINATED`; uncertainty remains quarantined/degraded and database state alone is not cleanup evidence.

## 7. Deployment command state machine

Command statuses are `CREATED`, `QUEUED`, `CLAIMED`, `EXECUTING`, `OUTCOME_UNKNOWN`, `RECONCILING`, `SUCCEEDED`, `FAILED`, `EXPIRED`, and `CANCELLED`.

```mermaid
stateDiagram-v2
    [*] --> CREATED: authorized transaction
    CREATED --> QUEUED: outbox published
    CREATED --> CANCELLED: superseded before publish
    CREATED --> EXPIRED: expiry reached
    QUEUED --> CLAIMED: assigned agent claims
    QUEUED --> CANCELLED: safe explicit cancellation
    QUEUED --> EXPIRED: not claimed before expiry
    CLAIMED --> EXECUTING: agent verifies and begins
    CLAIMED --> QUEUED: claim lease expires before effect
    CLAIMED --> EXPIRED: expired before execution
    CLAIMED --> FAILED: verification/local precondition rejected
    EXECUTING --> SUCCEEDED: effect and required confirmation complete
    EXECUTING --> FAILED: confirmed failure or partial result
    EXECUTING --> OUTCOME_UNKNOWN: dispatch outcome uncertain
    OUTCOME_UNKNOWN --> RECONCILING: fresh evidence requested
    RECONCILING --> SUCCEEDED: intended postcondition confirmed
    RECONCILING --> FAILED: non-execution/partial failure established
    RECONCILING --> OUTCOME_UNKNOWN: evidence still insufficient
    SUCCEEDED --> [*]
    FAILED --> [*]
    EXPIRED --> [*]
    CANCELLED --> [*]
```

### Command invariants

- Admission and `CREATED` are transactional with audit/event/outbox. `QUEUED` is delivery readiness, not terminal receipt.
- Only the assigned active agent can claim. Claim uses compare-and-set and cannot extend signed expiry.
- The agent rechecks claim lease, execution fence, control-plane epoch, safety epoch, and expiry immediately before effect. Expired pre-effect claims are reclaimable only under a higher fence. Once a broker effect intent is dispatched, timeout/disconnect becomes `OUTCOME_UNKNOWN`, not a retry.
- `SUCCEEDED` means the command-specific postcondition is confirmed, not merely that an OS/MT5 call returned.
- Partial `CLOSE_ALL` or pending-order cancellation is `FAILED`/`OUTCOME_UNKNOWN` with structured safe results, an active fence, and an open incident; it never permits `STOPPED`/`TERMINATED` confirmation.
- Final states never transition. A retry is a new command referencing the prior command only after non-execution or a safe postcondition is established; a duplicate idempotency key returns the original command across sessions.
- Safety admission atomically advances `safetyEpoch`. Commands with an older epoch, including concurrent `START_EA`/enable work, are rejected. Close-all first fences the EA and cancels pending orders, then closes positions.

## 8. Financial precision rules

Exact database precision must be selected against supported broker ranges before schema approval. Proposed logical representations:

| Kind | Logical representation | Rule |
| --- | --- | --- |
| Money/P&L/balance/equity/margin | Decimal with currency and sufficient integral/scale capacity | Preserve broker value; display rounding is separate and labeled |
| Price | Decimal plus broker symbol digits | Reject values exceeding supported precision; do not coerce |
| Lot/volume | Decimal plus broker volume step | Validate exact multiple using Decimal arithmetic |
| Percent | Decimal with explicit percent unit | `25.0` means 25%, never `0.25` unless contract names ratio |
| Ticket/login/magic | String | Do not perform arithmetic or risk numeric overflow |
| Time | UTC instant plus optional broker source time | Retain captured/received distinction |

Daily loss, drawdown, fees, swaps, and unrealized P&L formulas must be named and versioned. Tests cover currency mismatch, negative values, exact boundary equality, over-precision, very large values, and broker corrections.

## 9. Ownership and deletion rules

- Tenant-owned chains are validated on write: deployment user must equal account, EA/settings, and policy user.
- A trader query is always constrained by authenticated `userId`; fetching by UUID then checking is acceptable only if the check happens before any field or existence detail is returned.
- Terminal access follows current `TerminalInstance` assignment, not user-supplied IDs.
- Object deletion uses exact bucket/key/version from an owned immutable record. Never construct a recursive deletion prefix from client input.
- User deletion revokes sessions/devices, stops and terminates deployment, destroys credential ciphertext/DEKs, deletes artifacts after retention, and pseudonymizes permitted profile data while keeping required audit/history integrity.
- Legal hold prevents physical deletion and records a restricted audited hold; it does not restore product access.

## 10. Index and constraint checklist

- Unique normalized email, refresh token hash, immutable broker-server version, global active external-account digest, artifact version, object version reference, single host assignment, stable command idempotency scope, telemetry sequence, and broker identifiers/revisions as described above.
- Partial unique constraints for one active device/account/EA/deployment per trader.
- Foreign keys use restrictive deletion for audit/history and explicit cleanup workflows for mutable resources; avoid broad cascading deletes.
- Check constraints enforce timestamp ordering, positive sizes/limits, valid expiry after issue, allowed Decimal ranges, and state-specific required fields.
- Index tenant lists by `(userId, createdAt, id)` and operational queues by status/expiry/next attempt without exposing secrets.
- Database roles prevent `UPDATE`/`DELETE` on `AuditEvent`; production audit export integrity is monitored independently.

## 11. Data-model acceptance criteria

- All 25 required entities, relationships, owner/assignment paths, sensitive fields, and lifecycle constraints are specified.
- The deployment and command diagrams cover every required state/type and prohibit silent/illegal transitions.
- Demo-only dual attestation, globally unique active external account, one active tenant per host, immutable artifacts/configuration/audit, stable command idempotency, epoch/fence checks, and token rotation have database-enforceable constraints where the external authority is not required.
- All financial fields and policy semantics use explicit Decimal units/precision and reject silent rounding.
- No plaintext secret, raw token, unrestricted terminal output, or public object URL is modeled.
- State changes can atomically write event, audit, and outbox records and use optimistic concurrency.
- Retention/deletion preserves safety and audit requirements and has no client-controlled broad delete path.
