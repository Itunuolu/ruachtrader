# RuachTrader MVP Milestones

**Status:** Draft delivery plan  
**Operating rule:** Complete and approve one bounded milestone before beginning the next

## 1. Planning assumptions

- Shared assumptions A-01 through A-31 in [product-requirements.md](./product-requirements.md) apply.
- Milestones are ordered by safety dependencies, not merely visible product value. A later milestone cannot weaken an earlier acceptance criterion.
- “Complete” means implementation, migrations/contracts, tests, security evidence, operations evidence, documentation, and required checks are all complete.
- No milestone connects a real account. Demo credentials are synthetic/dedicated, stored only in approved secret systems, and test environments are network-blocked from known real endpoints.
- Exact duration/team sizing is intentionally not assumed. Estimates require staffing, broker, provider, and hosting decisions.
- Any scope addition must be approved in the product requirements and assigned to a bounded milestone before implementation.
- Milestone 0 is documentation/decision work only. Application code begins no earlier than an approved Milestone 1.

## 2. Cross-milestone definition of done

Every milestone must:

- satisfy its acceptance criteria with linked evidence;
- preserve strict TypeScript/Decimal/security rules where applicable;
- include tests for every important state transition and authorization/ownership boundary introduced;
- update API/schema/state contracts explicitly and version compatible clients together;
- include migration/rollback and operational behavior for changed state;
- run all relevant formatting, lint, type, unit, integration, end-to-end, build, security, and infrastructure checks;
- show no secrets or real broker endpoints/credentials in source, logs, fixtures, artifacts, or CI output;
- update relevant architecture, threat model, runbook, release checklist, and `AGENTS.md` command matrix;
- end with a structured summary: changes, files/components, checks/results, contract/schema impact, security considerations, and remaining risks.

## 3. Milestone dependency map

```mermaid
flowchart LR
    M0["M0 Approve product and architecture baseline"] --> M1["M1 Scaffold and secure engineering foundation"]
    M1 --> M2["M2 Identity, sessions, and device binding"]
    M2 --> M3["M3 Demo account and credential lifecycle"]
    M3 --> M4["M4 Private EA upload and scanning"]
    M4 --> M5["M5 Terminal host, agent, and provisioning"]
    M5 --> M6["M6 Signed control lifecycle in non-trading verification mode"]
    M6 --> M7["M7 Account-wide telemetry/risk and guarded trading-control activation"]
    M7 --> M8["M8 Admin, support, audit, and operations"]
    M8 --> M9["M9 End-to-end hardening and controlled demo pilot"]
```

## 4. M0 — Approve product and architecture baseline

### Scope

Approve the design documents and architecture-review disposition in `docs/` and resolve release-blocking assumptions before scaffolding. No application code, cloud resources, Windows hosts, or broker connections.

### Deliverables

- Product scope, non-goals, roles, assumptions, and success/exit criteria.
- User flows and honest asynchronous/emergency/risk behavior.
- System/container/deployment architecture and trust boundaries.
- Logical data model and deployment/command state machines.
- API semantics, terminal-agent design, threat model, testing strategy, release checklist, and runbook.
- Approved decision log for broker list; dual-source demo attestation; immutable server configuration; global external-account uniqueness; adapter/account-mode compatibility; artifact eligibility gates; sensitive-action proof; risk formulas/pending exposure; command canonicalization/epochs/fences/unknown outcomes; external restore epoch; one-tenant host isolation and privilege separation; retention/residency; RTO/RPO; providers; and licensing.

### Acceptance criteria

- All 30 repository rules and every requested product capability map to at least one documented requirement and milestone.
- All required entities, deployment states, and command types appear consistently across documents.
- Required diagrams and sequences are present and consistent with state/authorization rules.
- Every assumption is explicit, owned, and either approved or marked release-blocking.
- Security review agrees that the design has no real-account, public-artifact, DLL, compile/decompile, unsigned-command, unaudited-sensitive-action, or silent-risk-failure path.
- Product/legal approves the demo-only and supervisory-risk wording, including no guaranteed profitability/pre-trade interception/close execution.
- Product, engineering, security, operations, QA, and support record approval and unresolved risks.

