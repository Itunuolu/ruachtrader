# RuachTrader Windows Terminal Agent Design

**Status:** Draft design; no agent implementation  
**Runtime:** Non-admin Python Windows service plus minimal privileged host-control/safety service controlling one isolated MetaTrader 5 terminal  
**Security posture:** Outbound-only, least privilege, allowlisted commands, fail-safe supervision

## 1. Purpose and non-purpose

The terminal agent is the authenticated machine-side executor for RuachTrader. It provisions and supervises assigned MT5 demo terminal instances, applies exact approved artifacts, executes signed deployment commands, and reports authenticated state and telemetry.

The agent is not:

- a general remote shell, configuration-management system, file browser, or arbitrary MT5 script runner;
- an EA compiler, decompiler, disassembler, strategy analyzer, or DLL host;
- a source of trade advice or an enforcement point capable of guaranteeing pre-trade risk interception;
- authorized to connect real/unknown accounts or access unassigned tenant data.

## 2. Assumptions and unresolved prerequisites

Shared assumptions A-01 through A-30 and architecture assumptions AR-A-01 through AR-A-10 apply. Agent-specific assumptions are:

- **TA-A-01:** Hosts are built from an approved hardened Windows image with exact MT5/agent compatibility, EDR, disk encryption, time sync, and default-deny firewall policy.
- **TA-A-02:** The network-facing Python agent runs under a dedicated non-admin identity. A separate minimal privileged host-control/safety service owns user-profile loading, hidden desktop/window station, job-object/process lifecycle, encrypted-volume, firewall, and emergency fencing through a fixed authenticated IPC contract; it exposes no shell or arbitrary path/process primitive.
- **TA-A-03:** Each approved MT5 build/broker/account-mode profile must have a licensed, documented automation adapter whose login, attach/detach, enable/disable, pending-order cancellation, position close, state, and history semantics pass the release conformance suite. Unreviewed UI automation, binary patching, and unsupported terminal manipulation are prohibited; an unproven profile is ineligible.
- **TA-A-04:** The agent has a hardware/OS-protected, non-exportable host private key where supported. Certificate bootstrap is one-time, short-lived, operator-approved, and removed after enrollment.
- **TA-A-05:** The agent keeps a tamper-evident command journal recording command/digest, stable idempotency scope, claim lease/fence, control/safety epoch, durable broker-effect intent, unknown outcome, reconciliation, and final result. It contains no password or signed URL.
- **TA-A-06:** MT5 credential saving is disabled. Every approved build is residue-tested; the instance profile/data resides on a per-instance encrypted volume mounted only while assigned and destroyed at cleanup. Any unexplained reusable credential residue makes the build ineligible.
- **TA-A-07:** Killing MT5 or disabling automated trading closes neither broker-side positions nor pending orders. Safety stop/quarantine/termination therefore fences the EA and cancels pending orders; communication distinguishes stopped automation from closed exposure.
- **TA-A-08:** A separately supervised host-control/safety process, not the Python agent process, can advance the safety epoch, disable automation, cancel pending orders where connectivity permits, and close the MT5 job on cloud/agent failure. If this cannot be proven for a build/profile, it is ineligible. Host compromise remains outside this local guarantee and triggers broker-side/operator escalation.
- **TA-A-09:** Agent update is operator-managed: signed package, staged drain, version compatibility check, rollback image. Self-update is out of scope.
- **TA-A-10:** MVP host capacity is hard-coded/configured to one active tenant deployment. Multi-tenant Windows hosting is a post-MVP milestone requiring a new threat model, adversarial isolation evidence, and approval.

## 3. Internal components

```mermaid
flowchart LR
    Service["Windows service supervisor"] --> Identity["mTLS identity + signing adapter"]
    Service --> Claim["Command claim loop"]
    Claim --> Verify["Envelope verifier"]
    Verify --> Dispatch["Allowlisted command dispatcher"]
    Dispatch --> HostIPC["Authenticated fixed-operation IPC"]
    Dispatch --> MT5Adapter["Approved MT5 adapter"]
    HostIPC --> HostControl["Minimal privileged host-control service"]
    HostControl --> Provision["Profile/desktop/job/volume provisioner"]
    HostControl --> Watchdog["Independent safety guard"]
    HostControl --> Cleanup["Manifest cleanup controller"]
    Service --> Telemetry["Heartbeat/snapshot collector"]
    Service --> Journal[("ACL-protected command journal")]
    Provision --> Instance["Loaded non-interactive profile + hidden desktop + encrypted volume"]
    MT5Adapter --> Instance
    Watchdog --> MT5Adapter
    Telemetry --> MT5Adapter
    Cleanup --> Instance
```

