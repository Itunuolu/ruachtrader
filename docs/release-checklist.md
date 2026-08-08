# RuachTrader MVP Release Checklist

**Release type:** Controlled MT5 demo-only pilot  
**Rule:** Any unchecked release blocker stops the release; no item authorizes live trading

## 1. Release record

- [ ] Release version, Git revision, build IDs, date/time, and change owner recorded.
- [ ] Approved scope/milestone and linked change summary recorded.
- [ ] Android, dashboard, API/workers, database schema, terminal-agent, Windows image, MT5 build, and contract versions recorded.
- [ ] Approved broker/demo-server list, pilot-user allowlist, host pool, capacity, region, and rollout window recorded.
- [ ] Rollback owner, incident commander, on-call contacts, communications owner, and stop criteria confirmed.
- [ ] All exceptions include owner, expiry, compensating control, evidence, and explicit risk acceptance; no exception weakens permanent repository rules.

## 2. Product and scope

- [ ] Release implements only approved milestone requirements in [product-requirements.md](./product-requirements.md) and [mvp-milestones.md](./mvp-milestones.md).
- [ ] One active bound device/account/EA/deployment per trader, one active tenant deployment per Windows host, and global uniqueness of an active broker/server/login identity are enforced; chart symbol/timeframe is labeled attachment metadata, not confinement.
- [ ] All supported flows, states, commands, roles, failures, and recoveries match the approved documentation.
- [ ] Android/admin UX distinguishes request accepted, delivered, executing, confirmed success, partial failure, failure, and stale/unknown state.
- [ ] Stop explicitly states it does not close positions; terminate explicitly states positions may remain; close-all warns about rejection/partial execution/slippage/disconnection.
- [ ] All product, UI, support, pilot, and store wording avoids guaranteed profitability, loss caps, guaranteed close/stop, or investment-advice claims.
- [ ] Supervisory-risk warning explicitly states no guaranteed pre-trade interception for an arbitrary compiled EA.
- [ ] No live/multiple-account/DLL/`.mq5` compilation/decompilation/marketplace/backtest/out-of-scope capability is present or feature-flag reachable.

## 3. Decisions, legal, privacy, and providers

- [ ] Supported broker/MT5 licensing and unattended-operation terms approved.
- [ ] Matching assigned-terminal and genuinely independent demo/account-mode attestation is validated for every immutable broker/server/build/profile; neither source can self-attest as the other.
- [ ] Jurisdiction, privacy notice, terms, risk disclosure, data residency, retention/deletion, legal hold, and incident-notification obligations approved.
- [ ] Key manager/PKI, storage, scanner, multimodal AI, push, hosting, observability, and backup providers approved with owners and outage procedures.
- [ ] RPO/RTO/SLO, external restore epoch, risk formula/baseline/pending semantics, account-wide cadence/staleness, command lease/fence/expiry, fixed host capacity `1`, device proof/recovery, and support safety authority approved.
- [ ] Data inventory and processor/subprocessor records contain no unsupported data collection.

## 4. Source, dependencies, build, and provenance

- [ ] Working tree and release branch are clean, reviewed, protected, and traceable to the release record.
- [ ] Frozen/locked dependency installation succeeds from trusted registries; SBOM and license report generated.
- [ ] Dependency/container/OS/mobile/agent vulnerability review complete; Critical/High issues remediated and retested or release blocked.
- [ ] Every major dependency has documented purpose, owner, security/operational impact, and existing-stack rationale.
- [ ] Secret scan covers source, history as required, images, bundles, maps, fixtures, generated clients, CI logs, and release artifacts.
- [ ] Android and terminal-agent artifacts are signed by protected release identities; signatures/hashes/provenance verify independently.
- [ ] Reproducibility or independent artifact/source correspondence check completed as approved.
- [ ] CI/release identities are least privilege, short-lived, environment-scoped, and cannot expose production secrets to untrusted jobs.
- [ ] Exact build/test/operation commands and working directories are current in `AGENTS.md` and the runbook.

## 5. Automated and manual verification

