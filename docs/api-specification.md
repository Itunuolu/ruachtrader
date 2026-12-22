# RuachTrader MVP API Specification

**Status:** Draft contract; implementation-neutral  
**Base path:** `/v1` for client/control-plane APIs, `/agent/v1` for terminal agents  
**Media type:** `application/json` except direct object-storage transfers

## 1. Contract assumptions and rules

- Shared assumptions A-01 through A-31 in [product-requirements.md](./product-requirements.md) and the trust boundaries in [architecture.md](./architecture.md) apply.
- This is a semantic API specification, not generated OpenAPI and not application code. Scaffolding must convert it into a versioned machine-readable contract without changing behavior silently.
- All endpoints require authentication and authorization unless marked **Public**. Authenticated access also verifies tenant ownership or terminal assignment.
- JSON uses camelCase, UUID strings, UTC ISO 8601 timestamps, boolean literals, and base-10 strings for all financial/price/volume/percentage values.
- Unknown request fields are rejected for sensitive mutations. Request/response size limits are enforced before full parsing where possible.
- Passwords, broker credentials, access/refresh tokens, device private keys, encryption keys, command private keys, and raw signed URLs never appear in logs, errors, audit metadata, or read responses.
- `CLOSE_ALL`, broker execution, and command acceptance are asynchronous. No `2xx` response alone proves a trade, stop, or close occurred.
- Supervisory risk monitoring cannot guarantee pre-trade interception for an arbitrary compiled EA or guarantee that loss stays within a threshold.

## 2. Common protocol

### 2.1 Headers

| Header | Use |
| --- | --- |
| `Authorization: Bearer <access-token>` | Human client access; never accepted from query strings |
| `Idempotency-Key` | Required on command creation and other retryable sensitive creates; 16–128 opaque characters |
| `X-Request-Id` | Optional client correlation UUID; server validates or replaces it |
| `If-Match` | Required for selected updates; contains current numeric resource version/ETag |
| `X-Device-Id` | Trader session's active bound device identifier; verified against token/session |
| `X-Device-Proof` | Hardware-backed signature over proof version, server challenge, method, normalized path, content digest, stable session/device/actor IDs, and challenge expiry for every sensitive action |
| `Content-Digest` | Required where specified for upload finalization and agent messages |

Agent endpoints use mutual TLS and signed request metadata in addition to normal HTTP integrity. Client-supplied forwarding headers are trusted only from the configured edge proxy.

### 2.2 Success envelope

Single-resource responses contain `data`; lists contain `data`, `page`, and `links`. Mutation responses also return `requestId` and, where asynchronous, the accepted command/job resource. `202 Accepted` means durable admission only.

### 2.3 Error envelope

Every error returns:

| Field | Meaning |
| --- | --- |
| `error.code` | Stable machine-readable code such as `DEPLOYMENT_STATE_CONFLICT` |
| `error.message` | Safe user-facing summary without sensitive detail |
| `error.fields` | Optional allowlisted field errors; never echoes secrets |
| `error.retryable` | Whether an unchanged request may be retried |
| `error.retryAfterSeconds` | Optional bounded retry guidance |
| `requestId` | Correlation ID for audit/support |

Relevant status codes: `400` malformed, `401` unauthenticated, `403` unauthorized, `404` absent or hidden cross-tenant resource, `409` state/idempotency/version conflict, `412` stale `If-Match`, `413` too large, `415` unsupported type, `422` semantically invalid, `429` rate-limited, `503` safety dependency unavailable.

Cross-user lookups return the same `404` shape as an absent resource. The API never reveals resource existence through timing, message, or field variation beyond practical uniformity.

### 2.8 AI chart analysis

All `/v1/chart-analyses` routes require a `TRADER` access token and owner verification.
`POST /uploads` accepts `originalFilename`, `fileSizeBytes`, and `mimeType` and returns a
five-minute private object-storage PUT URL. `POST /{id}/analyze` verifies the uploaded
object before transactionally admitting `PENDING` or retryable `FAILED` state into
`ANALYZING`. Concurrent or stale admissions return `409`; an already `COMPLETED` resource
returns its existing result without another provider request.

The server accepts only PNG and JPEG images up to 10 MiB and validates actual signature,
byte length, dimensions, and bounded pixel count. The analysis result schema is
`RT-CHART-ANALYSIS-1` and contains `isForexChart`, optional visible
`instrument`/`timeframe`, `signal` (`BUY`, `SELL`, or `WAIT`), integer
`confidence` (0–100), `summary`, `patterns`, `supportLevels`, `resistanceLevels`,
optional `invalidation`, `riskNotes`, and `limitations`. Price-like values remain strings;
the API does not parse or round them.

Provider unavailability or invalid output moves the resource to retryable `FAILED` with a
safe reason code and returns `503` without exposing provider output. Invalid uploads move
to terminal `REJECTED`. `GET /v1/chart-analyses` and
`GET /v1/chart-analyses/{id}` return owner-only safe metadata/results and never signed
URLs or image bytes. No chart-analysis route creates trading or deployment commands.

### 2.4 Pagination and filtering

- Cursor pagination is required for events, commands, snapshots, positions/orders/deals, notifications, audit, users, and hosts.
- `limit` defaults to 50 and is capped at 100 unless an endpoint specifies a lower limit.
- Cursors are opaque, signed/validated, owner/query-bound, and expiring as appropriate.
- Sort order is deterministic, normally `(createdAt DESC, id DESC)` or sequence order for telemetry.
- Filter fields are allowlisted; arbitrary SQL-like search/sort is prohibited.