### Responsibilities

- **Service supervisor:** non-admin network/control client, singleton enforcement, bounded resources, health, graceful shutdown; it does not own privileged Windows lifecycle rights.
- **Identity adapter:** mTLS certificate use, agent-message signing, certificate renewal and revocation checks. Private key is never logged/exported.
- **Claim loop:** obtains only commands assigned to the authenticated host and honors priority/backoff without accepting arbitrary push execution.
- **Envelope verifier:** `RT-CMD-1` canonical parse, schema/type allowlist, protected signature, key status, target, issued/not-before/expiry, nonce, stable idempotency, control/safety epoch, claim lease/fence, and local-state checks.
- **Dispatcher:** maps a closed command enum to fixed handlers; no reflection, shell evaluation, dynamic import, or payload-provided executable/path/URL.
- **Host-control service:** accepts only authenticated manifest-bound operation enums; creates/destroys the OS identity/profile, hidden desktop/window station, encrypted volume, no-breakaway kill-on-close job, firewall association, MT5 instance, and manifest.
- **MT5 adapter:** performs only approved operations and normalizes safe reason codes; raw broker/terminal logs are not uploaded by default.
- **Safety guard:** runs separately from the Python agent, owns the job handle and safety epoch, detects stale cloud/agent/risk control, process escape, trade-mode mismatch, and unhealthy telemetry, then fences, disables, cancels pending orders, or closes the job according to policy.
- **Telemetry collector:** captures signed sequenced account-mode heartbeats and account-wide positions, pending orders, and deal revisions using stable broker identifiers and Decimal-preserving conversion.
- **Journal:** records command/digest/fence/epochs, broker-effect intent, unknown/reconciliation/final result, and local safety actions for replay prevention and recovery.
- **Cleanup controller:** removes instance-local artifact/settings/credential remnants and returns manifest-based evidence.

## 4. Host enrollment and lifecycle

1. Operations builds a host from an approved, patched, integrity-recorded image and places it in a restricted network segment.
2. The agent package signature and hash are verified offline/through approved deployment tooling.
3. A single-use short bootstrap credential enrolls the host after admin approval and host attestation. It cannot enroll a second host and expires quickly.
4. The agent generates/activates its host key, receives a short-lived renewable certificate, validates the control-plane trust anchor, and deletes bootstrap material.
5. The host reports agent/host-control/safety-guard versions, OS/image build, fixed capacity `1`, external control-plane epoch, time offset, security-control status, and supported command/adapter profiles. It remains `REGISTERING` until approved.
6. Control plane marks it `ACTIVE` only when compatibility, privilege separation, IPC authentication, job/hidden-desktop/profile/encrypted-volume isolation, certificate, time, firewall, EDR, storage, and independent safety self-tests pass.
7. `DRAINING` stops new assignment; `QUARANTINED` revokes control/lease access and isolates the host; `RETIRED` requires certificate revocation and data destruction.

Certificate rotation overlaps old/new validity for a bounded period and proves possession of the existing identity or requires operator recovery. Revocation checks fail closed for new commands/leases.

## 5. Terminal-provisioning sequence

