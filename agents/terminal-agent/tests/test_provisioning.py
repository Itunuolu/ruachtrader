import pytest
from ruach_terminal_agent.mt5_adapter import FakeMt5Adapter, Mt5Order, Mt5Position
from ruach_terminal_agent.provisioning import (
    ProvisioningOrchestrator,
)


def _make_dummy_callable(result=None):
    def fn(*args, **kwargs):
        return result

    return fn


def test_provision_success() -> None:
    created = False

    def create_dir():
        nonlocal created
        created = True

    adapter = FakeMt5Adapter()
    orchestrator = ProvisioningOrchestrator(
        create_directory=create_dir,
        place_ex5=_make_dummy_callable("/fake/test.ex5"),
        place_settings=_make_dummy_callable("/fake/test.set"),
        write_config=_make_dummy_callable("/fake/config.ini"),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable("/tmp/test.ex5"),
        download_credential_package=_make_dummy_callable(
            {"accountNumber": 12345, "password": "testpass", "server": "DemoServer"}
        ),
        download_url=_make_dummy_callable("http://download.url/test.ex5"),
    )

    result = orchestrator.provision("deploy-001", {"mt5InstallPath": None})
    assert result.success
    assert result.status == "provisioned"
    assert created
    assert result.details["credentialsFetched"]
    assert adapter.get_connection_status().connected


def test_provision_failure_cleanup() -> None:
    cleaned = False

    def create_dir():
        raise RuntimeError("Directory creation failed")

    def clean_up():
        nonlocal cleaned
        cleaned = True

    adapter = FakeMt5Adapter()
    orchestrator = ProvisioningOrchestrator(
        create_directory=create_dir,
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=clean_up,
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.provision("deploy-001", {})
    assert not result.success
    assert result.status == "provision_failed"
    assert cleaned


def test_install_ea_success() -> None:
    adapter = FakeMt5Adapter()
    placed = []

    def place_ex5(source, sha256):
        placed.append((source, sha256))
        return "/mock/Experts/test.ex5"

    url_called = []

    def download_url(key):
        url_called.append(key)
        return "http://download.url/file"

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=place_ex5,
        place_settings=_make_dummy_callable("/mock/Presets/test.set"),
        write_config=_make_dummy_callable("/mock/config.ini"),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable("/tmp/test.ex5"),
        download_credential_package=_make_dummy_callable({"password": "testpass"}),
        download_url=download_url,
    )

    result = orchestrator.install_ea(
        "deploy-001",
        {
            "eaStorageKey": "users/1/artifacts/abc.ex5",
            "eaSha256": "a" * 64,
            "symbol": "EURUSD",
            "timeframe": "PERIOD_H1",
        },
    )
    assert result.success
    assert result.status == "installed"
    assert result.ex5_path == "/mock/Experts/test.ex5"
    assert url_called == ["users/1/artifacts/abc.ex5"]


def test_start_ea_success() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()

    def download_cred(deployment_id):
        return {
            "accountNumber": 12345,
            "password": "testpass123",
            "server": "Deriv-Demo",
            "broker": "Deriv",
        }

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=adapter.start_ea,
        adapter_stop=adapter.stop_ea,
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=download_cred,
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.start_ea(
        "deploy-001",
        {},
    )
    assert result.status == "started"
    assert result.output["accountMask"] == "***2345"
    assert result.output["server"] == "Deriv-Demo"
    assert result.output["isDemo"] is True
    assert result.output["automatedTrading"] is True


def test_start_ea_rejects_real_account_mode() -> None:
    adapter = FakeMt5Adapter(is_demo=False)
    adapter.initialize()

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=adapter.start_ea,
        adapter_stop=adapter.stop_ea,
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(
            {
                "accountNumber": 12345,
                "password": "synthetic-password",
                "server": "Deriv-Demo",
                "broker": "Deriv",
            }
        ),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.start_ea("deploy-001", {})

    assert result.status == "failed"
    assert result.error_message == "Only verified demo accounts are allowed"
    assert not adapter.get_connection_status().automated_trading_enabled


def test_start_ea_missing_credentials() -> None:
    adapter = FakeMt5Adapter()
    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(None),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.start_ea("deploy-001", {})
    assert result.status == "failed"
    assert result.error_message is not None


def test_stop_ea() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "pass", "DemoServer")

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.stop_ea()
    assert result.status == "stopped"


