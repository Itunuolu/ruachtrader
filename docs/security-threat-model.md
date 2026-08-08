# RuachTrader Repository Security Threat Model

**Status:** Draft security baseline for the intended MVP; not evidence of implemented controls  
**Scope:** Entire RuachTrader repository and its planned cloud, Android, admin, storage, queue, Windows-agent, MT5, broker, build, and operational surfaces

## Overview

RuachTrader is intended to let an individual trader operate one user-supplied compiled `.ex5` Expert Advisor on one MT5 demo account through an Android-controlled cloud platform. The planned repository will contain a Flutter Android app, Next.js administration dashboard, NestJS API/workers, PostgreSQL/Prisma model, Redis/BullMQ delivery, S3-compatible private artifact storage integration, and a Python Windows terminal agent that controls isolated MT5 desktop instances.

At the time this threat model was authored, the repository contains product/design documentation and no application implementation. Controls described below are mandatory design requirements, not verified mitigations. Future security reviews must inspect implementation and deployment evidence rather than treating this document as proof.

### Security-critical assets and privileges

- Broker login/password material and envelope-encryption metadata.
- Human access/refresh tokens, password-reset tokens, device keys, staff MFA sessions, agent certificates, command-signing keys, storage-signing authority, and key-encryption keys.
- User-supplied `.ex5`/`.set` artifacts, object keys, hashes, scan evidence, and temporary access URLs.
- User-supplied chart images, tenant-scoped chart object keys, structured AI observations,
  provider credentials, and safe provider response identifiers.
- Tenant identity and ownership relationships for every account, artifact, deployment, snapshot, command, notification, and audit record.
- Authority to enable automated trading, start/stop/restart MT5, close a position, close all positions, or terminate a deployment.
- Deployment/command state, risk policies/incidents, account balance/equity/margin, positions/orders/deals, and telemetry freshness/integrity.
- Windows hosts, terminal-agent machine identities, isolated MT5 processes/data directories, local command journals, and egress policy.
- Broker demo-attestation evidence and the invariant that no real/unknown account can operate.
- Immutable audit evidence, security/operational logs, backups, release artifacts, CI credentials, and production configuration.
- Platform/admin/support privileges and host/quarantine/key/certificate recovery procedures.

### Principal security objectives

1. Never operate a real or unverifiable trading account in the MVP.
2. Prevent cross-user or unassigned-machine access to any resource, secret, artifact, command, or telemetry.
3. Prevent unauthorized, altered, expired, replayed, misdirected, or duplicate command effects.
4. Contain opaque untrusted EAs and settings; never compile, reverse engineer, or enable DLL imports.
5. Keep secrets confidential in storage, transit, memory paths, logs, errors, audit, test artifacts, backups, and operator tooling.
6. Preserve exact financial values and trustworthy, freshness-aware risk decisions without promising pre-trade interception.
7. Fail safe when terminal, broker, telemetry, risk evaluation, identity, signing, key, queue, or control-plane integrity is uncertain.
8. Keep chart images owner-isolated, validate actual image characteristics, constrain AI
   output, and ensure chart analysis has no path to trading effects.
8. Make sensitive actions attributable and tamper-evident through immutable audit records without recording secrets.

## Threat Model, Trust Boundaries, and Assumptions

### Actors and attacker capabilities

