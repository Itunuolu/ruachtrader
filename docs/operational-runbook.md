# RuachTrader MVP Operational Runbook

**Status:** Draft; exact commands/endpoints are added and drill-verified after scaffolding  
**Scope:** Demo-only control plane, private artifacts, Windows terminal hosts/agents, MT5 demo terminals, risk supervision, and supporting services

## 1. Safety principles and assumptions

- Shared assumptions A-01 through A-30 in [product-requirements.md](./product-requirements.md) apply.
- Protect people, credentials, tenant isolation, and authoritative state before availability or convenience.
- A real/unknown account, command-integrity failure, cross-tenant access, secret exposure, host compromise, or failed risk monitoring is unsafe until disproven.
- PostgreSQL is authoritative. Redis/BullMQ can be reconstructed from database outbox/state; never overwrite database truth from queue contents.
- Never mark a deployment stopped, positions closed, cleanup complete, or recovery successful without the required terminal/broker/storage evidence.
- Supervisory risk cannot guarantee pre-trade interception, loss caps, or successful closing for an opaque EA. Operators and user communications must preserve this limitation.
- Stopping/killing MT5 or disabling automated trading closes neither broker-side positions nor pending orders. Safety containment fences the EA and attempts pending-order cancellation; uncertainty remains visible and incident-open.
- No recovery resumes to `RUNNING`. Reach a confirmed `STOPPED`, resolve blockers, refresh demo/risk/instance evidence, then require explicit authorized start.
- Do not paste secrets, tokens, passwords, signed URLs, private keys, raw EA/settings, or unsanitized terminal logs into tickets, chat, dashboards, or commands.
- Exact operational commands must be copied from the controlled runbook/automation once implemented. Do not improvise destructive filesystem, database, broker, or host commands during an incident.

## 2. Roles and escalation

| Role | Responsibilities | Cannot do alone |
| --- | --- | --- |
| Incident commander (IC) | Sets severity, coordinates containment/recovery/comms, records decisions | Access secrets or bypass product safety |
| Operations/SRE | Control-plane/DB/queue/storage/monitoring recovery; global safety modes | Change risk semantics or retrieve broker plaintext |
| Terminal operations | Drain/quarantine/rebuild hosts; agent/MT5 recovery; collect safe evidence | Decompile EA or silently resume trading |
| Security | Identity/key/cert/artifact/host containment, forensics, breach assessment | Restore unsafe service without IC/owner verification |
| Product/support | User impact assessment and approved communications | Claim stop/closure/profitability; view secrets/artifacts |
| Database owner | Backup/restore, migration/reconciliation, audit integrity | Rewrite audit/state without approved recovery plan |
| Key/PKI custodian | Key/certificate rotation/revocation and break-glass | Single-person production key recovery/activation |

Production break-glass access is just-in-time, phishing-resistant MFA protected, time-bounded, session-recorded where lawful, two-person approved for key/signing/credential-sensitive operations, and audited. Support is never used as an impersonation channel.

## 3. Severity model

| Severity | Example trigger | Initial response target |
| --- | --- | --- |
| `SEV-1` Critical | Real account operated/possibly operated; cross-tenant command/credential/artifact exposure; signing/wrapping key compromise; agent/EA host escape; widespread unsupervised trading | Immediate page; IC/security/ops; freeze starts and contain affected scope |
| `SEV-2` High | One-tenant takeover/secret exposure; risk monitoring unavailable for running deployment; demo mode changed; host compromised/offline with uncertain EA; partial close-all; DB/key/command path outage | Immediate on-call; contain affected deployments; escalate quickly if scope grows |
| `SEV-3` Medium | Scanner/storage/push degradation without unsafe running impact; delayed normal command; bounded support/admin issue; capacity warning | Respond within operational support window; prevent escalation |
| `SEV-4` Low | Cosmetic/stale display where safety state is correct; non-urgent maintenance or isolated retry | Track and schedule |

When uncertain, choose the higher severity until scope and safety are established.

## 4. Required dashboards and alerts

Dashboards use safe IDs only and display UTC plus operator locale. Alerts link to the controlled runbook, not raw credentials/logs.

