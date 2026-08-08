# RuachTrader — Manual Windows MT5 Test Suite

> **Purpose**: Validate the MT5 terminal agent on a real Windows host with MetaTrader 5 installed.
> **Prerequisites**: Windows 10/11, MT5 build 5000+, demo account credentials, Python 3.12+.
> **Scope**: Terminal-agent provisioning, command execution, heartbeat, snapshots, error recovery.
> **CI**: These tests are **not** automated in CI. Run them on a dedicated Windows VM or lab machine.

---

## Setup

1. Install Python 3.12+ and create a virtual environment:

   ```powershell
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -e agents/terminal-agent
   ```

2. Configure `agents/terminal-agent/.env`:

   ```ini
   MT5_TERMINAL_PATH=C:\Program Files\MetaTrader 5\terminal64.exe
   MT5_ACCOUNT_NUMBER=12345678
   MT5_PASSWORD=YourDemoPassword
   MT5_SERVER=DemoServer
   REDIS_URL=redis://127.0.0.1:6379
   AGENT_PORT=3100
   AGENT_HEALTH_PORT=3101
   LOG_LEVEL=debug
   ```

3. Start the agent:

   ```powershell
   python -m ruach_terminal_agent
   ```

4. Confirm health: `curl http://127.0.0.1:3101/health/live` returns `{"status":"live"}`.

---

## Test 1: Agent Startup

| Step | Action                         | Expected                                     |
| ---- | ------------------------------ | -------------------------------------------- |
| 1.1  | Start agent with valid `.env`  | Agent logs `service_started` at INFO level   |
| 1.2  | Hit `GET /health/live`         | `{"status":"live"}`                          |
| 1.3  | Hit `GET /health/ready`        | `{"status":"ready"}` (if connected to Redis) |
| 1.4  | Check logs for `mt5_connected` | No errors                                    |

**Pass/Fail**: &#9744;

---

## Test 2: Provisioning

| Step | Action                                                                                 | Expected                        |
| ---- | -------------------------------------------------------------------------------------- | ------------------------------- |
| 2.1  | Platform sends command `PROVISION_TERMINAL` via Redis queue `ruach-foundation-control` | Agent receives command          |
| 2.2  | Agent validates command signature                                                      | Logs `command_signature_valid`  |
| 2.3  | Agent launches MT5 terminal                                                            | Windows MT5 window appears      |
| 2.4  | Agent logs into demo account                                                           | MT5 shows account in bottom bar |
| 2.5  | Agent reports `PROVISIONING_SUCCEEDED`                                                 | Event sent to audit             |

**Pass/Fail**: &#9744;

---

## Test 3: Command Execution

| Step | Action                                             | Expected                    |
| ---- | -------------------------------------------------- | --------------------------- |
| 3.1  | Send `DEPLOY_EA` command with valid EA `.ex5` path | Agent loads EA onto a chart |
| 3.2  | Send `START_EA` command                            | EA starts trading           |
| 3.3  | Send `STOP_EA` command                             | EA stops on chart           |
| 3.4  | Send `REMOVE_EA` command                           | EA removed from chart       |
| 3.5  | Send `CLOSE_ALL` command                           | All open positions closed   |

**Pass/Fail**: &#9744;

---

## Test 4: Heartbeats

| Step | Action                                                                          | Expected                                                         |
| ---- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 4.1  | Agent sends heartbeat to `POST /v1/terminal-instances/:id/heartbeat`            | HTTP 200                                                         |
| 4.2  | Heartbeat payload contains `status`, `cpuUsage`, `memoryUsage`, `uptimeSeconds` | All fields present                                               |
| 4.3  | Heartbeat interval ≤ 30 seconds                                                 | Log shows regular heartbeats                                     |
| 4.4  | Kill MT5 process manually                                                       | Next heartbeat shows `status: "error"` or agent attempts restart |

**Pass/Fail**: &#9744;

---

## Test 5: Account Snapshots

| Step | Action                                                                                      | Expected                                |
| ---- | ------------------------------------------------------------------------------------------- | --------------------------------------- |
| 5.1  | Agent sends snapshot to `POST /v1/deployments/:id/snapshot`                                 | HTTP 200                                |
| 5.2  | Snapshot contains `balance`, `equity`, `margin`, `marginLevel`, `freeMargin`                | All financial fields present as strings |
| 5.3  | Snapshot contains `openPositions[]` array                                                   | Array present (may be empty)            |
| 5.4  | Each position has `symbol`, `type`, `volume`, `openPrice`, `currentPrice`, `profit`, `swap` | All fields present                      |
| 5.5  | Snapshot interval ≤ 60 seconds                                                              | Regular snapshots in logs               |