| Actor | Expected capability | Security posture |
| --- | --- | --- |
| Legitimate trader | Controls own account/device/files/commands; may make mistakes | Authorized only for owned demo resources |
| Malicious/compromised trader | Can send arbitrary API inputs, upload crafted files, replay requests, inspect own responses, and attempt tenant escape/DoS | Fully untrusted at all external boundaries |
| Stolen/malicious Android device | May hold a session/refresh token and device key, send requests, read local UI state | Device binding reduces but does not eliminate account takeover |
| Internet attacker | Can probe public endpoints, automate auth, exploit parsers/dependencies, and disrupt availability | No trusted network position required |
| Compromised support/admin account | Can exercise granted staff APIs and search operational data | High-value identity; least privilege, MFA, reason, audit, anomaly detection required |
| Malicious insider/operator | May access infrastructure consoles, deployments, logs, host administration, or backups depending on duty | Separation of duties and protected audit/keys are essential |
| Compromised terminal host/agent | May inspect instance memory/files, forge local observations if key is stolen, or attempt cross-instance access | Host is a distinct high-risk trust domain, not implicitly trusted |
| Malicious uploaded EA | Can execute arbitrary behavior available to the MT5 EA sandbox, trade rapidly, consume resources, and attempt allowed network/file capabilities | Opaque adversarial code; containment and demo-only boundary are foundational |
| Compromised dependency/provider | Could alter packages, scans, push messages, storage behavior, CI builds, or key operations | Pinning, provenance, scoped identity, verification, and independent controls required |
| Broker/MT5 failure or inconsistency | May return stale/conflicting data, reject/delay trades, change account mode, or be unavailable | External operational threat; fail-safe and honest status required |

### Trust boundaries

```mermaid
flowchart LR
    subgraph U["Untrusted user/client boundary"]
        Android["Trader Android device"]
        Browser["Staff browser"]
        Upload["Uploaded .ex5/.set"]
    end
    subgraph Edge["Public edge"]
        TLS["TLS/WAF/rate limiting"]
    end
    subgraph Control["Cloud control-plane boundary"]
        API["API and workers"]
        DB[("PostgreSQL")]
        Queue[("Redis/BullMQ")]
    end
    subgraph Sensitive["Sensitive managed-service boundaries"]
        Object[("Private object storage")]
        Keys["Key manager / signing / PKI"]
        Scan["Malware scanner"]
        Push["Push provider"]
    end
    subgraph Host["Dedicated single-tenant Windows boundary"]
        Agent["Non-admin authenticated terminal agent"]
        HostControl["Privileged host-control + independent safety guard"]
        MT5["Hidden-profile/job/encrypted-volume MT5 instance"]
        EA["Opaque untrusted EA"]
    end
    Broker["External broker demo server"]
    Verifier["Independent demo verifier"]

    Android --> TLS
    Browser --> TLS
    TLS --> API
    Upload --> Object
    API --> DB
    API --> Queue
    API --> Object
    API --> Keys
    API --> Scan
    API --> Push
    Agent -->|"outbound mTLS"| TLS
    Agent --> HostControl
    HostControl --> MT5
    EA --> MT5
    MT5 --> Broker
    Verifier --> Broker
    Verifier --> TLS
```

Crossing any boundary requires explicit authentication (where an identity exists), authorization, schema/size/type validation, integrity and freshness checks, safe failure, and redaction. Internal network placement alone is not trust.

### Input control classification

**Attacker-controlled inputs:** all public/authenticated HTTP fields and headers; UUIDs/cursors/idempotency keys; email/password/reset/refresh values; device metadata/attestation/proofs; broker login/password and catalog selections; filenames, sizes, hashes, `.ex5`/`.set` bytes; symbol/timeframe/risk values; command types/parameters; push-open links; terminal-agent messages if a host is compromised; broker/MT5 fields and comments; scanner callbacks/provider responses; timestamps/sequences; uploaded or imported configuration; URLs returned by compromised dependencies.

**Operator-controlled inputs:** broker/server catalog and endpoints; host images and enrollment; certificate/key rotation/revocation; network allowlists; environment variables/secrets; release artifacts; staff safety actions; quarantine/drain/recovery decisions; retention/legal holds; database migrations; backup/restore; alert routing. These are privileged and can become attacker-controlled after staff or infrastructure compromise.

**Developer-controlled inputs:** source, dependencies and lockfiles, migrations, CI workflows, Docker Compose, test fixtures, mobile signing configuration, terminal-agent packaging, generated API clients, build scripts, IaC, feature flags, logging schemas, and documentation. Pull requests and dependency metadata are untrusted until review and verification.