def test_stop_ea_reauthenticates_demo_and_rejects_pending_orders() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "pass", "Deriv-Demo")
    adapter.start_ea()
    adapter.add_order(
        Mt5Order(
            ticket=100,
            symbol="EURUSD",
            order_type=2,
            volume=0.2,
            open_price=1.25,
            stop_loss=0.0,
            take_profit=0.0,
            comment="synthetic pending order",
            expiration=None,
        )
    )

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=adapter.start_ea,
        adapter_stop=adapter.stop_ea,
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(
            {
                "accountNumber": 12345,
                "password": "synthetic-password",
                "server": "Deriv-Demo",
                "broker": "Deriv",
            }
        ),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.stop_ea("00000000-0000-4000-8000-000000000001")

    assert result.status == "failed"
    assert result.error_message == "MT5 still has pending orders after EA stop"
    assert not adapter.get_connection_status().automated_trading_enabled


def test_stop_ea_cancels_pending_orders_before_success() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "pass", "Deriv-Demo")
    adapter.start_ea()
    adapter.add_order(
        Mt5Order(
            ticket=100,
            symbol="EURUSD",
            order_type=2,
            volume=0.2,
            open_price=1.25,
            stop_loss=0.0,
            take_profit=0.0,
            comment="synthetic pending order",
            expiration=None,
        )
    )

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=adapter.start_ea,
        adapter_stop=adapter.stop_ea,
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(
            {
                "accountNumber": 12345,
                "password": "synthetic-password",
                "server": "Deriv-Demo",
                "broker": "Deriv",
            }
        ),
        download_url=_make_dummy_callable(),
        adapter_cancel_all_orders=adapter.cancel_all_orders,
    )

    result = orchestrator.stop_ea("00000000-0000-4000-8000-000000000001")

    assert result.status == "stopped"
    assert adapter.get_orders() == ()
    assert not adapter.get_connection_status().automated_trading_enabled


def test_collect_snapshot() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "pass", "DemoServer")
    adapter.add_position(
        Mt5Position(
            ticket=1,
            symbol="EURUSD",
            position_type=0,
            volume=0.1,
            open_price=1.1000,
            current_price=1.1050,
            profit=5.0,
            swap=0.0,
            comment="",
        )
    )

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.collect_snapshot()
    assert result.status == "snapshot_collected"
    assert result.output is not None
    assert len(result.output["positions"]) == 1


def test_close_position() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "pass", "DemoServer")
    adapter.add_position(
        Mt5Position(
            ticket=42,
            symbol="EURUSD",
            position_type=0,
            volume=0.1,
            open_price=1.1000,
            current_price=1.1050,
            profit=5.0,
            swap=0.0,
            comment="",
        )
    )

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.close_position({"ticket": 42})
    assert result.status == "closed"


def test_close_all() -> None:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "pass", "DemoServer")
    for i in range(3):
        adapter.add_position(
            Mt5Position(
                ticket=100 + i,
                symbol="EURUSD",
                position_type=0,
                volume=0.1,
                open_price=1.1000,
                current_price=1.1050,
                profit=0.0,
                swap=0.0,
                comment="",
            )
        )

    orchestrator = ProvisioningOrchestrator(
        create_directory=_make_dummy_callable(),
        place_ex5=_make_dummy_callable(),
        place_settings=_make_dummy_callable(),
        write_config=_make_dummy_callable(),
        verify_directory=_make_dummy_callable(True),
        clean_up=_make_dummy_callable(),
        quarantine_unexpected=_make_dummy_callable([]),
        adapter_initialize=adapter.initialize,
        adapter_login=adapter.login,
        adapter_start=_make_dummy_callable(),
        adapter_stop=_make_dummy_callable(),
        adapter_restart=_make_dummy_callable(),
        adapter_get_snapshot=adapter.take_snapshot,
        adapter_close_position=adapter.close_position,
        adapter_close_all=adapter.close_all_positions,
        adapter_get_status=adapter.get_connection_status,
        download_file=_make_dummy_callable(),
        download_credential_package=_make_dummy_callable(),
        download_url=_make_dummy_callable(),
    )

    result = orchestrator.close_all()
    assert result.status == "closed"
    assert result.output["closedAll"]


DEPLOYMENT_ID = "00000000-0000-4000-8000-000000000001"


