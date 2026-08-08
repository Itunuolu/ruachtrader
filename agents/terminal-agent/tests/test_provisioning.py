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
