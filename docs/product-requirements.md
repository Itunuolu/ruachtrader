# RuachTrader MVP Product Requirements

Independent Critical/High review dispositions are recorded in [architecture-review-disposition.md](./architecture-review-disposition.md).

**Status:** Draft for approval  
**Audience:** Product, engineering, security, operations, support, and QA  
**Scope:** Android-controlled hosting and supervision of one compiled Expert Advisor on one MetaTrader 5 demo account

## 1. Product statement

RuachTrader lets an individual trader securely upload a compiled MetaTrader 5 Expert Advisor (EA), deploy it to a platform-operated isolated Windows MT5 terminal, supervise account-level risk, control the deployment from an Android device, and observe account and terminal state.

RuachTrader is an execution and supervision platform, not an investment adviser and not a source of profitability guarantees. The MVP supports demo accounts only. Live trading is explicitly out of scope until a separately approved production milestone changes the product, security, compliance, and operating model.

## 2. Goals

- Provide a secure end-to-end path from automatic Android device-workspace provisioning to operation of one `.ex5` EA on one MT5 demo account.
- Make deployment lifecycle and command outcomes visible, auditable, retry-safe, and understandable to a non-technical trader.
- Isolate uploaded artifacts, broker credentials, terminals, users, and commands.
- Give traders remote start, stop, restart, emergency-stop, and close-all controls with honest outcome reporting.
- Collect timely account, position, order, deal, terminal, and risk telemetry.
- Enforce supervisory account-level risk policies and fail safe when monitoring cannot be trusted.
- Let a trader submit a private forex-chart screenshot for an AI-generated, non-executing
  pattern summary and explicitly uncertain `BUY`, `SELL`, or `WAIT` demo signal.
- Give administrators and support staff the least privilege necessary to operate and diagnose the platform.

## 3. Non-goals

- Live or real-money trading.
- Guaranteed profitability, personalized investment advice, automated chart-signal execution,
  or claims that an AI chart observation predicts future performance.
- Compiling `.mq5`, editing EA logic, decompiling, disassembling, or reverse engineering EAs.
- DLL imports or arbitrary native extensions.
- EA marketplace, social/copy trading, backtesting, optimization, strategy development, or VPS resale.
- Multiple active Android devices, MT5 accounts, EAs, configured chart attachments, or deployments per trader. An opaque EA may still trade any symbol permitted by the broker account, so the configured chart symbol/timeframe is not a trading boundary.
- iOS, desktop trader UI, public API access, team accounts, delegated trader access, billing, or subscriptions.
- Email/SMS alerting, broker onboarding automation, or automatic terminal-agent self-update in the MVP.
- A pre-trade risk gateway. RuachTrader observes and reacts; it does not sit inside an arbitrary compiled EA's order-send path.

## 4. Explicit assumptions and decisions

These assumptions are part of the draft baseline and require approval with this document. A change to an assumption must be reflected in every affected document and acceptance criterion.