- API request/error/latency, auth failures/reuse, rate limits, privileged actions, cross-tenant denials.
- Deployment counts/state dwell; command created/queued/claimed/executing/outcome-unknown/reconciling/final age; claim-lease/fence/epoch, idempotency/replay/signature anomalies; broker-effect intents awaiting reconciliation.
- Outbox oldest age/publish failures, BullMQ depth/lag/failures by priority, Redis availability/memory/evictions.
- Heartbeat and account-wide snapshot age/gaps/signature rejection/clock skew; pending-order count/latent volume; deal correction backlog; risk formula/baseline version, evaluator lag/errors/incidents/safety-action confirmation.
- Single-tenant terminal host health; agent/host-control/safety-guard/cert/version/image/EDR/time/disk status; privilege/IPC/job/profile/desktop/volume failures; demo-attestation divergence; DLL/egress/isolation violations.
- PostgreSQL connections/replication/transactions/storage/backups, object access/public-policy drift/hash errors, scanner latency/errors/definition freshness.
- Key/sign/decrypt/certificate issuance/revocation failures and anomalies; credential/artifact lease issuance/denial.
- Push delivery failure/deduplication; audit ingestion/export/integrity lag; secret/redaction detector signals.

Critical alerts include: any `REAL`/unknown or divergent dual-source mode; duplicate active global external-account digest; stale risk inputs; safety/pending-cancel unconfirmed; outcome-unknown age; stale epoch/fence; invalid/replayed command; cross-tenant denial; public bucket drift; key anomaly; host isolation/EDR/safety-service failure; audit mutation; backup/restore failure.

## 5. Standard incident workflow

1. **Acknowledge and identify:** record incident ID, UTC start/detection, reporter, safe affected IDs, environment, initial severity, and correlation IDs.
2. **Assume unsafe state:** verify whether any deployment may be running, which positions may remain, and whether telemetry is current. Do not infer from a single dashboard.
3. **Contain:** choose the narrowest reliable safety mode; preserve availability only when it does not weaken containment.
4. **Preserve evidence:** protect immutable audit, command/event timelines, signed agent messages, hashes, versions, access/key logs, and safe system snapshots. Never collect secrets or EA contents unnecessarily.
5. **Communicate:** use approved templates. State what is confirmed, unconfirmed, requested, and next update time. Never claim trade/position outcome without confirmation.
6. **Diagnose:** build a UTC timeline and test hypotheses against authoritative DB plus signed external evidence. Redis/cache/UI are not truth.
7. **Eradicate/repair:** rotate/revoke/rebuild/restore as required. Avoid in-place “cleanup” of a suspected compromised host.
8. **Recover:** reconcile commands, deployments, instances, leases, demo mode, telemetry, incidents, and exposure; stop at confirmed `STOPPED`.
9. **Validate:** independent operator checks acceptance conditions and monitoring; controlled canary precedes broader restoration.
10. **Close/review:** record impact, data/credential exposure, user/regulatory notifications, root cause, corrective actions/owners/dates, and threat/runbook/test changes.

## 6. Safety modes

| Mode | Effect | Typical trigger |
| --- | --- | --- |
| Start freeze | Reject new `PROVISION`, `START_EA`, and `ENABLE_AUTOMATED_TRADING`; reads/safety commands continue | Deployment/control uncertainty or planned maintenance |
| Deployment quarantine | Advance safety epoch; block normal commands/leases; priority fence/disable/cancel-pending/stop; preserve incident | Risk, telemetry, demo, credential, or tenant-specific anomaly |
| Host drain | No new assignments; existing instances follow approved maintenance stop plan | Patch/upgrade/capacity concern |
| Host quarantine | Revoke/suspend agent leases/cert, isolate host network, quarantine assigned deployments | Suspected host/agent/EA compromise |
| Broker/server freeze | Block verification/provision/start for one catalog version; contain affected deployments | Mode/endpoint/broker outage or metadata conflict |
| Global safe mode | Advance control/safety epochs; freeze all starts/provisions/enables; issue per-deployment fence/disable/cancel/stop where trust permits; rely on independent host safety guards | Command/key/control compromise or widespread risk failure |