### Exit evidence

Approved document revisions, decision register, reviewer signoffs, and zero application-code changes.

## 5. M1 — Scaffold and secure engineering foundation

### Scope

Create the repository/workspace structure, dependency manifests, local Docker Compose infrastructure, base CI, configuration validation, contract generation skeleton, and observability/redaction foundations—without implementing product flows.

### Deliverables

- Flutter Android, Next.js dashboard, NestJS API/workers, Prisma/PostgreSQL, Redis/BullMQ, Python agent/test, and Playwright workspace scaffolds.
- Exact package/runtime versions, lockfiles, strict TypeScript settings, lint/format/type/test/build scripts.
- Local private S3-compatible storage and malware-scanner test double isolated through Docker Compose; no production secrets.
- Environment-schema validation, secret placeholders, redaction utility/policy, health/readiness skeleton, CI gates, dependency/provenance/secret scanning.
- Root `AGENTS.md` updated with exact copy-pasteable commands and working directories.

### Acceptance criteria

- A clean machine can install dependencies and run the documented repository-wide checks without undocumented global tools.
- Strict TypeScript rejects unsafe configuration; Flutter/Python analyzers and formatters are active.
- Docker Compose config validates and local services use private/test credentials with no public bucket/database/Redis exposure.
- CI uses lockfile/frozen installs, least privilege, no real broker secret/endpoints, and separates untrusted build/test output from protected release credentials.
- Secret scan and deliberate redaction tests prove known sentinel secrets do not reach logs/test reports.
- Dependency inventory records purpose, owner, license/security posture, and why each major dependency is needed.
- No business endpoint, trading action, EA execution, or production infrastructure is introduced.

### Exit evidence

Green clean-bootstrap CI, documented commands in `AGENTS.md`, dependency inventory/SBOM baseline, local infrastructure validation, and architecture decision records for tool choices.

## 6. M2 — Identity, sessions, roles, and Android device binding

### Scope

Implement registration, verification, login/logout/recovery, rotating device-bound sessions, human roles, staff MFA integration, and one active Android device.

### Deliverables

- `User`, `TraderProfile`, `Device`, `UserSession`, `RefreshToken`, audit foundations and migrations.
- Public/authenticated identity APIs, Flutter enrollment/session UI, and minimal staff authentication boundary.
- Password hashing, generic recovery, token rotation/reuse response, device challenge/signature/attestation policy, session revocation, rate limits.

### Acceptance criteria

- Registration, verification, login, refresh, logout, logout-all, reset, bind, revoke, and replace flows meet [api-specification.md](./api-specification.md).
- Token plaintext is never stored; reuse transactionally revokes the family/session and alerts/audits. The centralized sensitive-action catalog enforces hardware-backed exact-request proof and recent-auth windows on every listed route.
- One-active-device constraint holds under concurrent attempts; replacement/lost-device recovery revokes all old keys/sessions and blocks trading-sensitive actions until high-assurance rebinding/cooling-off completes.
- Unauthenticated, wrong-role, cross-user, revoked-device, stale challenge, replay, invalid signature, disabled-user, and rate-limit tests pass.
- Staff access requires approved MFA/auth strength; `TERMINAL_AGENT` cannot use human authentication.
- Logs, traces, errors, audit, mobile storage, screenshots/test artifacts, and analytics pass sentinel-secret/redaction checks.
- No trading/account/artifact functionality is exposed.

### Exit evidence

Identity contract tests, Android secure-storage/device-binding evidence, rotation/reuse concurrency tests, authorization matrix, threat-model review, and successful recovery drill.

## 7. M3 — Demo account and credential lifecycle

### Scope

Implement curated broker/server administration, one encrypted trading account, isolated account verification, credential replacement/removal, and hard demo-only attestation.

