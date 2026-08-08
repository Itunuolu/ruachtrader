# RuachTrader MVP Architecture

**Status:** Draft for approval  
**Architecture style:** Modular control plane with asynchronous terminal orchestration  
**Runtime boundary:** Cloud control plane plus platform-operated isolated Windows execution plane  
**Review disposition:** [architecture-review-disposition.md](./architecture-review-disposition.md)

## 1. Architectural drivers

1. A real account must never be accepted or operated by the MVP.
2. Uploaded `.ex5`/`.set` files and broker credentials are untrusted and sensitive.
3. An opaque EA can behave unpredictably; containment and fail-safe supervision are mandatory.
4. Remote operations cross unreliable networks and external broker systems, so commands must be authenticated, expiring, idempotent, and outcome-tracked.
5. Every user and machine action must preserve tenant isolation, ownership, auditability, and exact financial arithmetic.
6. The control plane cannot guarantee pre-trade interception for an arbitrary compiled EA. Safety controls are supervisory and must be described as such.
7. The MVP should remain a modular monolith plus workers until scale or isolation evidence justifies service extraction.

## 2. Assumptions and constraints

The shared assumptions A-01 through A-30 in [product-requirements.md](./product-requirements.md) are binding. Architecture-specific assumptions are:

- **AR-A-01:** The NestJS API and asynchronous workers share versioned domain modules but deploy as separate processes so HTTP load cannot starve command/risk work.
- **AR-A-02:** PostgreSQL is the authoritative source for identity, authorization, lifecycle, command, risk, notification, and audit state. Redis/BullMQ is delivery infrastructure, never the source of truth.
- **AR-A-03:** BullMQ is at-least-once. Database-backed transactional outbox/inbox records bridge database commits and queue publication/consumption.
- **AR-A-04:** Admin and support accounts require phishing-resistant MFA before production pilot. Every trader-sensitive route uses the shared sensitive-action policy: an active device-bound session, hardware-backed request proof bound to method/path/body digest/challenge, and recent authentication within the action-specific window. Password recovery and device replacement use a separately approved high-assurance recovery flow.
- **AR-A-05:** The production key manager supports envelope-encryption operations and signing-key custody without exporting root/wrapping private keys.
- **AR-A-06:** The MVP allocates at most one active tenant deployment to a Windows host. Hosts have outbound connectivity only to approved RuachTrader endpoints, approved storage endpoints, observability endpoints, OS time/update services, and the immutable broker-server configuration pinned to the assigned deployment.
- **AR-A-07:** A single regional deployment is adequate for the controlled MVP pilot; multi-region active-active is out of scope.
- **AR-A-08:** Cloud/provider selection is intentionally unspecified except for the explicitly approved M7-D Google Gemini Developer API integration. The wider design requires capabilities, not vendor-specific services.
- **AR-A-09:** Terminal agent connections are outbound only. A long poll, HTTPS claim loop, or outbound WebSocket may carry notifications, but all commands are fetched and verified over authenticated HTTPS semantics.
- **AR-A-10:** MT5 licensing, unattended operation rights, broker allowlisting, and Windows image licensing are business/legal prerequisites, not solved by software architecture.

## 3. System context

