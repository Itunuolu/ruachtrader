# RuachTrader MVP Testing Strategy

**Status:** Draft verification strategy  
**Core rule:** No real trading account or real-money endpoint in development, CI, automated testing, or release drills

## 1. Objectives and assumptions

Testing must provide evidence that RuachTrader is functionally correct, tenant-isolated, demo-only, replay-safe, financially precise, operationally recoverable, and honest about asynchronous/risk outcomes.

Shared assumptions A-01 through A-30 in [product-requirements.md](./product-requirements.md) apply. Testing-specific assumptions:

- **TS-A-01:** Most deterministic tests use a broker/MT5 simulator that models success, rejection, delay, partial completion, mode changes, gaps, and disconnection.
- **TS-A-02:** Exact Windows/MT5 compatibility tests use dedicated isolated demo accounts only, with zero real funds and approved broker endpoints.
- **TS-A-03:** Test EAs are precompiled, harmless, internally controlled `.ex5` fixtures stored through the same private/scan path. The platform does not compile uploaded `.mq5`; CI contains no user-EA compilation path.
- **TS-A-04:** Network policy denies known/unknown production-real broker destinations. Approved demo endpoints are explicit; a test fails if destination classification is missing.
- **TS-A-05:** Every external provider has a deterministic test double and a controlled staging integration test. Provider test credentials are isolated and short-lived.
- **TS-A-06:** Coverage percentage is a diagnostic, not acceptance by itself. Critical invariants require direct positive, negative, race, retry, and failure evidence.
- **TS-A-07:** Exact commands are added to root `AGENTS.md` in Milestone 1 after workspace/package decisions. This document does not invent them.

## 2. Quality risks in priority order

1. Real/unknown account is connected or automated trading enabled.
2. Cross-tenant or unassigned-agent resource access.
3. Broker credentials, tokens, keys, signed URLs, or artifact content leak.
4. Forged, expired, replayed, changed, misdirected, or duplicate command has an effect.
5. Deployment/command state diverges under concurrent requests, queue retries, process crashes, or restore.
6. Opaque EA escapes terminal isolation, loads DLLs, gains unrestricted egress, or affects another instance.
7. Artifact is public, swapped after scan, wrong hash/version, unscanned, oversized, unsupported, or executed during validation.
8. Decimal/units/freshness defect misses a risk breach or misstates balance/exposure/closure.
9. Monitoring failure does not stop/quarantine locally and centrally.
10. UI/API reports success before confirmed MT5/broker outcome.
11. Audit evidence is missing, mutable, unattributed, or secret-bearing.
12. Recovery silently resumes trading or loses authoritative state.

## 3. Test layers and tool ownership

| Layer | Primary tools | Scope |
| --- | --- | --- |
| Static/configuration | TypeScript strict compiler, Flutter analyzer, Python type/lint tooling selected in M1, Prisma validation, Compose validation | Type/config/schema errors, forbidden patterns, dependency/secret policy |
| Unit/property | Jest, Pytest, Flutter tests | Domain guards, Decimal formulas, canonical signing, validators, redaction, UI state models |
| Database/component integration | Jest + PostgreSQL/Prisma, Redis/BullMQ, local S3/scanner/key doubles | Transactions, constraints, outbox/inbox, storage policy, retries, migrations |
| API/contract | Jest + generated OpenAPI/JSON Schema tests | Request/response/error/auth/version compatibility and agent envelopes |
| Web E2E | Playwright | Admin/support authentication, field restrictions, broker/host/safety workflows |
| Android UI/integration | Flutter widget/integration tests | Registration, device binding, upload, risk disclosure, controls, stale/failure UX |
| Windows agent | Pytest plus approved Windows/MT5 lab harness | Command verification, local journal, isolation, fail-safe, cleanup, exact build behavior |
| System E2E | Orchestrated staging suite using only demo/simulator dependencies | Full trader/control-plane/agent lifecycle |
| Security/abuse | DAST where appropriate, dependency/secret/container scanning, targeted authorization/crypto/parser/adversarial tests | Threat-model attack stories and negative boundaries |
| Reliability/performance | Load, soak, fault injection, backup/restore and game days with tools approved in M1 | SLO/capacity, backpressure, safety priority, RPO/RTO, recovery |

No single layer substitutes for another. Mock-only tests cannot approve MT5 behavior; staging-only tests cannot replace deterministic transition and authorization suites.