Safety modes require an owner, reason, scope, start time, audit event, status communications, and explicit release criteria. They do not automatically issue `CLOSE_ALL`.

## 7. Global emergency shutdown

Use for credible widespread command/risk/control compromise or inability to supervise running deployments.

1. Declare `SEV-1`, appoint IC, enable global start freeze through the protected control path, and verify it with a negative start test.
2. Inventory potentially running deployments from PostgreSQL and compare with fresh signed agent state. Treat missing agents as uncertain/running.
3. If command-signing integrity is trusted, atomically advance each safety epoch and create separate signed, expiring, stable-idempotency priority `DISABLE_AUTOMATED_TRADING`, `CANCEL_PENDING_ORDERS`, and `STOP_EA` commands. Track each effect independently.
4. If signing/control integrity is not trusted, advance the external control-plane epoch, revoke the signer, block claims, and rely on independent host safety-guard expiry to fence/disable/cancel/stop. Do not introduce an unsigned emergency bypass.
5. Quarantine unconfirmed deployments/hosts, revoke credential/artifact leases, and restrict egress/host network as incident policy permits. Recognize that network isolation may also prevent broker close actions.
6. Reconcile automation/EA state and positions. Report each as confirmed safe, unconfirmed, or failed; absence of heartbeat is not confirmation.
7. `CLOSE_ALL` is separate, consequential, and best effort. It first fences/disables and cancels pending orders, then closes positions by stable identifier. Use only under approved policy, with per-order/position results and no automatic replay of uncertain effects.
8. Recover services/keys/hosts, then reconcile to `STOPPED`; require independent approval and explicit trader start to leave the freeze.

## 8. Incident procedures

### 8.1 Risk monitoring stale or evaluator unavailable

**Trigger:** snapshot/heartbeat age exceeds approved threshold, invalid/gapped sequence, evaluator errors/lag, or watchdog safety event.

**Contain:** freeze starts; create/deduplicate incident; advance safety epoch; priority fence/disable/cancel pending/stop; quarantine. If cloud/Python-agent path fails, confirm the independent host safety guard activated. Do not wait for push delivery.

**Diagnose:** compare captured/received times, agent clock, signatures/sequences, adapter state, queue/outbox lag, DB writes, evaluator version/health, and broker connection. Do not “fix” freshness by altering timestamps.

**Recover:** restore authenticated ordered account-wide telemetry/evaluator, obtain matching dual demo proof and current positions/pending/deal state, confirm automation off/EA stopped/zero pending orders, resolve root cause and incident evidence, then return only to `STOPPED`.

### 8.2 Demo account becomes real, contest, unknown, or inconsistent

**Trigger:** verification/re-attestation/heartbeat/snapshot reports anything other than positively approved demo, or server/login/catalog version conflicts.

**Contain:** `SEV-1` if operation may have occurred; immediately disable/stop/quarantine; revoke credential leases; freeze affected broker/server; preserve evidence and notify security/product/legal.

**Diagnose:** verify broker/server catalog history, exact terminal/account metadata, credential/account change timeline, host integrity, and whether any command/trade occurred. Never retry operation to “test” a possibly real account.

**Recover:** account remains unusable unless a new positive approved demo verification completes in isolation. Affected deployment reaches `STOPPED`/`TERMINATED`; any live enablement requires a separately approved non-MVP milestone, not incident recovery.

### 8.3 Agent/host offline or MT5 unresponsive

**Contain:** quarantine deployment, advance safety epoch, block start/enable/reprovision, and mark stop/order/trade outcomes unconfirmed. The independent safety service fences/disables/cancels/stops on Python-agent loss. Attempt cloud commands only while certificate/control integrity is trusted.

**Diagnose:** host network/power; Python agent and separate host-control/safety services; IPC/job/profile/desktop/volume; certificate/epochs/time/OS/EDR/disk; effect journal; MT5 adapter; broker connectivity. Use safe reason codes; do not upload raw logs or credentials.