def _orchestrator(adapter: FakeMt5Adapter, **overrides) -> ProvisioningOrchestrator:
    arguments: dict = {
        "create_directory": _make_dummy_callable(),
        "place_ex5": _make_dummy_callable(),
        "place_settings": _make_dummy_callable(),
        "write_config": _make_dummy_callable(),
        "verify_directory": _make_dummy_callable(False),
        "clean_up": _make_dummy_callable(),
        "quarantine_unexpected": _make_dummy_callable([]),
        "adapter_initialize": adapter.initialize,
        "adapter_login": adapter.login,
        "adapter_start": adapter.start_ea,
        "adapter_stop": adapter.stop_ea,
        "adapter_restart": _make_dummy_callable(),
        "adapter_get_snapshot": adapter.take_snapshot,
        "adapter_close_position": adapter.close_position,
        "adapter_close_all": adapter.close_all_positions,
        "adapter_get_status": adapter.get_connection_status,
        "adapter_cancel_all_orders": adapter.cancel_all_orders,
        "download_file": _make_dummy_callable(),
        "download_credential_package": _make_dummy_callable(
            {
                "accountNumber": 12345,
                "password": "synthetic-password",
                "server": "Deriv-Demo",
                "broker": "Deriv",
            }
        ),
        "download_url": _make_dummy_callable(),
    }
    arguments.update(overrides)
    return ProvisioningOrchestrator(**arguments)


def _running_adapter() -> FakeMt5Adapter:
    adapter = FakeMt5Adapter()
    adapter.initialize()
    adapter.login(12345, "synthetic-password", "Deriv-Demo")
    adapter.start_ea()
    return adapter


def _position(ticket: int) -> Mt5Position:
    return Mt5Position(
        ticket=ticket,
        symbol="EURUSD",
        position_type=0,
        volume=0.1,
        open_price=1.1000,
        current_price=1.1050,
        profit=0.0,
        swap=0.0,
        comment="",
    )


def _order(ticket: int) -> Mt5Order:
    return Mt5Order(
        ticket=ticket,
        symbol="EURUSD",
        order_type=2,
        volume=0.2,
        open_price=1.25,
        stop_loss=0.0,
        take_profit=0.0,
        comment="synthetic pending order",
        expiration=None,
    )


def test_disable_automated_trading_succeeds_only_on_the_mt5_report() -> None:
    adapter = _running_adapter()
    assert adapter.get_connection_status().automated_trading_enabled

    result = _orchestrator(adapter).disable_automated_trading(DEPLOYMENT_ID)

    assert result.status == "automation_disabled"
    assert result.error_message is None
    assert result.output == {"automatedTrading": False}
    assert not adapter.get_connection_status().automated_trading_enabled


def test_disable_automated_trading_fails_while_mt5_still_reports_it_on() -> None:
    adapter = _running_adapter()

    result = _orchestrator(adapter, adapter_stop=_make_dummy_callable()).disable_automated_trading(
        DEPLOYMENT_ID
    )

    assert result.status == "failed"
    assert result.error_message == "MT5 did not confirm automated trading was disabled"
    assert result.output is None


def test_stop_ea_fails_when_no_connected_terminal_can_confirm_it() -> None:
    # A terminal that is not connected also reports automation as off; that is
    # not an observation.
    adapter = FakeMt5Adapter()

    result = _orchestrator(adapter).stop_ea()

    assert result.status == "failed"
    assert result.error_message == "MT5 did not confirm automated trading was disabled"


def test_stop_ea_reports_the_observed_automation_state() -> None:
    adapter = _running_adapter()

    result = _orchestrator(adapter).stop_ea(DEPLOYMENT_ID)

    assert result.status == "stopped"
    assert result.output == {"positions": 0, "orders": 0, "automatedTrading": False}


def test_close_position_fails_while_the_position_is_still_open() -> None:
    adapter = _running_adapter()
    adapter.add_position(_position(42))

    result = _orchestrator(adapter, adapter_close_position=_make_dummy_callable()).close_position(
        {"ticket": 42}
    )

    assert result.status == "failed"
    assert result.error_message == "MT5 still reports position 42 as open"


@pytest.mark.parametrize("payload", [{}, {"ticket": True}, {"ticket": 0}, {"ticket": -7}])
def test_close_position_requires_a_position_identifier(payload: dict) -> None:
    result = _orchestrator(FakeMt5Adapter()).close_position(payload)

    assert result.status == "failed"
    assert result.error_message == "CLOSE_POSITION requires the position identifier"


def test_close_all_fences_the_ea_and_reports_an_empty_account() -> None:
    adapter = _running_adapter()
    adapter.add_position(_position(100))
    adapter.add_position(_position(101))
    adapter.add_order(_order(200))

    result = _orchestrator(adapter).close_all()

    assert result.status == "closed"
    assert result.output == {"closedAll": True, "orders": 0, "positions": 0}
    assert adapter.get_positions() == ()
    assert adapter.get_orders() == ()
    assert not adapter.get_connection_status().automated_trading_enabled


def test_close_all_fails_while_any_order_or_position_remains() -> None:
    adapter = _running_adapter()
    adapter.add_position(_position(100))

    result = _orchestrator(adapter, adapter_close_all=_make_dummy_callable()).close_all()

    assert result.status == "failed"
    assert result.error_message == (
        "MT5 still reports open orders or positions after the close-all request"
    )