### 2.5 Idempotency

- Command requests require `Idempotency-Key`. The server scopes it to stable actor, deployment, and command type and stores a hash; transient session/token IDs are excluded.
- Repeating the identical canonical request returns the original resource/status. Reusing a key with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- Retention of idempotency records must exceed the maximum command retry window and be at least 24 hours for client commands; safety command history follows deployment retention.
- Server-generated agent messages use command ID plus message sequence/digest for idempotency.

### 2.6 Versioning and compatibility

- `/v1` behavior is backward-compatible. Additive optional fields are allowed; changing meaning, enum removal, required fields, precision, auth, or error semantics requires a new version or approved migration.
- Clients ignore unknown response fields but do not send unknown request fields.
- Every payload and signed command carries a schema version. Agent/API compatibility is checked before host activation.
- Deprecations publish an owner, migration guide, telemetry, and removal date; emergency security removals require incident/change approval.

### 2.7 Shared sensitive-action policy

The following routes/actions always require an active bound device, a one-use server challenge, `X-Device-Proof` bound to the exact canonical request, and recent authentication within the configured action window: broker credential create/replace/verify/remove; upload intent/finalization; deployment configuration/provision/start/stop/restart/enable/disable/cancel-pending/close/terminate; risk-policy create/replace; device replacement/removal; and session-wide revocation. Endpoint tables may add stricter controls but cannot weaken this catalog. Middleware records challenge ID, device ID, authentication age, proof result, actor, target, outcome, and correlation ID without secret material.

Password/device-loss recovery cannot sign with the lost key. It uses a separately rate-limited, non-enumerating recovery flow with verified email ownership, recent password authentication or approved recovery factor, risk delay/notification, revocation of every old session/device, and no trading-sensitive action until a new device is bound and the cooling-off/risk policy permits it.

## 3. Public endpoints

Only this table is public. Health responses contain no dependency, version, host, queue, database, or environment detail.

| Method/path | Purpose | Principal controls |
| --- | --- | --- |
| `POST /v1/auth/device-workspaces` | Silently provision or resume the Android installation's private workspace | Rate limit, 256-bit installation credential, hash-only persistence, device-scoped session, audit |
| `POST /v1/auth/registrations` | Register trader | Rate limit, anti-automation, password policy, non-enumeration |
| `POST /v1/auth/email-verifications` | Confirm single-use email challenge | Token hash, expiry, one use, non-enumeration |
| `POST /v1/auth/login` | Authenticate and begin device-aware session | Rate limit, lockout/risk controls, generic failure |
| `POST /v1/auth/refresh` | Rotate a refresh token | Token hash/family/device binding, reuse detection |
| `POST /v1/auth/password-reset-requests` | Request reset | Uniform response, rate limit, expiring token |
| `POST /v1/auth/password-resets` | Complete reset | One use, password policy, revoke sessions/families |
| `GET /health/live` | Minimal process liveness | Static minimal body; separate from readiness |

`GET /health/ready` is private to infrastructure identity and must not be exposed as a detailed public endpoint.

## 4. Human authentication and device endpoints

| Method/path | Role | Purpose / result |
| --- | --- | --- |
| `POST /v1/auth/logout` | Authenticated human | Revoke current session/token family; audit |
| `POST /v1/auth/logout-all` | Authenticated human + recent auth | Revoke all sessions/tokens; audit and notify |
| `GET /v1/auth/sessions` | Authenticated human | List own safe active/recent sessions |
| `DELETE /v1/auth/sessions/{sessionId}` | Owner + recent auth | Revoke owned session; cannot target another user |
| `POST /v1/devices/binding-challenges` | `TRADER` + recent auth | Create expiring one-use challenge |
| `POST /v1/devices` | `TRADER` | Bind device using challenge signature/attestation |
| `GET /v1/devices/current` | `TRADER` | Return safe metadata for bound device |
| `POST /v1/devices/replacement-challenges` | `TRADER` + recent auth | Begin explicit replacement |
| `POST /v1/devices/replace` | `TRADER` + recent auth/proof | Revoke old device/sessions, activate new device |
| `DELETE /v1/devices/current` | `TRADER` + recent auth | Revoke device and its sessions; audit/notify |

As implemented, a session is bound to a device in two ways: when a login names an active device of the same account (any other device is refused with `400`), or when the session registers the device, which is how a first sign-in is covered. Revoking a device ends the sessions bound to it and the session that asked, together with their refresh tokens. Binding and replacement challenges and the recent-auth requirement on these routes are not implemented yet.

Access tokens are short-lived. Refresh tokens rotate on every use and are stored only in Android secure storage or approved secure staff-session storage. Device private keys never leave the device.

The Android client uses device-workspace bootstrap and exposes no login, signup, password, or email-verification page. Legacy human-authentication endpoints remain available for backward compatibility and administrative recovery, but are not part of the mobile navigation.

## 5. Broker and trading-account endpoints

