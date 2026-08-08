# RuachTrader MVP User Flows

**Status:** Draft for approval  
**Primary client:** Flutter Android application  
**Administrative client:** Next.js dashboard

## 1. Flow conventions and assumptions

- Shared assumptions A-01 through A-31 are defined in [product-requirements.md](./product-requirements.md).
- Every resource read or mutation authenticates the actor, authorizes the action, and verifies ownership or machine assignment.
- “Accepted” means the control plane durably accepted a request; it does not mean MT5 or the broker completed it.
- Every sensitive step produces an immutable audit event whether it succeeds or fails.
- The client treats server state as authoritative and uses version/ETag protection where offered.
- The client never stores broker passwords in logs, analytics, crash reports, screenshots, or general preferences. OS-protected temporary handling is cleared after submission.
- Risk monitoring is supervisory. It cannot guarantee pre-trade interception for an arbitrary compiled EA, prevent a fast loss, or ensure that close requests execute.

## 2. Happy-path journey

```mermaid
flowchart LR
    A["Open app and provision private device workspace"] --> B["Land on dashboard"]
    B --> C["Select broker/server and add demo account"]
    C --> D["Verify DEMO trade mode"]
    D --> E["Upload .ex5 and optional .set"]
    E --> F["Hash and malware scan"]
    F --> G["Choose symbol, timeframe, and risk policy"]
    G --> H["Provision isolated MT5 terminal"]
    H --> I["Start EA"]
    I --> J["Monitor and control"]
    J --> K["Stop, remove EA, and terminate terminal"]
```

The trader cannot skip device binding, positive demo verification, artifact readiness, risk configuration, or terminal health checks before start.

## 3. Passwordless device-workspace bootstrap

### Preconditions

- The Android application is an approved release and can establish TLS to the API.
- The Android installation can access OS secure storage and has not been explicitly disabled.

### Main flow

1. The app creates a random 256-bit installation credential and stores it in Android secure storage.
2. The app submits the installation credential to the rate-limited device-workspace bootstrap endpoint over TLS.
3. The API stores only a one-way hash, creates or retrieves the isolated trader workspace and active Android device, and audits the bootstrap.
4. The API creates a device-bound session and rotating refresh-token family.
5. The app stores the refresh credential in OS secure storage and opens the dashboard. No login, signup, password, or email-verification page is shown.

### Alternate and failure paths

- A repeated bootstrap with the same installation credential returns the same isolated workspace and a new audited session.
- Invalid installation credentials are rejected generically and rate-limited.
- Unsupported integrity or key capability follows the approved A-29 device policy; it never silently weakens binding.
- A second device requires recent reauthentication, explicit confirmation, revocation of the old device and sessions, and a security alert.
- If the bound device is lost, the trader uses the separately approved recovery path: non-enumerating email challenge plus password/recovery factor, risk delay and alerts, revocation of all old sessions/device keys, then binding of a new hardware-backed key. Trading-sensitive actions remain blocked until the new device and any cooling-off review are complete.
- Refresh-token reuse revokes the token family and session; the app re-establishes the same device workspace from its secure installation credential.

## 4. Add and verify the MT5 demo account

### Preconditions

- The trader has a verified account and active bound device.
- No existing registered trading account is active.
- The selected broker/server is enabled in the curated catalog.

### Main flow

1. The stakeholder-demo app selects curated broker `Deriv` and exact server `Deriv-Demo`; the trader enters the numeric Deriv MT5 login and separate MT5 password shown in Deriv Trader's Hub.
2. The app warns that only demo accounts are permitted and transmits the credentials once over TLS.
3. The API applies the shared sensitive-action proof, validates the immutable server configuration, atomically claims a keyed global broker/server/login digest, envelope-encrypts credentials, and discards plaintext.
4. The API challenges both the assigned/verification terminal path and an independent verifier in a separate trust/failure domain using distinct short-lived purpose-bound credential access.
5. Each source connects to the exact immutable server configuration and returns signed account identity, trade mode, margin/account mode, currency, leverage, and capability evidence without returning the password.
6. The API accepts the account only when both fresh independent attestations match and positively report `DEMO` for the exact account/configuration.
7. The trader sees verified status, currency, leverage, and masked account identifier.

M7-C3 operationally performs steps 4-6 through an assigned terminal and the separate
read-only `ruach-independent-demo-verifier`. The verification request is idempotent,
expires after two minutes, and uses evidence that is valid for at most 30 seconds.
Closing the verifier, losing either source, changing credentials, using a common host,
or observing anything other than a connected Deriv demo hedging account leaves the
account non-active. Verification does not start the EA; the release gate remains
closed.