```mermaid
sequenceDiagram
    autonumber
    actor Trader
    participant API as Control API
    participant DB as PostgreSQL
    participant Agent as Non-admin terminal agent
    participant Host as Privileged host control/safety
    participant Store as Private artifact storage
    participant MT5 as MT5 terminal
    participant Broker as Approved demo server
    participant Verifier as Independent verifier

    Trader->>API: Request PROVISION with idempotency key
    API->>DB: Transaction: guard READY, reserve capacity intent, command/event/audit/outbox
    Agent->>API: Claim assigned signed command over mTLS
    Agent->>Agent: Verify signature, target, lease/fence, epochs, idempotency, schema
    Agent->>Host: Fixed PROVISION request with signed manifest
    Host->>Host: Create profile, hidden desktop, encrypted volume, job/firewall policy
    Host-->>Agent: Isolated instance reference and evidence digest
    Agent->>API: Report allocation; request exact artifact lease
    API-->>Agent: Short-lived target-bound download URL + expected hashes
    Agent->>Store: Download exact immutable .ex5 and optional .set
    Agent->>Agent: Verify sizes and SHA-256; reject mismatch
    Agent->>Host: Place exact files via manifest; deny DLL/extra dependencies
    Agent->>MT5: Launch approved build in portable isolated context, trading disabled
    Agent->>API: Request one-use credential lease for assigned account/version
    API-->>Agent: Credential encrypted to active instance context
    Agent->>MT5: Log in to exact immutable server config with saving disabled
    MT5->>Broker: Authenticate and retrieve account metadata
    Broker-->>MT5: Trade mode, login, currency, leverage, symbols
    MT5-->>Agent: Normalized account/terminal state
    Agent->>Agent: Require positive DEMO, exact login/server/account mode, chart attachment, DLL off
    Verifier->>Broker: Independently verify challenged account/configuration
    Verifier->>API: Signed independent demo/account-mode attestation
    Agent->>API: Signed provisioning result, manifest digest, heartbeat, initial snapshot
    API->>DB: Reconcile and transactionally set STOPPED or safe failure/quarantine
    API-->>Trader: Confirmed safe-ready outcome; explicit Start still required
```

### Provisioning postconditions

Success requires all of the following:

- exclusive one-tenant host assignment and unique local instance identity;
- non-admin network agent separated from the minimal privileged service; loaded profile, hidden desktop, private encrypted volume, ACLs, no-breakaway kill-on-close job, application control, and firewall policy;
- exact approved MT5 and agent versions;
- exact eligible/compatible `.ex5` and optional `.set` SHA-256 installed; no other user-supplied or unresolved dependency;
- DLL imports disabled at every available MT5/OS policy layer;
- automated trading disabled, EA not trading, and no implicit auto-start;
- matching fresh assigned-terminal and independent demo/account-mode attestations for the exact account and immutable server configuration;
- confirmed chart symbol/timeframe attachment (not a trading boundary), fresh account-wide heartbeat/snapshot, and independent safety-guard health;
- no plaintext credential or reusable signed URL in agent journal/logs;
- safe manifest/result uploaded and reconciled.

## 6. Command verification and execution

### 6.1 Verification order

The agent performs these checks before any effect:

1. mTLS server identity and response integrity.
2. Strict envelope parsing, maximum size, supported schema, known command type.
3. Protected asymmetric signature using an active trusted key and exact `RT-CMD-1` canonical bytes plus golden-vector-compatible parsing.
4. Exact host, terminal instance, deployment, environment, and agent-version target.
5. `issuedAt`, `notBefore`, `expiresAt`, clock skew, and maximum lifetime.
6. Stable idempotency scope, nonce/command ID and payload digest; changed duplicates are rejected even after a client session changes.
7. Current external control-plane epoch, deployment safety epoch, claim lease, and execution fence. Any stale/lower value is rejected immediately before effect.
8. Local instance manifest, lifecycle/account mode, immutable server/artifact/compatibility/policy versions, and command-specific preconditions.
9. Conflict policy: admitting safety work advances the safety epoch and invalidates older enabling/starting work.
10. Journal durable `CLAIMED/EXECUTING` marker and, before a broker call, durable effect intent; then bounded handler execution.

Failure before effect writes a safe local result and signed rejection. Signature/target/replay anomalies also trigger a security event and may quarantine the instance. The agent never extends an envelope's expiry.

### 6.2 Command handlers and postconditions