### Deliverables

- Immutable-version `BrokerServer`, `TradingAccount`, credential envelope/key-service adapter, global external-account digest, account APIs/UI, and dual-source verification harness.
- Assigned-terminal and genuinely independent broker API/separate-host attestation adapters for the first approved broker/build/account-mode profile.
- Credential lease concept exercised in a non-trading isolated verification environment.

### Acceptance criteria

- Credentials are authenticated-envelope encrypted with per-record DEKs/associated data; only ciphertext/wrapped keys persist; key audit/rotation/recovery tests pass.
- Read APIs return masks/status only. Sentinel passwords never appear in logs, audit, queue, cache, test reports, crash output, or backups inspected by the test.
- Matching fresh assigned-terminal and independent `DEMO`/account-mode evidence is required. Single-source, `REAL`, `CONTEST`, unknown, spoofed, stale, conflicting, common-host, unreachable, wrong-server, and bad-credential cases reject/fail safe.
- Automated tests cannot route to known real endpoints; a deliberate real-account simulation is rejected before operational use.
- One-account ownership and global active `(broker, immutable server config, login)` uniqueness hold under concurrency and cross-user attempts without enumeration.
- Credential replacement revokes leases, forces reverification, and cannot expose the prior credential.
- Broker/server changes create immutable new versions; existing accounts/deployments remain pinned and egress cannot silently drift.

### Exit evidence

Key-management review, broker demo-attestation evidence, credential residue/redaction report, negative account-mode suite, and approved first broker/server compatibility record.

## 8. M4 — Private EA upload, hashing, scanning, and settings

### Scope

Implement the deployment draft/upload/scanning/ready lifecycle for one `.ex5` and optional `.set` in private object storage.

### Deliverables

- `EAArtifact`, `EAVersion`, `EASettingsArtifact`, initial `EADeployment`, sensitive upload APIs/UI, separate observable-policy/malware/compatibility workers, object lifecycle, hashes/evidence.
- Tenant-scoped private storage policy and short upload/download lease service.
- Rejection/quarantine/cleanup and scanner outage recovery.

### Acceptance criteria

- Only exactly one `.ex5` plus optional one `.set` within approved size/type policy is accepted; `.mq5`, DLL, archives, extra files, misleading names/types, oversize/truncated objects, and unsupported encoding are rejected.
- Object keys are server-generated/private and cross-tenant list/read/write/delete/lease attempts fail without revealing existence.
- Finalization binds upload ID, exact object version, size, and SHA-256; object replacement/hash mismatch cannot become clean.
- Exact-hash observable-policy, malware-clean, and isolated approved MT5 build/broker compatibility evidence are all required for `READY`; unresolved dependencies or uncertainty fail closed as ineligible.
- Agent/scanner download URLs are short-lived, purpose/target-bound, non-loggable, and unusable after expiry/revocation.
- No path compiles, decompiles, or disassembles. Compatibility execution is isolated and never presented as proof of benign behavior, DLL/WebRequest absence, symbol confinement, or risk safety. MVP eligibility excludes Market/account activation, DLL, WebRequest, companions, custom external indicators, and extra files.
- State/authorization/concurrency/idempotency/orphan-cleanup tests pass and every sensitive result is audited.

### Exit evidence

Storage policy tests, malicious/malformed fixture results, object swap/URL replay tests, scanner failure drill, deletion lifecycle evidence, and artifact-flow E2E on synthetic harmless test assets.

## 9. M5 — Terminal host, agent identity, and isolated provisioning

### Scope

Implement host enrollment, agent mTLS, command verification skeleton, per-deployment Windows/MT5 isolation, exact artifact installation, credential lease, demo re-attestation, and safe provision-to-`STOPPED`.

### Deliverables