### Alternate and failure paths

- `REAL`, `CONTEST`, unknown, conflicting, or unverifiable trade mode is rejected. No deployment can use it.
- Bad credentials are reported with a safe generic message; repeated failures are rate-limited.
- An external account already active under any tenant is rejected with the same non-enumerating conflict shape; the platform does not reveal the other tenant.
- Broker/server outage leaves verification pending for a bounded period, then fails safely with retry guidance.
- Changing credentials creates a new encrypted version, reverifies the account, and stops/quarantines any deployment until verification succeeds.
- A later demo-mode mismatch immediately disables automated trading, raises a critical incident, and quarantines the deployment.

## 5. AI chart scanner

1. From Performance, the trader selects one PNG or JPEG forex-chart screenshot up to
   10 MiB.
2. The API authenticates the private device workspace, creates an owner-scoped record and
   object key, audits the request, and returns a five-minute PUT URL.
3. The app uploads directly to private storage, then requests analysis for that record ID.
4. The API owner-constrains the lookup, transactionally admits one analysis, retrieves the
   exact object, and validates actual size, signature, dimensions, and pixel count.
5. The API sends the validated image to Google Gemini `generateContent` from the server
   with `store: false` and requests strict `RT-CHART-ANALYSIS-1` output.
6. The app displays the visible instrument/timeframe when available, `BUY`, `SELL`, or
   `WAIT`, confidence, pattern evidence, levels, invalidation, risk notes, and limitations.
7. The result is informational and cannot create a deployment command or trading effect.
   Non-chart or weak evidence returns `WAIT`; provider failure remains safely retryable.

## 6. EA upload sequence

### Preconditions

- The trader has an active bound session and no conflicting active EA replacement operation.
- Files meet the provisional size policy and are individually selected, not archived.

```mermaid
sequenceDiagram
    autonumber
    actor Trader
    participant App as Android app
    participant API as RuachTrader API
    participant DB as PostgreSQL
    participant S3 as Private object storage
    participant Gates as Policy, malware, compatibility gates

    Trader->>App: Select one .ex5 and optional .set
    App->>API: Create deployment draft
    API->>DB: Create EADeployment in CREATED
    App->>API: Create upload session with names, sizes, hashes
    API->>API: Authenticate, authorize, validate type/size/quota
    API->>DB: Create EAArtifact/EAVersion; set deployment UPLOAD_PENDING
    API-->>App: Short-lived scoped upload URLs + upload IDs
    App->>S3: PUT files using signed URLs
    App->>API: Finalize upload IDs
    API->>S3: HEAD objects and read safe metadata
    API->>DB: Transition deployment/artifact workflow to SCANNING
    API->>Gates: Queue exact hash for three separately authenticated gates
    Gates->>S3: Read exact object using purpose-only permission
    Gates->>Gates: Observable policy facts, malware scan, isolated MT5 compatibility
    Gates->>API: Signed distinct evidence bound to hash/profile/build
    API->>DB: READY only when all gates establish MVP eligibility
    API-->>App: Final state and safe reason code
```

### Rules and failure paths

- The object key is generated server-side and tenant-scoped; client filenames are metadata only.
- Finalization fails if the object is missing, too large, not the declared upload, or has an unexpected hash. Unfinalized objects expire automatically.
- `.mq5`, DLLs, archives, executable companions, mismatched types, or multiple settings files are rejected.
- Observable-policy or malware rejection, compatibility failure, unresolved dependency, or any gate uncertainty results in rejection/error; the object remains unusable.
- The platform never presents a gate as proof of EA behavior, future DLL/WebRequest absence, symbol confinement, or risk safety. Only self-contained EAs that pass the approved isolated build/broker profile are MVP-eligible.
- The platform does not decompile, disassemble, infer strategy logic, or compile source.
- Signed download URLs are issued only to an assigned terminal or authenticated artifact-gate workload after authorization and expire quickly.

## 7. Configure the ready deployment