## 4. Test environments and data safety

| Environment | Permitted dependencies | Prohibited |
| --- | --- | --- |
| Developer local | Docker Compose test DB/Redis/private S3/scanner/key/broker doubles | Real credentials, public storage, real broker endpoints, shared production data |
| CI | Ephemeral isolated services and simulators; synthetic secrets | Any external MT5 account unless a separately protected demo integration job; production network/secrets |
| Windows integration lab | Approved hardened image, exact MT5 builds, dedicated demo accounts, private test control plane | Real/contest account; interactive manual trading; reusable production identity |
| Staging | Production-like private services, approved demo brokers/hosts, synthetic pilot users | Production data/keys, real-money endpoints, unapproved broker/server |
| Production demo pilot | Approved demo users/brokers/hosts only | Live accounts and experimental tests without change approval |

Every environment has unique keys, certificates, buckets, databases, queues, push project, host identities, and broker demo accounts. Backups cannot cross environments. Test cleanup uses exact IDs/paths and verifies the target before deletion.

## 5. Test data and fixtures

- Use synthetic emails, device keys, account identifiers, credentials, financial data, positions, orders, deals, and notifications.
- Secret sentinels are distinctive test-only values used to assert absence from logs, traces, audit, queue payloads, errors, snapshots, screenshots, crash dumps, and exports.
- Artifact corpus includes harmless `.ex5`, optional `.set`, malware-test signature where safely supported, renamed/mismatched files, `.mq5`, DLL, archives, empty/truncated/oversized files, altered object versions, Unicode names, and scanner-error evidence. Do not reverse engineer fixture EAs.
- Broker/MT5 simulators cover independent/assigned attestation divergence, demo/real/contest/unknown modes, immutable server drift, netting/hedging/FIFO/execution modes, mutable position tickets with stable identifiers, pending-order survival, corrected history, timeout after dispatch, market close, slippage, reject, partial close, and disconnect.
- Financial generators cover exact boundary equality, many decimal scales, negative/zero, large values, currency mismatch, percent-vs-ratio mistakes, volume steps, fees/swaps, day boundaries, and DST display concerns while authoritative UTC remains stable.
- Fixtures never embed source-controlled secrets or live tokens. Generated secrets are short-lived and destroyed with the environment.

## 6. Deployment state-machine verification

For every allowed transition in [data-model.md](./data-model.md), test:

- valid owner/role, expected version, state-specific evidence, event/audit/outbox atomicity, returned contract, and replay result;
- dependency failure before/after each durable step;
- duplicate message/request and worker crash at transaction/publish/result boundaries;
- stale optimistic version and two concurrent conflicting commands;
- absence of partial state when transaction rolls back;
- safe user-visible reason and no secret-bearing diagnostic.

For every source state, attempt every disallowed destination and assert no state/event/command effect. Mandatory races include:

- two deployment/upload/account/device creates against the one-active constraint;
- start/enable versus safety-epoch stop, cancel-pending, close-all, restart, quarantine, risk breach, credential rotation, and termination;
- provisioning retry after agent timeout with old instance still possibly alive;
- stop/cancel/close result arriving after claim lease, command expiry, higher execution fence, or newer safety epoch;
- risk snapshot and policy replacement crossing in flight;
- host reassignment versus late message from prior generation;
- termination versus artifact/credential lease issuance.

`TERMINATED` is final. `QUARANTINED`, `DEGRADED`, and recovery paths can never transition directly to `RUNNING`.

## 7. Command state-machine and cryptographic tests

Each of the twelve command types must cover:

- allowed/disallowed deployment states and actor roles;
- exact `RT-CMD-1` golden/rejection vectors across TypeScript/Python, Unicode normalization, duplicate keys, decimal/timestamp/UUID normalization, and domain separation;
- correct signature and failures for altered type, payload, target, version, actor-context digest, nonce, issued/not-before/expiry, or signature bytes;
- unknown/revoked/rotated key, unsupported algorithm/schema, clock skew, oversized payload, duplicate JSON keys, and parser ambiguity;
- stable idempotency duplicate across refresh/relogin/new session, conflict with changed digest, queue redelivery, bounded claim-lease expiry, execution-fence handoff, agent reboot/effect-journal recovery, and final-result replay;
- wrong host/instance/deployment assignment and old-generation agent;
- success postcondition versus accepted/called/acknowledged-but-unconfirmed states;
- control-plane restore epoch rejection; safety-epoch conflict with already claimed start/enable; priority/starvation resistance; timeout after broker dispatch enters `OUTCOME_UNKNOWN`/`RECONCILING` without automatic resubmit.