### Binding assumptions

- Shared assumptions A-01 through A-30 in [product-requirements.md](./product-requirements.md), architecture assumptions in [architecture.md](./architecture.md), and terminal assumptions in [terminal-agent-design.md](./terminal-agent-design.md) apply.
- One active resource per trader and one active tenant deployment per Windows host reduce but do not remove multi-tenant risk; historical rows and shared cloud infrastructure still require ownership isolation.
- Matching demo/account-mode attestation from the assigned terminal and an independent source in another trust/failure domain is available for every approved broker/build. If not, that profile is unsupported.
- The EA remains opaque. Observable policy facts, malware scanning, and isolated compatibility tests are distinct gates and cannot prove strategy safety, symbol confinement, or absence of hostile/runtime dependency behavior.
- Risk control is account-wide, supervisory, and post-observation. It cannot guarantee pre-trade interception, maximum loss, exactly-once close/cancel, broker availability, or that positions/pending orders are gone when a terminal stops.
- Production key management, private CA, private/versioned storage, hardened Windows hosts, and restricted egress exist as described. Missing capability blocks release rather than causing a silent downgrade.
- The Windows host, privileged host-control/safety service, approved adapter, and assigned terminal are a trusted computing base. Compromise can expose credentials or forge local state; independent attestation and broker/operator recovery reduce but cannot eliminate this risk.

### Security invariants

- `TRADER` access always resolves to the authenticated user's ownership; `TERMINAL_AGENT` access always resolves to active host/instance assignment.
- Every endpoint is authenticated/authorized unless explicitly public in [api-specification.md](./api-specification.md); public error behavior resists enumeration.
- Real, contest, unknown, stale, conflicting, or single-source trade mode cannot provision/start/enable and triggers fenced disable/cancel/stop/quarantine if later observed.
- Object keys are server-generated; artifact versions are immutable/private; use requires separate exact-hash observable-policy, malware, and approved compatibility evidence.
- No `.mq5`, archives, DLL support, compiling, decompiling, disassembling, or strategy reconstruction.
- Broker credentials use authenticated envelope encryption; raw tokens use secure hashes; protected signing/wrapping private keys are non-exportable.
- Commands are fixed-schema, authorized, signed, expiring, nonce/target/version/control-epoch/safety-epoch/claim-fence bound, and stable-intent idempotent; broker effects may be unknown and are never promised exactly once. The agent has no arbitrary execution primitive.
- Financial values never use binary floating point for authoritative computation and are never silently rounded.
- Stale/missing/invalid account-wide position/order/deal telemetry blocks start and forces fenced disable/pending cancellation/stop/quarantine under approved timing.
- Audit events are append-only, redacted, actor/target/outcome/correlation linked, and integrity-exported.

## Attack Surface, Mitigations, and Attacker Stories

The mitigations below are required design controls. They must be validated after implementation.

### Identity, sessions, and device binding

**Attacker stories:** credential stuffing; email enumeration; reset-token theft/replay; refresh-token theft/reuse; weak password hashing; session fixation; binding an attacker's device; bypassing recent authentication; CSRF on staff sessions; malicious deep links; push-token leakage.

**Required mitigations:** adaptive password hashing; generic auth/recovery responses; layered rate limits/anomaly alerts; single-use hashed reset tokens; short access tokens; rotating token families; Android secure storage and hardware-backed non-exportable device keys; the centralized sensitive-action catalog; one-use challenge proof bound to method/path/body/stable actor+device+session/expiry; recent-auth windows; audited proof outcomes; high-assurance lost-device recovery that revokes old keys/sessions and blocks sensitive trading until rebinding/cooling-off; staff phishing-resistant MFA; CSRF controls; safe deep-link ownership checks.