- [ ] Formatting, linting, strict TypeScript, Flutter analysis, Python static checks, Prisma/schema, and Docker/infrastructure validation pass.
- [ ] Jest, Pytest, Flutter, Playwright, contract, integration, and end-to-end suites pass for the exact revision.
- [ ] Every important deployment/command state transition and invalid transition has success/rejection/retry/concurrency coverage.
- [ ] Every endpoint/resource has unauthenticated, wrong-role, cross-user, owner/assigned-agent, revoked/disabled, and stale-version coverage as applicable.
- [ ] Decimal/financial policy golden/property/boundary/unit/currency/timezone cases pass with no silent rounding.
- [ ] Load/soak/capacity tests meet approved objectives; safety queues and independently supervised host guards retain capacity under stress.
- [ ] Flaky/waived tests reviewed; no critical demo/auth/ownership/secret/command/isolation/risk/audit/recovery test is waived.
- [ ] Test evidence contains no real credentials, real endpoint access, user data, or artifact content.

## 6. Identity, authorization, and API

- [ ] Password hashing, verification/reset expiry/one-use, rate limits, account lock/disable, and non-enumerating errors verified.
- [ ] Access-token lifetime, rotating refresh family, reuse revocation, logout/logout-all, and session/device revocation verified.
- [ ] Central sensitive-action route inventory enforces one-use hardware-backed proof bound to exact request plus recent authentication; lost-device recovery revokes old keys/sessions and blocks trading-sensitive actions through rebinding/cooling-off.
- [ ] Device hardware-backed key/attestation policy and one-active replacement flow verified on supported Android versions.
- [ ] Staff phishing-resistant MFA, recent-auth, field/action restrictions, session/CSRF policy, and privileged-access audit verified.
- [ ] Public endpoint allowlist matches [api-specification.md](./api-specification.md); all others require auth plus ownership/assignment.
- [ ] API version/schema/error/pagination/ETag/idempotency contracts are compatible with released clients; no silent contract change.
- [ ] Rate limits include a protected authenticated emergency lane and cannot be bypassed through alternate routes.

## 7. Demo account and secrets

- [ ] Real, contest, unknown, stale, mismatched server/login, and spoofed mode tests reject or quarantine before automated operation.
- [ ] Test/staging/pilot network/configuration cannot route to unapproved real endpoints.
- [ ] Broker credential authenticated envelope encryption, associated data, wrapped key, role policy, rotation/recovery, and key-use audit verified.
- [ ] API/database/cache/queue/storage/backups/logs/traces/audit/errors/screenshots/crash reports contain no plaintext broker password/token/key/signed URL.
- [ ] Credential leases are one-use, expiring, purpose/instance/account/credential/immutable-server/control-epoch bound; verification and execution purposes are separate.
- [ ] MT5 credential saving is disabled; private encrypted profile/volume, crash-dump/pagefile policy, reusable residue, volume-key destruction, and cleanup are verified for every exact build.
- [ ] Broker server records are immutable versions pinned to accounts/deployments/egress; concurrent cross-tenant external-account reuse is rejected without enumeration.
- [ ] Key, certificate, token, and provider-secret rotation/revocation drills passed; break-glass use is two-person and audited.

## 8. Artifacts and object storage

- [ ] Buckets/objects are private, encrypted, versioned, tenant-isolated, access-logged, lifecycle-managed, and non-listable by clients/agents.
- [ ] Upload policy accepts only one `.ex5` and optional `.set` within approved limits and rejects `.mq5`, DLL, archive, extra, misleading, truncated, oversized, or changed files.
- [ ] Server/object/agent SHA-256 and exact version binding agree; time-of-check/time-of-use swap tests fail safely.
- [ ] Separate observable-policy, malware, and isolated MT5 compatibility gates pass for the exact hash/build/profile; self-contained eligibility excludes Market/account activation, DLL, WebRequest, companion/custom-indicator/extra-file dependencies.
- [ ] Product/security wording does not claim that scans or compatibility prove benign behavior, symbol confinement, runtime DLL absence, or risk safety.
- [ ] Scanner identity/result/object/hash/engine binding, outage/error/replay/spoof behavior, and definition freshness pass; uncertainty never becomes clean.
- [ ] Temporary upload/download URLs are short-lived, exact-object/method/purpose/target bound and absent from logs/audit/analytics.
- [ ] No compile, execute-during-scan, decompile, disassemble, strategy inspection, or DLL support path exists.
- [ ] Orphan/rejected/replaced/terminated artifact cleanup and legal-hold behavior verified without broad client-derived deletion.

## 8a. AI chart scanner

- [ ] PNG/JPEG extension, declared MIME/size, actual signature/size, dimension, pixel-count,
      malformed-header, misleading-file, and oversized cases pass.
- [ ] Create/list/read/analyze routes require a trader session and return uniform not-found
      behavior for absent and cross-user chart IDs.
