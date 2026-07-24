# Python agent foundations

The Python packages in this directory are Milestone 1 shells only:

- `terminal-agent` is the future non-admin outbound agent boundary.
- `simulated-terminal-agent` is the safe test/simulation boundary.
- `host-control-service` is the separate future privileged Windows boundary required by the architecture review.
- `common` provides environment validation, redacted structured logs, correlation context, and minimal health endpoints.

There is no MT5 import, process control, command execution, broker connectivity, credential handling, or Windows privilege operation. Unsupported capabilities are explicitly marked `not-implemented`.