1. The trader selects the ready EA version and optional ready `.set` version.
2. The trader selects the dual-source verified demo account, a broker-reported chart symbol, and one supported chart timeframe. The UI states that these select the attachment chart and do not prevent an opaque EA from trading another broker-permitted symbol.
3. The app presents risk inputs with units, currency, exact decimal values, comparison rules, and examples.
4. The app explicitly warns that supervisory monitoring may react only after a trade or loss and cannot guarantee a cap.
5. The trader sets required limits and separately chooses whether a breach should attempt `CLOSE_ALL` after disabling automated trading.
6. The API validates cross-field rules and precision, creates an immutable versioned `RiskPolicy`, and transactionally attaches the configuration to the existing `READY` deployment.
7. The app presents a review page: immutable demo server version/login mask, EA/settings hashes, compatibility profile, chart metadata, account-wide risk limits including pending exposure, and consequences.
8. The trader confirms with hardware-backed request proof and recent authentication. The deployment becomes eligible for provisioning.

Errors retain the trader's safe local form state but never retain the broker password. Conflicting active resources, stale version, unsupported symbol, non-ready artifact, or invalid policy is rejected with a field-safe error.

## 8. Provision and install

The detailed machine sequence is in [terminal-agent-design.md](./terminal-agent-design.md). The user-visible flow is:

1. The app shows `PROVISIONING` after the server durably creates the command.
2. The scheduler chooses a healthy compatible empty host and reserves it exclusively for this tenant deployment.
3. The non-admin agent asks the minimal privileged host-control service to create a loaded non-interactive profile, hidden desktop, encrypted instance volume, no-breakaway job, and restricted firewall; MT5 starts with credential saving, DLLs, and automation disabled.
4. The agent downloads the exact eligible compatible artifact hashes, verifies and installs them without inspecting strategy logic, and applies only manifest-bound configuration.
5. The agent obtains a one-use credential lease, connects to the pinned immutable broker-server configuration, and supplies one demo/account-mode attestation; the separate verifier supplies the matching second attestation.
6. The agent verifies chart attachment, terminal connectivity, automation disabled, independent safety-guard health, and account-wide snapshot path.
7. The deployment becomes `STOPPED`, ready for an explicit start. Provisioning never starts the EA implicitly.

Failures show a safe reason code and correlation ID. Retry reuses idempotent work or performs cleanup first; it cannot create a second active instance for the deployment.

## 9. Start and stop sequence

```mermaid
sequenceDiagram
    autonumber
    actor Trader
    participant App as Android app
    participant API as RuachTrader API
    participant DB as PostgreSQL
    participant Queue as BullMQ/Redis
    participant Agent as Terminal agent
    participant MT5 as Isolated MT5 terminal

    Trader->>App: Confirm Start
    App->>API: POST START_EA + Idempotency-Key + device proof
    API->>DB: Verify sensitive proof, STOPPED, dual demo, epochs, policy/safety health
    API->>DB: Create signed expiring command; transition STARTING; audit
    API->>Queue: Publish command reference
    API-->>App: 202 Accepted + command resource
    Agent->>API: Claim assigned command over mTLS
    Agent->>Agent: Verify signature, target, claim fence, epochs, expiry, stable idempotency
    Agent->>MT5: Recheck matching demo proof; attach/start EA; enable trading
    MT5-->>Agent: Runtime and automated-trading status
    Agent->>API: Signed command result + deployment event
    API->>DB: Transactionally set RUNNING or safe failure state
    App->>API: Read command/deployment status
    API-->>App: Confirmed outcome

    Trader->>App: Confirm Stop
    App->>API: POST STOP_EA + new Idempotency-Key
    API->>DB: Advance safety epoch; create command; transition STOPPING; audit
    Agent->>API: Claim and verify command
    Agent->>MT5: Fence, disable/detach EA, cancel all pending orders
    Agent->>API: Signed result and final snapshot
    API->>DB: Set STOPPED or QUARANTINED/DEGRADED
    API-->>App: Confirmed outcome
```

### Start guards

- Deployment is `STOPPED`; exact eligible artifact/settings hashes and approved compatibility profile are installed.
- Matching fresh assigned-terminal and independent-verifier evidence reports the exact immutable account/server as demo with supported account/execution mode; chart attachment is valid.
- Account-wide heartbeat/snapshots are fresh; pending exposure is known; risk evaluator and independent safety guard are healthy; no blocking incident exists.
- Agent/host-control identities, exclusive host assignment, terminal adapter/build, configuration, and control/safety epochs are approved/current.
- No conflicting command is executing.

### Stop behavior

- Stop atomically advances the safety epoch, fences the EA, disables automation, detaches/stops it, and cancels all pending orders.
- Stop does not close open positions. The UI states that distinction and does not claim stopped until a fresh snapshot proves zero pending orders.
- If confirmation cannot be obtained, the deployment becomes `DEGRADED` or `QUARANTINED`; it must not be presented as stopped.
- Duplicate taps, including after session refresh/relogin, return the original stable command intent. An uncertain broker cancellation enters reconciliation and is not blindly resubmitted.

