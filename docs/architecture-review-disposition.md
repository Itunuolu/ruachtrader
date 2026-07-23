# Independent Architecture Review Disposition

**Review scope:** RuachTrader planning baseline reviewed as principal architect, Windows automation engineer, MetaTrader engineer, and security engineer  
**Disposition scope:** Every Critical and High item from the independent review  
**Decision:** All 19 Critical/High items are valid and accepted. No Critical/High item is rejected.  
**Implementation status:** Planning contracts corrected; no application code implemented

This record preserves the review finding that drove each correction. “Resolved in planning” means the design now contains an explicit decision, contract, release gate, and test/operational evidence requirement. It does not mean the future implementation has passed that gate.

## C-01 — Assigned terminal agent could self-attest demo-only status

- **Severity:** Critical
- **Disposition:** Accepted
- **Review evidence:** The baseline relied on positive MT5 metadata reported by the same assigned agent/terminal that executes the EA; a compromised host could report `DEMO` while operating a different account or server.
- **Reason:** Demo-only is the foundational safety boundary and cannot rely on a single executor-controlled observation.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md), [operational-runbook.md](./operational-runbook.md)
- **Resulting design decision:** Every verification/provision/start/reconnect requires fresh matching attestations from the assigned terminal and a broker API or separately hosted verifier in a different trust and failure domain. A single agent/host cannot issue both sources. Unsupported brokers/builds are ineligible.
- **MVP blocker:** Yes; no broker profile may enter the pilot without independent matching evidence.

