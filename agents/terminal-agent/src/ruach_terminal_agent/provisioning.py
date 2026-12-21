from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True, slots=True)
class ProvisioningResult:
    success: bool
    deployment_id: str
    status: str
    details: dict[str, Any] | None


@dataclass(frozen=True, slots=True)
class InstallResult:
    success: bool
    ex5_path: str | None
    settings_path: str | None
    status: str
    details: dict[str, Any] | None


@dataclass(frozen=True, slots=True)
class CommandOutput:
    status: str
    output: dict[str, Any] | None
    error_message: str | None


PROVISION_SUCCESS = "provisioned"
PROVISION_FAILED = "provision_failed"
INSTALL_SUCCESS = "installed"
INSTALL_FAILED = "install_failed"
START_SUCCESS = "started"
STOP_SUCCESS = "stopped"
RESTART_SUCCESS = "restarted"
SNAPSHOT_COLLECTED = "snapshot_collected"
CLOSE_SUCCESS = "closed"
TERMINATE_SUCCESS = "terminated"
AUTOMATION_DISABLED = "automation_disabled"
OPERATION_FAILED = "failed"


def _failed(message: str) -> CommandOutput:
    return CommandOutput(status=OPERATION_FAILED, output=None, error_message=message)


def _automation_off(snapshot: Any) -> bool:
    """True only when a connected MT5 reports automated trading as off.

    A disconnected terminal also reports the flag as off, and a missing flag
    reads as anything; neither is an observation, so neither confirms
    anything. A safety command succeeds only on an observation.
    """
    status = getattr(snapshot, "connection", None)
    return (
        getattr(status, "connected", None) is True
        and getattr(status, "automated_trading_enabled", None) is False
    )


def _mask_account_number(account_number: int | None) -> str | None:
    if account_number is None:
        return None
    value = str(account_number)
    return f"***{value[-4:]}" if len(value) > 4 else "****"


def _validate_demo_connection(
    status: Any,
    *,
    expected_account_number: int,
    expected_server: str,
    expected_broker: str | None,
) -> str | None:
    if not status.connected:
        return "MT5 did not establish a broker connection"
    if status.account_number != expected_account_number:
        return "MT5 connected to a different account"
    if not status.server or status.server.casefold() != expected_server.casefold():
        return "MT5 connected to a different broker server"
    if expected_broker and (
        not status.broker or expected_broker.casefold() not in status.broker.casefold()
    ):
        return "MT5 connected to a different broker"
    if not status.is_demo:
        return "Only verified demo accounts are allowed"
    return None


