# ADR 0001: Monorepo foundation tooling

**Status:** Accepted for Milestone 1

## Decision

- Use npm workspaces with one root lockfile for Next.js, NestJS, workers, and shared TypeScript packages.
- Use strict shared TypeScript compiler options and root ESLint/Prettier configuration.
- Keep Python agents as separate installable packages sharing a pure-standard-library foundation package.
- Keep Flutter under `apps/mobile` with its native lockfile and Android platform scaffold.
- Use Zod for process environment validation and the OpenTelemetry API for vendor-neutral trace correlation.
- Keep Redis/BullMQ as delivery infrastructure and PostgreSQL/Prisma as the future system of record.
- Split the non-admin terminal agent from an empty privileged host-control boundary, matching the approved architecture review.

## Rationale

npm workspaces minimize package-manager and CI complexity while still providing clear package boundaries. Separate Python and Flutter lockfiles reflect their native ecosystems. The configuration and observability packages centralize safety-sensitive startup, redaction, correlation, and health behavior without introducing product functionality.

## Consequences

- Node packages must keep compatible TypeScript/module targets; Prisma runtime adoption requires a deliberate ESM/driver-adapter decision before database access is implemented.
- Python and Flutter toolchains remain explicit prerequisites and are independently verified in CI.
- M1 workers and agents expose foundation health only and must reject unsupported work.
- No M1 abstraction is evidence that authentication, encryption, audit durability, malware safety, risk enforcement, or terminal isolation is implemented.