```mermaid
C4Context
    title RuachTrader MVP system context
    Person(trader, "Trader", "Controls one demo MT5 EA from Android")
    Person(support, "Support agent", "Diagnoses redacted operational issues")
    Person(admin, "Platform admin", "Operates brokers, hosts, identities, and safety controls")
    System(rt, "RuachTrader", "Securely stores, deploys, supervises, and controls a compiled EA")
    System_Ext(broker, "Broker MT5 server", "Demo authentication, market data, and trade execution")
    System_Ext(push, "Android push provider", "Advisory notification delivery")
    System_Ext(kms, "Key manager / private CA", "Envelope keys, command signing, machine identity")
    System_Ext(scanner, "Malware scanning service", "Scans opaque uploaded artifacts")
    System_Ext(ai, "Google Gemini Developer API", "Returns schema-constrained chart observations")
    System_Ext(storage, "Private S3-compatible storage", "Tenant-isolated EA/settings objects and integrity-protected exports")

    Rel(trader, rt, "Registers, configures, controls, monitors", "TLS + device-bound auth")
    Rel(support, rt, "Diagnoses and invokes allowed safety actions", "TLS + MFA")
    Rel(admin, rt, "Administers and responds", "TLS + MFA")
    Rel(rt, broker, "Operates assigned isolated demo terminal", "MT5 protocol")
    Rel(rt, push, "Sends redacted alerts", "Authenticated provider API")
    Rel(rt, kms, "Wrap/unwrap/sign/verify/cert lifecycle", "Private authenticated API")
    Rel(rt, scanner, "Submits private artifacts and receives scan evidence", "Scoped authenticated access")
    Rel(rt, ai, "Submits one validated chart image and receives structured output", "Server-side authenticated API; response storage disabled")
    Rel(rt, storage, "Stores and leases private objects", "TLS + scoped identity")
```

### Trust statement

The trader device, browser, uploaded files, terminal hosts, agent messages, broker responses, queue payloads, push tokens, and all external service responses are separate trust domains. A trusted network location does not replace authentication, authorization, schema validation, ownership/assignment checks, freshness, or integrity verification.

## 4. Container and component view

```mermaid
C4Container
    title RuachTrader MVP containers and principal components
    Person(trader, "Trader")
    Person(staff, "Admin / support")

    Container(android, "Android app", "Flutter", "Device binding, setup, control, monitoring, alerts")
    Container(adminweb, "Admin dashboard", "Next.js + strict TypeScript", "Least-privilege operations and support")
    Container(api, "Control API", "NestJS + strict TypeScript", "REST /v1, authz, ownership, lifecycle, upload leases, command admission")
    Container(worker, "Control workers", "NestJS + BullMQ", "Outbox relay, scans, commands, risk, notifications, reconciliation")
    ContainerDb(db, "System of record", "PostgreSQL + Prisma", "Transactional state, Decimal values, immutable audit")
    ContainerDb(redis, "Delivery/cache", "Redis + BullMQ", "At-least-once jobs, priority queues, short-lived locks/rate limits")
    ContainerDb(s3, "Private artifact store", "S3-compatible", "Encrypted tenant objects, short-lived signed leases")
    Container(agent, "Terminal agent", "Python / non-admin Windows service", "Verifies commands, requests privileged lifecycle operations, reports signed telemetry")
    Container(hostcontrol, "Host control and safety guard", "Minimal privileged Windows service", "Owns process/job/session fencing and independent fail-safe actions")
    Container(mt5, "MT5 terminal instance", "MetaTrader 5 desktop", "One demo account and one eligible EA; chart symbol/timeframe are attachment metadata")
    Container(verifier, "Independent account verifier", "Separate workload/host", "Verifies demo/account mode through a second trust and failure domain")
    System_Ext(broker, "Broker demo server")
    System_Ext(kms, "Key manager / PKI")
    System_Ext(scan, "Malware scanner")
    System_Ext(push, "Android push provider")

    Rel(trader, android, "Uses")
    Rel(staff, adminweb, "Uses")
    Rel(android, api, "REST + device proof", "TLS")
    Rel(adminweb, api, "REST + MFA session", "TLS")
    Rel(api, db, "Read/write transactions")
    Rel(api, redis, "Rate limits and non-authoritative cache")
    Rel(api, s3, "Issue scoped upload/download leases")
    Rel(api, kms, "Encrypt and sign requests")
    Rel(worker, db, "Claim outbox, transition state, evaluate risk")
    Rel(worker, redis, "Publish/consume jobs")
    Rel(worker, scan, "Submit/receive scans")
    Rel(worker, push, "Send redacted notifications")
    Rel(agent, api, "Claim commands, leases, results, telemetry", "mTLS + signed messages")
    Rel(agent, s3, "Download assigned object", "Short-lived scoped URL")
    Rel(agent, hostcontrol, "Authenticated fixed-operation requests")
    Rel(hostcontrol, mt5, "Privileged lifecycle control and safety fencing")
    Rel(mt5, broker, "Demo login, quotes, trades")
    Rel(verifier, broker, "Independent demo/account-mode verification")
    Rel(verifier, api, "Signed attestation evidence")
```