**Recover:** if integrity is intact, fence/disable/cancel/stop, restart through the approved adapter, obtain matching dual demo/configuration evidence, upload fresh account-wide telemetry, and finish `STOPPED`. If integrity/exclusivity is uncertain, revoke cert/leases, reconcile broker exposure independently, rebuild the single-tenant host, and reprovision cleanly.

### 8.4 Command stuck, duplicated, expired, or outcome unknown

**Contain:** block conflicting normal work; safety command may supersede. Never mutate expiry/signature or manually mark success.

**Diagnose:** authoritative command/version, stable idempotency scope, outbox/queue, claim lease/fence, control/safety epochs, durable effect intent, agent journal, envelope expiry/target/digest, execution events, and fresh MT5/broker state.

**Recover:** a duplicate stable request returns the original intent. Pre-effect expired work may be reclaimed under a higher fence. Once a broker effect was dispatched, mark `OUTCOME_UNKNOWN`/`RECONCILING`; never resubmit until evidence proves non-execution or explicit safe policy authorizes a new effect. Uncertainty leaves the deployment fenced/degraded/quarantined.

### 8.5 Partial or failed pending-order cancellation/close-all

**Contain:** retain the safety fence, confirm automation disabled, keep the critical incident open, and show every pending order/position as final/closed, still open, changed, or unknown by stable identifier.

**Diagnose:** current position snapshot, broker tickets, market status, connection, rejection codes, volume/price, netting/hedging behavior, and whether positions changed after initial snapshot.

**Recover:** obtain fresh account-wide state. Retry only after durable-intent reconciliation establishes non-execution or explicit safe authorization. If the broker is unavailable, tell the trader exposure is unconfirmed and use approved broker/manual escalation. Never claim stopped/closed/terminated until pending orders are resolved and targeted positions reconcile closed.

### 8.6 PostgreSQL unavailable/corrupt or restore required

**Contain:** reject mutations, enable start freeze, advance the external control-plane epoch before exposing any restored state, let independent host guards enter fail-safe, and preserve database/storage/key/audit evidence. Do not treat Redis as authoritative.

**Diagnose:** availability, replication, storage, connection exhaustion, migration, integrity, backup currency, and audit chain/export.

**Recover:** restore/fail over using tested automation. The monotonic control-plane epoch is held in non-restored key-manager/PKI authority; restored services must read the new epoch and cannot lower it. Re-enroll/re-authorize agents, reject old commands/leases, verify schema/checksums/RPO/audit, and reconcile commands/effect intents/deployments/instances/leases/account-wide snapshots/incidents before mutations. All deployments remain stopped/quarantined until fresh dual demo and risk evidence.

### 8.7 Redis/BullMQ unavailable or lost

**Contain:** command admissions may remain committed to outbox but communicate delivery delay; start freeze if safety delivery/freshness is affected. The independent host safety guard remains required.

**Recover:** restore empty/approved Redis, re-publish unpublished/unfinished control-plane intents, expire stale envelopes, and deduplicate delivery through inbox/idempotency. Reconcile every broker-effect intent separately; never infer exactly-once execution or restore Redis over newer DB truth.

### 8.8 Object storage unavailable, public, or integrity mismatch

**Contain:** block uploads/downloads/provisioning; on public-policy signal, `SEV-1/2`, revoke URLs/identities, remove public access through approved controls, inventory access, and protect logs. Running instance may use already verified local artifact but remains subject to risk policy; compromise signals quarantine it.

**Recover:** verify bucket policy/versioning/encryption/logging, exact object versions/hashes/ownership, scanner evidence, lifecycle, and unauthorized access scope. Re-scan/reprovision rather than trusting an object with uncertain integrity.

### 8.9 Artifact policy, malware, or compatibility gate unavailable/failing

**Contain:** keep artifacts unusable unless observable-policy, malware, and isolated compatibility gates all pass for the exact hash/build/profile. Malware results quarantine; policy/dependency/compatibility failure rejects eligibility. Do not decompile or overstate what observable checks prove.