## H-01 — MT5 lifecycle-control interface was assumed, not proven

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline deferred selection of the “official/supported MT5 automation interface” while simultaneously specifying attach/detach, enable/disable, login, close, history, and watchdog behavior as available.
- **Reason:** These operations and their semantics vary by terminal build, broker, account mode, and integration method; an architecture cannot promise handlers before adapter conformance exists.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [terminal-agent-design.md](./terminal-agent-design.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Each approved terminal-build/broker/account-mode profile requires a licensed documented adapter and conformance evidence for every required operation. No unreviewed UI automation or binary patching is allowed; an unproven profile is ineligible.
- **MVP blocker:** Yes.

## H-02 — Chart symbol/timeframe was treated as an EA trading boundary

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline described “one EA, one symbol/timeframe” and configuration checks as though attachment metadata could prevent an opaque EA from trading other symbols.
- **Reason:** An arbitrary compiled EA can request any symbol permitted by the broker/account; chart attachment does not enforce trade scope.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Symbol/timeframe are explicitly chart-attachment metadata only. Monitoring, history, pending exposure, risk evaluation, containment, and close-all are account-wide across all symbols. No symbol-confinement claim is permitted.
- **MVP blocker:** Yes; account-wide collection and controls must pass before start is enabled.

## H-03 — Pending orders survived stop, quarantine, close-all, and termination

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline distinguished open positions from stop behavior but did not require pending-order cancellation, allowing an order to trigger after the EA was reported stopped or removed.
- **Reason:** A pending broker order remains active independently of the EA/terminal and can create later exposure.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** `CANCEL_PENDING_ORDERS` is the twelfth command. Stop/quarantine/restart/termination fence and disable the EA and require pending-order cancellation; close-all cancels pending orders before closing positions. Uncertainty prevents `STOPPED`, closed, or `TERMINATED` confirmation.
- **MVP blocker:** Yes.

## H-04 — Upload validation overclaimed what opaque EX5/SET inspection proves

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline used extension/media/scan language that could be read as proving DLL behavior, semantic settings safety, or executable behavior without decompilation.
- **Reason:** Observable structure and malware signatures cannot prove future runtime behavior or dependencies of an opaque EA.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Observable artifact-policy evidence, malware evidence, and isolated compatibility evidence are separate gates. Their APIs/statuses cannot assert benign behavior, DLL/WebRequest absence, symbol confinement, or risk safety. Uncertainty fails closed.
- **MVP blocker:** Yes.

## H-05 — Arbitrary compiled EA compatibility/runtime model was unbounded

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** “Upload your compiled EA” did not exclude Market/account activation, custom indicators, WebRequest, companion binaries/files, build coupling, or other external runtime dependencies.
- **Reason:** Many compiled EAs are not portable or self-contained; accepting them would create unpredictable failures and pressure to weaken containment.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** MVP accepts only self-contained EAs requiring no Market/account activation, DLL, WebRequest, companion executable/library, custom external indicator, or extra file. The exact EA/settings pair must pass an isolated approved-build/broker compatibility profile or become `INCOMPATIBLE`.
- **MVP blocker:** Yes.

## H-06 — Broker configuration drift and MT5 credential residue were insufficiently controlled

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline versioned broker-server data but still modeled mutable records, and it deferred MT5 password-persistence behavior without a complete profile/volume lifecycle.
- **Reason:** In-place server changes can redirect credentials/egress; MT5 may persist reusable login state outside the agent’s transient memory.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Broker-server configurations are immutable version rows pinned to account, deployment, credential AAD, lease, adapter profile, and egress. MT5 credential saving is disabled; the loaded profile/data is on a private per-instance encrypted volume with dump/residue tests and cryptographic destruction. Unexplained reusable residue makes a build ineligible.
- **MVP blocker:** Yes.

## H-07 — Non-admin agent was assigned privileged Windows operations

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline called the Python service non-admin while making it create/delete users, profiles, ACLs, firewall rules, job limits, and terminal processes.
- **Reason:** Those rights either cannot be performed reliably by the claimed identity or would force the network-facing agent to be overprivileged.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [terminal-agent-design.md](./terminal-agent-design.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** The outbound Python agent remains non-admin. A separate minimal privileged host-control service exposes authenticated manifest-bound fixed operations for profile/desktop/job/volume/firewall/lifecycle/safety only and accepts no shell, arbitrary process, path, URL, or command input.
- **MVP blocker:** Yes.

## H-08 — Multi-tenant Windows terminal isolation was too weak for opaque EAs

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline permitted multiple isolated instances on one host after future tests, while sharing a Windows kernel, installation locations, privileged supervisor, and attack surface.
- **Reason:** A hostile compiled EA or terminal escape would create cross-tenant exposure; the proposed per-user directory boundary was not a strong tenant boundary.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** MVP hard-enforces one active tenant deployment per Windows VM/host. MT5 uses a loaded non-interactive profile, hidden desktop/window station, private encrypted volume outside shared installation paths, no-breakaway kill-on-close job, application control, and pinned egress. Multi-tenant host density is post-MVP and requires a new threat model.
- **MVP blocker:** Yes.

## H-09 — The same external broker account could be registered by multiple tenants

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline enforced one account per trader but did not enforce global uniqueness of the external broker/server/login identity.
- **Reason:** Two RuachTrader tenants could control or observe the same account, defeating tenant isolation and making commands/risk attribution unsafe.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [user-flows.md](./user-flows.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** A keyed normalized digest of `(broker, immutable server configuration, login)` has a global active uniqueness constraint. Admission is transactional and conflicts are non-enumerating.
- **MVP blocker:** Yes.

## H-10 — Agent identity and telemetry shared one trust domain

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** A compromised terminal agent certificate/process could both execute commands and forge the health/demo/risk telemetry used to authorize further execution.
- **Reason:** Signing messages does not make a compromised signer truthful.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [terminal-agent-design.md](./terminal-agent-design.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md), [operational-runbook.md](./operational-runbook.md)
- **Resulting design decision:** The assigned agent remains authenticated but not independently authoritative for demo status or safety health. Independent demo verification and a separately supervised local safety process provide distinct evidence. Host compromise is explicitly outside the local guarantee and triggers quarantine plus broker/operator reconciliation.
- **MVP blocker:** Yes.

## H-11 — Same-process watchdog could die while MT5 continued trading

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline component diagram placed the watchdog under the same Python service supervisor, so agent death could remove both control and containment while the terminal survived.
- **Reason:** A fail-safe must not share the precise failure mode it is intended to contain.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** The privileged safety guard is separately supervised, owns the job handle and safety epoch, and can fence/disable/cancel pending orders/close the job after cloud or Python-agent loss. If that behavior is unproven for a build, the profile is ineligible.
- **MVP blocker:** Yes.

## H-12 — Idempotency incorrectly implied exactly-once broker effects

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** Baseline wording such as “one effect per key” did not address timeout after broker acceptance; idempotency was scoped to actor/session; and an atomic claim lacked a bounded claim lease/monotonic execution fence.
- **Reason:** Neither HTTP/queue deduplication nor a transient session identity makes an external effect exactly once, and an expired claimant must be fenced after work is reclaimed.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Stable actor/deployment/type idempotency excludes session/token IDs. Agent claims use a bounded lease and monotonic execution fence checked with epochs before effect. The API guarantees one durable intent, not exactly-once execution; ambiguous broker dispatch becomes `OUTCOME_UNKNOWN`/`RECONCILING` and is never automatically resubmitted without evidence of non-execution or explicit safe authorization.
- **MVP blocker:** Yes.

## H-13 — Start/enable could race stop, quarantine, or close-all

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** Priority and per-instance mutex wording did not prevent an already claimed start/enable handler from completing after a newer safety command; close-all also did not first stop new EA orders.
- **Reason:** Queue priority cannot revoke an in-flight effect and a mutex alone does not express which concurrent intent wins.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md), [operational-runbook.md](./operational-runbook.md)
- **Resulting design decision:** Safety admission atomically advances `safetyEpoch`; every effect checks the signed epoch and execution fence immediately before acting. Older start/enable work is invalid. Close-all advances the epoch, fences/disables the EA, cancels pending orders, then closes positions.
- **MVP blocker:** Yes.

## H-14 — Position ticket/account-mode semantics were unsafe

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** `CLOSE_POSITION` targeted only an MT5 position ticket and optional volume, without stable position identity, expected snapshot fingerprint, or netting/hedging/FIFO semantics.
- **Reason:** MT5 position tickets can change and account modes change close behavior; stale/ticket-only targeting can close the wrong or changed exposure.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Positions store the stable broker position identifier separately from mutable ticket evidence. Close requires identifier plus expected snapshot/version/symbol/side/volume fingerprint and an approved netting/hedging/FIFO/execution profile; success is reconciled against fresh state.
- **MVP blocker:** Yes.

## H-15 — Risk/deal model lacked complete, deterministic semantics

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline named some policy fields but left baseline/high-water reset, deposits/withdrawals, deal corrections, pending exposure, and account-wide calculations under-specified; deal uniqueness also conflicted with correction append behavior.
- **Reason:** Ambiguous formulas and correction semantics can miss or falsely trigger safety action and cannot be tested consistently.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** Risk policies pin a formula-semantics version covering realized/unrealized P&L, fees/swaps, baseline/high-water reset, deposits/withdrawals, timezone, pending count/latent volume, and revisioned deal corrections. Corrections append/supersede and deterministically recompute affected windows without double-counting.
- **MVP blocker:** Yes.

## H-16 — Sensitive mobile routes had inconsistent device proof/recent authentication

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** Endpoint tables inconsistently required owner, device proof, or recent auth for credential verification, uploads, configuration, risk changes, and control actions.
- **Reason:** Per-route ad hoc controls create omission risk, and a stolen bearer/session could perform high-impact actions.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [api-specification.md](./api-specification.md), [user-flows.md](./user-flows.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** A centralized sensitive-action catalog requires an active device-bound session, one-use challenge, hardware-backed signature over the exact request and stable identities, and action-specific recent authentication. Lost-device recovery revokes prior keys/sessions and blocks sensitive trading until rebinding/cooling-off completes.
- **MVP blocker:** Yes.

## H-17 — Remote trading controls were scheduled before risk/telemetry safeguards

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** M6 enabled start/close/control behavior while M7 delivered snapshots, risk evaluation, and fail-safe monitoring afterward.
- **Reason:** The system could become capable of trading before the controls required to supervise and stop it existed.
- **Documents changed:** [mvp-milestones.md](./mvp-milestones.md), [product-requirements.md](./product-requirements.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** M6 implements signed command mechanics only in simulator/automation-disabled verification mode. Public trade-affecting routes remain feature-disabled and unreachable until M7 account-wide telemetry, risk formulas, pending handling, dual attestation, and independent safety evidence pass as one activation gate for every profile.
- **MVP blocker:** Yes.

## H-18 — Backup restore could revive stale signed authority and commands

- **Severity:** High
- **Disposition:** Accepted
- **Review evidence:** The baseline required reconciliation after restore but had no non-restored monotonic authority to distinguish old database commands, assignments, leases, and generations from current control.
- **Reason:** A valid old signature remains cryptographically valid after restoring an older database unless agents have a separate freshness/fencing authority.
- **Documents changed:** [product-requirements.md](./product-requirements.md), [architecture.md](./architecture.md), [data-model.md](./data-model.md), [api-specification.md](./api-specification.md), [terminal-agent-design.md](./terminal-agent-design.md), [user-flows.md](./user-flows.md), [operational-runbook.md](./operational-runbook.md), [security-threat-model.md](./security-threat-model.md), [mvp-milestones.md](./mvp-milestones.md), [testing-strategy.md](./testing-strategy.md), [release-checklist.md](./release-checklist.md)
- **Resulting design decision:** A monotonic control-plane epoch is held in a key-manager/PKI authority outside database backup/restore scope. It advances before restored services are reachable; agents reject lower epochs, re-enroll, reconcile broker-effect intents/exposure, reach zero-pending `STOPPED`, and require explicit start.
- **MVP blocker:** Yes.

## Approval consequence

The corrected planning baseline is not approval to implement or release trading behavior. M0 remains incomplete until owners approve these decisions and named prerequisites. Every item above remains a release blocker until its implementation, negative/race/failure tests, Windows/MT5 compatibility evidence, and operational drills satisfy the referenced documents.