| Command | Local action | Success evidence |
| --- | --- | --- |
| `PROVISION` | Orchestrate isolated instance lifecycle | Full section 5 postconditions |
| `INSTALL_EA` | Fetch assigned leases, verify hashes, install exact files, and publish an immutable `RT-HOST-MANIFEST-1` through authenticated host-control | Service-owned manifest digest/generation, ACL/hash match, and automation off; no EA start |
| `START_EA` | Verify the signed command's service-owned manifest digest/generation, matching dual demo proof, and current epochs/safety/risk before host-control routing | M6 returns the explicit activation-gate rejection; after M7 approval, expected EA/chart attachment and fresh account-wide telemetry prove running |
| `STOP_EA` | Advance safety epoch, disable/detach EA, cancel every pending order | Automation off, EA not running, fresh zero-pending snapshot; positions explicitly unchanged |
| `RESTART_TERMINAL` | Disable trading, final snapshot, controlled process restart | Approved process healthy, demo/config re-attested, automation off, `STOPPED` |
| `DISABLE_AUTOMATED_TRADING` | Advance safety epoch and perform highest-priority disable | MT5/host control confirms automation off; otherwise unconfirmed failure and job stop/quarantine |
| `ENABLE_AUTOMATED_TRADING` | Recheck all start guards before enabling | MT5 confirms enabled only in authorized start context |
| `CANCEL_PENDING_ORDERS` | Fence EA, validate fresh account-wide target set, cancel by stable order tickets | Every targeted order is final/absent in a fresh snapshot; uncertainty remains an incident |
| `CLOSE_POSITION` | Validate stable position identifier plus expected snapshot/version/symbol/side/volume under account-mode rules | Broker confirmation and fresh identifier-based reconciliation; mutable ticket alone is insufficient |
| `CLOSE_ALL` | Advance safety epoch, fence/disable EA, cancel pending orders, then close positions from a versioned snapshot | Fresh zero-pending/zero-position state; partial/unknown remains fenced and incident-open |
| `COLLECT_SNAPSHOT` | Read approved account/exposure/history fields | Signed schema-valid snapshot accepted by API |
| `TERMINATE_DEPLOYMENT` | Advance safety epoch, disable/stop EA, cancel pending orders, reconcile exposure, close job, remove profile/volume/identity, revoke leases | Zero unresolved pending orders, destroyed manifest/volume, no process/identity/data, cleanup evidence accepted |

Handlers are postcondition-idempotent where the local/MT5 operation permits. The system makes no exactly-once broker-effect claim: timeout/disconnect after dispatch becomes `OUTCOME_UNKNOWN`/`RECONCILING`, and close/cancel is not resubmitted until evidence establishes non-execution or an explicitly authorized safe policy permits it. Stopping an already safely stopped, zero-pending instance returns the same safe postcondition; starting never creates a second EA/terminal.

The fixed `RT-HOST-4` local IPC contract retains manifest publication and `REFRESH_SAFETY_LEASE`, and adds only `RECONCILE_SAFETY_LATCH` with an exact `RT-SAFETY-RECONCILIATION-1` envelope. Requests remain HMAC-authenticated, expiring, sequenced, deployment-bound, epoch-bound, and digest-bound. Every operation that does not explicitly consume one of those envelopes must carry `runtimeManifest: null`, `safetyLease: null`, and `safetyReconciliationAuthorization: null`; arbitrary paths, executables, shell text, URLs, and configuration remain unrepresentable. Results remain `RT-HOST-RESULT-2` because the host returns the existing separately signed `RT-SAFETY-EVIDENCE-1` envelope without exposing an evidence or reconciliation signing key to the Python agent.

## 7. Local risk and control fail-safe

The cloud risk evaluator is authoritative for policy incident records, while the separately supervised host safety guard provides containment during communication or Python-agent loss. Both evaluate account-wide state; neither is claimed to survive compromise of the Windows host trusted computing base.

The independent safety guard tracks:

- monotonic time since last valid control lease/policy refresh;
- terminal heartbeat and MT5 adapter responsiveness;
- positive demo trade mode and exact login/server;
- automation/EA state against authorized deployment state;
- account-wide position/pending-order/deal snapshot success and local sequence continuity;
- host time offset, certificate/key status, disk health, and isolation controls.

When the approved safety timeout is exceeded or a critical invariant fails, it:

1. atomically advances the local safety epoch and records a signed safety event;
2. fences the Python agent/EA, disables automation, and cancels pending orders using the approved adapter while connectivity exists;
3. if disablement or cancellation is unconfirmed, closes the MT5 job to prevent further EA actions, while clearly recognizing that broker-side positions and possibly pending orders may remain;
4. blocks local start/enable until the control plane issues a new valid command after reconciliation;
5. reports the event when connectivity returns.

The safety guard does not attempt arbitrary pre-trade interception. Snapshots and action latency mean account loss/exposure may exceed configured thresholds.

## 8. Artifact and settings handling

