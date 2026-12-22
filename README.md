# RuachTrader

RuachTrader is a demo-only, mobile-controlled platform for operating a trader-owned compiled MetaTrader 5 Expert Advisor. The repository holds the approved architecture and an implementation of the demo-account MVP up to the M7 activation gate: device-bound identity, Deriv-Demo account registration with dual demo attestation, private EA upload with validation and malware scanning, deployment and signed command admission, supervisory risk evaluation, in-app notifications, the Python terminal agent and host-control service, and the approved AI chart scanner. Starting an EA is refused until release evidence is approved (see `docs/deriv-demo-verification-runbook.md`).

## Repository layout

- `apps/mobile`: Flutter Android application, wired to the API across sign-in, EA upload and scan status, the deployment wizard and controls, accounts, positions, orders, history, risk incidents, notifications and the chart scanner.
- `apps/admin`: Next.js administration dashboard. Staff sign-in goes through the API; its pages are not yet wired to live data.
- `services/api`: NestJS API. REST under `/v1` with JWT sessions, ownership checks and audited sensitive actions, plus machine-authenticated routes for terminal agents and the independent demo verifier.
- `services/worker`: BullMQ control worker for artifact scanning (ClamAV), command signing and dispatch, claim-lease recovery and risk evaluation.
- `services/notification-worker`: BullMQ notification worker. In-app notifications are delivered; push and email are not implemented.
- `agents/terminal-agent`: Non-admin Python terminal agent for Windows hosts: verifies signed commands, provisions a portable MT5 terminal, installs the EA, and reports signed telemetry and demo attestations.
- `agents/simulated-terminal-agent`: The same command loop against a fake MT5 adapter. It never contacts a broker.
- `agents/host-control-service`: Privileged Windows service behind a named pipe: runtime manifest, signed safety leases and the independent safety guard.
- `packages`: Shared contracts, database, audit, encryption, malware scanner, risk engine, configuration and observability.
- `docs`: Approved product, architecture, security, delivery, and operations documents.
- `infrastructure`: Terraform definitions for an AWS staging environment.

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

The API and workers read `.env` and need the local infrastructure below. The agents take their own configuration, and the terminal agent additionally needs a Windows host with MT5 installed.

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
- Starting an EA is refused twice on purpose: by the API's M7 activation gate and again by host-control. Do not bypass either; opening the gate is a separately approved decision.
- Health responses contain no dependency, host, version, credential, or environment details.
- Structured logs use redaction and correlation IDs; they are not audit events.