- `TerminalHost`, `TerminalInstance`, `TerminalHeartbeat`, non-admin Python agent, minimal privileged host-control and independently supervised safety services, PKI lifecycle, effect journal, and approved MT5 adapter.
- Signed packages, one-tenant-per-host hardened image/network baseline, hidden profile/desktop, private encrypted volume, no-breakaway job, manifest and cleanup evidence.
- `PROVISION` and internal `INSTALL_EA` path only; no trader start in this milestone.

### Acceptance criteria

- Agents authenticate with mTLS, derive host identity from certificate, can claim only assigned work, and reject invalid/revoked/expired identities.
- Every command verification test covers bad signature, key, target, schema, digest, time, nonce, replay, version, state, and duplicate delivery before effect.
- MVP capacity is exactly one active tenant deployment per host. Non-admin agent/terminal identities are separated from narrow privileged IPC; profile/desktop/volume/job/process boundaries, application control, and no inbound control port are proven.
- Exact artifact/settings hashes install through short leases; DLL imports and arbitrary outbound access are demonstrably disabled.
- Assigned MT5 evidence matches the independent demo/account-mode attestation for the pinned server version and ends with automation off/zero pending orders in `STOPPED`; provisioning never auto-starts.
- MT5 credential saving is disabled; per-instance encrypted-volume/profile/memory/dump residue behavior is characterized for each build and cryptographic cleanup leaves no reusable residue. Unexplained residue blocks exit.
- Network/cloud/Python-agent/host-control/MT5 crash, reboot, clock skew, disk full, IPC/ACL/job/volume tamper, hash mismatch, broker outage, pending-order survival, and cleanup failure produce fenced safe states and evidence. Host compromise is not claimed survivable.
- Host certificate rotation/revocation, drain/quarantine, rebuild, agent rollback, and clean termination drills pass.

### Exit evidence

Windows hardening/isolation report, supported build matrix, MT5 licensing approval, credential residue test, provisioning sequence evidence, agent security suite, and operations drill record.

## 10. M6 — Signed remote-control lifecycle in non-trading verification mode

### Scope

Implement all remaining deployment/command contracts, signing, stable idempotency, epochs/fences, unknown-outcome reconciliation, and trader-visible timelines against simulator and automation-disabled MT5 verification. Trade-affecting public controls remain feature-disabled and unreachable until M7 exit.

### Deliverables

- `DeploymentCommand`, `DeploymentEvent`, transactional outbox/inbox/dispatcher/reconciler, protected command signer, Android controls/timeline.
- Twelve allowlisted handlers including `CANCEL_PENDING_ORDERS`, implemented and conformance-tested without exposing start/enable/close broker effects to traders before M7.

### Acceptance criteria

- Deployment and command transition matrices in [data-model.md](./data-model.md) are enforced transactionally with optimistic versions, audit, event, and outbox.
- All twelve commands use fixed `RT-CMD-1` envelopes and cross-language vectors; no shell/path/URL/config primitive exists.
- Stable idempotency excludes session identity. Claim leases/fences, control/safety epochs, durable broker-effect intent, `OUTCOME_UNKNOWN`/`RECONCILING`, queue duplicates, crashes, and restored stale commands are tested without claiming exactly-once broker execution.
- Safety admission advances the epoch and invalidates concurrent older start/enable. Stop/terminate fence/disable and require confirmed pending-order cancellation; close-all cancels pending before positions and uses stable position identifiers/account-mode rules.
- Accepted/claimed/executing/outcome-unknown/reconciling/final UI states are truthful; no acknowledgment is broker completion.
- Start/enable/close-position/close-all execution routes and controls are inaccessible outside internal test identities until the M7 activation gate is approved.

### Exit evidence

Full state/command transition matrix, race/property/fence/epoch/unknown-outcome tests, signing-key rotation drill, crash/replay tests, disabled-route evidence, Android timeline E2E, and outcome UX review.

## 11. M7 — Account-wide telemetry, supervisory risk, history, alerts, and guarded trading-control activation

### Scope