- [ ] Object keys are server-generated under the owner prefix; signed URLs, image bytes,
      provider keys, prompts, and raw provider errors are absent from logs/audit/results.
- [ ] Provider requests use the approved model, bounded timeout, strict
      `RT-CHART-ANALYSIS-1` output, and provider response storage disabled.
- [ ] The Google Gemini project has billing enabled, its data-use terms and residency are
      approved, Gemini API logging is disabled, and every `generateContent` request sends
      `store: false`; unpaid quota has never received a private user chart.
- [ ] Non-chart, illegible, ambiguous, refusal, timeout, invalid-schema, authentication,
      quota, and outage cases fail safely; non-chart input becomes low-confidence `WAIT`.
- [ ] Static and runtime checks prove chart results cannot create deployment, terminal, EA,
      broker, risk, order, position, or command effects.
- [ ] Flutter shows confidence, evidence, limitations, demo-only wording, and recent
      owner-only results without implying advice or guaranteed profitability.

## 9. Commands, terminal agent, and Windows isolation

- [ ] All twelve commands use fixed `RT-CMD-1` schema/cross-language vectors and are signature/target/version/control-epoch/safety-epoch/claim-lease/fence/nonce/expiry bound, stable-intent idempotent across sessions, and audit-linked.
- [ ] Invalid signature/key/target/schema/digest/time/nonce/version/state/assignment/replay cases cause no effect and alert appropriately.
- [ ] Transactions/outbox/inbox preserve one durable intent; broker dispatch has durable effect intent; timeouts enter `OUTCOME_UNKNOWN`/`RECONCILING` and never auto-resubmit or claim exactly-once execution.
- [ ] Non-admin outbound-mTLS Python agent is separated from narrow authenticated privileged host-control/safety IPC; both identities/results/journals are protected and no shell/path/URL/config primitive exists.
- [ ] Each exclusively assigned host uses a loaded non-interactive profile, hidden desktop/window station, private encrypted volume outside shared install paths, no-breakaway kill-on-close job, pinned egress, DLL off, and exact manifest.
- [ ] Second-tenant allocation, IPC/privilege bypass, path/reparse, resource exhaustion, reboot, disk/time/certificate fault, Python-agent/safety-service/MT5 crash, and cleanup failure tests pass safely.
- [ ] Provision ends zero-pending `STOPPED` with automation off and matching dual demo/account-mode evidence; restart/recovery never silently resumes.
- [ ] Start/stop/restart/enable/disable/cancel-pending/close/collect/terminate postconditions use safety fencing, account-mode/stable position identity, and account-wide broker reconciliation; partial/unknown results remain explicit.
- [ ] M6 trade-affecting routes remained unreachable until the complete M7 telemetry/risk/safety activation gate passed for every approved profile.
- [ ] Agent/image update, staged drain, rollback, host quarantine/rebuild, certificate rotation/revocation, and instance cleanup procedures passed.

## 10. Telemetry, risk, alerts, and audit

- [ ] Heartbeats/snapshots are assignment-bound, signed, sequenced, freshness/clock/schema validated, Decimal-preserving, and bounded.
- [ ] Missing/stale/invalid monitoring or Python-agent loss triggers independent local plus cloud safety-epoch advance, fence, disable, pending cancellation, stop/quarantine within the measured window; host compromise is not reported as locally contained.
- [ ] Account-wide all-symbol positions/pending/deal revisions, stable/mutable identifiers, netting/hedging/FIFO/execution modes, and all risk formula/baseline/high-water/deposit/withdrawal/correction/pending semantics are approved and tested.
- [ ] Breach creates one incident and fenced disable/cancel/stop action with audit/alert; optional close-all cancels pending first and produces stable-identifier reconciled outcomes.
- [ ] UI/alerts distinguish automation disabled, EA stopped, deployment quarantined, positions open, and all positions confirmed closed.
- [ ] In-app/push notifications are redacted, deduplicated, ownership-reauthorized, and not a dependency for safety action.
- [ ] Every sensitive success/failure produces actor/action/target/outcome/time/correlation audit without secret-bearing metadata.
- [ ] Application identities cannot update/delete audit; integrity export/object lock/monitoring and privileged audit access verified.

## 11. Infrastructure, observability, backup, and recovery