| ID | Assumption or decision |
| --- | --- |
| A-01 | Traders use the Flutter Android application. `PLATFORM_ADMIN` and `SUPPORT_AGENT` use the Next.js administration dashboard. |
| A-02 | Each trader is an isolated tenant keyed by `User.id`; the MVP has no organizations, teams, shared resources, or delegated access. |
| A-03 | A trader may have at most one active bound Android device, one registered trading account, one current EA, and one non-terminated deployment. Immutable versions and historical records may remain. Replacement requires revocation or termination first. |
| A-04 | Each deployment attaches one EA to one configured chart symbol and timeframe. This is configuration metadata, not confinement: an opaque EA can trade any symbol permitted by the broker account. Monitoring, risk, pending-order handling, and user disclosures are account-wide across all symbols. |
| A-05 | Each active deployment receives a dedicated Windows VM/host, MT5 installation/data volume, process, non-admin OS identity, hidden desktop, and terminal-agent execution context. The MVP scheduler enforces one active tenant deployment per host; multi-tenant host density is a post-MVP decision. |
| A-06 | An account is accepted only when both the assigned terminal and an independent verification path on a separate trust/failure domain positively identify the exact account as demo. The independent path is a broker API when approved, otherwise a separate verification-host terminal proven compatible with the broker. Unknown, unavailable, contest, real, conflicting, or single-source-only attestations are rejected or quarantined. |
| A-07 | Broker credentials are submitted over TLS, envelope-encrypted immediately, never returned in plaintext, and released only to the assigned authenticated terminal instance for just-in-time login. |
| A-08 | MT5, broker servers, quotes, markets, and trade execution are external dependencies and can be delayed, unavailable, or reject requests. UI and audit records must distinguish requested, accepted, executed, and confirmed outcomes. |
| A-09 | An `.ex5` is an opaque, untrusted executable. The platform performs a fail-closed observed-file-policy verdict and known-malware scan, then constrains runtime capability; neither result proves strategy behavior, DLL absence, symbol confinement, or safety. No reverse engineering is permitted. |
| A-10 | Risk monitoring is supervisory, account-wide, and snapshot-driven across positions, pending orders, and deals for every symbol. It cannot guarantee pre-trade interception for an arbitrary compiled EA; loss or exposure can exceed a configured limit before detection and response. This warning must appear during risk setup and emergency actions. |
| A-11 | Running deployments target heartbeats and account snapshots every 5 seconds. A 15-second absence or stale/invalid risk input triggers fail-safe containment by an independently supervised local safety guard: increment the safety epoch, block starts, disable/stop the EA, cancel pending orders where the approved adapter remains available, and quarantine. Values require load and host/build validation before release. |
| A-12 | Normal command envelopes expire after 60 seconds; emergency commands after 15 seconds. Expired commands never begin an effect. The platform provides durable at-most-once command-intent admission, not guaranteed exactly-once broker execution: ambiguous effects enter `OUTCOME_UNKNOWN`/reconciliation and are never automatically resubmitted. |
| A-13 | S3-compatible storage supports private buckets, server-side encryption, short-lived signed URLs, lifecycle rules, versioning, and production object-lock capability for audit exports. |
| A-14 | A managed key service or equivalent isolated key manager protects wrapping keys; a private CA or equivalent supports terminal-agent machine identity and mutual TLS. Raw wrapping keys never enter the application database. |
| A-15 | MVP alerts are in-app notifications and Android push notifications. Push delivery is advisory; critical safety actions do not depend on notification delivery. |
| A-16 | Broker and broker-server configurations are curated, immutable by version, and pinned by verified accounts and deployments. Traders cannot submit arbitrary endpoints, executable paths, or unrestricted network destinations. |
| A-17 | Uploads are individual `.ex5` and optional bounded `.set` files, not archives. MVP eligibility is limited to self-contained EAs that load without MQL5 Market/account activation, DLLs, WebRequest, companion binaries, custom external indicators, or additional files. Embedded resources are allowed only when contained in the admitted `.ex5`. Default proposed limits are 50 MiB for `.ex5` and 1 MiB for `.set`; production values require validation. |
| A-18 | Decimal values cross API boundaries as base-10 strings. Times are UTC ISO 8601 externally and timezone-aware UTC internally. Identifiers are opaque UUIDs. |
| A-19 | `CLOSE_POSITION` and `CLOSE_ALL` are best-effort requests. Success is reported only after MT5/broker confirmation; rejection, partial completion, closed markets, disconnection, and slippage remain possible. |
| A-20 | Support cannot impersonate traders, retrieve credentials, download artifacts, change risk limits, or start trading. Support sees redacted operational data; exceptional safety action is limited to stop/quarantine and is audited. |
| A-21 | Platform admins manage broker catalogs and hosts and may disable accounts or invoke audited safety actions, but cannot view broker passwords, refresh tokens, encryption keys, or EA file contents. |
| A-22 | The control-plane API is versioned REST/JSON under `/v1`; terminal agents use an outbound-only strongly authenticated control channel plus HTTPS artifact/credential leases. No inbound host port is required. |
| A-23 | Production retention is provisional pending legal/privacy approval: audit events and deployment history 365 days, telemetry 30 days, notification content 90 days, and terminated artifacts 30 days before cryptographic and object deletion. Legal hold overrides deletion. |
| A-24 | Provisional control-plane objectives are RPO 15 minutes and RTO 4 hours. A monotonic control-plane epoch held outside database restore scope advances before restored services are reachable; agents reject lower epochs and require re-enrollment/reconciliation. Local fail-safe behavior does not depend on recovery within the window. |
| A-25 | Production Windows hosts are platform-operated and pre-hardened. End-user PCs are not terminal hosts. Terminal-agent upgrades are an operator-controlled release procedure in the MVP. |
| A-26 | Risk thresholds are account-level and cannot reliably attribute all effects to the EA if external/manual trading is allowed. The platform-managed terminal disables manual UI use; unexplained account activity raises an incident. |
| A-27 | Password reset, credential replacement, device replacement, and account removal use explicit secure flows; none exposes an existing secret. |
| A-28 | Registration is self-service, but production access may be feature-gated by an administrator during a controlled pilot. |
| A-29 | Legal jurisdiction, privacy policy, data residency, final retention, recovery objectives, and supported broker list are release-blocking business decisions. |
| A-30 | Documentation produced in this milestone defines scope but does not authorize application code, infrastructure provisioning, live accounts, or production deployment. |
| A-31 | The approved M7-D chart scanner accepts a private PNG or JPEG forex-chart screenshot and returns an informational `BUY`, `SELL`, or `WAIT` scenario with visible-evidence patterns, uncertainty, and risk limitations. It cannot invoke deployment commands, place or close trades, modify an EA, use broker credentials, or claim profitability. Chart images and results are tenant-owned, audited, and sent only by the server to the Google Gemini Developer API `generateContent` endpoint with request storage disabled. Production/pilot traffic requires a billing-enabled project whose data-use terms have been approved; unpaid-tier keys are limited to non-sensitive synthetic testing. |