| Method/path | Role | Purpose / key guard |
| --- | --- | --- |
| `GET /v1/brokers` | `TRADER` | List enabled demo brokers only |
| `GET /v1/brokers/{brokerId}/servers` | `TRADER` | List enabled demo servers and safe display data |
| `POST /v1/trading-accounts` | `TRADER` + device/recent auth | Create one account and envelope-encrypt credentials |
| `GET /v1/trading-accounts/current` | `TRADER` | Return owned masked metadata/verification; never credentials |
| `POST /v1/trading-accounts/{id}/verification-commands` | Owner + shared sensitive-action policy | Begin/retry dual-source demo verification; async resource |
| `PUT /v1/trading-accounts/{id}/credentials` | Owner + device/recent auth + `If-Match` | Replace, rotate encrypted credential version, force reverification |
| `DELETE /v1/trading-accounts/{id}` | Owner + recent auth | Require no active deployment; start safe removal |

Create/replace credential input contains the exact immutable `brokerServerId`, MT5 `login` as a string, and write-only `password`. For the stakeholder-demo build, the only enabled catalog entry is `Deriv` / `Deriv-Demo`, and the submitted password is the Deriv MT5 password rather than the main Deriv account password. Admission computes a keyed normalized external-account digest and atomically rejects an account already active under any tenant using a uniform non-enumerating conflict. `VERIFIED_DEMO` requires fresh matching assigned-terminal and independent-verifier attestations for server, login identity, trade mode, margin/account mode, currency, and capability profile. Responses expose `loginMask`, not login/ciphertext. Login and global-conflict failures do not reveal which credential element/account matched.

The M7-C3 implementation requires `Idempotency-Key` and body
`{"deploymentId":"<owned stopped-or-quarantined deployment UUID>"}` on the
verification-command endpoint. The API creates one two-minute durable challenge and
binds it to the account, deployment, assigned terminal/host, and the next accepted
trusted-telemetry sequence/digest. Credential replacement expires an active challenge
and changes any prior verification to `STALE`.

Machine-only M7-C3 routes are:

| Method/path | Machine identity | Purpose / key guard |
| --- | --- | --- |
| `POST /v1/terminal/demo-attestations` | Assigned terminal token | Submit `ASSIGNED_TERMINAL` evidence signed with the terminal-only attestation key/domain |
| `POST /v1/demo-verifier/claims` | Independent-verifier token | Atomically claim one telemetry-bound challenge and receive one just-in-time credential package |
| `POST /v1/demo-verifier/attestations` | Independent-verifier token | Submit `INDEPENDENT_VERIFIER` evidence signed with the verifier-only key/domain |

The verifier process ID, verifier host ID, API token, and signing key are distinct from
the assigned terminal. The API refuses a verifier host equal to the assigned host.
Evidence has a 30-second maximum lifetime and both sources must match the exact server,
broker, keyed login digest, positive `DEMO` environment/trade mode, `HEDGING` account
mode, currency, capability profile, and challenge telemetry binding. A validly signed
real, contest, unknown, disconnected, stale, replayed, common-host, or conflicting
observation fails closed and is audited. Passwords are disclosed only in the
authenticated one-time machine claim response, are never placed in evidence/audit/logs,
and are never returned to a human client.

## 6. Deployment and artifact upload endpoints

The deployment is created as the lifecycle aggregate before its initial upload so all required deployment states are meaningful.

| Method/path | Role | Purpose / state |
| --- | --- | --- |
| `POST /v1/deployments` | `TRADER` | Create owned `CREATED` draft; enforce one non-terminated deployment |
| `GET /v1/deployments/current` | `TRADER` | Return owned current deployment summary |
| `GET /v1/deployments/{id}` | Owner/staff policy | Return full safe state/config/freshness/version |
| `POST /v1/deployments/{id}/upload-intents` | Owner + shared sensitive-action policy | Declare `.ex5` and optional `.set`; move to `UPLOAD_PENDING`; return scoped URLs |
| `POST /v1/deployments/{id}/upload-finalizations` | Owner + shared sensitive-action policy | Verify object identity/size/hash; move to `SCANNING`; async gates |
| `GET /v1/deployments/{id}/artifacts` | Owner/redacted staff | Metadata, hashes, distinct policy/malware/compatibility states; no object URL |
| `PUT /v1/deployments/{id}/configuration` | Owner + shared sensitive-action policy + `If-Match` | In `READY`, pin verified account/server config, chart metadata, policy |
| `POST /v1/deployments/{id}/termination-requests` | Owner + shared sensitive-action policy + idempotency | Alias/admission for `TERMINATE_DEPLOYMENT` with consequences |

### 6.1 Create deployment request

The request contains a safe display name only. The response state is `CREATED`. The server supplies all IDs and ownership.

### 6.2 Upload intent request

Each declared file has `kind` (`EA_EX5` or `EA_SETTINGS_SET`), safe filename, exact byte size, and client-computed SHA-256. There must be exactly one EA and zero or one settings file. No archive or extra part is accepted. The signed upload URL:

- permits only one HTTP method, exact bucket/key/object version intent, approved byte range/type/checksum, and short expiry;
- cannot list or read storage;
- is never stored in general logs, analytics, audit metadata, or read APIs;
- is regenerated only after current state, owner, and existing-object checks.

The upload/download lease record is identity, target, and purpose-bound, but a conventional S3 presigned URL is a bearer credential until expiry. The client/agent must not share, persist, or log it. If the selected provider cannot revoke individual URLs or bind them to a client identity, the expiry is kept very short and compromise revokes the underlying object/workload access or uses an approved authenticated download gateway.