- Agent accepts only a server-assigned `.ex5` plus optional `.set` for an assigned deployment in an allowed state.
- It downloads to a newly created ACL-restricted staging area, refuses redirects to unapproved origins, enforces size/time limits, and hashes while streaming.
- It compares exact server-signed expected SHA-256 and object version. Mismatch deletes/quarantines staging, rejects the command, and raises a security event.
- It never invokes the file during validation, opens it with analysis tools, decompiles/disassembles it, or attempts source recovery.
- It never enables DLL imports. It accepts only versions whose separate observable-policy, malware, and isolated compatibility evidence establishes the self-contained MVP eligibility profile. Those gates do not prove future opaque behavior, symbol confinement, or absence of runtime attempts; uncertainty rejects eligibility and OS/network containment remains mandatory.
- Settings handling is data-only and bounded. Agent records settings hash, not raw possibly sensitive values, in telemetry/audit.
- Local files reside on the per-instance encrypted volume and are readable only by the instance identity and host-control service as strictly needed. Cleanup is manifest/volume based and verified before identity removal; the host is never concurrently assigned to another tenant.

## 9. Credential handling

- Credential leases are requested separately from command payloads and are bound to host, instance, deployment, account, credential version, immutable server configuration, control epoch, purpose, and expiry. Assigned-terminal verification and execution use distinct purposes.
- Plaintext exists only in the smallest supported in-memory path needed to authenticate MT5. It is excluded from exception formatting, dumps, diagnostics, swap/pagefile where technically enforceable, and all persistence controlled by the agent.
- MT5 credential saving is disabled. The loaded profile and portable data live on a private encrypted volume, crash dumps are suppressed, and the entire volume key/volume is destroyed on cleanup. Exact reusable residue behavior remains a per-build release blocker under TA-A-06.
- Bad credentials return normalized codes. The agent never uploads screenshots, terminal configuration, or raw log excerpts that might contain a login/password.
- Credential rotation invalidates prior leases; deployment is stopped/quarantined until new positive demo verification.

## 10. Telemetry contract

Agent message envelope includes host/instance/deployment identifiers, stream type, schema version, monotonically increasing sequence, capture time, previous-message digest where configured, payload digest, signing key ID, and signature.

The implemented M7-A snapshot profile is `RT-TELEMETRY-1`. It uses a telemetry-only HMAC key and domain, canonical JSON, a durable per-deployment sequence, a five-second target cadence, and a 15-second API freshness window with five seconds of allowed future clock skew. The API binds an accepted snapshot to the currently assigned terminal and Deriv demo account transactionally. Unsigned legacy snapshots cannot advance trusted health.

M7-B consumes only these bound snapshots. Risk queue messages contain policy/deployment identifiers rather than caller-supplied balances or exposure values. On a breach or monitoring failure, the cloud transaction advances the safety epoch, quarantines the deployment, and creates three signed safety intents: disable automated trading, stop the EA, and cancel pending orders. The terminal command verifier rejects older start/enable epochs; safety-command completion cannot clear cloud quarantine. Independent local stale-monitor containment and safe-state reconciliation remain M7-C release requirements.

M7-C1 implements the independent stale-monitor foundation while runtime activation remains unreachable. The API issues a short `RT-SAFETY-LEASE-1` only after trusted telemetry ingestion and binds it to the current host/terminal/deployment, published manifest, safety epoch, and telemetry digest. The non-admin Python agent only relays the envelope over strict local IPC. The separately supervised host-control process verifies the API signature, manifest, AppLocker preflight, service-owned runtime registry, epoch, and monotonic telemetry sequence, then persists and signs `RT-SAFETY-EVIDENCE-1`. Missing application control, observed automation, process-state mismatch, lease rollback, or expiry cannot produce healthy evidence; a local mismatch or expiry invokes containment and records a latched `CONTAINED`/`UNSAFE` state. On reconnect, a new lease can produce current signed evidence of that latch but cannot clear it.

M7-C2 upgrades the local request contract to `RT-HOST-4` and adds a single explicit `RECONCILE_SAFETY_LATCH` operation. The API issues `RT-SAFETY-RECONCILIATION-1` only after owner/audit, incident, confirmed containment-action, zero-pending-order, current risk, exact telemetry, assignment, manifest, and contained-guard checks. The terminal has no reconciliation signing key. The host owns the consumed-ID journal and accepts the authorization only while it is current, exactly bound, AppLocker-eligible, locally stopped, and already `CONTAINED`. Normal leases still cannot clear containment. Successful evidence completes the cloud transaction in `STOPPED`, advances the safety epoch, and forces fresh evidence before any later activation decision. Dual-demo attestation, release approval, and destructive proof on an approved Windows image remain later release requirements.