## 5. Actors and authorization intent

| Role | Purpose | Allowed in MVP | Explicitly disallowed |
| --- | --- | --- | --- |
| `TRADER` | Own and control personal demo deployment | Manage own session/device/account/artifacts/risk/deployment; view own telemetry/history/alerts/audit; issue own commands | Access another user's resource; configure hosts/brokers; use real accounts; retrieve stored secrets |
| `SUPPORT_AGENT` | Diagnose service issues | Search users by approved identifiers; view redacted status; annotate incidents; invoke audited stop/quarantine when policy permits | Impersonation; secret/artifact access; risk edits; start/enable trading; close trades absent an approved emergency policy |
| `PLATFORM_ADMIN` | Operate platform | Manage broker/server catalog, terminal hosts, agent certificates, user disablement, quarantine, and release controls | View secrets or EA content; bypass ownership/audit/demo-only enforcement; silently mutate trader configuration |
| `TERMINAL_AGENT` | Machine identity for assigned host/instances | Claim assigned commands, obtain scoped leases, report heartbeats/events/snapshots/results | Human login; arbitrary tenant access; create commands; access unassigned artifacts or credentials |

Authorization is deny-by-default. Public endpoints are limited to passwordless device-workspace bootstrap, legacy registration/login/recovery compatibility, refresh, service health with no sensitive detail, and public configuration required to start the client. Public status must be explicitly documented.

## 6. Functional requirements

### 6.1 Identity, sessions, and account security

- **FR-ID-01:** The Android app has no login, signup, or email-verification interface. On first launch it creates a high-entropy installation credential in Android secure storage and silently provisions one private device workspace.
- **FR-ID-02:** Device-workspace bootstrap returns a short-lived access token and a rotating refresh token bound to the active Android device and server-side session. The raw installation credential is never persisted by the API.
- **FR-ID-03:** Refresh-token reuse revokes the affected token family and active session, generates an audit event, and alerts the trader.
- **FR-ID-04:** Logout revokes the current session; “logout all” revokes all sessions and refresh tokens.
- **FR-ID-05:** Password reset uses single-use, expiring tokens, invalidates active refresh-token families, and never reveals whether an unknown email exists.
- **FR-ID-06:** Disabled or locked users cannot authenticate, refresh, register devices, access artifacts, or issue commands.
- **FR-ID-07:** Sensitive identity operations create immutable audit events without secret values.

### 6.2 Device binding

- **FR-DEV-01:** A trader can bind one Android installation using an app-generated hardware-backed key where supported, device metadata, and an authenticated challenge-signature exchange.
- **FR-DEV-02:** Access and refresh sessions are bound to the active device; a mismatched, revoked, or failed-attestation device is rejected.
- **FR-DEV-03:** Device replacement requires recent reauthentication and revokes the old device's sessions and refresh tokens.
- **FR-DEV-04:** Push tokens are treated as sensitive operational identifiers and are rotatable and revocable.