### 6.3 Finalization

Finalization supplies upload IDs and storage-issued checksum/version evidence, not arbitrary object keys. The API reconciles with storage using its own identity, then queues three independent outcomes: observable artifact-policy facts, malware scanning, and an isolated approved-build compatibility run. Optional `.set` content is accepted only as bounded UTF-8 or UTF-16LE `key=value` data; malformed entries, binary/archive content, traversal paths, absolute paths, and URLs are rejected, and the server-computed SHA-256 must be stored before deployment. `READY` requires the exact immutable hash to be `OBSERVED_CONFORMING`, malware `CLEAN`, compatibility `COMPATIBLE`, and self-contained MVP eligibility `ELIGIBLE`. None of those results claims to prove future EA behavior, DLL/WebRequest absence, symbol confinement, or risk safety; uncertainty is `INCOMPATIBLE`/`ERROR`, never clean.

Until the deployment-scoped flow above exists, the API serves the same steps under `/v1/artifacts`: `POST /uploads`, `POST /{id}/settings`, `POST /{id}/verify`, `POST /{id}/settings/verify`, `GET`, `GET /{id}`, and `DELETE /{id}`, all owner-only. The two upload-intent responses carry only the id, the single upload URL, and its expiry; the object key is never returned, and no verification request accepts one from the client. A scan fails closed: on its last attempt an artifact that could not be read or scanned is moved to `REJECTED`, and it never stays in `SCANNING` because a worker, bucket, or scanner was unavailable. `DELETE /{id}` is a removal from use, not a physical deletion: it is refused with `409` while a deployment that is not `TERMINATED` uses the artifact, every refusal is audited as `EA_ARTIFACT_DELETED` with outcome `REJECTED`, and the stored objects are kept until a retention policy is approved. `GET /{id}` reports the EA's settings file only by its state: `settings` is `null`, or an object with `id`, `fileSizeBytes`, `createdAt`, and `verified`, which is true only once the server has hashed the uploaded file. A deployment's `setFileName` is accepted only when `verified` is true, so a client must offer the settings file only on that condition.

### 6.4 Configuration

Configuration input contains owned `tradingAccountId`, owned `riskPolicyId`, exact chart `symbol`, and supported chart `timeframe`. It pins the trading account's immutable broker-server configuration. The response labels symbol/timeframe as EA attachment metadata and warns that an arbitrary EA may trade any broker-permitted symbol; monitoring and risk are account-wide. It includes masked account/broker, artifact/settings SHA-256, compatibility profile, policy/formula version, chart metadata, and deployment version. It never starts automatically.

As implemented, `POST /v1/deployments` takes `accountId`, `artifactId`, optional `versionId` and `setFileName`, `symbol` and `timeframe`, and nothing else: the input is strict. A deployment's risk policy cannot be referenced at creation because it does not exist yet; it is created for the deployment afterwards, by `POST /v1/deployments/{id}/risk-policy` or `POST /v1/risk/policies`, and until it exists nothing monitors the deployment. Creation queues `PROVISION` and `INSTALL_EA`; the deployment then rests in safe `STOPPED` and starts only on an explicit `START_EA`.

## 7. Risk policy endpoints

| Method/path | Role | Purpose |
| --- | --- | --- |
| `POST /v1/risk-policies` | `TRADER` + device proof | Create immutable owned policy version |
| `GET /v1/risk-policies/current` | `TRADER` | Read latest owned policy and exact semantics |
| `GET /v1/risk-policies/{id}` | Owner | Read a specific immutable version |
| `POST /v1/risk-policies/{id}/replacements` | Owner + device proof | Create new version; does not silently mutate deployment |
| `POST /v1/risk/incidents/{id}/acknowledge` | Owner or platform admin | Acknowledge an owned active incident; does not clear quarantine or the host latch |
| `POST /v1/risk/incidents/{id}/resolve` | Owner or platform admin | Require `Idempotency-Key` and request asynchronous safe-state reconciliation |

Risk payload fields match `RiskPolicy` in [data-model.md](./data-model.md) and are nullable only where the approved minimum policy allows. Amounts/percentages/volumes are decimal strings; position/pending-order counts are integers. The response includes formula version, baseline/high-water/deposit/withdrawal/correction semantics, pending-exposure semantics, and the trader's supervisory-risk acknowledgment timestamp.

The API rejects currency mismatch, negative/zero invalid values, excessive precision, ambiguous percent ratios, inconsistent limits, missing disclosure acknowledgment, and policies weaker than approved platform floors.

## 8. Deployment command endpoints

| Method/path | Role | Purpose |
| --- | --- | --- |
| `POST /v1/deployments/{id}/commands` | Owner + shared sensitive-action policy, or explicit staff safety policy + recent MFA | Admit one command; requires `Idempotency-Key` |
| `GET /v1/deployments/{id}/commands` | Owner/redacted staff | Paginated command timeline |
| `GET /v1/deployments/{id}/commands/{commandId}` | Owner/redacted staff | Accepted/delivery/execution/result state |

Command request includes `type`, type-specific `parameters`, expected deployment `version`, and client confirmation metadata where required. Allowed parameters are:

