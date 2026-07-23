# RuachTrader Repository Instructions

## Scope and precedence

This file applies to the entire repository. More specific `AGENTS.md` files may add instructions for a subtree, but they must not weaken or contradict the permanent rules in this file.

RuachTrader is a mobile-controlled cloud platform that allows traders to upload and operate their own MetaTrader 5 Expert Advisors (EAs). Work only from approved MVP requirements and complete one bounded milestone at a time. If a request conflicts with these instructions or the approved MVP documents, stop and report the conflict before changing code.

## Technology baseline

- Android application: Flutter
- Administration dashboard: Next.js with strict TypeScript
- API: NestJS with strict TypeScript
- Database and ORM: PostgreSQL with Prisma
- Queues and cache: Redis with BullMQ
- Artifact storage: private S3-compatible object storage
- Windows terminal agent: Python
- Trading runtime: MetaTrader 5 desktop terminals
- Local infrastructure: Docker Compose
- Testing: Jest, Playwright, Pytest, and Flutter tests

Do not replace these technologies or introduce a major dependency without explaining its purpose, security implications, operational cost, and why the existing stack is insufficient.

## Permanent repository rules

1. The MVP supports MT5 demo accounts only.
2. Never connect a real trading account in development or automated tests.
3. Never place passwords, broker credentials, secrets, or tokens in source code.
4. Never log broker passwords, access tokens, or encryption keys.
5. Uploaded EA files must be private and isolated by user.
6. Do not attempt to decompile or reverse engineer uploaded EAs.
7. Do not support DLL imports in the MVP.
8. Do not compile uploaded `.mq5` source code.
9. Accept only `.ex5` and optional `.set` files.
10. Treat uploaded files as untrusted.
11. Every sensitive action must create an audit event.
12. Every deployment command must be signed, expiring, and idempotent.
13. External input must be validated.
14. Use strict TypeScript.
15. Use Decimal-compatible arithmetic for financial values.
16. Do not silently round financial values.
17. Use database transactions for state transitions.
18. Never silently change API contracts.
19. Every endpoint requires authentication and authorization unless explicitly public.
20. Every resource lookup must verify ownership.
21. Risk-monitoring failure must stop or quarantine the deployment.
22. Never advertise or claim guaranteed profitability.
23. Do not introduce major dependencies without explaining their purpose.
24. Add tests for every important state transition and authorization boundary.
25. Complete one bounded milestone at a time.
26. Run all relevant checks before finishing a task.
27. Return a structured summary of changes and remaining risks.
28. Do not implement features that are not in the approved MVP documents.
29. Do not enable live trading without a separately approved production milestone.
30. Prefer secure, simple, and maintainable implementations over clever abstractions.

## Security and data-handling expectations

- Keep uploaded artifacts in private storage. Enforce user isolation in object keys, database records, authorization checks, download paths, queue jobs, and terminal-agent commands.
- Validate extension, declared type, actual file characteristics, size, naming, ownership, and state before accepting or operating on an artifact. An extension check alone is insufficient.
- Reject `.mq5`, DLL-enabled EAs, unexpected archive contents, and any artifact type not explicitly approved for the MVP. Do not inspect an EA for the purpose of recovering or reconstructing its source or logic.
- Use synthetic credentials and isolated demo accounts in development and tests. Tests must be incapable of reaching a live trading account.
- Keep secrets in approved secret-management or environment mechanisms. Redact sensitive values from errors, logs, traces, metrics, audit metadata, fixtures, screenshots, and test output.
- Authenticate the caller, authorize the action, and verify resource ownership independently. Never rely on a client-supplied user ID as proof of ownership.
- Define sensitive actions explicitly as features are added. At minimum, authentication and credential operations, artifact access, deployment lifecycle changes, trading-control actions, risk-policy changes, administrative actions, and permission changes require audit events.
- Audit events must be useful without containing secrets: record the actor, action, target, timestamp, request or correlation identifier, outcome, and safe relevant metadata.
- Treat commands sent to terminal agents as hostile-network messages. Verify signature, expiry, intended target, authorization context, and idempotency before execution; reject replayed, expired, altered, or misdirected commands.
- Fail safe. If risk monitoring is unavailable, stale, invalid, or uncertain, do not continue normal operation: stop or quarantine the affected deployment and audit the transition.