Implement signed account-wide mode/position/pending-order/deal snapshots, history UI, explicit versioned risk formulas/evaluator/incidents, independent local/cloud fail-safe, alerts, then activate trade-affecting controls only after every M7 guard passes.

### Deliverables

- `AccountSnapshot`, `PositionSnapshot`, `OrderSnapshot`, `DealSnapshot`, `RiskPolicy`, `RiskIncident`, `Notification` and related APIs/UI/workers.
- Decimal formula/baseline/high-water/deposit/withdrawal/deal-correction/pending-exposure specification, stable broker identifier/account-mode adapter, freshness/gap handling, safety command automation, push integration.
- A single release gate that keeps M6 start/enable/close effects disabled until telemetry, risk, dual attestation, pending cancellation, and independent safety controls pass together.

### Acceptance criteria

- Signed account-wide telemetry validates assignment, schema, sequence, freshness, stable identifiers/mutable tickets, account mode, revision lineage, Decimal precision, and dual demo consistency; invalid messages do not refresh health.
- Every symbol's balances/exposure, pending count/latent volume, positions/orders/deals and corrections retain broker precision and units; unsupported netting/hedging/FIFO/execution profiles reject.
- Every limit/formula has below/equal/above, negative/large, timezone/day-boundary, fee/swap, deposit/withdrawal, baseline reset, revision correction, pending exposure, concurrency, and stale-data tests.
- A breach atomically advances safety epoch, fences/disables, cancels pending orders, quarantines, audits, and alerts; optional close-all then reconciles positions by stable identifier.
- Missing telemetry, evaluator/queue/cloud/Python-agent loss and skew trigger independent local and central containment; host compromise is escalated, not claimed contained by the host.
- UI always shows capture time/freshness and accurately distinguishes containment from closed exposure.
- Notification failure cannot prevent safety actions; push content is redacted/deduplicated and deep links reauthorize ownership.
- M6 trade-affecting public controls are activated only after this complete criterion set passes on every approved broker/build/account-mode profile; otherwise they remain unreachable.
- All disclosures state no pre-trade, maximum-loss, exactly-once close/cancel, symbol-confinement, or profitability guarantee.

### Exit evidence

Risk formula specification, Decimal/property suite, measured breach/staleness response report, broker-failure/partial-close drills, notification redaction/retry tests, and product/legal wording approval.

### Approved bounded extension: M7-D — AI chart scanner

M7-D adds a private, owner-isolated PNG/JPEG forex-chart upload and a server-side
multimodal analysis. It returns a schema-constrained, non-executing `BUY`, `SELL`, or
`WAIT` demo scenario, confidence, visible-evidence patterns, levels, invalidation, risk
notes, and limitations.

The approved implementation uses the Google Gemini Developer API `generateContent`
endpoint with a server-only Google AI Studio key, `store: false`, and
`gemini-2.5-flash` as the default model. Pilot/production use requires a billing-enabled
project with approved data terms; unpaid quota is restricted to non-sensitive synthetic
testing.

Acceptance requires actual image validation, private object keys, authenticated owner-only
create/list/read/analyze access, transactional lifecycle admission, safe retry behavior,
provider timeouts and safe errors, provider-side response storage disabled, audit coverage,
Flutter upload/result/history UX, and regression tests. Non-chart, illegible, ambiguous, or
weak-evidence input must return `WAIT`. No result can enter the deployment-command,
terminal-agent, EA, broker-credential, order, or position paths.

## 12. M8 — Admin, support, immutable audit, and operational readiness

### Scope

Complete least-privilege admin/support tools, immutable audit export/integrity, observability/alerts, backup/restore, runbooks, privacy/retention, and operational access controls.

### Deliverables

- Next.js admin/support dashboard, broker/host/user restrictions and safety actions, redacted diagnostic projections.
- Complete `AuditEvent` coverage, append-only DB role, integrity-protected/object-locked exports, privileged-access audit.
- Dashboards/alerts, on-call routing, backup/restore, key/cert recovery, retention/deletion/legal-hold procedures, incident-response integration.

