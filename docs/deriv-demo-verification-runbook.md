# Deriv demo dual-verification runbook

## Scope

This runbook is for M7-C3 stakeholder-demo verification only. It must use synthetic
credentials for a Deriv MT5 **demo** account. Never enter or test a real account.
Verification does not authorize EA startup; the API retains the independent release
gate.

## Required topology

- Host A runs the assigned Ruach terminal agent and its managed MT5 terminal.
- Host B is a separate Windows machine/VM and runs only
  `ruach-independent-demo-verifier` plus an approved MT5 installation.
- Host A's terminal host UUID must not equal
  `INDEPENDENT_DEMO_VERIFIER_HOST_ID`.
- The API/Host A/Host B copies of each shared purpose key must match, but the terminal
  token, verifier token, telemetry key, assigned-attestation key,
  verifier-attestation key, account-lookup key, and safety keys must all be distinct.

Use a secret manager or protected environment injection. Do not paste values into
source, screenshots, shell history, tickets, or logs.

## API configuration

Configure the variables documented in `services/api/.env.example`:

- `DEMO_VERIFIER_API_TOKEN`
- `DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY`
- `INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY`
- `ACCOUNT_ATTESTATION_LOOKUP_KEY`
- `INDEPENDENT_DEMO_VERIFIER_ID`
- `INDEPENDENT_DEMO_VERIFIER_HOST_ID`

The API rejects missing/short values, reused terminal/verifier tokens, reused
purpose-signing keys, and reused verifier process/host identities.

## Assigned terminal configuration

On Host A configure the normal terminal-agent variables plus:

- `DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY`
- `ACCOUNT_ATTESTATION_LOOKUP_KEY`

The agent attaches no credential to its evidence. When accepted telemetry carries a
pending challenge, it signs the MT5 connection it actually observes and posts that
evidence through the terminal-authenticated route.

## Independent verifier configuration and start

Install the repository Python packages using the authoritative commands in
`AGENTS.md`. On Host B inject the variables in
`agents/terminal-agent/verifier.env.example`, then run:

```powershell
ruach-independent-demo-verifier
```

The verifier claims one challenge at a time, logs in through MetaTrader 5, reads the
account identity/mode/currency/server/broker, signs the observation, clears its local
password reference, shuts down the adapter, and polls again. It never installs,
loads, starts, decompiles, or inspects the uploaded EA.

## Demo sequence

1. Add the exact curated `Deriv` / `Deriv-Demo` account in the mobile workspace.
2. Provision its deployment to a safe `STOPPED` state with current trusted telemetry.
3. Start the assigned terminal agent on Host A and the verifier on Host B.
4. Send `POST /v1/trading-accounts/{id}/verification-commands` with a new
   `Idempotency-Key` and the owned `deploymentId`.
5. Confirm the account progresses `VERIFYING` to `VERIFIED_DEMO`.
6. Confirm audit entries exist for request, assigned evidence, credential disclosure,
   independent evidence, and final success.
7. A start attempt must still return
   `M7 activation gate: release evidence is not yet approved`.

If the challenge expires, replace neither token nor credential; submit a new
idempotent verification request. If credentials are replaced, reverification is
mandatory. Any `REAL`, `CONTEST`, `UNKNOWN`, stale, mismatched, or common-host result
is an expected fail-closed outcome and must not be bypassed.
