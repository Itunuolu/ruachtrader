# Milestone 1 Dependency Inventory

This inventory records the purpose and principal security/operational cost of direct foundation dependencies. Transitive dependencies remain governed by the lockfiles, SBOM, vulnerability review, and release process.

| Dependency                              | Purpose                                                     | Security and operational notes                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js 24 / npm 11                     | JavaScript runtime and workspace package manager            | One package manager avoids extra bootstrap trust. `npm ci` and the committed lockfile are authoritative.                                    |
| TypeScript 6                            | Strict static checking for Node services/packages           | Strictness flags are centralized; compiler upgrades require contract/build review.                                                          |
| ESLint / typescript-eslint / Prettier   | Linting and deterministic formatting                        | Development-only; configuration is committed and runs in CI.                                                                                |
| Jest                                    | Node service/package tests                                  | Development-only. Tests execute compiled project code with no production credentials.                                                       |
| Next.js 16 / React 19                   | Approved administration dashboard stack                     | No authentication or privileged UI exists in M1. Server health routes are minimal and explicitly public.                                    |
| NestJS 11 / Express 5                   | Approved API framework and HTTP adapter                     | Only minimal public health routes exist. Future routes remain deny-by-default and milestone-gated.                                          |
| Zod 4                                   | Runtime environment validation                              | Prevents unsafe/missing configuration from silently starting a process. It is not a general authorization layer.                            |
| BullMQ 5 / ioredis 5                    | Approved asynchronous worker/Redis client                   | Redis is delivery infrastructure, never lifecycle truth. M1 workers reject all unsupported jobs.                                            |
| OpenTelemetry API 1                     | Vendor-neutral trace-context access                         | No exporter/vendor lock-in. Logs use OTel-compatible trace/span fields and mandatory redaction.                                             |
| Prisma 7 / PostgreSQL adapter packages  | Approved type-safe database/migration foundation            | No product model exists in M1. Prisma 7 requires explicit ESM/adapter review before runtime database access is added.                       |
| PostgreSQL 17                           | Local authoritative relational data store                   | Local-only loopback port, explicit placeholder credentials, health check, persistent volume.                                                |
| Redis 7.4                               | Local queue/cache infrastructure                            | Local-only loopback port; not an authoritative backup target.                                                                               |
| MinIO                                   | Local S3-compatible private artifact store                  | Local bucket is explicitly private. Images are pinned to published release tags.                                                            |
| Mailpit                                 | Local outbound-email capture                                | No external delivery. Local-only ports and no production messages.                                                                          |
| ClamAV                                  | Local malware-scanner target behind an abstraction          | A clean result cannot prove an EA benign or compatible. No EA processing exists in M1.                                                      |
| Python 3.12 / Pytest / Ruff / Mypy      | Agent runtime, tests, formatting/linting, and static checks | Agent packages use the standard library only at runtime. No MT5 or Windows control dependency exists yet.                                   |
| Flutter 3.44                            | Approved Android client stack                               | Android-only shell. No token, device-binding, broker, or trading behavior exists in M1.                                                     |
| GitHub Actions maintained setup actions | CI checkout and pinned Node, Python, and Java toolchains    | Workflow permissions are read-only; action majors are reviewed and upgraded deliberately.                                                   |
| `subosito/flutter-action` v2            | Installs the pinned Flutter SDK in CI                       | Third-party CI code is limited to the Flutter job with read-only repository permissions; future hardening should pin a reviewed commit SHA. |

New major dependencies require an update to this inventory explaining purpose, alternatives, privileges, data handling, maintenance, and operational cost.

## Known Milestone 1 dependency risk

On 2026-07-23, `npm audit --audit-level=high` reported three high-severity
entries through Next.js 16.2.11: PostCSS 8.4.31 and Sharp 0.34.5, with Next.js
shown as the affected direct dependency. The registry offered only an unsafe
major downgrade to Next.js 9.3.3, not a compatible patched stable Next.js 16
release. The scaffold therefore does not apply `npm audit fix --force`.

Milestone 1 does not process user-controlled CSS or images, which limits the
current exposure but does not remove the supply-chain risk. Upgrade to a
compatible patched stable Next.js release as soon as one is available, rerun
the production build and all tests, and remove this exception only after
`npm audit --audit-level=high` passes.
