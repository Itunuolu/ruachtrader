import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

import ruach_terminal_agent.mt5_adapter as mt5_adapter_module
from ruach_terminal_agent.mt5_adapter import (
    FakeMt5Adapter,
    Mt5ConnectionStatus,
    Mt5Deal,
    Mt5Error,
    Mt5Order,
    Mt5Position,
    Mt5RealAdapter,
    Mt5Snapshot,
    mt5_snapshot_to_api,
)


class TestFakeMt5Adapter:
    def test_initialize_and_shutdown(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        assert not adapter.shutdown_called
        adapter.shutdown()
        assert adapter.shutdown_called

    def test_login_and_connection(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "pass", "DemoServer")
        status = adapter.get_connection_status()
        assert status.connected
        assert status.account_number == 12345
        assert status.is_demo
        assert not status.automated_trading_enabled
        adapter.start_ea()
        assert adapter.get_connection_status().automated_trading_enabled
        adapter.stop_ea()
        assert not adapter.get_connection_status().automated_trading_enabled

    def test_failed_login(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.fail_next_login()
        raised = False
        try:
            adapter.login(12345, "wrong", "DemoServer")
        except Mt5Error:
            raised = True
        assert raised

    def test_take_snapshot(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "pass", "DemoServer")

        pos = Mt5Position(
            ticket=1001,
            symbol="EURUSD",
            position_type=0,
            volume=0.1,
            open_price=1.1000,
            current_price=1.1050,
            profit=50.0,
            swap=-0.5,
            comment="test",
        )
        adapter.add_position(pos)

        snapshot = adapter.take_snapshot()
        assert len(snapshot.positions) == 1
        assert snapshot.positions[0].ticket == 1001
        assert snapshot.connection.connected

    def test_close_position(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "pass", "DemoServer")

        pos = Mt5Position(
            ticket=1001,
            symbol="EURUSD",
            position_type=0,
            volume=0.1,
            open_price=1.1000,
            current_price=1.1050,
            profit=50.0,
            swap=-0.5,
            comment="test",
        )
        adapter.add_position(pos)
        adapter.close_position(1001)
        assert len(adapter.get_positions()) == 0

    def test_close_position_not_found(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        raised = False
        try:
            adapter.close_position(9999)
        except Mt5Error:
            raised = True
        assert raised

    def test_close_all_positions(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "pass", "DemoServer")

        for ticket in range(3):
            adapter.add_position(
                Mt5Position(
                    ticket=1000 + ticket,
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
        adapter.close_all_positions()
        assert len(adapter.get_positions()) == 0

    def test_cancel_all_orders_is_idempotent(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "pass", "Deriv-Demo")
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

        adapter.cancel_all_orders()
        adapter.cancel_all_orders()

        assert adapter.get_orders() == ()

    def test_snapshot_includes_all_data(self) -> None:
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
        adapter.add_order(
            Mt5Order(
                ticket=100,
                symbol="GBPUSD",
                order_type=2,
                volume=0.2,
                open_price=1.2500,
                stop_loss=1.2400,
                take_profit=1.2700,
                comment="limit",
                expiration=None,
            )
        )
        adapter.add_deal(
            Mt5Deal(
                ticket=1000,
                symbol="EURUSD",
                deal_type=0,
                volume=0.1,
                price=1.1000,
                profit=10.0,
                commission=-0.5,
                swap=0.0,
                comment="deal1",
                time=int(time.time()),
            )
        )

        snapshot = adapter.take_snapshot()
        assert len(snapshot.positions) == 1
        assert len(snapshot.orders) == 1
        assert len(snapshot.deals) == 1

    def test_automated_trading_flag(self) -> None:
        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "pass", "DemoServer")
        adapter.start_ea()
        assert adapter.get_connection_status().automated_trading_enabled

        adapter.set_automated_trading(False)
        assert not adapter.get_connection_status().automated_trading_enabled


class FakeRuntimeController:
    def __init__(self, root: str) -> None:
        self.root = root
        self.is_running = False
        self.launches: list[tuple[str, str]] = []
        self.restarts: list[tuple[str, str]] = []
        self.stopped = False

    def launch(self, executable: str, config: str) -> int:
        self.launches.append((executable, config))
        self.is_running = True
        return 7001

    def restart(self, executable: str, config: str) -> int:
        self.restarts.append((executable, config))
        self.is_running = True
        return 7002

    def stop(self) -> None:
        self.is_running = False
        self.stopped = True

    def verify_runtime_integrity(self) -> None:
        return


class FakeMt5Module:
    ACCOUNT_TRADE_MODE_DEMO = 0

    def __init__(self) -> None:
        self.initializations: list[tuple[str | None, int, bool]] = []
        self.logins: list[tuple[int, str, str, int]] = []
        self.shutdown_count = 0

    def initialize(self, path=None, timeout=0, portable=False):
        self.initializations.append((path, timeout, portable))
        return True

    def login(self, account, *, password, server, timeout):
        self.logins.append((account, password, server, timeout))
        return True

    def shutdown(self):
        self.shutdown_count += 1

    def last_error(self):
        return (1, "Success")

    def account_info(self):
        return SimpleNamespace(
            login=12345,
            currency="USD",
            balance=10000,
            equity=10000,
            margin=0,
            margin_free=10000,
            margin_level=0,
            server="Deriv-Demo",
            company="Deriv.com Limited",
            trade_mode=0,
            trade_allowed=True,
            trade_expert=True,
        )

    def terminal_info(self):
        return SimpleNamespace(
            trade_allowed=True,
            tradeapi_disabled=False,
        )


def test_real_adapter_manages_disabled_active_disabled_runtime(monkeypatch) -> None:
    fake_mt5 = FakeMt5Module()
    controllers: list[FakeRuntimeController] = []

    def controller_factory(root: str):
        controller = FakeRuntimeController(root)
        controllers.append(controller)
        return controller

    monkeypatch.setattr(mt5_adapter_module, "Mt5ProcessController", controller_factory)
    monkeypatch.setitem(sys.modules, "MetaTrader5", fake_mt5)

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable = root / "terminal_data" / "terminal64.exe"
        disabled = root / "terminal_data" / "Config" / "startup.ini"
        active = root / "terminal_data" / "Config" / "startup-active.ini"
        executable.parent.mkdir(parents=True)
        disabled.parent.mkdir(parents=True)
        executable.write_bytes(b"signed terminal")
        disabled.write_text("Enabled=0\n", encoding="utf-8")
        active.write_text("Enabled=1\n", encoding="utf-8")

        adapter = Mt5RealAdapter()
        adapter.configure_runtime(
            str(root),
            str(executable),
            str(disabled),
            str(active),
        )
        adapter.initialize(str(executable))
        adapter.login(12345, "synthetic-password", "Deriv-Demo")
        adapter.start_ea()
        adapter.login(12345, "synthetic-password", "Deriv-Demo")

        assert controllers[0].launches == [(str(executable), str(disabled))]
        assert controllers[0].restarts == [(str(executable), str(active))]
        assert adapter.get_connection_status().is_demo
        assert adapter.get_connection_status().automated_trading_enabled

        adapter.stop_ea()
        assert controllers[0].restarts[-1] == (str(executable), str(disabled))
        adapter.shutdown()
        assert controllers[0].stopped


class TestSnapshotConversion:
    def test_converts_full_snapshot(self) -> None:
        now = 1_700_000_000.0
        status = Mt5ConnectionStatus(
            connected=True,
            account_number=12345,
            account_currency="USD",
            account_balance=10000.50,
            account_equity=10200.00,
            account_margin=500.00,
            account_margin_free=9700.00,
            account_margin_level=2040.00,
            server="DemoServer",
            broker="DemoBroker",
            is_demo=True,
            trade_allowed=True,
            automated_trading_enabled=True,
            account_mode="HEDGING",
        )
        pos = Mt5Position(
            ticket=1,
            symbol="EURUSD",
            position_type=0,
            volume=0.1,
            open_price=1.10000,
            current_price=1.10500,
            profit=50.00,
            swap=-0.50,
            comment="test_pos",
        )
        order = Mt5Order(
            ticket=100,
            symbol="GBPUSD",
            order_type=2,
            volume=0.2,
            open_price=1.25000,
            stop_loss=1.24000,
            take_profit=1.27000,
            comment="limit_order",
            expiration=None,
        )
        deal = Mt5Deal(
            ticket=1000,
            symbol="EURUSD",
            deal_type=0,
            volume=0.1,
            price=1.10000,
            profit=10.00,
            commission=-0.50,
            swap=0.00,
            comment="deal1",
            time=int(now),
        )
        snapshot = Mt5Snapshot(
            connection=status,
            positions=(pos,),
            orders=(order,),
            deals=(deal,),
            collected_at=now,
        )

        result = mt5_snapshot_to_api(
            snapshot,
            "22222222-2222-4222-8222-222222222222",
            "33333333-3333-4333-8333-333333333333",
            1,
        )

        assert result["deploymentId"] == "22222222-2222-4222-8222-222222222222"
        assert result["terminalInstanceId"] == "33333333-3333-4333-8333-333333333333"
        assert result["schemaVersion"] == "RT-TELEMETRY-1"
        assert result["sequence"] == 1
        assert result["isDemo"] is True
        assert result["account"]["balance"] == "10000.5"
        assert result["account"]["equity"] == "10200.0"
        assert result["account"]["positionCount"] == 1
        assert result["account"]["pendingOrderCount"] == 1
        assert result["account"]["totalOpenVolume"] == "0.1"
        assert len(result["positions"]) == 1
        assert result["positions"][0]["symbol"] == "EURUSD"
        assert result["positions"][0]["type"] == "BUY"
        assert len(result["orders"]) == 1
        assert result["orders"][0]["type"] == "BUY_LIMIT"
        assert len(result["deals"]) == 1
        assert result["deals"][0]["type"] == "BUY"
        assert result["deals"][0]["entry"] == "ENTRY"

    def test_rejects_precision_that_would_require_rounding(self) -> None:
        import pytest

        adapter = FakeMt5Adapter()
        adapter.initialize()
        adapter.login(12345, "synthetic-password", "Deriv-Demo")
        adapter.add_position(
            Mt5Position(
                ticket=1,
                symbol="EURUSD",
                position_type=0,
                volume=0.1234567,
                open_price=1.1,
                current_price=1.1,
                profit=0.0,
                swap=0.0,
                comment="",
            )
        )

        with pytest.raises(Mt5Error, match="6-decimal precision"):
            mt5_snapshot_to_api(
                adapter.take_snapshot(),
                "22222222-2222-4222-8222-222222222222",
                "33333333-3333-4333-8333-333333333333",
                1,
            )