Command-specific tests include:

- Start/enable refuses single-source/divergent demo proof, unsupported account mode/adapter, stale account-wide risk/heartbeat/safety guard, blocking incident, wrong compatibility/config/epoch, or already running.
- Stop advances safety epoch, disables/detaches, cancels pending orders, never reports positions closed, and cannot reach `STOPPED` with cancellation uncertainty.
- Restart ends safely `STOPPED` and never auto-resumes after crash/recovery.
- Cancel-pending tests zero/one/many/all-symbol orders, orders created during fencing, rejection/partial/unknown result, and fresh zero-order postcondition.
- Close-position targets stable position identifier plus expected snapshot fingerprint and tests ticket mutation, netting/hedging/FIFO, partial volume, stale snapshot, and non-execution evidence before retry.
- Close-all fences/disables, cancels pending first, then tests zero/one/many positions, rejection, partial/unknown effect, changed exposure, duplicate delivery, market closed, and reconciliation.
- Termination remains incomplete if pending orders are unresolved or any process/profile/desktop/job/volume/identity/data/lease survives.

## 8. Authentication and authorization matrix

Every endpoint/resource family tests at least:

| Case | Expected result |
| --- | --- |
| No/invalid/expired access credential | `401`; no resource metadata/effect |
| Valid wrong role | `403` or uniform hidden response per contract; audited where sensitive |
| Valid same role, different user ID/resource UUID | Uniform `404`; no timing/body existence leak; no effect |
| Owner with revoked/mismatched device/session | Reject and revoke/alert as policy requires |
| Owner without recent auth/device proof on sensitive action | Reject with safe reauthentication requirement |
| Sensitive route omitted from/attempting to bypass central catalog | Contract/route inventory test fails; request is rejected and audited |
| Correct owner/role but stale `If-Match` | `412`; no transition/outbox/audit success event |
| Disabled/locked user or quarantined host | Reject all disallowed actions and leases |
| Support agent | Only redacted fields and approved stop/quarantine action; no start/secret/artifact/risk edit |
| Platform admin | Approved operational action with MFA/reason/audit; never secret view or safety bypass |
| Terminal agent wrong assignment/certificate | Reject even with well-formed signed payload |

Nested resources, list filters, pagination cursors, batch/retry paths, signed URL issuance, exports, notifications/deep links, worker consumers, and error handlers receive the same matrix. UI hiding is never counted as authorization.

## 9. Identity and device tests

- Email normalization/uniqueness without enumeration; password policy/hash upgrade; brute-force/rate-limit and safe lockout.
- Verification/reset challenge randomness, hashing, expiry, one use, concurrent use, and post-reset session revocation.
- Refresh rotation parent/child chain, concurrent refresh, reuse detection, family revocation, device mismatch, logout/logout-all.
- Exact-request challenge proof binding for every sensitive route; one-active device; key replacement; cloned metadata; replay/body/path/method/session substitution; revoked/compromised status; app downgrade policy.
- Lost-device recovery tests non-enumeration, old-key/session revocation, delay/alerts, new-key binding, and trading-sensitive action blocking until recovery policy completes.
- Android secure-storage handling, no token in backup/log/screenshot/analytics, deep-link reauthorization, offline/expired session behavior.
- Staff MFA, CSRF/session protections, privilege changes, session duration, and privileged-action reauthentication.

## 10. Artifact and storage tests

- Bucket/policy tests prove no anonymous/public access and workload roles cannot list/read/write/delete outside purpose/tenant scope.
- Upload leases enforce method, exact object, version intent, size, checksum/type, expiry, one purpose, and no redirect/cross-origin leakage.
- Finalization rejects missing/changed/oversized/truncated object, hash mismatch, wrong upload/user, reused intent, and post-expiry completion.
- Observable-policy, malware, and compatibility callbacks each test independent workload authentication, exact job/object/hash/evidence/build/profile binding, replay/changed payload, timeout/error, and inability of one gate to substitute for another.
- Fixtures cover self-contained eligible EAs and Market/account activation, DLL, WebRequest, companion/custom-indicator/extra-file dependencies. Tests assert no verdict claims benign behavior, symbol confinement, runtime DLL absence, or risk safety.
- Terminal download repeats hash/size verification and rejects URL expiry, redirection, storage substitution, or wrong assignment.
- Lifecycle cleanup handles orphan, rejected, replaced, terminated, retention, deletion retry, storage outage, versioned object, and legal hold without broad prefix deletion.
- Logs/audit/telemetry never include signed URLs, raw keys, EA/settings content, or unsanitized filename path.