### 6.3 Demo trading account

- **FR-ACC-01:** A trader selects a curated broker and broker server and submits one MT5 login plus password for a demo account. The stakeholder-demo catalog is restricted to broker `Deriv` and server `Deriv-Demo`; the password is the Deriv MT5 password, not the main Deriv account password.
- **FR-ACC-02:** Credentials are envelope-encrypted before persistence and are never returned by any API.
- **FR-ACC-03:** The assigned-terminal verification source positively reports trade mode `DEMO`, login/account identity, immutable server match, account/margin mode, currency, leverage, capabilities, and connection status; it becomes accepted only with matching independent evidence under FR-ACC-07.
- **FR-ACC-04:** A real, contest, unknown, or unverifiable account is rejected. A later change away from confirmed demo status immediately disables automated trading and quarantines the deployment.
- **FR-ACC-05:** Credential replacement creates a new encrypted credential version and requires reverification; old ciphertext is retired according to policy.
- **FR-ACC-06:** Account removal is blocked while a deployment is active and never erases audit/history records covered by retention.
- **FR-ACC-07:** Verification requires matching execution-host and independent-verifier observations bound to the exact immutable broker-server configuration version; disagreement or loss of either required source fails closed.
- **FR-ACC-08:** A keyed lookup digest over broker identity, immutable server-configuration version, and normalized login is globally unique among non-removed MVP accounts. A conflict returns a non-enumerating response and never reveals the existing tenant.

### 6.4 EA and settings upload

- **FR-EA-01:** A trader can create one `CREATED` deployment draft, then create its EA artifact and upload one `.ex5` version using a short-lived, user-scoped signed upload URL.
- **FR-EA-02:** A trader may upload one optional `.set` artifact associated with the EA version.
- **FR-EA-03:** The platform records declared and observed media characteristics, size and SHA-256, produces a signed fail-closed artifact-policy verdict for the exact immutable object version, and separately scans it for known malware before it becomes usable.
- **FR-EA-04:** `.mq5`, PE/DLL files, archives, text/source masquerading as EX5, malformed or unsupported `.set` encodings/structure, extra files, unsupported extensions, mismatched observable content, oversized files, or malware detections are rejected and quarantined for safe deletion. The verdict does not claim to discover strategy behavior or embedded runtime capabilities.
- **FR-EA-05:** Storage is private; signed download URLs are short-lived, bound to an authorized purpose and object, and issued only after ownership and state checks.
- **FR-EA-06:** The platform does not decompile, disassemble, inspect strategy logic, or compile any uploaded EA.
- **FR-EA-07:** Artifacts are immutable by version. Replacement creates a new version and cannot alter an active deployment without an explicit redeployment lifecycle.
- **FR-EA-08:** Before an artifact is eligible for provisioning, a disposable isolated demo compatibility run must prove only that the exact EX5 loads under the approved terminal build without prohibited external dependencies. Failure is an explicit `INCOMPATIBLE` result, never evidence that the artifact is malicious.

### 6.5 Deployment configuration and provisioning

- **FR-DEP-01:** A trader configures the existing `READY` deployment with its ready EA version, optional settings version, verified account, immutable broker-server configuration version, chart symbol, MT5 timeframe, and risk policy.
- **FR-DEP-02:** Chart symbol availability is confirmed against the verified broker account and the terminal reports the broker-specific symbol attached. The UI explicitly states that the opaque EA is not confined to that symbol.
- **FR-DEP-03:** Provisioning reserves an entire healthy compatible host for one deployment, creates an isolated OS/profile/hidden-desktop/encrypted-volume/process context outside `Program Files`, installs a managed MT5 terminal, obtains authorized artifacts, disables DLL imports and terminal credential saving, applies settings as opaque bounded data, and verifies demo mode through both required attestation sources.
- **FR-DEP-04:** The state machine in `data-model.md` is the only permitted deployment transition graph. Every transition is transactional, version-checked, and audited.
- **FR-DEP-05:** A provisioning failure leaves no reusable credentials or public artifacts and results in a retryable safe state or `FAILED` with a reason code.
- **FR-DEP-06:** Termination first increments the safety epoch, disables/stops the EA, cancels and reconciles all pending orders, and confirms no pending order can later create exposure. Only then may it revoke leases, remove the encrypted local context, release the host, and set `TERMINATED`. If broker cancellation is unavailable or uncertain, the deployment remains `QUARANTINED`/reconciling and monitoring continues.