**Recover:** resume the failed gate with the exact immutable object/job/hash and approved evidence/profile version. A false-positive or compatibility review never substitutes for another gate or permits an opaque-behavior/symbol/DLL-safety claim.

### 8.10 Key manager, signing key, or certificate compromise/outage

**Outage containment:** no plaintext fallback, local key export, unsigned command, long-lived credential lease, or validation bypass. Freeze affected operations; the independent host safety guard contains running instances if supervision fails.

**Compromise containment:** `SEV-1`; identify key/cert scope/version/use, disable/revoke suspected identity, global/affected start freeze, revoke leases/sessions/certs, quarantine commands/hosts, preserve protected key/audit logs, and activate approved backup only with two-person custody.

**Recover:** rotate to a new version/trust bundle and advance the external control-plane epoch; re-encrypt/rewrap as required; invalidate affected envelopes/tokens/URLs; re-enroll/rebuild hosts if machine keys leaked; audit decrypt/sign use; reconcile all affected deployments to zero-pending `STOPPED`.

### 8.11 Broker outage or severe market condition

**Contain:** block new start/provision for affected server, mark telemetry/execution stale or rejected truthfully, disable automated trading where terminal contact remains, and alert affected traders. Killing/isolation may leave positions open.

**Recover:** require broker connectivity, matching assigned-terminal and independent demo/account-mode attestations, a fresh account-wide order/position/deal snapshot, and automation-off confirmation. Do not retry close/start blindly after reconnect; reconcile stable identifiers/effect intents first.

### 8.12 Push notification outage

**Contain:** safety actions/events continue; in-app records persist; alert operations without a notification storm. Do not put more sensitive content into alternate channels.

**Recover:** restore provider, retry deduplicated current notifications within relevance/expiry, discard stale low-value delivery attempts while preserving records. Never treat provider receipt as user acknowledgment.

### 8.13 Credential/token/log exposure

**Contain:** `SEV-1/2` by scope; restrict evidence access; revoke affected sessions/tokens/device/agent certificates/credential leases; rotate broker credential through the user-approved path; fence/cancel/stop/quarantine affected deployment. Disable MT5 credential saving and treat reusable profile/data residue as exposure.

**Diagnose:** identify exact secret type, users, duration, storage/log/export/backup copies, access and use. Do not copy the secret into the incident record.

**Recover:** purge only through approved retention-safe exact targets, rotate, validate redaction, rebuild affected artifacts/images if necessary, notify under approved policy, and add regression detectors/tests.

### 8.13a AI chart provider unavailable or invalid

**Contain:** stop new chart-analysis provider calls when authentication, quota, schema, or
availability errors exceed the alert threshold. Keep affected records `FAILED` with safe
reason codes. Do not log provider credentials, raw responses, chart bytes, or signed URLs,
and do not introduce a local trading-signal fallback.

**Recover:** validate the approved server-side credential and model access through a
non-sensitive synthetic image, confirm the Gemini project has billing enabled and approved
data terms, restore quota/service, confirm `generateContent` sends `store: false` and the
`RT-CHART-ANALYSIS-1` schema, then allow explicit user retries. Provider outage never
changes deployment, terminal, EA, broker, risk, order, or position state. Never test a new
or unpaid-tier key with a user-provided chart.

### 8.14 Suspected host/EA isolation compromise

**Contain:** isolate the host through the approved operator path, quarantine its single assigned deployment, revoke agent/host-control identities and leases, and reconcile broker orders/positions independently. Preserve evidence without decompiling the EA.

**Recover:** rebuild from a known-good image, rotate credentials/certs, rerun exact artifact gates, provision a clean single-tenant instance, confirm dual demo/configuration/account-wide risk state, and stop at `STOPPED`. Never return a suspected host through process cleanup alone.

### 8.15 Audit integrity or privileged-access anomaly

**Contain:** restrict privileged access, preserve DB/export/provider logs, enable start freeze if command/ownership evidence may be affected, and involve security/database/key custodians.

**Recover:** compare append-only rows, hash/export evidence, DB audit, identity/key logs, and backups; restore without rewriting legitimate history; append correction/incident events. Rotate compromised staff/session/service identity and review all actions in scope.