## API, state, and financial correctness

- Validate all request parameters, bodies, headers, uploaded files, queue payloads, environment configuration, broker or terminal responses, and inter-service messages at their trust boundary.
- Make public endpoints rare and explicit in code and documentation. Authentication alone is not authorization.
- Use database transactions for multi-step state transitions. Define allowed source and destination states, make retries safe, and reject invalid or stale transitions.
- Maintain backward-compatible API behavior unless an approved contract change explicitly requires otherwise. Update contract definitions, clients, migrations, and tests together.
- Use Prisma `Decimal` or another explicitly Decimal-compatible representation for persisted and computed financial values. Do not use binary floating point for money, balances, equity, margin, prices, lots, profit, or risk thresholds.
- Make scale, precision, rounding mode, and any conversion visible in code and API contracts. If rounding is required, apply an approved rule explicitly and test boundary cases.

## Testing requirements

- Every important state transition must have success, rejection, retry or idempotency, and concurrency coverage where applicable.
- Every authorization boundary must cover unauthenticated, unauthorized, cross-user, wrong-role, and valid-owner cases as applicable.
- Artifact tests must cover privacy, ownership isolation, invalid and misleading file types, unsafe inputs, storage failures, and cleanup behavior without executing untrusted files.
- Deployment-command tests must cover valid commands, bad signatures, expiry, replay, duplicate delivery, wrong targets, and safe failure behavior.
- Risk tests must prove that monitoring failure stops or quarantines a deployment.
- Use only synthetic data, private local test infrastructure, and MT5 demo accounts. Never put real credentials in fixtures or CI variables.
- Add regression tests with every bug fix when practical.

## Working method

1. Read the applicable approved MVP documents and the nearest `AGENTS.md` instructions.
2. Define the bounded milestone, affected components, contract impact, security boundaries, and acceptance criteria.
3. Inspect existing patterns and dependencies before designing a change.
4. Implement the smallest complete change that satisfies the approved milestone.
5. Add or update tests for state transitions, authorization, ownership, validation, failure modes, and financial precision as relevant.
6. Run the relevant formatting, linting, type-checking, unit, integration, end-to-end, security, build, and infrastructure-validation commands.
7. Review the diff for secrets, unsafe logging, API drift, missing transactions, cross-user access, untrusted-file handling, live-trading paths, and unrelated scope.
8. Finish with a structured report containing: summary, files changed, checks run and their results, API or schema impact, security considerations, and remaining risks or follow-up work.

Do not claim that a check passed unless it was run successfully. If a required check cannot run, state the exact command, the reason, and the resulting risk.

## Build and test commands

The repository has not been scaffolded, so there are no authoritative build or test commands yet. Do not invent package-manager choices, workspace scripts, service paths, or CI commands.

The first approved scaffolding milestone must update this section with exact, copy-pasteable commands and their working directories. At minimum, document commands for:

- dependency installation and lockfile verification;
- formatting, linting, and strict TypeScript type-checking;
- Next.js dashboard development and production builds;
- NestJS API development and production builds;
- Prisma client generation, schema validation, migration checks, and test database setup;
- Jest unit and integration tests;
- Playwright end-to-end tests;
- Flutter dependency resolution, formatting, analysis, tests, and Android builds;
- Python environment setup, linting or static analysis, and Pytest;
- Docker Compose configuration validation, startup, health checks, and shutdown;
- any repository-wide command that runs all required checks.

Once those commands exist, contributors must run all commands relevant to their change before finishing a task and record the commands and outcomes in the final structured report.