## 10. Monitor deployment

1. The deployment screen shows state, safe reason, terminal/independent-safety connection, dual demo-attestation freshness, account mode, automation state, chart attachment metadata, and last heartbeat.
2. Account cards show balance, equity, margin, free margin, margin level, profit, and currency with the source capture time.
3. Account-wide position, pending-order, and deal/history lists include every broker-permitted symbol, stable position identifiers, mutable ticket evidence, correction/revision status, and pending latent volume.
4. The app labels data stale after the approved freshness threshold and disables start/enable controls when safety evidence is stale.
5. The event timeline correlates requested commands, agent acknowledgments, state transitions, incidents, and notifications.
6. Push opens the owned resource only after normal authentication; notification text contains no secrets or full account identifiers.

## 11. Risk-breach flow

```mermaid
sequenceDiagram
    autonumber
    participant MT5
    participant Agent as Terminal agent
    participant API as Telemetry/risk API
    participant Risk as Risk evaluator
    participant DB as PostgreSQL
    participant Cmd as Command dispatcher
    participant Push as Notification service
    actor Trader

    Agent->>MT5: Read account-wide positions, pending orders, deal revisions
    Agent->>API: Signed sequenced snapshot
    API->>DB: Validate, deduplicate, persist Decimal values
    API->>Risk: Evaluate fresh snapshot against policy version
    Risk->>Risk: Confirm threshold breach or monitoring failure
    Risk->>DB: Transaction: open/deduplicate incident, quarantine, audit
    Risk->>Cmd: Advance safety epoch; priority disable/cancel-pending commands
    Cmd->>Agent: Signed short-expiry safety command
    Agent->>MT5: Fence/disable EA and cancel pending orders
    Agent->>API: Signed confirmation or failure
    opt Policy explicitly requests close-all
        Risk->>Cmd: Priority CLOSE_ALL command
        Agent->>MT5: After zero pending, submit position close requests
        Agent->>API: Per-position confirmed/failed outcome
    end
    Risk->>Push: Critical redacted notification
    Push-->>Trader: Breach and action outcome
```

### Meaning of the outcome

- A threshold breach is detected only after a trusted snapshot reaches the evaluator. An EA may trade again or losses may grow before controls take effect.
- `QUARANTINED` means new automated trading is blocked. It does not mean all positions or unconfirmed pending orders are gone.
- Close-all success requires a fresh account-wide snapshot with zero pending orders and zero targeted positions. Partial/unknown cancellation or closure remains a critical incident with stable-identifier results and no automatic resubmission.
- Missing/stale snapshots, terminal disconnection, invalid signatures, and evaluator failure trigger the same fail-safe stop/quarantine path.

## 12. Emergency stop and close-all

### Emergency stop

1. The trader opens the emergency sheet and sees current freshness and the warning that network/broker execution is not guaranteed.
2. The trader confirms using recent device-bound authentication.
3. The API atomically advances the safety epoch and creates priority `DISABLE_AUTOMATED_TRADING`, `CANCEL_PENDING_ORDERS`, and `STOP_EA` intents with audit events.
4. The UI tracks delivery and confirmed MT5 state. It does not use a green/success state before confirmation.
5. If the terminal is unreachable, the platform quarantines the deployment, blocks future start, alerts operations, and tells the trader that local execution is unconfirmed.

### Close-all

1. Close-all is a distinct destructive action, never an automatic side effect of the standard Stop control.
2. The app lists account-wide pending orders and open positions, stable identifiers, snapshot/version age, and the possibility of cancellation/close partial fill, rejection, slippage, closed market, or disconnection.
3. The trader enters explicit confirmation and provides recent authentication.
4. The platform advances the safety epoch, fences/disables the EA, cancels pending orders, and only then issues position closes using stable identifiers and expected snapshot fingerprints.
5. The API reconciles broker-effect intents against subsequent fresh order/position snapshots. A timeout becomes outcome unknown; it is not automatically resent.
6. Any remaining/uncertain order or position keeps the incident open and produces escalation guidance.

## 13. Restart terminal