### 4.1 Control API modules

```mermaid
flowchart LR
    Edge["HTTP and agent transport adapters"] --> Identity["Identity and sessions"]
    Edge --> Authz["Authorization and ownership"]
    Edge --> Accounts["Broker and trading accounts"]
    Edge --> Artifacts["Artifact and scan orchestration"]
    Edge --> Deploy["Deployment state machine"]
    Edge --> Commands["Command admission and signing"]
    Edge --> Telemetry["Telemetry ingestion and query"]
    Edge --> Admin["Admin/support policy facade"]

    Identity --> DB[("PostgreSQL")]
    Authz --> DB
    Accounts --> DB
    Artifacts --> DB
    Deploy --> DB
    Commands --> DB
    Telemetry --> DB
    Admin --> DB

    Accounts --> Keys["Key manager adapter"]
    Artifacts --> Object["Private object-store adapter"]
    Commands --> Keys
    DB --> Outbox["Transactional outbox relay"]
    Outbox --> Jobs["BullMQ priority queues"]
    Jobs --> ScanWorker["Scan worker"]
    Jobs --> CommandWorker["Command dispatcher/reconciler"]
    Jobs --> RiskWorker["Risk evaluator"]
    Jobs --> NotifyWorker["Notification worker"]
    RiskWorker --> Commands
    ScanWorker --> Artifacts
    NotifyWorker --> DB
    Deploy --> Audit["Append-only audit module"]
    Commands --> Audit
    Identity --> Audit
    Admin --> Audit
```

| Module | Responsibility | Key invariants |
| --- | --- | --- |
| Identity | Registration, verification, passwords, sessions, refresh rotation | Token hashes only; device/session binding; reuse detection |
| Authorization | Role policy, ownership, machine assignment, recent-auth checks | Deny by default; independent ownership lookup |
| Broker catalog | Approved immutable broker/server configuration versions and network metadata | Admin changes create a new version; account/deployment pins one exact version; no in-place mutation |
| Trading account | Credential envelope, global external-account identity, dual-source demo verification | No plaintext persistence/response; independent matching demo proof required; one active tenant claim per broker/server/login |
| Artifact | Upload intents, metadata, hashes, observed policy evidence, malware evidence, isolated compatibility evidence, leases | Private user isolation; immutable version; no claim that opaque bytes prove EA behavior or symbol/DLL safety |
| Chart analysis | Private image upload, actual image validation, provider request, structured observation lifecycle | Owner-only; PNG/JPEG bounds; provider storage disabled; no deployment or trading command edge |
| Deployment | Configuration and state-machine admission | Transactional legal transitions with optimistic state version |
| Command | Authorization, canonical envelope, signing, fencing, durable intent, result queries | Stable idempotency scope; expiry/target/nonce/epoch/lease checks; uncertain broker outcomes reconcile without blind resubmission |
| Telemetry | Authenticated heartbeat and account-wide position/order/deal ingestion and reads | Assignment, sequence, schema, stable broker identifiers, account-mode semantics, Decimal, freshness |
| Risk | Versioned formula semantics, policy versions, baselines, evaluation, incidents, fail-safe actions | Pending exposure is included; corrections recompute deterministically; stale/invalid data is unsafe |
| Notification | In-app records and push delivery | Redacted content; delivery independent of safety action |
| Audit | Append-only sensitive-action evidence and export | No update/delete role; correlation and safe metadata |
| Administration | Hosts, agent identity, user restriction, support views | MFA, reason, privilege separation, audit |

### 4.2 Worker processes