class ProvisioningOrchestrator:
    def __init__(
        self,
        create_directory: Any,
        place_ex5: Any,
        place_settings: Any,
        write_config: Any,
        verify_directory: Any,
        clean_up: Any,
        quarantine_unexpected: Any,
        adapter_initialize: Any,
        adapter_login: Any,
        adapter_start: Any,
        adapter_stop: Any,
        adapter_restart: Any,
        adapter_get_snapshot: Any,
        adapter_close_position: Any,
        adapter_close_all: Any,
        adapter_get_status: Any,
        download_file: Any,
        download_credential_package: Any,
        download_url: Any,
        stage_terminal: Any | None = None,
        adapter_cancel_all_orders: Any | None = None,
        adapter_shutdown: Any | None = None,
    ) -> None:
        self._create_dir = create_directory
        self._place_ex5 = place_ex5
        self._place_settings = place_settings
        self._write_config = write_config
        self._verify_dir = verify_directory
        self._clean_up = clean_up
        self._quarantine = quarantine_unexpected
        self._adapter_init = adapter_initialize
        self._adapter_login = adapter_login
        self._adapter_start = adapter_start
        self._adapter_stop = adapter_stop
        self._adapter_restart = adapter_restart
        self._adapter_snapshot = adapter_get_snapshot
        self._adapter_close_pos = adapter_close_position
        self._adapter_close_all = adapter_close_all
        self._adapter_status = adapter_get_status
        self._download = download_file
        self._download_cred = download_credential_package
        self._download_url = download_url
        self._stage_terminal = stage_terminal
        self._adapter_cancel_all_orders = adapter_cancel_all_orders
        self._adapter_shutdown = adapter_shutdown

    def provision(self, deployment_id: str, payload: dict[str, Any]) -> ProvisioningResult:
        try:
            self._create_dir()

            mt5_path = self._stage_terminal() if self._stage_terminal is not None else None
            self._adapter_init(mt5_path)

            cred_package = self._download_cred(deployment_id)
            if not cred_package:
                raise RuntimeError("No credential lease was issued for this deployment")

            account_number = cred_package.get("accountNumber")
            password = cred_package.get("password")
            server = cred_package.get("server")
            broker = cred_package.get("broker")
            if not account_number or not password or not server:
                raise RuntimeError("Credential lease is missing required MT5 connection fields")

            expected_account = int(account_number)
            self._adapter_login(expected_account, password, server)
            status = self._adapter_status()
            connection_error = _validate_demo_connection(
                status,
                expected_account_number=expected_account,
                expected_server=server,
                expected_broker=broker,
            )
            if connection_error:
                raise RuntimeError(connection_error)

            return ProvisioningResult(
                success=True,
                deployment_id=deployment_id,
                status=PROVISION_SUCCESS,
                details={
                    "mt5Initialized": True,
                    "credentialsFetched": True,
                    "connected": True,
                    "isDemo": True,
                    "accountMask": _mask_account_number(status.account_number),
                    "server": status.server,
                    "broker": status.broker,
                },
            )
        except Exception as exc:
            self._clean_up()
            return ProvisioningResult(
                success=False,
                deployment_id=deployment_id,
                status=PROVISION_FAILED,
                details={"error": str(exc)},
            )

    def install_ea(
        self,
        deployment_id: str,
        payload: dict[str, Any],
    ) -> InstallResult:
        try:
            ea_storage_key = payload.get("eaStorageKey")
            ea_sha256 = payload.get("eaSha256")
            settings_storage_key = payload.get("settingsStorageKey")
            settings_sha256 = payload.get("settingsSha256")
            if not isinstance(ea_storage_key, str) or not ea_storage_key.lower().endswith(".ex5"):
                raise RuntimeError("EA assignment must reference one .ex5 artifact")
            if (
                not isinstance(ea_sha256, str)
                or len(ea_sha256) != 64
                or any(c not in "0123456789abcdefABCDEF" for c in ea_sha256)
            ):
                raise RuntimeError("EA assignment is missing a valid SHA-256 digest")

            mt5_path = self._stage_terminal() if self._stage_terminal is not None else None
            self._adapter_init(mt5_path)

            ex5_url = self._download_url(ea_storage_key)
            if not ex5_url:
                return InstallResult(
                    success=False,
                    ex5_path=None,
                    settings_path=None,
                    status=INSTALL_FAILED,
                    details={"error": "Failed to get download URL for EA"},
                )

            local_ex5 = self._download(ex5_url)
            ex5_path = self._place_ex5(local_ex5, ea_sha256)

            settings_path: str | None = None
            if settings_storage_key:
                if (
                    not isinstance(settings_storage_key, str)
                    or not settings_storage_key.lower().endswith(".set")
                    or not isinstance(settings_sha256, str)
                    or len(settings_sha256) != 64
                    or any(c not in "0123456789abcdefABCDEF" for c in settings_sha256)
                ):
                    raise RuntimeError(
                        "Settings assignment must reference one .set artifact with a valid SHA-256"
                    )
                settings_url = self._download_url(settings_storage_key)
                if not settings_url:
                    raise RuntimeError("Failed to get download URL for EA settings")
                local_settings = self._download(settings_url)
                settings_path = self._place_settings(local_settings, settings_sha256)

            config = {
                "expertPath": ex5_path,
                "settingsPath": settings_path or "",
                "symbol": payload.get("symbol", "EURUSD"),
                "timeframe": payload.get("timeframe", "PERIOD_H1"),
                "enabled": False,
                "allowLiveTrading": False,
            }
            startup_config_path = self._write_config(config)
            if not self._verify_dir():
                raise RuntimeError("Deployment directory verification failed after EA installation")

            return InstallResult(
                success=True,
                ex5_path=ex5_path,
                settings_path=settings_path,
                status=INSTALL_SUCCESS,
                details={
                    "ex5Path": ex5_path,
                    "settingsPath": settings_path,
                    "startupConfigPath": startup_config_path,
                    "symbol": config["symbol"],
                    "timeframe": config["timeframe"],
                    "dllImportsAllowed": False,
                    "automatedTradingEnabled": False,
                },
            )
        except Exception as exc:
            return InstallResult(
                success=False,
                ex5_path=None,
                settings_path=None,
                status=INSTALL_FAILED,
                details={"error": str(exc)},
            )

    def start_ea(self, deployment_id: str, payload: dict[str, Any]) -> CommandOutput:
        try:
            _ = payload
            credential_package = self._download_cred(deployment_id)
            if not credential_package:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="No credential lease was issued for this deployment",
                )

            account_number = credential_package.get("accountNumber")
            password = credential_package.get("password")
            server = credential_package.get("server")
            broker = credential_package.get("broker")

            if not account_number or not password or not server:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="Credential lease is missing required MT5 connection fields",
                )

            expected_account = int(account_number)
            self._adapter_login(expected_account, password, server)
            status = self._adapter_status()

            connection_error = _validate_demo_connection(
                status,
                expected_account_number=expected_account,
                expected_server=server,
                expected_broker=broker,
            )
            if connection_error:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message=connection_error,
                )

            self._adapter_start()
            self._adapter_login(expected_account, password, server)
            started_status = self._adapter_status()
            connection_error = _validate_demo_connection(
                started_status,
                expected_account_number=expected_account,
                expected_server=server,
                expected_broker=broker,
            )
            if connection_error:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message=connection_error,
                )
            if not started_status.automated_trading_enabled:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="MT5 did not confirm automated trading was enabled",
                )
            return CommandOutput(
                status=START_SUCCESS,
                output={
                    "accountMask": _mask_account_number(started_status.account_number),
                    "server": started_status.server,
                    "isDemo": started_status.is_demo,
                    "automatedTrading": started_status.automated_trading_enabled,
                },
                error_message=None,
            )
        except Exception as exc:
            return CommandOutput(
                status=OPERATION_FAILED,
                output=None,
                error_message=str(exc),
            )

    def _detach_ea(self, deployment_id: str | None) -> CommandOutput | None:
        """Stops the EA and returns a failure output, or None when it was stopped.

        Detaching the EA restarts MT5 and drops its session. With a
        deployment, the demo account is then signed in again on the runtime
        that no longer carries the EA: that connection is what is checked,
        and what later order and position operations need. A stop is not a
        confirmed stop until MT5 says so.
        """
        self._adapter_stop()
        if deployment_id is None:
            return None
        credential_package = self._download_cred(deployment_id)
        if not credential_package:
            return _failed("No credential lease was issued for this deployment")
        account_number = credential_package.get("accountNumber")
        password = credential_package.get("password")
        server = credential_package.get("server")
        broker = credential_package.get("broker")
        if not account_number or not password or not server:
            return _failed("Credential lease is missing required MT5 connection fields")
        expected_account = int(account_number)
        self._adapter_login(expected_account, password, server)
        stopped_status = self._adapter_status()
        connection_error = _validate_demo_connection(
            stopped_status,
            expected_account_number=expected_account,
            expected_server=server,
            expected_broker=broker,
        )
        if connection_error:
            return _failed(connection_error)
        if stopped_status.automated_trading_enabled:
            return _failed("MT5 did not confirm automated trading was disabled")
        return None

    def _account_without_pending_orders(self) -> Any:
        """Cancels what can be cancelled.

        Returns the account snapshot once no pending order remains, or a
        failure output when MT5 still reports one.
        """
        snapshot = self._adapter_snapshot()
        if snapshot.orders and self._adapter_cancel_all_orders is not None:
            self._adapter_cancel_all_orders()
            snapshot = self._adapter_snapshot()
        if snapshot.orders:
            return _failed("MT5 still has pending orders after EA stop")
        return snapshot

    def stop_ea(self, deployment_id: str | None = None) -> CommandOutput:
        try:
            failure = self._detach_ea(deployment_id)
            if failure is not None:
                return failure
            settled = self._account_without_pending_orders()
            if isinstance(settled, CommandOutput):
                return settled
            if not _automation_off(settled):
                return _failed("MT5 did not confirm automated trading was disabled")
            return CommandOutput(
                status=STOP_SUCCESS,
                output={
                    "positions": len(settled.positions),
                    "orders": len(settled.orders),
                    "automatedTrading": False,
                },
                error_message=None,
            )
        except Exception as exc:
            return _failed(str(exc))

    def disable_automated_trading(self, deployment_id: str) -> CommandOutput:
        """Switches automated trading off by moving MT5 to its runtime without the EA.

        This terminal has no switch that keeps the EA attached, so the
        command does what a stop does and then asks MT5. That answer, not
        the request, decides the result.
        """
        try:
            failure = self._detach_ea(deployment_id)
            if failure is not None:
                return failure
            if not _automation_off(self._adapter_snapshot()):
                return _failed("MT5 did not confirm automated trading was disabled")
            return CommandOutput(
                status=AUTOMATION_DISABLED,
                output={"automatedTrading": False},
                error_message=None,
            )
        except Exception as exc:
            return _failed(str(exc))

    def restart_terminal(self) -> CommandOutput:
        try:
            self._adapter_restart()
            restarted_status = self._adapter_status()
            if not restarted_status.connected:
                return _failed("MT5 did not reconnect after the terminal restart")
            if restarted_status.automated_trading_enabled:
                return _failed("MT5 resumed automated trading after the terminal restart")
            return CommandOutput(
                status=RESTART_SUCCESS,
                output={"connected": True, "automatedTrading": False},
                error_message=None,
            )
        except Exception as exc:
            return _failed(str(exc))

    def collect_snapshot(self) -> CommandOutput:
        try:
            snapshot = self._adapter_snapshot()
            return CommandOutput(
                status=SNAPSHOT_COLLECTED,
                output={
                    "connected": snapshot.connection.connected,
                    "balance": snapshot.connection.account_balance,
                    "equity": snapshot.connection.account_equity,
                    "positions": [
                        {
                            "ticket": p.ticket,
                            "symbol": p.symbol,
                            "volume": p.volume,
                            "profit": p.profit,
                        }
                        for p in snapshot.positions
                    ],
                },
                error_message=None,
            )
        except Exception as exc:
            return CommandOutput(
                status=OPERATION_FAILED,
                output=None,
                error_message=str(exc),
            )

    def close_position(self, payload: dict[str, Any]) -> CommandOutput:
        try:
            raw_ticket = payload.get("ticket")
            if isinstance(raw_ticket, bool):
                return _failed("CLOSE_POSITION requires the position identifier")
            ticket = int(raw_ticket if raw_ticket is not None else 0)
            if ticket <= 0:
                return _failed("CLOSE_POSITION requires the position identifier")
            self._adapter_close_pos(ticket)
            if any(p.ticket == ticket for p in self._adapter_snapshot().positions):
                return _failed(f"MT5 still reports position {ticket} as open")
            return CommandOutput(
                status=CLOSE_SUCCESS,
                output={"closedTicket": ticket},
                error_message=None,
            )
        except Exception as exc:
            return _failed(str(exc))

    def close_all(self, deployment_id: str | None = None) -> CommandOutput:
        """Fences the EA, cancels pending orders, closes every position, then checks.

        Detaching the EA restarts MT5 and drops its session, so the account is
        signed in again before anything is sent to the broker. MT5 running
        without the EA is what keeps new positions from opening while the old
        ones are closed; the account is read again afterwards, because a close
        request is not a closed position.
        """
        try:
            failure = self._detach_ea(deployment_id)
            if failure is not None:
                return failure
            if self._adapter_cancel_all_orders is not None:
                self._adapter_cancel_all_orders()
            self._adapter_close_all()
            snapshot = self._adapter_snapshot()
            if snapshot.orders or snapshot.positions:
                return _failed(
                    "MT5 still reports open orders or positions after the close-all request"
                )
            return CommandOutput(
                status=CLOSE_SUCCESS,
                output={"closedAll": True, "orders": 0, "positions": 0},
                error_message=None,
            )
        except Exception as exc:
            return _failed(str(exc))

    def terminate(self, deployment_id: str | None = None) -> CommandOutput:
        """Stops the EA, resolves pending orders, then removes the deployment's files.

        Pending orders stay live at the broker after the terminal is gone,
        so any that remain keep the runtime in place for a retry. The
        directory is only gone when a check says so.
        """
        try:
            failure = self._detach_ea(deployment_id)
            if failure is not None:
                return failure
            settled = self._account_without_pending_orders()
            if isinstance(settled, CommandOutput):
                return _failed("MT5 still has pending orders; deployment resources were kept")
            if self._adapter_shutdown is not None:
                self._adapter_shutdown()
            self._clean_up()
            if self._verify_dir():
                return _failed("Deployment directory could not be removed")
            return CommandOutput(
                status=TERMINATE_SUCCESS,
                output={"orders": 0},
                error_message=None,
            )
        except Exception as exc:
            return _failed(str(exc))