| Command | Parameters | Principal guard and confirmed success |
| --- | --- | --- |
| `PROVISION` | None | `READY`; dual demo attestation, eligible compatibility profile, one-tenant host; success advances to safe `STOPPED` |
| `INSTALL_EA` | Internal only: exact version references | Agent/orchestrator only; verified hashes installed with correct ACLs |
| `START_EA` | None from the client; the service injects the assigned terminal's published `runtimeManifestDigest` and positive `runtimeManifestGeneration` | `STOPPED`, matching immutable manifest, fresh dual demo proof, healthy independent safety guard/risk/agent, current epochs; M6 remains activation-gated and success means EA running only after the M7 release gate |
| `STOP_EA` | Optional safe reason code | Atomically advances safety epoch; success means automation off, EA stopped, and zero pending orders; open positions are unchanged |
| `RESTART_TERMINAL` | Required reason code | Controlled states; success returns healthy `STOPPED`, never silently resumes |
| `DISABLE_AUTOMATED_TRADING` | Safety reason | High priority; advances safety epoch; success means MT5 reports automation disabled; normally paired with pending-order cancellation |
| `ENABLE_AUTOMATED_TRADING` | None | Same dual-attestation, safety-guard, risk, state, and epoch guards as start; cannot bypass incident/fence |
| `CANCEL_PENDING_ORDERS` | Observed account snapshot ID and optional allowlisted stable order IDs | EA fenced first; success requires a fresh account-wide snapshot with every targeted pending order absent/final |
| `CLOSE_POSITION` | Stable broker position identifier, expected snapshot ID/version, symbol, side, and exact expected volume | Account-mode-aware reconciliation rejects stale/ticket-only targets; success requires broker/MT5 confirmation |
| `CLOSE_ALL` | Explicit confirmation plus observed snapshot ID/version | Advances safety epoch, fences/disables EA, cancels all pending orders, then closes positions; success requires fresh zero-pending/zero-position account state |
| `COLLECT_SNAPSHOT` | Requested sections allowlist | Healthy assigned instance; success means validated snapshot persisted |
| `TERMINATE_DEPLOYMENT` | Acknowledgment that open positions may remain | Advances safety epoch, disables/stops EA, cancels pending orders, reconciles exposure, revokes leases, destroys manifest resources; unresolved pending orders or uncertain cleanup prohibit `TERMINATED` |

The API does not accept arbitrary command names, local paths, shell text, MT5 scripts, URLs, credentials, DLL settings, or raw terminal configuration.

Every command response — the `202` for an admitted command, its replay under the same `Idempotency-Key`, the command list, and the single-command lookup — carries only what a client needs to follow the command: `id`, `deploymentId`, `commandType`, `status`, `actorType`, the lifecycle timestamps (`issuedAt`, `notBefore`, `expiresAt`, `claimedAt`, `executingAt`, `outcomeUnknownAt`, `completedAt`, `createdAt`), `attemptCount`, `errorMessage`, and `correlationId`. The stored row also holds the agent-facing payload with its internal object keys, the signature and nonce that authenticate the command to the agent, the idempotency key, the claim lease, the epochs and fences, and the agent's raw result; none of that is returned to a client. A command's failure explanation is accepted from the agent only up to 500 characters.

M7-C3 removes dual-demo attestation from the list of unimplemented activation guards.
`START_EA` still fails closed after all available telemetry, risk, independent-safety,
and dual-demo checks with `M7 activation gate: release evidence is not yet approved`.
This milestone does not authorize a live account or make uploaded EA execution
reachable.

### 8.1 Per-action routes

The implementation also exposes one route per trader action under
`POST /v1/deployments/{id}`: `start`, `stop`, `terminate`, `restart-terminal`,
`disable-automated-trading`, `positions/{positionId}/close` and
`positions/close-all`. Each admits its command through the same path as
`POST /v1/deployments/{id}/commands`, so the ownership, state, incident,
safety-epoch and activation-gate rules above apply and an optional
`Idempotency-Key` header is honoured. The answer is `202` with the admitted
command or the refusal that stopped admission: `404` when the deployment is not
the caller's, `409` otherwise. A refused command, on any of these routes or the
generic one, is audited as `DEPLOYMENT_COMMAND_{TYPE}` with outcome `REJECTED`.

An `INSTALL_EA` success result is accepted only when it includes a lowercase SHA-256 `runtimeManifestDigest` and positive safe-integer `runtimeManifestGeneration`. The API persists both on the command's still-assigned `TerminalInstance` in the same transaction that advances the deployment to `STOPPED`; malformed or cross-target results fail closed. All `START_EA` admission paths reject client parameters and inject this service-owned binding before RT-CMD-1 signing.

A safety result is likewise accepted only with what the terminal read from MT5 after acting: a `STOP_EA` success needs `automatedTrading: false` and `orders: 0`, and a `DISABLE_AUTOMATED_TRADING` success needs `automatedTrading: false`. The terminal agent reads these from a connected terminal and reports failure when MT5 does not confirm the effect; a disconnected terminal is not a confirmation. Without them the API records the command `FAILED`, fails its pending risk actions, and leaves the deployment state unchanged. The terminal agent has no way to enable automated trading other than by attaching the EA, so it reports `ENABLE_AUTOMATED_TRADING` as failed; `START_EA` is the only route to automation. On the terminal agent `CLOSE_POSITION`, `CLOSE_ALL`, `RESTART_TERMINAL`, and `TERMINATE_DEPLOYMENT` are confirmed the same way before they are reported: the account is read again afterwards, and a remaining position or order, a lost connection, resumed automation, or a surviving deployment directory is reported as failure.