- **Outbox relay:** publishes committed domain actions to BullMQ; retries without duplicating domain effects.
- **Artifact evidence workers:** independently validate observable-policy, malware, and compatibility evidence, reconcile exact object/profile metadata and hash, and advance or reject eligibility.
- **Command dispatcher:** prioritizes safety commands, makes assigned commands available to agents, expires stale commands, and reconciles results.
- **Risk evaluator:** evaluates only authenticated, fresh, ordered snapshots against an immutable policy version and opens deduplicated incidents.
- **Notification worker:** writes delivery attempts and sends redacted push payloads; provider failure is non-authoritative.
- **Reconciler/sweeper:** detects stale heartbeats, orphan uploads, stuck transitions, expired leases, queue/database divergence, and incomplete cleanup.
- **Audit exporter:** produces integrity-protected append-only exports to object-locked storage without exporting secrets.

Workers may be deployed from the same repository but have separate queues, concurrency limits, database roles, service identities, health checks, and alerts.

M7-D performs chart analysis in the control API under a bounded provider timeout. The API
reads only the exact owner-scoped object, sends it as an in-request base64 image to the
Google Gemini Developer API `generateContent` endpoint, requests strict
`RT-CHART-ANALYSIS-1` output with `store: false`, validates the returned schema, and
persists only safe structured fields. The key remains server-side. Provider failure leaves
a retryable `FAILED` record and cannot affect an EA, deployment command, terminal, broker
account, position, or order.

## 5. Production deployment view

```mermaid
flowchart TB
    subgraph ClientZone["Untrusted client zone"]
        Android["Android device\nFlutter + hardware-backed key"]
        Browser["Admin/support browser"]
    end

    subgraph EdgeZone["Public edge boundary"]
        WAF["TLS endpoint / WAF\nrate limits + request limits"]
    end

    subgraph CloudZone["Private cloud control-plane network"]
        API["NestJS API replicas"]
        Workers["Worker replicas\noutbox / command / risk / scan / notify"]
        AdminUI["Next.js admin dashboard"]
        PG[("PostgreSQL\nprivate + backups")]
        Redis[("Redis/BullMQ\nprivate")]
        Object[("Private S3 storage")]
        Key["Key manager / command signer / CA"]
        Obs["Redacted observability"]
    end

    subgraph WindowsZone["Dedicated single-tenant Windows host"]
        HostSvc["Python terminal agent\nnon-admin service + mTLS key"]
        HostControl["Minimal privileged host-control service\nprocess/job/session/safety operations"]
        SafetyGuard["Independent local safety guard\nseparate process and health authority"]
        subgraph Instance["One active deployment boundary"]
            OSUser["Loaded non-interactive Windows profile\nhidden desktop/window station"]
            Volume["Per-instance encrypted volume\noutside shared Program Files"]
            MT5["MT5 portable data/process\ncredential saving and DLLs disabled"]
        end
        FW["Default-deny outbound firewall"]
    end

    Broker["Approved broker demo endpoint"]
    Verifier["Independent demo verifier\nseparate trust/failure domain"]
    Scanner["Malware scanner"]
    Push["Push provider"]

    Android -->|"TLS + device-bound token/proof"| WAF
    Browser -->|"TLS + MFA session"| WAF
    WAF --> API
    WAF --> AdminUI
    API --> PG
    API --> Redis
    API --> Object
    API --> Key
    Workers --> PG
    Workers --> Redis
    Workers --> Object
    Workers --> Key
    Workers --> Scanner
    Workers --> Push
    HostSvc -->|"Outbound mTLS only"| WAF
    HostSvc --> HostControl
    HostControl --> SafetyGuard
    HostControl --> OSUser
    SafetyGuard --> MT5
    OSUser --> Volume
    Volume --> MT5
    HostSvc --> FW
    MT5 --> FW
    FW -->|"Allowlisted MT5 traffic"| Broker
    Verifier --> Broker
    Verifier -->|"Signed attestation"| WAF
    API --> Obs
    Workers --> Obs
    HostSvc --> Obs
```

### Isolation requirements