**Residual risk:** a fully compromised unlocked device may perform actions as the trader until revocation. Device attestation is a signal, not proof of a clean device.

### API authorization and tenant isolation

**Attacker stories:** change a deployment/artifact/account UUID to access another tenant; mass assignment of `userId`, role, state, or host ID; insecure nested lookup; overbroad staff projection; authorization bypass through asynchronous workers, signed-URL issuance, pagination cursor, batch endpoint, or error difference.

**Required mitigations:** deny-by-default role policy; server-derived actor/owner/assignment; owner-constrained queries or immediate pre-disclosure check; DTO allowlists; cross-entity same-owner constraints; field-level staff views; signed query-bound cursors; authorization context rechecked by workers and when issuing leases; uniform not-found response; systematic negative authorization tests.

**Critical consequence:** cross-tenant broker credential, EA download, command execution, or trade-control access.

### Artifact upload, scanning, and private storage

**Attacker stories:** extension/content mismatch; oversized/decompression payload; archive traversal; overwrite another tenant's key; public ACL; leaked/reused signed URL; scanner bypass, spoofed callback, time-of-check/time-of-use object replacement; malware/EA escape; `.set` parser abuse; attempt to induce decompilation or compilation.

**Required mitigations:** shared mobile sensitive-action proof; only individual `.ex5` plus optional `.set`; no archives/companions; server-generated tenant keys; exact size/checksum/type constraints; immutable versions; HEAD/hash reconciliation; three separately authenticated exact-hash gates for observable policy facts, malware, and isolated MT5 compatibility; self-contained eligibility excludes Market/account activation, DLL, WebRequest, companions, custom external indicators, and extra files; uncertainty rejects; scoped leases; agent hash verification; private storage; no reverse engineering; OS/process/network containment.

**Residual risk:** all gates passing does not establish benign behavior, absence of future runtime attempts, symbol confinement, or risk safety. An eligible EA may trade any broker-permitted symbol and misuse capabilities available inside MT5. Presigned URL theft risk remains until expiry.

### AI chart image and provider boundary

**Attacker stories:** upload a renamed or oversized image, decompression bomb, malformed
header, private chart belonging to another tenant, prompt-like text inside the image,
provider refusal or schema drift, fabricated certainty, provider credential leakage,
excessive-cost replay, or an attempt to turn a signal into a trade command.

**Required mitigations:** authenticated `TRADER` routes; owner-constrained lookups;
server-generated tenant object keys and short PUT URLs; declared and actual size, extension,
MIME signature, dimensions, and pixel-count validation; transactional single admission from
`PENDING`/`FAILED`; bounded provider timeout; server-only provider credential; response
storage disabled with Google `generateContent` `store: false`; strict versioned JSON schema
plus local validation; forced low-confidence `WAIT` for non-chart input; safe error codes;
rate/cost monitoring; audit without bytes, signed URLs, prompts, raw provider errors, or
credentials; billing-enabled provider project with approved data terms for private charts;
and no code dependency from chart results to deployment, command, terminal, broker, order,
or position services.

**Residual risk:** a valid chart screenshot may contain sensitive annotations, the provider
may retain sanitized abuse-monitoring metadata under its terms, the provider may be
unavailable, and model observations may be incomplete or wrong. Unpaid Gemini quota permits
broader provider use of inputs and outputs and therefore is restricted to non-sensitive
synthetic testing. UI and API wording must keep results informational, uncertain, demo-only,
and non-executing.

### Broker credentials and cryptographic services

**Attacker stories:** plaintext in logs/queue/error/backup; ciphertext swapping; weak/non-authenticated encryption; stolen DEK/KEK; overbroad decrypt role; signed credential URL leakage; credential residue on MT5 host; key rotation causing corruption; operator extracting secrets.