M7-C3 implements `RT-DEMO-ATTESTATION-1`. An owner creates a durable two-minute
challenge for a stopped/quarantined assigned deployment. The API binds the challenge
to accepted `RT-TELEMETRY-1`; the assigned terminal signs its actual MT5 observation
with a terminal-only key and authentication domain. A separately launched
`ruach-independent-demo-verifier` on another Windows host atomically claims the
challenge under a distinct API token, receives one just-in-time credential package,
performs an MT5 login without loading or starting the EA, and signs its actual
observation with a verifier-only key and authentication domain. The login appears in
evidence only as a purpose-keyed HMAC digest. Exact matching positive Deriv demo,
hedging-mode evidence sets `VERIFIED_DEMO`; single-source evidence remains
`VERIFYING`; `REAL`, contest, unknown, common-host, stale, replay, or mismatch evidence
fails closed. Credential replacement marks proof `STALE`. Runtime activation remains
blocked by the separate release-evidence gate.

Rules:

- Decimal values originate as decimal-preserving strings; no binary float conversion or silent rounding.
- `capturedAt` and API `receivedAt` remain distinct. Clock offset beyond policy makes freshness unsafe.
- Heartbeats and snapshots are independent; a live process without valid risk snapshots is not healthy.
- Position identifiers, mutable position tickets, order/deal tickets, and login identifiers are strings. Position close targets use stable identifiers plus expected snapshot fingerprints; deal corrections append revisions. Comments are sanitized/length-limited or omitted.
- A rejected message does not advance freshness. Agent retries the identical signed message; it does not reuse a sequence with changed content.
- Local buffering is bounded and encrypted/ACL-protected as appropriate. Safety/high-value events outrank routine telemetry; overflow triggers fail-safe and an explicit gap event.

## 11. Concurrency and process safety

- Exactly one active tenant deployment per host, one non-admin agent supervisor, and one independently supervised host-control/safety service.
- A no-breakaway kill-on-close Windows job owned by the safety service binds MT5/children to the instance lifecycle; a hidden desktop/profile and encrypted volume bind UI/files.
- A per-instance operation mutex serializes state changes. Safety admission advances `safetyEpoch`; every later effect compares its signed epoch and execution fence, so an older concurrent start/enable cannot win.
- Control-plane epoch plus generation/manifest digest prevents an old/restored control plane or agent process from controlling a new assignment.
- Before broker dispatch, intent is durable. After crash, the journal is reconciled with OS/MT5/broker-visible state and cloud command state. Uncertain effects become `OUTCOME_UNKNOWN`/degraded/quarantined and are never replayed blindly.
- Host resource thresholds block new provisioning before exhaustion. Resource pressure affecting telemetry triggers safety response.

## 12. Failure scenarios and recovery

| Scenario | Immediate action | Recovery procedure |
| --- | --- | --- |
| Invalid/expired/replayed command | Reject without effect; journal/audit security code | Confirm signing/key status; rotate/revoke if needed; no retry with same invalid envelope |
| Control plane unreachable | Continue only within approved lease; then local disable/stop and block start | Reconnect mTLS, upload signed gap/safety events, reconcile to `STOPPED`, require explicit start |
| Python agent crash | Independent safety service advances epoch, fences/disables, cancels pending orders, and closes job by timeout; do not assume command outcome | Inspect effect journal and broker state, submit unknown/reconciliation events; rebuild/reprovision if uncertain |
| Host-control/safety service crash | Service-control recovery and kill-on-job-close stop MT5; host quarantined | Do not reuse host; reconcile broker pending orders/positions through independent path and rebuild image |
| MT5 hang | Attempt bounded safe disable; terminate process if unconfirmed | Restart only through command/recovery flow; re-attest demo and return `STOPPED` |
| Broker disconnected | Disable automation if policy requires; report degraded | Reconnect, verify exact server/demo mode, fresh snapshot; resolve incident before start |
| Demo mode becomes real/unknown | Immediate disable/stop and quarantine | Never reconnect for operation; revoke credential lease; investigate broker/account configuration |
| Artifact hash mismatch | Do not install/run; quarantine staging and instance | Revoke URL, investigate storage/signing, rerun every exact-hash eligibility gate and provision anew |
| Disk/ACL/isolation failure | Disable/stop, isolate host, no new claims | Drain/quarantine host, preserve incident evidence, rebuild from clean image |
| Credential lease failure | Do not retry with cached plaintext | Restore key/control service; request a new authorized lease; reverify demo |
| Snapshot/heartbeat failure | Watchdog disables/stops at timeout | Repair adapter/network, provide fresh signed sequence, reconcile before start |
| Partial/unknown cancel or close-all | Retain fence; report stable IDs and every result; never claim stopped/closed/terminated | Reconcile fresh orders/positions; retry only after non-execution evidence or explicit safe authorization; incident stays open |
| Cleanup failure | Keep instance/host quarantined; revoke leases/cert as needed | Operator exact-path cleanup or clean host rebuild; only then accept destruction evidence |
| Certificate expiry/revocation | Reject new command/lease channel; local safe mode | Approved renewal/re-enrollment; investigate unexpected revocation |
| Restored control plane has stale epoch | Reject every command/lease regardless of valid old signature | Advance/read external epoch, re-enroll, reconcile to `STOPPED`, then explicit start |