- Cloud databases, queues, object storage, and key management have no direct public ingress.
- Host administrative access uses a separate audited operator path, just-in-time credentials, MFA, and session recording; it is not the terminal-agent control channel.
- The scheduler enforces one active tenant deployment per host in the MVP. A host is rebuilt or cryptographically sanitized before reassignment; multi-tenant host density is a post-MVP design requiring a new security review.
- The network-facing Python terminal agent runs non-admin. A separately authenticated, minimal privileged host-control service exposes only fixed lifecycle, job-object, hidden-desktop, encrypted-volume, firewall, and safety operations; it accepts no shell, path, URL, or arbitrary process input.
- MT5 runs under a loaded non-interactive per-instance profile on a private window station/desktop. Its per-instance encrypted volume is mounted only while assigned and is outside shared `Program Files`/terminal installation locations. No tenant-shared writable directories, clipboard, mapped drives, or interactive session exists.
- MT5 and child processes are placed in a job object with kill-on-job-close, no breakaway, and application-control restrictions. The independent safety guard owns the job handle and control-plane/safety epoch so loss or compromise of the Python agent cannot silently leave normal trading enabled.
- The terminal agent service identity can access only its assigned host resources. Per-instance credential/artifact leases are target-, purpose-, configuration-version-, and time-bound.
- Windows Defender/approved EDR, application control, host firewall, secure boot where available, disk encryption, time synchronization, patching, and image integrity are release requirements.
- DLL imports and WebRequest destinations are disabled by default. Any broker-required egress is allowlisted at the network layer; uploaded EAs receive no user-configurable outbound allowlist in the MVP.

## 6. Authentication and authorization boundaries

| Boundary | Authentication | Authorization | Freshness/replay defense |
| --- | --- | --- | --- |
| Android → API | Password bootstrap, short-lived access token, active device ID, request proof for sensitive actions | Role `TRADER`, session/device active, resource `userId` ownership, recent auth | Token expiry, server nonce/challenge, refresh rotation/reuse detection, rate limit |
| Admin dashboard → API | Staff identity plus phishing-resistant MFA and short-lived session | Explicit `PLATFORM_ADMIN`/`SUPPORT_AGENT` policy; field/action restrictions | Session expiry, CSRF defense for cookie mode, recent MFA for sensitive action |
| API/worker → PostgreSQL | Separate workload identities | Least-privilege schemas/tables; audit table append-only role | Short credential lifetime/rotation and network policy |
| API/worker → object storage | Workload identity | Bucket policy plus tenant/object/purpose scope | Signed request/URL expiry; version/hash binding |
| API/worker → key manager | Workload identity | Key-specific encrypt/decrypt/sign policy; no key export | Request auth, audit, key version, rotation |
| Scanner → storage/API | Scanner service identity | Scan-only read lease for one object and result callback scope | Lease expiry; result signature; upload/hash/engine binding |
| Terminal agent → API | Host certificate using mTLS; signed agent message | Host active, certificate active, instance assigned, endpoint scope | Certificate validity/revocation, timestamp, nonce, sequence, message signature |
| API → terminal command | Asymmetric signature from protected signing service | Target host/instance/deployment, command/state guard, payload scope | Command ID, nonce, issued/expiry, idempotency key, canonical payload digest |
| Agent → host control | Local mutually authenticated process identity and restricted IPC ACL | Fixed operation enum, exact assigned instance manifest, non-admin caller | Request sequence, control/safety epoch, operation lease, result journal |
| Host control → MT5/local files | Minimal privileged service plus per-instance identity | Manifest-bound lifecycle/safety operations only | Job-object fence, expected process/hash/profile/volume checks |
| MT5 → broker | Encrypted broker credentials released just in time | Exact immutable server configuration/login; credential saving disabled | Credential/configuration version; periodic assigned-terminal attestation |
| Independent verifier → API/broker | Separate workload identity and broker verification channel | Exact account/configuration verification purpose only | Signed evidence, challenge, expiry, source independence, periodic re-attestation |

Authentication never establishes tenant ownership by itself. All resource access resolves the resource server-side and compares its owner or machine assignment before returning even existence metadata.

