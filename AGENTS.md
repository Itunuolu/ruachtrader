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

All commands below are verified and authoritative. Do not invent package-manager choices, workspace scripts, service paths, or CI commands.

Unless a subsection says otherwise, run commands from the repository root.

### Dependency installation and lockfile verification

```powershell
npm ci
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install --upgrade pip
.\.venv\Scripts\python -m pip install --requirement requirements-dev.txt
.\.venv\Scripts\python -m pip install -e agents/common -e agents/terminal-agent -e agents/simulated-terminal-agent -e agents/host-control-service
Push-Location apps/mobile
flutter pub get --enforce-lockfile
Pop-Location
```

Activate the Python environment before running root Python scripts:

```powershell
.\.venv\Scripts\Activate.ps1
```

### Repository-wide formatting, linting, typing, builds, and tests

```powershell
npm run format
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
npm run check
```

`npm run check` is the non-mutating aggregate. Run `npm run format` first when
files need formatting. It validates Prisma and the migration diff but does not
start infrastructure or mutate a database.

On machines without Flutter SDK, run the subset without mobile checks:
`npm run format:check:node && npm run format:check:python && npm run lint:node && npm run lint:python && npm run typecheck && npm run db:validate && npm run db:migration:check && npm run build:node && npm run build:python && npm run test:node && npm run test:python && npm run infra:validate`

### Next.js administration dashboard

```powershell
npm run dev:admin
npm run typecheck --workspace @ruach/admin
npm run build --workspace @ruach/admin
npm run test --workspace @ruach/admin
```

### NestJS API

```powershell
npm run dev:api
npm run typecheck --workspace @ruach/api
npm run build --workspace @ruach/api
npm run test --workspace @ruach/api
```

The explicitly public API endpoints are `GET /health/live`, `GET /health/ready`,
and seven unauthenticated identity routes under `/v1/auth`: `device-workspaces`,
`registrations`, `email-verifications`, `login`, `refresh`,
`password-reset-requests`, and `password-resets`. Every other route requires
authentication. A new public endpoint must be added here and in
`docs/api-specification.md` in the same change.

### BullMQ workers

```powershell
npm run dev:worker
npm run dev:notification-worker
npm run build --workspace @ruach/worker --workspace @ruach/notification-worker
npm run test --workspace @ruach/worker --workspace @ruach/notification-worker
```

### Prisma and local test database

```powershell
npm run db:generate
npm run db:validate
npm run db:migration:check
npm run db:migrate
npm run infra:up
npm run db:test:setup
npm run db:seed
npm run db:seed:test
```

`db:test:setup` rejects non-local URLs and database names that do not end in
`_test`. `db:migrate` applies pending migrations to the database that
`DATABASE_URL` names, and `db:seed:test` seeds the one that `TEST_DATABASE_URL`
names. The seed is find-or-create except for the demo deployment, which it adds
whenever the demo user has none left in `PENDING`: re-running it against a
database where the worker has moved that deployment on adds another. Every
script that loads an environment file prefers `.env` over `.env.example`; set
`RUACH_ENV_FILE` to run another file instead, which is how the documented
`.env.example` configuration can be run on a machine that has a personal
`.env`. Product models and migrations live in `packages/database/prisma`; run
`npm run db:generate` after changing the schema.

### Jest and Playwright

```powershell
npm run test:node
npm run test --workspace @ruach/e2e
```

Without `RUN_INTEGRATION_TESTS=true`, Playwright runs only
`tests/e2e/tests/foundation.spec.ts` and does not launch a browser. With it set,
the API specs run against a live stack. To bring one up: `npm run infra:up`,
`npm run db:test:setup`, `npm run db:seed:test`, then start the API, the worker
and the notification worker on the test database, each as
`npm exec -- node scripts/with-env.mjs --test-database npm run start --workspace @ruach/<name>`,
and wait until `/health/ready` answers on ports 3001, 3002 and 3003. The suite
reads each trader's verification mail from Mailpit. The dashboard browser
suites and the staff API suites are skipped unless the `E2E_*` staff
credentials are set, and nothing in the repository creates staff accounts; when
they are set, `admin-dashboard.spec.ts` needs Chromium and the admin dashboard
on `http://localhost:4000`. The CI job `End-to-end tests` runs this same
procedure.

### Flutter Android application

Run these commands from `apps/mobile`:

```powershell
flutter pub get --enforce-lockfile
dart format lib test
dart format --output=none --set-exit-if-changed lib test
flutter analyze
flutter test
flutter build apk --debug
```

The build requires JDK 17 and Android SDK Platform 36. Release signing and
production Android builds are not authorized in this milestone.

### Python agents

After activating `.venv`, run from the repository root:

```powershell
python -m ruff format agents
python -m ruff format --check agents
python -m ruff check agents
python -m mypy -p ruach_agent_common -p ruach_terminal_agent -p ruach_simulated_terminal_agent -p ruach_host_control_service
python -m compileall -q agents
python -m pytest agents
```

Run the agent processes only when their health ports are free:

```powershell
python -m ruach_terminal_agent
python -m ruach_simulated_terminal_agent
python -m ruach_host_control_service
```

### Docker Compose infrastructure

```powershell
npm run infra:validate
npm run infra:up
docker compose --env-file .env.example ps --all
npm run db:test:setup
npm run db:seed
npm run infra:down
```

`infra:up` waits for PostgreSQL, Redis, S3Mock (local S3 test double), Mailpit,
and ClamAV to become healthy, then creates or verifies the private local
artifact bucket. Object storage has no console UI; the bucket is ephemeral
and re-uploads are needed after `infra:down`.

Contributors must run every command relevant to their change before finishing
and record commands and outcomes in the final structured report.