M7-A introduces `POST /v1/terminal/telemetry/snapshots` for the existing machine-authenticated terminal API. The request is a strict `RT-TELEMETRY-1` envelope with a separate HMAC key, fixed key ID/algorithm, canonical payload digest, assigned terminal/deployment IDs, fresh UTC capture time, durable positive sequence, hedging/demo mode, exact Decimal(20,6)-compatible strings, stable tickets, and account-wide counts. The API verifies authenticity before assignment lookup and advances the terminal's last-valid sequence/digest/time in the same transaction as snapshot persistence. Exact duplicate delivery is idempotent; stale, changed, cross-assignment, real-account, disconnected, unsupported-mode, over-precision, or malformed input is rejected and does not refresh trusted health. The legacy `POST /v1/terminal/snapshots` response remains compatible but its unsigned data is explicitly ineligible for health, risk, or activation evidence.

The M7-A activation-readiness gate checks the immutable runtime manifest and current trusted telemetry binding, but remains closed even when both pass. `START_EA` cannot be admitted until later M7 work persists and validates current risk evaluation, dual demo attestation, independent safety-guard evidence, and explicit release approval.

M7-B binds each risk evaluation to `deploymentId`, risk-policy version, authenticated account-snapshot ID/sequence/digest, and an idempotent evidence key. Queue jobs carry identifiers only; the worker reloads the policy, assignment, terminal telemetry fence, account snapshot, every position, and every pending order from the database. Decimal policy/input values use at most six fractional digits without rounding; daily-loss and drawdown limits compare absolute magnitudes so legacy negative and UI-positive representations have one explicit meaning. Missing configured metrics, stale or invalid telemetry, exposure-count mismatch, aggregate-volume mismatch, or a limit breach fails closed. A failing evaluation transaction advances the deployment safety epoch once, changes the status to `QUARANTINED`, disables the runtime state, opens deduplicated incidents, and creates expiring `DISABLE_AUTOMATED_TRADING`, `STOP_EA`, and `CANCEL_PENDING_ORDERS` command intents. Command results update their linked risk-action records but cannot move a quarantined deployment back to `STOPPED`.

Passing risk evidence is stored on the still-bound terminal only if its latest telemetry sequence and digest remain unchanged. Policy changes, pauses, and resumes increment the policy version and invalidate prior passing evidence. Risk-resource reads and mutations verify deployment ownership; acknowledgment does not clear a guard. The `START_EA` gate requires current matching risk evidence and no blocking incident, while M7-C dual-demo/release blockers remain closed.

M7-C1 adds a one-way cloud attestation lease and a separately signed host-guard evidence channel. After accepting a current `RT-TELEMETRY-1` snapshot for an assigned terminal with a published manifest, the API may return a maximum-15-second `RT-SAFETY-LEASE-1` envelope bound to the exact host, terminal, deployment, manifest digest, safety epoch, telemetry sequence/digest, capture time, automation observation, and authorized stopped runtime state. The lease uses a purpose-specific signing key that is distinct from telemetry, command, local IPC, and host-evidence keys. The Python terminal agent can relay this envelope but cannot create or extend it.

The separately supervised host-control service verifies the lease and local manifest/application-control/runtime state, durably fences sequence and epoch rollback, and emits `RT-SAFETY-EVIDENCE-1` with its own purpose-specific key. `POST /v1/terminal/safety/evidence` verifies authenticity before assignment lookup, then requires the current host/terminal/deployment, manifest, safety epoch, and latest trusted telemetry binding in one transaction. Only fresh `HEALTHY` evidence proving a stopped runtime and disabled automation can satisfy activation readiness; `CONTAINED`, `UNSAFE`, stale, replayed, changed, cross-assignment, or old-epoch evidence is stored or rejected as appropriate but never advances healthy readiness. Lease expiry independently invokes local containment and latches the guard unhealthy. A later ordinary telemetry lease can report that containment against current cloud state but cannot clear it. M7-C1 does not open trading.

M7-C2 implements that explicit latch-clear path. `POST /v1/risk/incidents/{id}/resolve` returns `202` and creates a durable `SafetyReconciliation`; it never resolves the incident synchronously. Admission requires owner authorization, an acknowledged target, every active incident acknowledged, a quarantined assigned deployment, fresh exact trusted demo/hedging telemetry with automation off and zero pending orders, current passed risk evidence, current host `CONTAINED` evidence, and executed disable/stop/cancel-pending actions. The next matching safe snapshot may receive a maximum-15-second `RT-SAFETY-RECONCILIATION-1` authorization signed with a fourth purpose-specific key.

The terminal agent relays but cannot mint this authorization over strict `RT-HOST-4`. The host verifies signature, expiry, exact host/terminal/deployment/manifest/epoch/telemetry binding, AppLocker eligibility, stopped runtime state, and its durable `CONTAINED` latch. It consumes the reconciliation ID once and emits `RECONCILIATION_SAFE_STOPPED` evidence; exact retries return the original evidence and changed reuse is rejected. API acceptance atomically completes the reconciliation, resolves acknowledged incidents, changes `QUARANTINED` to `STOPPED`, increments the safety epoch, and invalidates prior risk-pass evidence. It never transitions to `RUNNING`. Matching independent dual-demo attestation, destructive approved-Windows proof, and explicit release evidence remain hard blockers.