**Required mitigations:** authenticated envelope encryption with record/purpose/credential/immutable-server-version AAD; protected wrapping key; separate service identities; distinct verification/execution one-use leases; encrypted delivery; no command secret; redaction; key-use audit; MT5 credential saving disabled; crash-dump suppression; loaded profile and private encrypted instance volume outside shared installation paths; per-build residue tests and volume-key destruction; global keyed external-account uniqueness; separation of duties.

**Residual risk:** an actively compromised assigned host can observe credentials needed for login. Short lease, one-instance assignment, host hardening, rapid revocation, and demo-only scope contain rather than eliminate it.

### Command, queue, and state-transition integrity

**Attacker stories:** forged/replayed command; relogin changes idempotency scope; claim lease expires during effect; duplicate BullMQ delivery; timeout after broker dispatch; start races stop/quarantine/close-all; stale epoch after restore; target substitution; parser ambiguity; mutable ticket reused; result forgery; marking success before confirmation.

**Required mitigations:** `RT-CMD-1` canonical signing plus Python/TypeScript golden vectors; key lifecycle; short expiry/nonce; target/config/artifact/policy binding; stable actor/deployment/type idempotency excluding session; atomic bounded claim lease and monotonic execution fence; external control-plane epoch; atomic safety-epoch advance invalidating old start/enable; durable effect intent before broker dispatch; `OUTCOME_UNKNOWN`/`RECONCILING` without automatic replay; stable position identifier plus expected snapshot fingerprint; transactions/outbox/inbox; signed results; postcondition reconciliation.

**Critical consequence:** unauthorized start/enable/close/termination, operation on the wrong tenant/account/host, or bypass of demo/risk quarantine.

### Terminal agent and Windows/MT5 isolation

**Attacker stories:** agent endpoint impersonation; certificate theft; arbitrary command/shell injection; path traversal; EA reads another tenant's files; process escape; DLL loading; unrestricted WebRequest/egress; privilege escalation; host lateral movement; malicious MT5 logs; local journal tamper; old agent controlling reassigned instance; unsigned update.

**Required mitigations:** outbound mTLS/non-exportable key; no inbound control; strict commands; network-facing Python agent non-admin; separate minimal privileged host-control/safety service with authenticated fixed-operation IPC; loaded non-interactive profile, hidden desktop/window station, private encrypted volume, no-breakaway kill-on-close job, application control, manifest/generation/epochs; default-deny pinned-server egress; DLL disabled; EDR/patching; hard one active tenant per host; signed updates; independent safety health; quarantine/rebuild.

**Residual risk:** MT5/Windows/host control remain a large trusted computing base. Local safety cannot be claimed after host compromise. Multi-tenant host density is excluded from MVP and requires a new post-MVP threat model.

### Demo-only enforcement and broker boundary

**Attacker stories:** trader submits a real server/login; catalog mislabels endpoint; broker changes account mode; terminal returns spoofed/stale trade mode; host patches adapter; account redirects; real credential entered accidentally; manual/external trades confuse attribution.

**Required mitigations:** immutable curated demo-server versions pinned to account/deployment/egress; matching challenged evidence from the assigned terminal and independent broker API or separately hosted verifier; exact account/configuration/trade+margin-mode/capability match during verification/provision/start/reconnect; global keyed external-account uniqueness; unknown/divergent/contest/real rejection; immediate safety-epoch advance, disable, pending cancellation, stop/quarantine; no live-capable tests.

**Residual risk:** correctness depends on two implementations and broker metadata; collusion or common broker failure remains possible. Profiles without genuinely independent verification or adapter conformance are excluded.

### Telemetry, Decimal correctness, and supervisory risk

**Attacker stories:** forged/stale/reordered snapshot; omitted other-symbol position/pending order; position ticket mutation; netting/hedging/FIFO mismatch; deal correction double-counting; baseline/deposit reset abuse; Decimal/unit error; evaluator/agent/safety-service outage; race between observation and trade; false stopped/closed state.