## 11. Credential and secret-handling tests

- Envelope algorithm/key/associated-data/version correctness; ciphertext swapping, tag corruption, wrong record/purpose, and wrong key fail closed.
- Database/backup contains only ciphertext/wrapped DEK/mask/digest; API/read/cache/queue contains no plaintext.
- Credential lease enforces assigned host/instance/deployment/account/credential/immutable-server/control-epoch/purpose/expiry/single use; verification/execution purposes are distinct.
- Concurrent account creates prove global keyed `(broker, server-version, login)` uniqueness across tenants with uniform non-enumerating conflicts.
- Key manager outage, permission denial, throttling, rotation overlap, revoked key, backup/recovery, and compromise response never cause plaintext fallback.
- Sentinel scans inspect structured logs, traces, metrics labels, audit, queue dead letters, exception reports, process command lines, test output, screenshots, exports, and MT5/agent local remnants.
- Each supported build has credential saving disabled and is tested for reusable profile/data/registry/cache/pagefile/crash-dump residue on a private encrypted volume; volume-key destruction/cleanup is verified. Unexplained residue blocks release.

## 12. Telemetry, Decimal, and risk tests

- Heartbeat and account-wide snapshot authentication, sequence duplicate/gap/reorder, capture/receive time, clock skew, assignment, dual demo/account mode, all-symbol positions/pending/deal revisions, stable/mutable IDs, and size/cardinality limits.
- Authoritative values use Decimal throughout database/domain/contract; tests fail on implicit binary float or silent rounding.
- Each formula version publishes golden/property cases for daily/drawdown baseline/high-water reset, deposits/withdrawals, realized/unrealized/fees/swaps, timezone, deal corrections, pending count/latent volume, and exact equality.
- Fresh valid below-limit snapshot produces no incident; at/over threshold behavior follows the named comparator exactly.
- One breach under duplicate/concurrent delivery creates one open incident/safety action/audit/notification.
- Missing/invalid/stale snapshot, evaluator crash, queue lag, Redis/API/Python-agent loss, adapter failure, and independent safety-service timeout prove epoch advance, fence, disable, pending cancellation attempt, stop/quarantine within policy; host compromise is escalated rather than marked contained.
- Close-all-on-breach is separately tested and never turns `QUARANTINED`/`CONTAINED` into “all positions closed” without reconciliation.
- UI tests verify freshness labels and the disclosure that monitoring cannot guarantee pre-trade interception or cap loss.

## 13. Windows/MT5 isolation and recovery tests

- Verify non-admin Python agent/terminal and narrow privileged host-control IPC; loaded profile, hidden desktop/window station, private encrypted volume outside shared install paths, no-breakaway kill-on-close job, application control, no inbound port, pinned-server egress, DLL off.
- Prove hard one-active-tenant-per-host allocation under races and rebuild/sanitization before reassignment; attempted second assignment fails before artifact/credential access.
- Attempt payload path traversal, shell metacharacters, arbitrary URL/path/command/config, symlink/junction/reparse attacks, long paths, reserved device names, and TOCTOU swaps.
- Crash Python agent, host-control/safety service, MT5, and host at every phase; verify independent service/job behavior, claim fence, durable effect intent, unknown outcome, and no stale command replay after reboot.
- Confirm safety guard advances epoch, disables, cancels pending, closes the job, and blocks resume on stale control/risk/agent; simulate host compromise and require quarantine/broker escalation rather than false safe confirmation.
- Cleanup checks process, profile, hidden desktop/window station, job, encrypted volume/key, identity, startup entries, residue, firewall, certificates/leases, and exclusive host release.

## 14. API, UI, and browser/mobile security tests