### Acceptance criteria

- Role/action/field tests prove support cannot impersonate, retrieve secrets/artifacts, edit risk, start/enable trading, or exceed approved safety actions.
- Admin cannot retrieve secrets or bypass demo/risk/ownership/audit rules; all privileged reads/mutations require MFA, reason, and audit.
- Every sensitive action in the product generates success/failure audit events with actor/target/outcome/correlation and no sentinel secret.
- Application identities cannot update/delete audit rows; export tamper/deletion produces detection; restore preserves audit integrity.
- All alerts in the runbook fire in controlled drills with actionable redacted context and no alert storm.
- PostgreSQL/object/config backup restore meets RPO/RTO; a monotonic control-plane epoch held outside restore scope invalidates old commands/leases and requires agent re-enrollment/reconciliation; Redis loss recovers from DB/outbox; key recovery does not bypass trust.
- User deletion, artifact deletion, legal hold, host quarantine, credential exposure, signer compromise, provider outage, and emergency shutdown procedures are exercised.
- Final legal/privacy/residency/retention and staff access decisions are approved.

### Exit evidence

Authorization certification, audit coverage/integrity report, restore drill timings, incident drill records, runbook validation, access review, and legal/privacy approval.

## 13. M9 — End-to-end hardening and controlled demo pilot

### Scope

Freeze scope, validate the complete demo-only system under production-like conditions, remediate release blockers, and release to a bounded controlled pilot. No live-trading enablement.

### Deliverables

- Complete Android/control-plane/agent release candidates and signed provenance/SBOM.
- Production-like isolated environment with approved demo broker/hosts, capacity, monitoring, support/on-call, rollback, and kill switch.
- Pilot enrollment/support/incident communications and evidence pack.

### Acceptance criteria

- The complete journey—register, bind, verify demo, upload/scan, configure risk, provision, start, monitor, stop/restart, breach, emergency stop/close, terminate—passes on each supported broker/MT5/Android compatibility combination.
- Independent security review covers auth/session/device, tenant/ownership, uploads/storage, crypto/secrets, commands/agent, Windows/EA isolation, API/web/mobile, supply chain, and operations; all Critical/High issues are fixed and retested, other risks explicitly accepted by owner.
- Load/soak/chaos testing meets approved SLO/capacity and proves one-host-per-tenant scheduling, safety lanes, independent host guard, global account uniqueness, and account-wide telemetry under API, DB, Redis, storage, key, scanner, verifier, push, broker, agent, and host faults.
- Zero real-account connections are possible in test/pilot configuration; demo attestation and real-mode emergency simulation pass.
- Backup/restore epoch fencing, signing/encryption/certificate rotation, rollback, agent/host compromise, monitoring loss, pending-order/partial-close unknown outcomes, and emergency shutdown game days pass.
- Release checklist is complete with product, engineering, QA, security, operations, support, legal/privacy approvals and no unexplained exception.
- Store/UI/support/marketing wording contains no guaranteed profitability or risk-limit guarantee and clearly labels demo-only/supervisory controls.
- Pilot allowlist, capacity, approved hosts/brokers, success/stop criteria, rollback owner, and incident contacts are active.

### Exit evidence

Signed release checklist, test/security reports, provenance/SBOM, game-day evidence, compatibility/capacity matrix, risk acceptance register, and pilot approval record.

## 14. Post-MVP boundary

Live trading, multiple accounts/devices/EAs/deployments, multi-tenant Windows hosts, non-self-contained/Market-dependent EAs, iOS, billing, marketplace, strategy development, backtesting, organization/team access, arbitrary broker onboarding, and expanded notification channels are not implied by MVP completion. The approved M7-D chart scanner is limited to the non-executing informational contract above. Each other expansion requires a separately approved product/security/operational milestone. Live trading in particular requires a new threat model, compliance/legal review, loss-control architecture review, broker certification, support/SLO model, and explicit production authorization.