### 6.6 Remote control

- **FR-CMD-01:** Supported commands are `PROVISION`, `INSTALL_EA`, `START_EA`, `STOP_EA`, `RESTART_TERMINAL`, `DISABLE_AUTOMATED_TRADING`, `ENABLE_AUTOMATED_TRADING`, `CANCEL_PENDING_ORDERS`, `CLOSE_POSITION`, `CLOSE_ALL`, `COLLECT_SNAPSHOT`, and `TERMINATE_DEPLOYMENT`.
- **FR-CMD-02:** Every command is authorized, ownership-checked, signed, target-bound, expiring, nonce-bearing, and idempotent.
- **FR-CMD-03:** The API returns command acceptance separately from execution. The UI displays queued, claimed/delivered, executing, outcome unknown, reconciling, succeeded, failed, cancelled, or expired outcomes.
- **FR-CMD-04:** Duplicate submissions use a stable scope of actor identity, deployment, command type, and idempotency key that never includes the login session. They return the original intent. Agent execution is fenced by command ID, payload digest, execution lease, instance generation, control-plane epoch, and safety epoch. Ambiguous broker effects are reconciled without automatic resubmission.
- **FR-CMD-05:** Every stop or safety containment increments the safety epoch, blocks stale start/enable work, disables automated trading, stops the EA, and cancels/reconciles pending orders. `CLOSE_ALL` is a separate explicit confirmation that first performs the same fence/cancellation sequence and then closes positions; full success requires zero active pending orders and every targeted position reconciled closed.
- **FR-CMD-06:** Enable/start commands require a verified demo account, ready artifacts, current healthy risk monitoring, a healthy bound instance, and no open blocking incident.
- **FR-CMD-07:** Safety commands may be issued during degraded conditions and take precedence over normal work.
- **FR-CMD-08:** Every trader-initiated artifact upload/finalization, stored-credential verification, start, enable, close, restart, pending-order cancellation, or termination action uses one shared sensitive-action admission policy requiring active-device proof over the canonical request plus recent authentication. Aliases and the generic command endpoint cannot bypass it.

### 6.7 Monitoring and history

- **FR-MON-01:** The agent reports terminal and EA status, last heartbeat, connection state, automated-trading state, account trade mode, and safe diagnostic reason codes.
- **FR-MON-02:** Account snapshots expose balance, equity, margin, free margin, margin level, profit, currency, and capture time using decimal strings and broker-provided precision.
- **FR-MON-03:** Position snapshots carry stable broker position identifier plus mutable ticket, account mode, snapshot version, symbol, side, exact volume, and update time. Pending-order snapshots cover every symbol and expose count and latent volume. Deal corrections carry immutable lineage without credentials or unnecessary personal data.
- **FR-MON-04:** The UI communicates freshness and never presents stale telemetry as current.
- **FR-MON-05:** Snapshot and event ingestion is authenticated, target-bound, schema-validated, deduplicated, ordered where required, and safe under retries.

### 6.8 Supervisory risk controls

- **FR-RISK-01:** Before start, a trader configures approved account-level limits: maximum equity drawdown, minimum equity, maximum margin usage or minimum margin level, maximum aggregate position volume, maximum positions, maximum pending-order count, maximum latent pending volume, and optional daily loss threshold.
- **FR-RISK-02:** Values are Decimal-compatible, carry currency/units, define comparison semantics, and are never silently rounded.
- **FR-RISK-03:** A risk evaluator consumes fresh trusted snapshots. A confirmed breach creates one deduplicated `RiskIncident`, disables automated trading, moves the deployment toward `QUARANTINED`, and alerts the trader.
- **FR-RISK-04:** Stale, missing, malformed, or unauthenticated monitoring is itself a safety breach and stops or quarantines the deployment.
- **FR-RISK-05:** `CLOSE_ALL` on breach is opt-in per policy and remains best effort. Containment always attempts pending-order cancellation before position closure. Quarantine does not imply positions or pending orders are resolved until fresh broker evidence confirms both.
- **FR-RISK-06:** A trader cannot clear a blocking incident merely by restarting. Resolution requires fresh healthy telemetry, safe state confirmation, and an authorized audited acknowledgment; platform policy may require admin review.
- **FR-RISK-07:** All risk UI and alerts state that monitoring is supervisory and cannot guarantee pre-trade interception or cap losses for an arbitrary compiled EA.