Emergency commands use reserved rate-limit capacity and priority but remain authenticated, authorized, signed, expiring, idempotent, and audited. Rate limiting must prevent abuse without making the emergency lane unavailable to the legitimate owner.

Command idempotency creates one durable control-plane intent; it does not promise exactly-once broker effects. Before a broker-affecting call the agent durably records an effect intent under the command execution fence. A dispatch timeout/disconnect returns `OUTCOME_UNKNOWN` and enters reconciliation; the service does not automatically resubmit an uncertain close/cancel operation.

## 9. Monitoring and history endpoints

| Method/path | Role | Purpose |
| --- | --- | --- |
| `GET /v1/deployments/{id}/status` | Owner/redacted staff | Deployment/terminal/EA/automation, dual demo/account-mode, safety-guard, pending-exposure health/freshness |
| `GET /v1/deployments/{id}/events` | Owner/redacted staff | Paginated safe event timeline |
| `GET /v1/deployments/{id}/account-snapshots` | Owner/redacted staff | Paginated account snapshots |
| `GET /v1/deployments/{id}/account-snapshots/latest` | Owner/redacted staff | Latest plus `capturedAt`, `receivedAt`, `stale`, `ageSeconds` |
| `GET /v1/deployments/{id}/positions` | Owner/redacted staff | Latest or cursor/history position observations |
| `GET /v1/deployments/{id}/orders` | Owner/redacted staff | Latest or cursor/history order observations |
| `GET /v1/deployments/{id}/deals` | Owner/redacted staff | Paginated deal history with explicit time bounds |
| `GET /v1/deployments/{id}/risk-incidents` | Owner/redacted staff | Incident state and safety outcomes |
| `POST /v1/deployments/{id}/risk-incidents/{incidentId}/acknowledgments` | Owner + shared sensitive-action policy, or policy staff + recent MFA | Acknowledge; does not clear guards by itself |

Every response states source and freshness. The latest endpoint returns `404 NO_SNAPSHOT` if none exists; it never fills financial values with zero. Staff fields are reduced/redacted by policy, not merely hidden in the UI.

## 10. Notification and audit endpoints

| Method/path | Role | Purpose |
| --- | --- | --- |
| `GET /v1/notifications` | Authenticated human | Own notification list |
| `POST /v1/notifications/{id}/read` | Owner | Idempotently mark read |
| `GET /v1/audit-events` | `TRADER` | Own-resource audit projection |
| `GET /v1/admin/audit-events` | `PLATFORM_ADMIN`, constrained support policy | Privileged search; access itself audited |

Audit filters use fixed fields and bounded time windows. Exports are asynchronous, access-controlled, integrity-protected, and never include secret-bearing raw logs.

The versioned audit-action registry covers every shared sensitive-action admission/denial, credential and lease operation, global account conflict, each demo-attestation source/mismatch, artifact gate/lease, privileged host operation, command claim/fence/effect/unknown/reconciliation/final result, epoch change, broker cancel/close outcome, risk transition, identity/certificate action, and restore/re-enrollment. Route and state-machine contract tests fail if a required success or failure audit event is absent.

## 11. Admin and support endpoints

All require staff MFA, role policy, reason for mutations, rate limits, and audit. Support fields/actions are strictly less privileged than admin.

| Method/path | Minimum role | Purpose |
| --- | --- | --- |
| `GET /v1/admin/users` | `SUPPORT_AGENT` | Bounded search returning masked identity/status |
| `GET /v1/admin/users/{id}/operational-view` | `SUPPORT_AGENT` | Redacted deployment/incident/command timeline |
| `POST /v1/admin/users/{id}/restrictions` | `PLATFORM_ADMIN` | Disable/lock with reason and version guard |
| `POST /v1/admin/support-cases/{caseId}/safety-actions` | Explicit support policy | Stop/quarantine only; no start/secret access |
| `GET/POST/PUT /v1/admin/brokers...` | `PLATFORM_ADMIN` | Curated broker/server lifecycle with versioning |
| `GET /v1/admin/terminal-hosts` | `SUPPORT_AGENT` read; admin details | Host health/capacity with network details admin-only |
| `POST /v1/admin/terminal-hosts/{id}/drain` | `PLATFORM_ADMIN` | Stop new allocation; reason required |
| `POST /v1/admin/terminal-hosts/{id}/quarantine` | `PLATFORM_ADMIN` | Revoke/suspend agent and contain assignments |
| `POST /v1/admin/terminal-hosts/{id}/certificate-revocations` | `PLATFORM_ADMIN` + recent MFA | Revoke machine certificate |

No endpoint supports user impersonation, broker-password retrieval, raw token retrieval, artifact-content viewing, or bypassing demo-only/risk guards.

## 12. Terminal-agent endpoints

These endpoints derive `terminalHostId` from the validated client certificate; a host ID in the body is informational and must match. All request bodies are signed/sequenced and length-limited.