**Pass/Fail**: &#9744;

---

## Test 6: Error Recovery

| Step | Action                                                             | Expected                                                                     |
| ---- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 6.1  | **Agent crash**: Kill Python agent process, restart                | Agent resumes, reconnects to Redis, continues heartbeats                     |
| 6.2  | **Terminal crash**: Kill `terminal64.exe`                          | Agent detects process exit, restarts terminal within 60s                     |
| 6.3  | **Redis outage**: Stop Redis, restart after 30s                    | Agent reconnects when Redis returns, backlogged commands replay              |
| 6.4  | **Network disconnect**: Unplug Ethernet 30s, reconnect             | Agent reconnects to Redis, resumes heartbeats                                |
| 6.5  | **Invalid credentials**: Set wrong MT5 password in `.env`, restart | Agent logs error, retries with backoff, never sends credentials in plaintext |

**Pass/Fail**: &#9744;

---

## Test 7: Command Security

| Step | Action                                      | Expected                                                      |
| ---- | ------------------------------------------- | ------------------------------------------------------------- |
| 7.1  | Send command with invalid HMAC signature    | Agent logs `invalid_signature`, rejects command               |
| 7.2  | Send command with expired timestamp         | Agent rejects with `command_expired`                          |
| 7.3  | Resend the same command (same `commandId`)  | Agent detects duplicate, returns success without re-executing |
| 7.4  | Send command with mismatched `deploymentId` | Agent rejects with `target_mismatch`                          |

**Pass/Fail**: &#9744;

---

## Test 8: Credential Security

| Step | Action                                                                   | Expected                                           |
| ---- | ------------------------------------------------------------------------ | -------------------------------------------------- |
| 8.1  | Agent requests credential grant via `POST /v1/credential-access-grants`  | Returns `grantId` and `expiresAt` (5 min)          |
| 8.2  | Agent consumes grant via `POST /v1/credential-access-grants/:id/consume` | Returns decrypted password                         |
| 8.3  | Consume same grant again                                                 | Returns 404 or 410 (already consumed)              |
| 8.4  | Wait 6 minutes, then consume                                             | Grant expired — returns 410                        |
| 8.5  | Check audit logs for credential access                                   | Audit event recorded with actor, target, timestamp |

**Pass/Fail**: &#9744;

---

## Test 9: Cleanup

| Step | Action                                              | Expected                                 |
| ---- | --------------------------------------------------- | ---------------------------------------- |
| 9.1  | Terminate deployment via API                        | Agent receives `STOP_DEPLOYMENT` command |
| 9.2  | Agent stops EA, removes from chart                  | Logs `ea_removed`                        |
| 9.3  | Agent closes MT5 terminal                           | `terminal64.exe` exits                   |
| 9.4  | Agent reports `TERMINATION_SUCCEEDED`               | Audit event recorded                     |
| 9.5  | Agent continues to accept new provisioning commands | Health endpoint still responds           |

**Pass/Fail**: &#9744;

---

## Test Results Summary

| Test                   | Result  | Notes |
| ---------------------- | ------- | ----- |
| 1. Agent Startup       | &#9744; |       |
| 2. Provisioning        | &#9744; |       |
| 3. Command Execution   | &#9744; |       |
| 4. Heartbeats          | &#9744; |       |
| 5. Account Snapshots   | &#9744; |       |
| 6. Error Recovery      | &#9744; |       |
| 7. Command Security    | &#9744; |       |
| 8. Credential Security | &#9744; |       |
| 9. Cleanup             | &#9744; |       |

**Tester**: \_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_
**Date**: \_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_\_

---

## Troubleshooting

| Symptom                  | Likely Cause                   | Resolution                                  |
| ------------------------ | ------------------------------ | ------------------------------------------- |
| Agent fails to start     | Missing `.env` or invalid path | Verify `MT5_TERMINAL_PATH` exists           |
| `mt5_connect` fails      | Wrong credentials or server    | Check account number, password, server name |
| EA not loading on chart  | EA file not found              | Verify `.ex5` path in command is accessible |
| Heartbeats not sending   | Redis connection lost          | Check `REDIS_URL`, restart agent            |
| Snapshots empty          | No open positions              | Open a demo trade manually to test          |
| Agent crashes on command | Unexpected MT5 state           | Restart MT5 and agent, check logs           |