- Strict request validation, injection, SSRF through broker/storage/provider fields, path traversal, unsafe redirects, header confusion, content type, large/nested JSON, pagination abuse, and error redaction.
- Admin dashboard XSS/output encoding, CSRF where relevant, clickjacking/security headers, cache controls, field-level authorization, dependency/client bundle secret checks.
- Android TLS failure, certificate/network error handling, secure storage, exported components/deep links, backup policy, overlay/screenshot treatment for secrets, and stale/offline destructive controls.
- Accessibility tests: critical state not color-only, destructive confirmation readable, stale/partial failure clear, screen-reader labels, and no profitability/risk guarantee wording.
- API compatibility tests detect breaking enum/precision/error/auth changes and verify older supported client behavior.

## 15. Reliability, failure, and recovery matrix

Exercise at minimum:

| Fault | Required verified behavior |
| --- | --- |
| PostgreSQL loss/failover/restore | External epoch advances before exposure; old commands/leases rejected; re-enrollment/effect reconciliation; no direct resume |
| Redis loss/duplicate/delay | Outbox republishes one durable intent; uncertain broker effects are not claimed exactly once or replayed blindly |
| Object storage loss/corruption | No new use; running verified local object unaffected; hash/version checked on recovery |
| Key/signing/PKI outage | No decrypt/sign/lease bypass; existing agents enter bounded safe behavior |
| Artifact gate outage/spoof | Artifact never eligible; recovery reruns the exact independent gate/version/profile |
| Push outage | Safety/event persists; retries deduplicate; no unsafe dependency |
| API/worker/Python-agent outage | Independent safety epoch/fence/disable/cancel/stop; no silent running after recovery |
| Host-control/host/MT5 outage | Job fail-safe or quarantine; pending/exposure outcome unconfirmed; clean recovery to zero-pending `STOPPED` |
| Broker disconnect/reject/mode change | Disable/quarantine; truthful partial/unknown exposure |
| Backup restore | Non-restored control-plane epoch fences stale authority; keys/config/schema/audit compatible; broker effects reconciled |
| Regional/network partition | No split-brain instance assignment or direct resume; exclusivity proven before reprovision |

Recovery tests assert that no path goes directly from uncertain/degraded/quarantined/restored state to `RUNNING`.

## 16. Performance and capacity

- Load model uses expected pilot users plus approved safety margin and separate traffic profiles for reads, telemetry, uploads, commands, risk, and staff search.
- Measure API p50/p95/p99, DB/query/connection behavior, queue/outbox age, command delivery, heartbeat/snapshot freshness, risk action latency, notification lag, and host resource headroom.
- Soak tests detect memory/handle/disk growth, telemetry retention/index pressure, token/lease cleanup, and alert accumulation.
- Burst tests prove safety command and risk queues retain capacity during upload/telemetry/read floods.
- Upload tests stream within limits without API memory amplification.
- Host capacity tests assume exactly one active tenant deployment per host and measure linear scheduling/startup/rebuild cost. Multi-tenant Windows hosting is outside MVP and cannot be enabled by a capacity flag.

Performance targets are service objectives, not broker-execution or loss guarantees.

## 17. CI and release gates

Each change runs the narrowest fast checks plus repository-required gates. Protected release runs all relevant checks. Required categories after scaffolding:

- formatting, linting, strict TypeScript, Flutter analysis, Python static checks;
- Jest/Pytest/Flutter unit and integration tests;
- Prisma schema/migration and database constraint tests;
- OpenAPI/agent schema/compatibility tests;
- Playwright and Flutter integration flows;
- secret, dependency, license, container, IaC/configuration, and artifact provenance scans;
- Windows/MT5 lab suite for agent/terminal changes;
- production-like E2E, fault, load/soak, backup/restore, and game-day gates before pilot.

Flaky tests are quarantined only with an owner, issue, deadline, risk assessment, and replacement signal; critical security/state/risk tests cannot be waived as flaky. Failed required checks block release. Exceptions require documented risk acceptance and cannot waive demo-only, secret, ownership, signature, audit, or fail-safe invariants.

## 18. Test evidence and acceptance

- Test results identify source revision, dependency lock hashes, schema version, environment/image/MT5/agent/app versions, broker demo server, and sanitized correlation IDs.
- Security/failure/recovery evidence is retained under approved access/retention and contains no credentials/artifact contents.
- Every milestone maps its acceptance criteria to test IDs and evidence links; every defect fix adds regression coverage where practical.
- QA signs that test scope is complete; security signs critical threat-model coverage; operations signs drills; product signs user-visible outcome wording.
- A green suite does not authorize live trading. Live accounts remain technically and procedurally prohibited.