## 7. Core data paths

### 7.1 Artifact path

The API creates a server-generated tenant-scoped key and short upload lease after shared sensitive-action verification. The client uploads directly to private storage. Finalization verifies object identity/size and queues three distinct gates: observable artifact-policy checks, malware scanning, and an isolated MT5 compatibility run against an approved build/configuration profile. Observable checks may establish file/media facts but never claim to prove EA behavior, future DLL/WebRequest use, symbol confinement, or risk safety. An opaque EA is eligible only if its declared/observed dependencies fit the self-contained MVP profile and the compatibility run succeeds; uncertainty is `INCOMPATIBLE` or rejected, never `CLEAN`. Assigned terminal instances receive a download lease for the exact immutable version and independently verify the hash. Presigned URLs remain bearer credentials, so they are exact-object, very short-lived, non-loggable, and revoked where supported. See [user-flows.md](./user-flows.md).

### 7.2 Credential path

1. API receives the password and exact immutable broker-server configuration version over TLS after shared sensitive-action verification.
2. API requests a fresh data-encryption key (DEK), encrypts credentials with authenticated encryption and record-bound associated data, then asks the key manager to wrap the DEK.
3. Database stores ciphertext, nonce/tag, wrapped DEK, algorithm/key version, and non-secret masked metadata. Plaintext and DEK are zeroed as far as runtime permits and never logged.
4. An assigned agent requests a one-time credential lease over mTLS. The API authorizes deployment/instance/account/credential-version/server-configuration/control-epoch/purpose and asks the key manager to unwrap. Verification and execution purposes use distinct leases.
5. Credential plaintext is encrypted to the active instance context, returned once, and held only as needed for login. MT5 credential saving is disabled, crash dumps are suppressed, the encrypted instance volume is destroyed on cleanup, and residual credential behavior is a release-tested compatibility property.
6. Lease use, denial, and credential rotation are audited. Quarantine/termination revokes outstanding leases.

### 7.3 Command path

1. API applies the shared sensitive-action policy and validates role, ownership, stable actor identity, idempotency key, deployment/control/safety epochs, state, policy, and request payload.
2. One database transaction creates `DeploymentCommand`, updates the deployment state/version if applicable, appends `DeploymentEvent` and `AuditEvent`, and creates an `OutboxMessage`.
3. The relay publishes the command reference. The agent atomically claims only assigned work with a bounded claim lease and execution fence.
4. The agent and host-control service verify the protected signature, canonical digest, target, command allowlist, expiry, nonce, control-plane epoch, safety epoch, claim lease/fence, idempotency journal, and current local state before every effect.
5. Before a broker-affecting call, the agent durably records an effect intent. A timeout or disconnect after dispatch becomes `OUTCOME_UNKNOWN`, never an automatic resubmission.
6. The agent returns signed accepted/executing/final/reconciliation events. The API validates assignment, sequence, fence, and state and commits them idempotently. Reconciliation uses fresh terminal and broker-visible state before user-visible completion.
7. A safety action increments the safety epoch before disabling the EA. Older start/enable work is invalid. Stop/quarantine/close-all cancel pending orders before completion; close-all then closes positions while the EA remains fenced.

### 7.4 Telemetry and risk path

The agent emits monotonically sequenced, signed account-wide snapshots and heartbeats for every visible symbol, position, pending order, and deal. Ingestion validates signature, host/instance assignment, time window, sequence, schema, account mode, stable broker identifiers, precision, and known deployment state. PostgreSQL persists source capture and receive times, snapshot versions, and deal-correction lineage. The risk evaluator applies a versioned Decimal formula with explicit baseline/high-water/deposit/withdrawal semantics and includes pending-order count and latent volume. Missing/stale/invalid inputs are safety failures. A separately supervised local safety guard enforces stale-control behavior even if the Python agent or cloud is unavailable; the Windows host remains part of the trusted computing base, so host compromise triggers quarantine and broker-side/operator escalation rather than a claim of surviving compromise.