- [ ] Production databases, Redis, object storage, key services, scanners, and host control endpoints have no unintended public exposure.
- [ ] Network policies/default-deny egress, TLS/mTLS, firewall, EDR, patch/image baselines, disk encryption, time sync, and admin access controls verified.
- [ ] Configuration validation rejects missing/unsafe/unknown production values; production does not inherit local/test defaults.
- [ ] Logs/metrics/traces/dashboards use safe IDs and redaction, bounded cardinality/retention, and protected access.
- [ ] Alerts for dual attestation/account-mode divergence, global account collision, pending exposure, stale account-wide risk, unknown outcomes, command signature/replay/epoch/fence anomalies, queue lag, host safety/isolation, credential residue/key/cert use, artifact-gate/storage/DB/Redis/provider failure are tested.
- [ ] PostgreSQL, object/version metadata, configuration, key/certificate metadata, and audit backup/restore meet approved RPO/RTO with integrity checks.
- [ ] Redis loss recovers from authoritative database/outbox; it is not restored as lifecycle truth.
- [ ] A monotonic control-plane epoch outside restore scope advances before restored services are reachable; old commands/leases are rejected, agents re-enroll, effect intents and account-wide exposure reconcile, and no direct `RUNNING` transition exists.
- [ ] Runbook procedures and exact commands were executed by someone other than the author in a production-like drill.

## 12. Security and operational game days

- [ ] Control-plane/API/worker outage and network partition.
- [ ] PostgreSQL failover/restore and Redis total loss.
- [ ] Object storage, scanner, push, key manager, and signing service outage.
- [ ] Python-agent, independent safety-service, host, and MT5 crash/reboot/disconnect plus broker outage.
- [ ] Monitoring staleness/evaluator failure and rapid risk breach.
- [ ] Real/unknown account-mode change simulation.
- [ ] Forged/replayed/session-changed duplicate command, claim/safety/start race, unknown broker outcome, stale restore epoch, and signer/certificate compromise simulation.
- [ ] Host/EA isolation compromise and artifact malware/hash mismatch.
- [ ] Broker credential/log exposure and user/session/device compromise.
- [ ] Partial/unknown pending-order cancellation and close-all with remaining exposure and unavailable broker.
- [ ] Global start freeze/emergency shutdown, rollback, and controlled recovery to `STOPPED`.

For each drill, trigger, timestamps, detected alerts, decisions, command IDs, measured containment/recovery, data loss, communication, gaps, and corrective owners are recorded without secrets.

## 13. Rollout and rollback

- [ ] Database migration is backward-compatible for rollout order, tested on production-like size, backed up, and has a safe rollback/roll-forward plan.
- [ ] API/workers/Android/admin/agent compatibility window and minimum versions are enforced.
- [ ] Hosts are drained and agent/image release canary is verified before pool expansion.
- [ ] Pilot rollout uses bounded canary users/hosts and explicit health/error/safety thresholds for pause/rollback.
- [ ] Rollback never restores an older component that accepts newer unsafe/unknown command/schema/key behavior.
- [ ] Rollback/start recovery places deployments in or confirms `STOPPED`; no automatic resumption.
- [ ] Global start/enable/provision freeze and certificate/key revocation paths are ready and tested.
- [ ] `CLOSE_ALL` is not a default rollback action; it requires explicit authorized incident/user policy and remains best effort.

## 14. Final approval and release

- [ ] Product owner: approved scope, UX truth, demo/risk/profitability wording.
- [ ] Principal engineering/architecture: approved system integrity, compatibility, migrations, and remaining technical risk.
- [ ] Security: approved threat coverage, isolation, cryptography, authz, secrets, findings, and risk acceptances.
- [ ] QA: approved complete evidence and no critical waived/flaky gaps.
- [ ] Operations/SRE: approved capacity, observability, access, runbooks, restore, rollback, and on-call readiness.
- [ ] Support: approved redacted tooling, escalation, known issues, and user communication.
- [ ] Legal/privacy/compliance: approved terms, disclosure, privacy, residency, retention, providers, and demo-only pilot.
- [ ] Release manager confirms all blockers checked, evidence immutable/accessible, canary/rollback active, and release record signed.

## 15. Immediate post-release watch

- [ ] Observe canary authentication/device/session, account mode, upload/scan, provisioning, command, heartbeat/snapshot, risk, alert, host, queue/outbox, DB/key/storage, and error indicators.
- [ ] Confirm no real/unknown account attempt was accepted and no artifact/object became public.
- [ ] Confirm no secret sentinel or suspicious credential/signing/certificate use appears.
- [ ] Confirm safety-action latency/freshness remains within approved bounds.
- [ ] Expand pilot only after the predeclared observation window and approval; otherwise freeze new starts, contain, rollback, and follow the runbook.