No recovery path returns directly to `RUNNING`. Recovery reaches confirmed `STOPPED`, clears blocking incidents with evidence, then requires a new signed `START_EA`.

## 13. Logging and diagnostic policy

Allowed: safe IDs, command type/status, state/reason codes, versions, hashes, sequence numbers, durations, counts, resource usage, redacted broker/terminal error category.

Forbidden: passwords, account login in full, credential payload/ciphertext, tokens, signed URLs, private keys, command signature material beyond key ID/digest, raw `.set` content, EA content, unreviewed MT5 logs, environment dumps, process command lines containing secrets, or memory dumps.

Debug logging cannot be remotely enabled for a tenant process without an approved, time-bounded, audited operator procedure. It still follows the forbidden-field policy.

## 14. Agent test and release gates

- Pytest unit/contract tests for every handler, state guard, signature/expiry/replay case, idempotent retry, Decimal conversion, redaction, and recovery branch.
- Integration tests on the exact supported Windows/MT5 builds using synthetic credentials and isolated MT5 demo accounts only.
- Destructive tests for Python-agent and safety-service crash, reboot, clock skew, lost network, disk full, ACL/IPC tamper, stale snapshots, session-changed duplicates, queue replay, claim-lease races, stale epochs/fences, broker timeout after dispatch, pending-order survival, and partial close.
- Demonstrated DLL disablement, restricted egress, no inbound control port, non-admin agent/terminal identities, narrow privileged IPC, loaded hidden profile/desktop, no-breakaway job, private encrypted volume, and one-tenant-per-host enforcement.
- Credential residue test across memory/log/config/pagefile policy/local storage and verified cleanup. Any unexplained MT5 persistence blocks release.
- Signed package verification, compatibility matrix, staged drain/upgrade, rollback, and certificate rotation/revocation drill.
- Evidence that cloud/Python-agent loss triggers independent epoch advance, disable, pending-order cancellation attempt, and job stop within the measured window, with the limitation that positions or unconfirmed broker orders may remain.
- Adapter conformance evidence for every approved terminal build, broker-server profile, and netting/hedging/FIFO/execution mode, including stable position identity and correction behavior.

## 15. Acceptance criteria

- The agent exposes no general execution primitive and supports exactly the approved command enum/schema.
- Every command is verified for signature, target, time, replay, stable idempotency, claim fence, control/safety epochs, versions, and local state before effect; unknown broker outcomes are reconciled without automatic replay.
- Provisioning produces a one-tenant host instance with non-admin/privileged separation, exact eligible compatible artifacts, DLL disabled, matching dual-source demo mode, and automation initially off.
- Telemetry is signed, sequenced, freshness-aware, Decimal-preserving, and unable to leak secrets.
- Control/risk/Python-agent monitoring failure causes independently supervised fenced safe action without waiting indefinitely for the cloud; no claim is made for host compromise.
- Recovery and cleanup produce verifiable outcomes and never silently resume trading.
- MT5 credential persistence behavior, isolation, egress, demo attestation, and emergency stop are proven on every supported build before pilot.
- Documentation and user outcomes never claim pre-trade interception, guaranteed stop/close, or guaranteed profitability.