Demo eligibility requires matching, fresh attestations from the assigned terminal and an independent verifier in a separate trust and failure domain. The verifier uses a broker API where approved or a separately hosted verifier terminal; an assigned agent may never attest for both sources.

Supervisory evaluation occurs after MT5 state is observed. It cannot provide deterministic pre-trade blocking for a compiled EA and cannot guarantee a maximum loss.

## 8. Consistency and concurrency model

- PostgreSQL transactions define authoritative state changes. Queue events are derived through a transactional outbox.
- Every mutable aggregate has a numeric `version`; updates require the expected version to prevent stale writes.
- Command idempotency uniqueness is scoped to stable actor, deployment, command type, and client key; it deliberately excludes transient session/token identity. Agent admission also requires command ID, payload digest, control/safety epoch, and execution fence.
- API idempotency provides one durable command intent, not exactly-once broker execution. Broker effects use durable intent-before-dispatch plus `OUTCOME_UNKNOWN`/`RECONCILING` states; no retry may re-dispatch an uncertain non-idempotent effect without evidence that it did not occur.
- Telemetry uniqueness is `(terminalInstanceId, streamType, sequence)`; duplicates return success without reapplying effects.
- Risk incidents use a stable deduplication key based on deployment, policy version, breach type, and open incident window.
- Read models may lag. Command, deployment, incident, and audit writes always read from the system of record when authorizing a mutation.
- Financial quantities remain base-10 decimals end-to-end. The database schema defines precision/scale per field; rejected over-precision is not silently rounded.

## 9. Failure containment and recovery architecture

| Failure | Containment | Recovery owner/path |
| --- | --- | --- |
| PostgreSQL unavailable | Reject mutations; agents enter local fail-safe on stale control/risk; no queue-only truth | Operations restore/repair DB, validate consistency, run reconciliation |
| Redis/BullMQ unavailable | Commands remain in outbox; safety also relies on the independent host safety guard; no authoritative state is lost | Restore Redis, replay unpublished intent rows, expire stale commands, reconcile effect intents |
| Object storage unavailable | No upload/download/provision; running terminal uses only already-verified local artifact | Restore service, verify object version/hash, resume explicit provisioning |
| Key manager unavailable | Reject login/credential leases/new signatures; running instance follows safe policy | Restore key service; never bypass encryption/signing; rotate if integrity uncertain |
| Scanner unavailable/uncertain | Artifact remains unusable in scanning state | Restore and rescan exact immutable version |
| API/worker outage | Agent blocks new work and locally disables trading after safety timeout | Restore control plane, reauthenticate agents, reconcile before manual resume |
| Python agent offline | Independent host-control/safety guard increments safety epoch, disables EA, cancels pending orders, and stops the job by policy | Restore or rebuild agent; reconcile broker state; require explicit start |
| Host offline or compromised | Quarantine the single assigned deployment; prevent rescheduling until broker exposure and exclusivity are known | Revoke cert/leases, cancel pending orders/close as authorized through an independent broker path, rebuild clean host |
| MT5/broker disconnected | Disable trading where possible; mark degraded/quarantined; preserve exposure uncertainty | Reconnect/restart under guard; obtain fresh demo attestation/snapshot |
| Invalid/replayed command | Reject, audit, alert; no execution | Investigate signer/transport; rotate keys if compromise suspected |
| Stale or malformed telemetry | Treat risk monitoring as failed; stop/quarantine | Restore fresh authenticated sequence; resolve incident before start |
| Partial close-all or pending-order cancellation | Keep critical incident open; retain the trading fence; do not claim stopped/closed/terminated | Reconcile stable broker identifiers; retry only when non-execution is established or under explicit safe policy; escalate |
| Restored/stale control plane | Agents reject restored commands/configuration whose external control-plane epoch is stale | Advance epoch in non-restored authority, re-enroll agents, reconcile, and explicitly resume |
| Suspected artifact/host compromise | Quarantine object and host, revoke identities/leases, isolate network | Incident response, forensic preservation, clean rebuild, re-scan/re-provision |