**Required mitigations:** signed assignment-bound account-wide sequences for all symbols/positions/orders/deals; stable position identifiers plus mutable-ticket evidence; account-mode and adapter profiles; revisioned deal corrections; Decimal strings; explicit formula/baseline/high-water/deposit/withdrawal/timezone semantics; pending count/latent volume; independent heartbeat/safety health; stale input as breach; separate local safety guard plus cloud evaluator; fenced disable/cancel/stop; stable-ID reconciliation; honest UI wording.

**Inherent limitation:** an arbitrary compiled EA can submit a trade between observations or faster than control response. Broker rejection, slippage, gaps, disconnection, and market closure may prevent/alter close actions. This is not fixable by control-plane monitoring alone.

### Admin, support, audit, and observability

**Attacker stories:** staff account takeover; support impersonation; broad search/export; secret in logs/traces/audit; audit deletion/tamper; operator disables alerts; dangerous host admin session; incident evidence alteration; sensitive notification content.

**Required mitigations:** phishing-resistant MFA; least-privilege role/field/action matrix; no impersonation or secret/artifact view; just-in-time privileged access and reason; separation of duties for keys/releases; privileged read audit; append-only DB role; integrity-protected object-locked exports and independent alerts; safe metadata schemas; redaction at source; no raw request/terminal logs; restricted retention/export; redacted push content.

### Supply chain, build, test, and deployment

**Attacker stories:** malicious package/update; compromised CI token; dependency confusion; tampered generated client; unsigned mobile/agent artifact; secret committed to source/fixture; tests contact live broker; insecure Docker/local defaults copied to production; migration weakens constraints; major dependency expands attack surface.

**Required mitigations:** reviewed minimal dependencies, lockfiles/checksum verification, trusted registries, provenance/SBOM/vulnerability and license review, protected branches, least-privilege short-lived CI identity, secret scanning, signed release artifacts, reproducible/versioned builds where practical, migration review/rollback, environment separation, synthetic/demo-only fixtures and network deny rules, test assertion that real endpoints cannot be reached, documented purpose for major dependencies.

### Availability and resource exhaustion

**Attacker stories:** auth/upload/scan/command flood; large artifact; account-wide snapshot cardinality explosion; queue starvation; host exhaustion by EA; DB outage; restored old DB reissuing valid commands; Python agent dies while MT5 continues; notification/provider/broker outage.

**Required mitigations:** edge/body/field/upload limits; quotas; bounded pagination/retention; separate safety lanes; queue backpressure; per-instance job/disk limits; one tenant per host; independent host safety guard; circuit breakers/timeouts; deduplicated alerts; monotonic control-plane epoch in non-restored authority; re-enrollment and effect-intent reconciliation after restore. Availability degradation must not fail open into unsupervised trading.

### Realistic attacker stories to prioritize

1. A trader changes IDs in artifact/command/snapshot requests to control another user's deployment.
2. A stolen refresh token is reused after rotation to maintain access from a second device.
3. A crafted upload obtains a public/cross-tenant object path or swaps bytes after scanning.
4. A captured valid `START_EA` or `CLOSE_ALL` command is replayed against the same or another terminal.
5. A compromised agent claims unassigned work or forges healthy/demo telemetry.
6. A malicious EA consumes host resources, attempts external communications, or reaches another instance.
7. Precision/unit/freshness errors prevent a risk breach from being detected or falsely report exposure as closed.
8. Staff/support tooling leaks credentials/artifacts or bypasses trader ownership and safety guards.
9. Control-plane/queue/key outage leaves an EA running without reliable supervision.
10. A compromised dependency or release pipeline ships credential-stealing Android/API/agent behavior.

### Out-of-scope or constrained attacker stories

