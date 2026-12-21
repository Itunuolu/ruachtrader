# RuachTrader

RuachTrader is a demo-only, mobile-controlled platform for operating a trader-owned compiled MetaTrader 5 Expert Advisor. This repository currently contains the approved architecture and the Milestone 1 engineering foundation only. It does not contain authentication, broker connectivity, EA upload, terminal control, or trading behavior.

## Repository layout

- `apps/mobile`: Flutter Android application shell.
- `apps/admin`: Next.js administration dashboard shell.
- `services/api`: NestJS API with explicitly public minimal health endpoints.
- `services/worker`: BullMQ control-worker shell; no product jobs are accepted.
- `services/notification-worker`: BullMQ notification-worker shell; no notification delivery is implemented.
- `agents/terminal-agent`: Non-admin Python terminal-agent shell.
- `agents/simulated-terminal-agent`: Safe simulated terminal-agent shell.
- `agents/host-control-service`: Separate privileged-boundary shell with no host operations.
- `packages`: Shared contracts, database, configuration, observability, and security-domain abstractions.
- `docs`: Approved product, architecture, security, delivery, and operations documents.

## Prerequisites

- Node.js 24 and npm 11.
- Python 3.12.
- Flutter 3.44 on the stable channel.
- JDK 17 and an Android SDK supported by Flutter for Android builds.
- Docker Desktop with Docker Compose v2 or later.

No global JavaScript CLI is required. npm installs the pinned workspace tools.

## First-time setup

```powershell
npm ci
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install --upgrade pip
.\.venv\Scripts\python -m pip install -r requirements-dev.txt
.\.venv\Scripts\python -m pip install -e agents/common -e agents/terminal-agent -e agents/simulated-terminal-agent -e agents/host-control-service
Push-Location apps/mobile
flutter pub get --enforce-lockfile
Pop-Location
Copy-Item .env.example .env
```

The committed `.env.example` contains placeholders only. Replace every `change_me` value in the ignored local `.env` before using infrastructure outside an isolated developer workstation. Never commit `.env`.

## Local infrastructure

Validate and start PostgreSQL, Redis, S3Mock (local S3 test double), Mailpit, and ClamAV:

```powershell
npm run infra:validate
npm run infra:up
npm run db:validate
npm run db:migration:check
npm run db:test:setup
npm run db:seed
```

Local consoles:

- Mailpit: `http://127.0.0.1:8025`

(Local object storage is Adobe S3Mock on `http://127.0.0.1:9000` with no
console UI; the bucket is created by `npm run infra:up`. Its store is
ephemeral: re-upload artifacts after `npm run infra:down`.)

Stop services without deleting volumes:

```powershell
npm run infra:down
```

## Development processes

Run each process in a separate terminal:

```powershell
npm run dev:admin
npm run dev:api
npm run dev:worker
npm run dev:notification-worker
.\.venv\Scripts\python -m ruach_terminal_agent
.\.venv\Scripts\python -m ruach_simulated_terminal_agent
```

Only health/foundation behavior exists. The worker queues reject unknown jobs by design.

## Required checks

With the Python virtual environment activated and Flutter on `PATH`:

```powershell
npm run format
npm run lint
npm run typecheck
npm run build
npm test
npm run infra:validate
```

`npm run check` runs the non-mutating aggregate after formatting has already been applied.

## Safety boundary

- Use synthetic data and MT5 demo accounts only.
- No real broker endpoint or credential belongs in any environment.
- Do not add authentication or EA behavior before its approved milestone.
- Health responses contain no dependency, host, version, credential, or environment details.
- Structured logs use redaction and correlation IDs; they are not audit events.