## 9. Backup and restore policy

Back up PostgreSQL with point-in-time capability, object metadata/version references, protected configuration, audit exports, key/certificate metadata (not export-prohibited private keys), and release/image manifests. Private artifacts follow versioning/retention but must not be copied into less protected storage. Redis is not an authoritative backup target.

Every restore drill verifies:

- approved RPO/RTO and UTC recovery point;
- schema/migration/application compatibility;
- user/owner relationships and one-active constraints;
- credential ciphertext/key-version decryptability through approved key service without exposing plaintext;
- object version/hash/scan references and private policy;
- deployment/command/outbox/inbox/event/audit consistency;
- external control-plane epoch advancement before restored endpoints are reachable; rejection of all old-epoch commands, leases, and agent messages;
- broker-effect intents and `OUTCOME_UNKNOWN` reconciliation without automatic effect replay;
- instance assignment/exclusivity and revoked lease/certificate state;
- audit integrity and retention/legal holds;
- start freeze until reconciliation, zero unresolved pending orders, and fresh assigned-terminal plus independent demo/risk evidence.

## 10. Planned maintenance

1. Announce approved window/impact without sensitive topology.
2. Enable scoped start freeze and drain target hosts/workers.
3. Stop affected EAs safely; explain that positions are not closed. Resolve or explicitly hand off open exposure before host maintenance.
4. Verify no executing commands and persist final fresh snapshots.
5. Back up/verify rollback artifacts, then apply signed versioned change.
6. Run health, compatibility, demo, isolation, signature, telemetry/risk, and rollback checks.
7. Recover to `STOPPED`, canary one approved demo deployment, observe, then expand.
8. End freeze only after independent verification and audit. Traders explicitly start their deployments.

## 11. User communication templates

Communications must use confirmed facts and safe identifiers.

**Unconfirmed terminal outcome:** “RuachTrader cannot currently confirm the terminal's state. New automated operation is blocked and the deployment is quarantined. Open positions may remain. We are investigating; next update: `<UTC time>`.”

**Risk monitoring failure:** “Risk monitoring became unavailable or stale. RuachTrader requested automated trading to stop and quarantined the deployment. This supervisory control cannot guarantee pre-trade interception or that losses remain within a configured limit. Current terminal/position confirmation: `<confirmed|unconfirmed>`.”

**Partial close-all:** “The close-all request did not close every targeted position. Confirmed remaining or unconfirmed positions: `<safe count/list projection>`. Automated trading is disabled. Broker execution can be delayed or rejected.”

**Demo-mode issue:** “The account could not be positively verified as an MT5 demo account. Operation is blocked. Do not submit a real account.”

Support must not request passwords, tokens, private keys, raw `.ex5`/`.set` files outside the approved upload flow, or remote access to a trader's personal device.

## 12. Daily/shift operational checks

- Review active/running/quarantined/degraded deployments and any state exceeding its expected dwell time.
- Verify no real/unknown/contest mode observation, public object, invalid/replayed command, cross-tenant anomaly, or secret detector alert.
- Check heartbeat/snapshot/risk age, safety-action confirmation, outbox/queue lag, DB/Redis/storage/key/scanner/push health, backup freshness, and audit export integrity.
- Check host agent/image/certificate/EDR/time/disk/capacity status and drain before threshold breach.
- Review privileged access/key/credential/artifact lease anomalies and open risk/security/support incidents.
- Record the check, anomalies, owner, and next action without secrets.

## 13. Runbook validation and change control

- Each procedure has an owner, reviewer, last drill date, applicable versions, expected duration, exact protected automation/commands once available, rollback, and evidence location.
- Someone other than the author executes each critical procedure in a production-like demo environment before release and at the approved recurring interval.
- Runbook changes follow review and release control; emergency edits are reviewed retrospectively and do not override repository rules.
- After any incident/drill, update assumptions, threat model, tests, alerts, checklist, and milestones as required.
- No runbook step authorizes live accounts, guaranteed claims, reverse engineering, DLL support, secret logging, unsigned commands, or silent resume.