- Restart is available only for an assigned non-terminated instance and requires a reason.
- The agent first advances the safety epoch, disables automation, cancels pending orders, records a final account-wide snapshot if possible, closes the MT5 job, starts the same approved instance context, obtains matching dual demo/account-mode proof, and reports health.
- If the EA was running, restart does not silently resume it. The deployment returns to `STOPPED` unless an explicitly approved restart workflow uses `RESTARTING` followed by guarded `STARTING`.
- Failure leaves the deployment `DEGRADED`, `QUARANTINED`, or `FAILED`; never falsely `RUNNING`.

## 14. Terminate and remove

1. The trader must stop the EA and confirm pending-order cancellation before normal termination; emergency termination advances the safety epoch and begins by fencing/disabling automation and cancelling pending orders.
2. The app explains that termination does not guarantee positions are closed and offers the separate close-all flow.
3. The API blocks new normal commands, creates `TERMINATE_DEPLOYMENT`, and audits the request.
4. The agent reconciles account-wide orders/positions, closes the job, and asks host control to destroy the encrypted volume/profile/identity from the exact manifest, then returns cleanup evidence.
5. Only after zero unresolved pending orders and accepted cleanup evidence does the control plane revoke leases, release the exclusive host reservation, set `TERMINATED`, and start retention timers. Uncertain cancellation/cleanup stays quarantined.
6. Historical snapshots, commands, events, incidents, and audit data remain according to policy.
7. Failed cleanup keeps an operator task open; the platform does not mark local cleanup complete without evidence.

## 15. Support and admin flows

### Support diagnosis

1. Support searches by approved identifier; the search and record access are audited.
2. Support sees masked account identity, safe terminal reasons, freshness, state/event timeline, and command outcomes.
3. Support cannot see broker passwords, tokens, encryption material, signed URLs, raw EA/settings, or unrestricted logs.
4. Support may add a non-sensitive case reference and, if policy allows, request stop/quarantine with reason.
5. Resolution notes never claim trades were stopped or closed without terminal/broker confirmation.

### Host drain/quarantine

1. Admin marks a host draining; no new instances are scheduled.
2. Running deployments are stopped or migrated only through an approved, audited maintenance plan. The MVP does not silently live-migrate MT5.
3. Suspected compromise triggers host quarantine, certificate revocation, command/credential lease revocation, deployment quarantine, and incident response.
4. Host reuse requires rebuild/re-attestation, not merely process restart.

## 16. Global failure presentation rules

| Scenario | Safe platform behavior | Trader-facing truth |
| --- | --- | --- |
| API accepted, agent has not claimed command | Keep command queued until expiry | “Requested; not yet delivered” |
| Agent offline or certificate invalid | Expire command, quarantine if safety-relevant, alert operations | “Terminal unreachable; outcome unconfirmed” |
| MT5/broker rejects operation | Record failure and broker-safe reason; reconcile snapshot | “Broker/terminal rejected the request” |
| Monitoring stale/invalid | Disable/stop if locally possible; quarantine; block start | “Monitoring unavailable; automated operation blocked” |
| Scan service unavailable | Keep artifact unusable | “Security scan pending; deployment unavailable” |
| Notification provider unavailable | Preserve event and safety action; retry notification | “Alerts may be delayed” when app is active |
| Duplicate/replayed request | Return stable prior intent or reject replay; session changes do not change scope | “Original request shown”; no exactly-once broker claim |
| Broker effect dispatched but response lost | Mark outcome unknown and reconcile; do not automatically resubmit | “Outcome unconfirmed; reconciliation in progress” |
| Partial cancel/close-all | Keep fence/incident open and list confirmed remaining/uncertain exposure | “Some orders or positions may remain” |
| Control-plane/Python-agent outage | Independent host safety guard advances epoch, disables/cancels/stops by policy | “Status may be stale”; operations use outage runbook |
| Restored control plane has stale epoch | Agents reject its commands/leases and stay safe | “Recovery reconciliation required” |

## 17. Flow-level acceptance checklist

- No flow permits a real/unknown or single-source-attested account, duplicated cross-tenant external account, `.mq5`, DLL, archive, ineligible/unproven artifact profile, shared Windows host, unbound device, stale-epoch/fence command, or start with stale account-wide risk monitoring.
- Every sensitive success and failure is linked by correlation ID to an immutable audit event.
- Every asynchronous control clearly separates request acceptance, delivery, execution, and confirmation.
- Every destructive action states effects, non-effects, and failure modes before confirmation.
- All financial values and thresholds retain explicit decimal precision and units.
- All recovery flows revoke or rotate affected sessions, leases, commands, and credentials.
- Risk warnings explicitly state the lack of guaranteed pre-trade interception and guaranteed loss caps.