Recovery never moves directly to `RUNNING`. Before database restore or regional recovery, operations advances a monotonic control-plane epoch held in a non-restored authority (key manager/PKI configuration). Agents reject lower epochs. Recovery reaches a verifiably safe `STOPPED` state with zero unresolved pending orders, resolves blocking incidents, refreshes both demo attestations and risk state, and requires an authorized explicit start.

## 10. Observability and audit

- Structured logs use correlation, request, deployment, command, host, and instance identifiers but never secrets, signed URLs, raw authorization headers, full broker logins, sensitive payloads, or encryption material.
- Metrics cover request rate/latency/errors, queue/outbox age, command leases/fences/unknown outcomes, account-wide snapshot freshness, state dwell, artifact-gate results, risk incidents, safety-guard health, notifications, single-tenant host capacity, and credential/signing failures.
- Distributed traces propagate a safe correlation ID across API, outbox, worker, agent message, and reconciliation. Trace attributes follow the same redaction policy.
- Audit events are separate from diagnostic logs: append-only, outcome-bearing, actor-attributed, and integrity-exported.
- Alert routing and recovery steps are defined in [operational-runbook.md](./operational-runbook.md).

## 11. Architecture decisions

| Decision | Rationale | Consequence |
| --- | --- | --- |
| Modular monolith API plus separate workers | Lowest operational complexity while preserving workload isolation | Strong module boundaries and separate process/database roles are required |
| PostgreSQL is authoritative; Redis is disposable delivery state | Prevent queue/cache loss from corrupting lifecycle truth | Requires outbox, reconciliation, and idempotent consumers |
| Outbound-only terminal-agent control | Avoid exposing Windows host control ports | Agent claim cadence and local fail-safe must be carefully tested |
| One active tenant deployment per Windows host in the MVP | Prevent opaque EAs and terminal/user artifacts from crossing a host isolation boundary | Linear Windows-host cost; multi-tenant density requires a post-MVP security milestone |
| Separate minimal privileged host-control/safety service | Keep the network-facing Python agent non-admin while retaining reliable Windows lifecycle and fail-safe control | IPC authentication, narrow operation contracts, and independent health monitoring are required |
| Dual-source independent demo attestation | Prevent the assigned terminal agent from self-attesting the safety property it can violate | Requires broker API support or a separately hosted verifier for every approved broker profile |
| Asymmetric signed command envelopes | Agents verify commands without holding a shared signing secret | Protected key service, canonical serialization, rotation overlap required |
| Short-lived object/credential leases | Limits blast radius and removes standing agent access | Clock sync and robust expiry/retry behavior required |
| Snapshot-driven supervisory risk | Feasible without modifying opaque EA | Cannot guarantee pre-trade interception or loss limits |
| Explicit stop before resume after recovery | Prevents silent trading after uncertain state | More user friction but safer semantics |

## 12. Architecture acceptance criteria

- All required components, trust boundaries, data paths, and external dependencies have named owners and failure behavior.
- Every client, staff, machine, storage, queue, and broker boundary authenticates and authorizes independently.
- No design path puts broker plaintext, tokens, signing keys, or encryption keys in logs, queue payloads, artifacts, or general persistence.
- Matching assigned-terminal and independent demo attestations are required initially, before start, and after reconnect/restart; unknown or divergent mode fails safe.
- Artifact access is tenant/assignment scoped and exact-version/hash bound; no public object exists.
- Commands are transactionally admitted, asymmetrically signed, expiring, replay-resistant, epoch/fence/target-bound, durable-intent idempotent, and reconciled without claiming exactly-once broker effects.
- One-tenant-per-host isolation, non-admin agent separation, process/job fencing, encrypted instance storage, credential-residue handling, egress restrictions, and clean termination are verifiable.
- Risk and monitoring include account-wide pending exposure and produce fenced disable/cancel/stop/quarantine locally and centrally; documentation does not promise pre-trade interception or survival after host compromise.
- Backup/restore and every failure row above have a corresponding tested runbook.