### 6.9 Notifications and audit

- **FR-NOT-01:** The trader receives in-app and push alerts for device/security events, account verification failure, deployment transitions, terminal disconnection, monitoring staleness, risk incidents, and emergency-command outcomes.
- **FR-NOT-02:** Notifications are deduplicated, severity-classified, timestamped, and link to an owned resource; delivery failure never suppresses the underlying event or safety action.
- **FR-AUD-01:** Sensitive actions append immutable audit events containing actor, action, target, time, outcome, correlation ID, source context, and redacted metadata.
- **FR-AUD-02:** Application roles cannot update or delete audit events. Production exports are integrity-protected and retained according to approved policy.
- **FR-AUD-03:** Traders can view audit events about their own resources; support/admin access to audit data is itself audited.
- **FR-AUD-04:** Required audit taxonomy includes sensitive-proof admission/failure, credential encrypt/lease/use/rotation, external-account collision, both demo attestations and mismatch, artifact lease and each eligibility gate, host allocation/privileged operation/cleanup, command admission/claim/fence/effect-intent/unknown/reconciliation/final result, safety/control epoch changes, pending cancellation/position close outcomes, risk formula/incidents, agent/certificate actions, and backup/restore/re-enrollment. Each records safe actor/target/outcome/correlation evidence.

### 6.10 AI chart scanner

- **FR-AI-01:** A trader can upload one PNG or JPEG forex-chart screenshot of at most
  10 MiB through a short-lived private object-storage URL.
- **FR-AI-02:** The API validates the declared name, media type, byte length, image
  signature, dimensions, pixel count, ownership, and lifecycle state before analysis.
- **FR-AI-03:** Analysis uses a server-side Google AI Studio Gemini API credential from a
  billing-enabled approved project, sends `store: false`, and constrains the response to a
  versioned schema. An unpaid-tier key may be used only with non-sensitive synthetic test
  images because its provider data-use terms are unsuitable for private user charts.
- **FR-AI-04:** Results contain whether a legible forex chart was detected, the visible
  instrument/timeframe when available, `BUY`, `SELL`, or `WAIT`, integer confidence,
  visible-evidence patterns, levels, invalidation, risk notes, and limitations.
- **FR-AI-05:** A non-chart, illegible, ambiguous, or weak-evidence image returns `WAIT`
  and explanatory limitations; it never fabricates certainty or unseen market data.
- **FR-AI-06:** Chart analysis is informational and cannot create or admit any deployment,
  terminal, EA, order, position, or broker command.
- **FR-AI-07:** Upload, analysis acceptance, completion, rejection, and provider failure
  are audited without image bytes, signed URLs, provider credentials, or raw provider errors.

### 6.11 Administration and support

- **FR-ADM-01:** Admins manage brokers, broker servers, host availability, compatibility, maintenance, agent identity, and certificate revocation.
- **FR-ADM-02:** Admins can disable a user, drain/quarantine a host, and execute allowed safety actions with a reason and audit record.
- **FR-ADM-03:** Support can see redacted health, event, command, and incident timelines sufficient for diagnosis without retrieving secrets or artifacts.
- **FR-ADM-04:** All privileged operations require strong authentication, authorization, rate limits, reason capture, and immutable audit.

## 7. Deployment lifecycle outcomes

The required states are:

`CREATED`, `UPLOAD_PENDING`, `SCANNING`, `REJECTED`, `READY`, `PROVISIONING`, `INSTALLING`, `CONFIGURING`, `STARTING`, `RUNNING`, `STOPPING`, `STOPPED`, `RESTARTING`, `DEGRADED`, `QUARANTINED`, `FAILED`, and `TERMINATED`.

The authoritative transition graph, transition guards, and terminal states are in [data-model.md](./data-model.md). User-visible status labels must map one-to-one to an internal state plus a safe reason code; clients must not infer state from missing telemetry.

## 8. Non-functional requirements

### Security and privacy