- Protecting real-money trades is out of scope because real/unknown accounts must be technically rejected. Any path that connects one remains critical, not an accepted limitation.
- Preventing a trader's own opaque EA from losing demo funds is not a security guarantee; containment, accurate supervision, and honest outcomes remain in scope.
- Reverse engineering an EA to prove strategy safety is prohibited and is not an expected mitigation.
- Compromise of the broker's core infrastructure is not directly preventable; safe detection, containment, status, and credential rotation are in scope.
- Physical compromise of a platform host is not fully preventable by application code; disk/key protection, revocation, incident response, and demo-only blast-radius limits remain required.
- DDoS beyond the contracted edge/provider capacity is not fully preventable; bounded degradation and local terminal fail-safe remain required.

## Severity Calibration (Critical, High, Medium, Low)

Severity considers reachable impact under the intended deployed architecture, not merely a vulnerable primitive. The absence of implementation currently means these are calibration examples, not findings.

### Critical

Likely criteria: compromises the foundational demo-only boundary; enables cross-tenant or unauthenticated trade-control/credential/artifact access at scale; compromises command/key/agent trust broadly; or permits untrusted EA escape into platform infrastructure with major cross-tenant impact.

Examples:

- Any path that accepts/operates a real account or bypasses demo attestation and enables trading.
- Forging or replaying signed commands to start trading, close positions, or terminate another tenant's deployment.
- Extracting broker passwords or command-signing/wrapping private keys across many users.
- Public/cross-tenant artifact access combined with sensitive proprietary EA disclosure.
- Agent/EA escape from an instance to execute with host/platform privilege and access other tenants.
- Supply-chain compromise that ships credential/command theft to production clients or agents.

### High

Likely criteria: reliable takeover or sensitive impact for one tenant/host; bypass of risk quarantine; serious persistent secret exposure; staff privilege abuse; or integrity failure that can materially misrepresent/control terminal state.

Examples:

- IDOR exposing one user's account history, EA, credential lease, or command authority.
- Refresh rotation/device binding bypass leading to durable trader account takeover.
- Starting/enabling while monitoring is stale or a blocking incident is open.
- Object version swap after eligibility evidence, or a gate callback spoofing one result as policy-conforming, malware-clean, or compatible.
- Host certificate theft allowing unassigned command claims or forged snapshots before revocation.
- Decimal/unit error causing risk limits to be systematically evaluated incorrectly.
- Logs/backups containing recoverable broker passwords or refresh tokens.

### Medium

Likely criteria: requires meaningful preconditions, has bounded non-secret data impact, causes recoverable tenant-specific availability loss, weakens defense in depth, or produces audit/notification gaps without enabling a core safety bypass.

Examples:

- Enumeration of registered emails despite rate limits.
- A bounded command/upload flood that delays one trader while safety priority and the independent host safety guard still work.
- Missing audit event for a non-command sensitive profile change where no secret or privilege changes.
- Overbroad safe diagnostic field exposing internal host version/topology without credentials or command access.
- Push notification content reveals a masked account/deployment state on a locked device.
- An artifact-gate/notification retry bug creates duplicates but cannot mark an artifact eligible or repeat terminal effects.

### Low

Likely criteria: limited information or nuisance impact, difficult exploitation, no secret/tenant/safety boundary crossed, and straightforward recovery.

Examples:

- Non-sensitive version information exposed without a usable exploit chain.
- Inconsistent display-only rounding while authoritative Decimal values and risk evaluation remain exact and clearly sourced.
- Missing rate limit on a cheap authenticated read that remains tenant-owned and cannot materially exhaust resources.
- UI status delay where freshness is still visible and start/safety decisions use authoritative current state.

Issues are raised when they enable a stronger attack chain: for example, internal version disclosure may become High when it exposes an exploitable unpatched terminal host; a notification bug may become High when it suppresses the only visible warning while automated trading continues unsupervised.

Repository: local-workspace:sha256:9f68b1f4f6f70f045325717b11c1b3a5731abbcfcc2dc26c3505189b14b9d98d
Version: codex-security-snapshot/v1:sha256:5a3b311c04f4d1136af9efa54f707f04f67051f04aa25a91c76750edae3001d2
