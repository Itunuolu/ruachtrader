# Python agents

Python 3.12 packages, each installed editable from the repository root:

- `terminal-agent` is the non-admin Windows terminal agent. It enrolls the host, polls for signed commands, and verifies each one (schema, canonical digest, manifest binding, HMAC-SHA256 signature, expiry, target, epochs and the replay journal) before any effect. It provisions a portable MT5 terminal, installs the EA and settings with SHA-256 verification, reports signed telemetry and demo attestations, and relays safety leases between the API and host-control. `ruach-independent-demo-verifier` is the separate process for the verification host.
- `simulated-terminal-agent` runs the same command loop against a fake MT5 adapter with no-op provisioning. It cannot contact a broker.
- `host-control-service` is the privileged Windows service behind a named pipe. It holds the runtime manifest, admits signed host requests, and runs the independent safety guard and its staleness latch.
- `common` provides environment validation, redacted structured logs, correlation context, and minimal health endpoints.

The real MT5 adapter imports the optional `MetaTrader5` package (the `mt5` extra) and is selected only on Windows; everywhere else the fake adapter is used. Automated tests run against fakes only. `START_TERMINAL` is refused with `TRADING_ACTIVATION_GATE_CLOSED` until release evidence is approved, so no agent path starts an EA.