- TLS for all network transport; strong machine authentication for agents; no inbound Windows-host control port.
- Envelope encryption for broker credentials; rotation and revocation procedures for user, agent, command-signing, storage-signing, and encryption keys.
- Private tenant-isolated object storage, least-privilege database/storage/queue access, and restricted host egress.
- OWASP-aligned input validation, output encoding, rate limiting, dependency review, and security testing.
- Secret and credential redaction must be tested, not assumed.

### Reliability and safety

- At-least-once delivery is expected; consumers must be idempotent.
- State changes use database transactions and optimistic concurrency/version checks.
- Safety commands outrank normal commands. Loss of monitoring fails safe locally and in the control plane.
- No control-plane response may falsely imply broker execution.
- Backups, restores with external epoch fencing/re-enrollment/effect reconciliation, key recovery, host quarantine, certificate revocation, and artifact deletion must be exercised before release.

### Performance targets

- Under nominal pilot load, authenticated read API p95 latency target is under 500 ms excluding external dependencies.
- Under nominal conditions, command acceptance target is under 1 second and agent delivery target under 5 seconds. These are service targets, not execution guarantees.
- Snapshot freshness target is 5 seconds while running; UI marks data stale after 10 seconds; safety timeout is 15 seconds under A-11.
- Upload paths support the approved size limits without proxy buffering entire artifacts into API memory.

### Accessibility and usability

- Critical state and risk information must not rely on color alone.
- Destructive controls require clear consequence text, explicit confirmation, and command-result tracking.
- Dates display in the user's locale while retaining UTC source timestamps.
- Errors provide safe corrective action and correlation IDs without stack traces or secrets.

### Maintainability and observability

- Strict TypeScript for API/dashboard; typed and validated schemas at boundaries; Decimal-compatible financial arithmetic.
- Structured redacted logs, metrics, traces, immutable audit events, health/readiness checks, and actionable alerts.
- Major dependencies require a written purpose and operational/security assessment.

## 9. Product success measures for the controlled demo pilot

- 100% of accepted accounts have positive demo-mode attestation; zero live-account connections.
- 100% of artifact downloads and resource reads pass ownership/assignment authorization checks.
- 100% of deployment commands have valid signature, expiry, idempotency key, target, actor, and audit linkage.
- 100% of important state transitions and authorization boundaries have automated tests.
- No broker password, access token, refresh token, private key, or encryption key appears in application logs or test output.
- Pilot users can open the Android app directly on their private dashboard and complete EA upload through clean termination, apart from operator-managed host setup.
- Risk-staleness and breach exercises reliably disable automated trading and quarantine within the approved tested window, while explicitly documenting that loss limits are not guaranteed.

## 10. MVP exit criteria

- Every milestone in [mvp-milestones.md](./mvp-milestones.md) meets its acceptance criteria and evidence is recorded.
- Threats and required mitigations in [security-threat-model.md](./security-threat-model.md) are verified or explicitly accepted by the accountable owner.
- Contract, state-machine, ownership, command-security, demo-only, isolation, financial-precision, backup/restore, and emergency drills pass.
- The release checklist is signed by product, engineering, security, operations, and QA.
- Release UI and communications contain no profitability guarantee and clearly describe supervisory risk limitations.
- The release is limited to approved demo brokers, approved hosts, and an explicitly bounded pilot population.
- Every approved broker/build has independent demo attestation, supported adapter, credential-residue, pending-order cancellation, account-mode, and position-identity evidence.
- The MVP scheduler proves one active tenant deployment per Windows host.

## 11. Open approval decisions

- Supported initial brokers and how each provides reliable demo-mode attestation.
- Exact risk defaults, threshold semantics, command timeouts, snapshot cadence, and market-hours behavior.
- Jurisdiction, data residency, privacy policy, retention/deletion periods, and incident-notification duties.
- Final RPO/RTO/SLOs and pilot capacity. Host density is fixed at one active tenant deployment per host for the MVP.
- Whether support may invoke only `STOP_EA`/quarantine or any additional emergency action.
- Android device-integrity policy for devices without hardware-backed keys or attestation.
- Malware-scanning vendor/tool, false-positive appeal process, and quarantine retention.
- Push-notification provider and safe message-content policy.

Until approved, the most restrictive safe interpretation applies and no application implementation begins.