| Method/path | Purpose | Key controls |
| --- | --- | --- |
| `POST /agent/v1/heartbeats` | Host/instance health and attestation | mTLS, agent signature, sequence, assignment, freshness |
| `POST /agent/v1/commands/claims` | Claim next assigned command by priority | Host status/capability, atomic bounded lease, monotonic execution fence, exact expiry/current epochs |
| `POST /agent/v1/commands/{id}/execution-events` | Accepted/executing/unknown/reconciling/final result | Assigned command, current fence/epochs, monotonic sequence, result schema/digest/signature |
| `POST /agent/v1/instances/{id}/artifact-leases` | Request exact assigned artifact download URL | Assignment/state/hash/purpose, short one-use lease, audit |
| `POST /agent/v1/instances/{id}/credential-leases` | Request assigned credential version | Assignment/state/purpose/server-config/control-epoch, short one-use lease, audit |
| `POST /agent/v1/instances/{id}/deployment-events` | Report safe lifecycle/health events | Assignment, event allowlist, sequence, redaction |
| `POST /agent/v1/instances/{id}/account-snapshots` | Submit account-wide positions/pending orders/deals and mode | Assignment, stable IDs/revisions, schema, Decimal strings, sequence, timestamp/signature |
| `POST /agent/v1/instances/{id}/cleanup-evidence` | Confirm local destruction | Expected manifest digest, state, no secret/path disclosure |

Claim response is a protected command envelope with: command ID/type/schema, deployment/instance/host targets, stable actor/authorization digest, canonical parameters, immutable server/artifact/compatibility/policy versions, control-plane epoch, safety epoch, claim lease, execution fence, issued/not-before/expiry times, nonce, idempotency digest, signing key ID/algorithm, and signature.

Canonicalization version `RT-CMD-1` uses UTF-8 RFC 8785 JSON canonicalization over the allowlisted envelope with no floating-point JSON numbers (financial values are normalized decimal strings), NFC strings, UUID lower-case canonical text, UTC timestamps with exactly millisecond precision and `Z`, and omitted optional members rather than `null` unless the schema requires `null`. The signature input is the ASCII domain separator `RUACHTRADER-COMMAND\nRT-CMD-1\n` followed by canonical bytes. Golden cross-language vectors for Python and TypeScript, including rejection vectors, are release-blocking.

Agents reject unsupported schema/version/command even if signature is valid. Credential material is delivered outside the command envelope, encrypted to the authenticated instance context, and never returned in an agent response.

## 13. Artifact-evidence integration endpoints

`POST /internal/v1/artifact-scan-results` requires scanner workload authentication plus a signed result. It accepts server-issued scan job ID, exact object version, server-computed SHA-256, byte size, engine and definition versions, result enum, completion time, and safe reason code. It rejects unknown/expired jobs, object/hash mismatch, replays with changed payload, and untrusted engine state. Scanner uncertainty cannot become `CLEAN`.

`POST /internal/v1/artifact-policy-results` and `POST /internal/v1/artifact-compatibility-results` use separate workload identities and job scopes. Policy results report only observable facts and an evidence-version; they cannot assert semantic EA behavior. Compatibility results bind the exact hash to approved MT5 build, broker-server capability profile, self-contained dependency profile, isolated-run evidence digest, and `COMPATIBLE`/`INCOMPATIBLE`/`ERROR`. No single result substitutes for either other gate.

## 14. Rate-limit baseline

Values are provisional and require security/load approval. Limits combine actor, session/device, IP risk, resource, and global protection; they do not rely solely on IP.

| Category | Proposed baseline | Notes |
| --- | --- | --- |
| Registration/login/reset | 5 attempts per 15 minutes per account signal; additional IP/global controls | Uniform failures and progressive delay |
| Refresh | 30 per 15 minutes per session/device | Reuse detection is separate |
| Upload intent/finalize | 10 per hour per trader | One-active deployment rule also applies |
| Normal commands | 30 per minute per trader/deployment | State/conflict controls prevent unsafe concurrency |
| Emergency stop/close | Reserved bounded lane, e.g. 10 per minute | Duplicate idempotency; abuse alerts; never unauthenticated |
| Agent heartbeat/snapshot | Cadence-specific envelope plus burst tolerance | Host certificate/assignment and sequence required |
| Staff search/mutation | Low bounded limits plus anomaly alerts | Every privileged access audited |

Implemented so far: the public identity routes keep a limit of 300 requests per 15 minutes per address. Every route that admits a command is limited per signed-in trader to 30 requests a minute, in two budgets, so that starting something can never use up the budget for stopping it; asking for an upload URL is limited to 10 an hour. A signed-in trader is counted as themselves, never as their address. The counters live in the memory of each API instance, so behind several instances the effective limit is that multiple; a store shared by the instances, and the remaining rows above, are not implemented.

## 15. Contract acceptance criteria

- The only public endpoints are explicitly listed; every other route has role plus ownership/assignment enforcement.
- Authentication, device binding, refresh rotation, recent-auth, staff MFA, agent mTLS, signed messages, expiry, replay, and rate-limit semantics are testable from the contract.
- Every required entity has an API creation/read/control path where user-facing, while internal-only records remain inaccessible.
- All twelve command types have allowed parameters, state/epoch/fence guards, asynchronous/unknown-outcome semantics, stable idempotency, and confirmed-success definitions.
- Artifact upload/download and credential lease paths are exact-object/assignment scoped and never expose standing access.
- Decimal strings, timestamps, pagination, errors, compatibility, and stale-data behavior are unambiguous.
- Cross-tenant requests return no existence/metadata; support/admin responses are field-restricted and audited.
- Risk/close responses make no pre-trade, exactly-once execution, symbol-confinement, or maximum-loss guarantee.