def test_restart_terminal_succeeds_on_a_reconnected_terminal() -> None:
    adapter = _running_adapter()
    adapter.stop_ea()

    result = _orchestrator(adapter).restart_terminal()

    assert result.status == "restarted"
    assert result.output == {"connected": True, "automatedTrading": False}


def test_restart_terminal_fails_when_the_terminal_did_not_reconnect() -> None:
    result = _orchestrator(FakeMt5Adapter()).restart_terminal()

    assert result.status == "failed"
    assert result.error_message == "MT5 did not reconnect after the terminal restart"


def test_restart_terminal_fails_when_automated_trading_resumed() -> None:
    # The restart left the account connected but did not detach the EA.
    adapter = _running_adapter()

    result = _orchestrator(adapter, adapter_restart=_make_dummy_callable()).restart_terminal()

    assert result.error_message == "MT5 resumed automated trading after the terminal restart"


class _DeploymentDirectory:
    def __init__(self, removable: bool = True) -> None:
        self.removable = removable
        self.present = True
        self.clean_ups = 0

    def clean_up(self) -> None:
        self.clean_ups += 1
        if self.removable:
            self.present = False

    def verify(self) -> bool:
        return self.present


def test_terminate_stops_the_ea_and_removes_the_deployment_files() -> None:
    adapter = _running_adapter()
    adapter.add_order(_order(200))
    directory = _DeploymentDirectory()
    shutdowns: list[str] = []

    result = _orchestrator(
        adapter,
        clean_up=directory.clean_up,
        verify_directory=directory.verify,
        adapter_shutdown=lambda: shutdowns.append("shutdown"),
    ).terminate(DEPLOYMENT_ID)

    assert result.status == "terminated"
    assert result.output == {"orders": 0}
    assert adapter.get_orders() == ()
    assert shutdowns == ["shutdown"]
    assert directory.clean_ups == 1
    assert not directory.present


def test_terminate_keeps_the_runtime_while_a_pending_order_remains() -> None:
    adapter = _running_adapter()
    adapter.add_order(_order(200))
    directory = _DeploymentDirectory()

    result = _orchestrator(
        adapter,
        clean_up=directory.clean_up,
        verify_directory=directory.verify,
        adapter_cancel_all_orders=None,
    ).terminate(DEPLOYMENT_ID)

    assert result.status == "failed"
    assert result.error_message == "MT5 still has pending orders; deployment resources were kept"
    assert directory.clean_ups == 0
    assert directory.present


def test_terminate_fails_when_the_deployment_files_survive() -> None:
    directory = _DeploymentDirectory(removable=False)

    result = _orchestrator(
        _running_adapter(),
        clean_up=directory.clean_up,
        verify_directory=directory.verify,
    ).terminate(DEPLOYMENT_ID)

    assert result.status == "failed"
    assert result.error_message == "Deployment directory could not be removed"


def test_terminate_signs_in_again_before_resolving_orders() -> None:
    adapter = _running_adapter()
    adapter.add_order(_order(200))
    events: list[str] = []

    def record(name: str, operation) -> None:
        events.append(name)
        operation()

    result = _orchestrator(
        adapter,
        adapter_stop=lambda: record("stop", adapter.stop_ea),
        adapter_login=lambda *args: record("login", lambda: adapter.login(*args)),
        adapter_cancel_all_orders=lambda: record("cancel", adapter.cancel_all_orders),
        clean_up=lambda: record("clean_up", lambda: None),
        verify_directory=lambda: False,
    ).terminate(DEPLOYMENT_ID)

    assert result.status == "terminated"
    assert events == ["stop", "login", "cancel", "clean_up"]


def test_close_all_fences_and_signs_in_again_before_touching_the_broker() -> None:
    adapter = _running_adapter()
    adapter.add_order(_order(200))
    adapter.add_position(_position(100))
    events: list[str] = []

    def record(name: str, operation) -> None:
        events.append(name)
        operation()

    result = _orchestrator(
        adapter,
        adapter_stop=lambda: record("stop", adapter.stop_ea),
        adapter_login=lambda *args: record("login", lambda: adapter.login(*args)),
        adapter_cancel_all_orders=lambda: record("cancel", adapter.cancel_all_orders),
        adapter_close_all=lambda: record("close", adapter.close_all_positions),
    ).close_all(DEPLOYMENT_ID)

    assert result.status == "closed"
    assert events == ["stop", "login", "cancel", "close"]
    assert adapter.get_orders() == ()
    assert adapter.get_positions() == ()
