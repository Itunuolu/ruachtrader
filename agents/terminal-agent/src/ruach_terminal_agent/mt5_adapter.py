from __future__ import annotations

import abc
import os
import time
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

from .mt5_runtime import Mt5ProcessController, Mt5RuntimeError


@dataclass(frozen=True, slots=True)
class Mt5ConnectionStatus:
    connected: bool
    account_number: int | None
    account_currency: str | None
    account_balance: float | None
    account_equity: float | None
    account_margin: float | None
    account_margin_free: float | None
    account_margin_level: float | None
    server: str | None
    broker: str | None
    is_demo: bool
    trade_allowed: bool
    automated_trading_enabled: bool
    account_mode: str | None = None


@dataclass(frozen=True, slots=True)
class Mt5Position:
    ticket: int
    symbol: str
    position_type: int
    volume: float
    open_price: float
    current_price: float
    profit: float
    swap: float
    comment: str


@dataclass(frozen=True, slots=True)
class Mt5Order:
    ticket: int
    symbol: str
    order_type: int
    volume: float
    open_price: float
    stop_loss: float
    take_profit: float
    comment: str
    expiration: int | None


@dataclass(frozen=True, slots=True)
class Mt5Deal:
    ticket: int
    symbol: str
    deal_type: int
    volume: float
    price: float
    profit: float
    commission: float
    swap: float
    comment: str
    time: int
    entry_type: int = 0


@dataclass(frozen=True, slots=True)
class Mt5Snapshot:
    connection: Mt5ConnectionStatus
    positions: tuple[Mt5Position, ...]
    orders: tuple[Mt5Order, ...]
    deals: tuple[Mt5Deal, ...]
    collected_at: float


class Mt5Error(RuntimeError):
    def __init__(self, message: str, code: int | None = None) -> None:
        super().__init__(message)
        self.code = code


_INIT_ERROR_MSG = "MT5 not initialized. Call initialize() first."
_LOGIN_ERROR_MSG = "MT5 not logged in. Call login() first."


class Mt5Adapter(abc.ABC):
    @abc.abstractmethod
    def configure_runtime(
        self,
        deployment_root: str,
        terminal_executable: str,
        disabled_config: str,
        active_config: str | None,
    ) -> None: ...

    @abc.abstractmethod
    def initialize(self, mt5_path: str | None = None) -> None: ...

    @abc.abstractmethod
    def shutdown(self) -> None: ...

    @abc.abstractmethod
    def login(
        self,
        account_number: int,
        password: str,
        server: str,
        timeout_seconds: int = 30,
    ) -> None: ...

    @abc.abstractmethod
    def get_connection_status(self) -> Mt5ConnectionStatus: ...

    @abc.abstractmethod
    def start_ea(self) -> None: ...

    @abc.abstractmethod
    def stop_ea(self) -> None: ...

    @abc.abstractmethod
    def get_positions(self) -> tuple[Mt5Position, ...]: ...

    @abc.abstractmethod
    def get_orders(self) -> tuple[Mt5Order, ...]: ...

    @abc.abstractmethod
    def get_deals(self, from_time: int | None = None) -> tuple[Mt5Deal, ...]: ...

    @abc.abstractmethod
    def take_snapshot(self) -> Mt5Snapshot: ...

    @abc.abstractmethod
    def close_position(self, ticket: int) -> None: ...

    @abc.abstractmethod
    def close_all_positions(self) -> None: ...

    @abc.abstractmethod
    def cancel_all_orders(self) -> None: ...


class Mt5RealAdapter(Mt5Adapter):
    """Adapter wrapping the MetaTrader5 Python package.

    Requires the ``MetaTrader5`` third-party package (install via
    ``pip install ruach-terminal-agent[mt5]``) and a Windows environment
    with an MT5 terminal installed.
    """

    def __init__(self) -> None:
        self._initialized = False
        self._logged_in = False
        self._mt5: Any = None
        self._runtime: Mt5ProcessController | None = None
        self._runtime_root: str | None = None
        self._terminal_executable: str | None = None
        self._disabled_config: str | None = None
        self._active_config: str | None = None

    def configure_runtime(
        self,
        deployment_root: str,
        terminal_executable: str,
        disabled_config: str,
        active_config: str | None,
    ) -> None:
        resolved_root = os.path.realpath(deployment_root)
        if self._runtime_root is not None and self._runtime_root != resolved_root:
            if self._runtime is not None and self._runtime.is_running:
                raise Mt5Error("A different deployment runtime is already active")
            self._runtime = None
        if self._runtime is None:
            self._runtime = Mt5ProcessController(resolved_root)
        self._runtime_root = resolved_root
        self._terminal_executable = terminal_executable
        self._disabled_config = disabled_config
        self._active_config = active_config

    def initialize(self, mt5_path: str | None = None) -> None:
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        self._mt5 = mt5
        if mt5_path and os.path.isdir(mt5_path):
            mt5_path = os.path.join(mt5_path, "terminal64.exe")
        if self._runtime is not None:
            if self._terminal_executable is None or self._disabled_config is None:
                raise Mt5Error("Managed MT5 runtime configuration is incomplete")
            try:
                self._runtime.launch(self._terminal_executable, self._disabled_config)
            except Mt5RuntimeError as exc:
                raise Mt5Error(str(exc)) from exc
            mt5_path = self._terminal_executable
        initialized = mt5.initialize(
            mt5_path,
            timeout=30_000,
            portable=self._runtime is not None,
        )
        if not initialized:
            error = mt5.last_error()
            if self._runtime is not None:
                self._runtime.stop()
            raise Mt5Error(
                f"MT5 initialize failed: {error}",
                code=error[0] if error else None,
            )
        if self._runtime is not None:
            try:
                self._runtime.verify_runtime_integrity()
            except Mt5RuntimeError as exc:
                mt5.shutdown()
                self._runtime.stop()
                raise Mt5Error(str(exc)) from exc
        self._initialized = True

    def shutdown(self) -> None:
        if self._mt5 is not None:
            self._mt5.shutdown()
        if self._runtime is not None:
            try:
                self._runtime.stop()
            except Mt5RuntimeError as exc:
                raise Mt5Error(str(exc)) from exc
        self._initialized = False
        self._logged_in = False

    def login(
        self,
        account_number: int,
        password: str,
        server: str,
        timeout_seconds: int = 30,
    ) -> None:
        if not self._initialized:
            raise Mt5Error(_INIT_ERROR_MSG)
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        authorized = mt5.login(
            account_number,
            password=password,
            server=server,
            timeout=timeout_seconds,
        )
        if not authorized:
            error = mt5.last_error()
            raise Mt5Error(f"MT5 login failed: {error}", code=error[0] if error else None)
        self._logged_in = True

    def get_connection_status(self) -> Mt5ConnectionStatus:
        if self._mt5 is None or not self._initialized:
            return Mt5ConnectionStatus(
                connected=False,
                account_number=None,
                account_currency=None,
                account_balance=None,
                account_equity=None,
                account_margin=None,
                account_margin_free=None,
                account_margin_level=None,
                server=None,
                broker=None,
                is_demo=False,
                trade_allowed=False,
                automated_trading_enabled=False,
            )
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        info = mt5.account_info()
        if info is None:
            return Mt5ConnectionStatus(
                connected=False,
                account_number=None,
                account_currency=None,
                account_balance=None,
                account_equity=None,
                account_margin=None,
                account_margin_free=None,
                account_margin_level=None,
                server=None,
                broker=None,
                is_demo=False,
                trade_allowed=False,
                automated_trading_enabled=False,
            )
        terms = info  # AccountInfo namedtuple
        terminal_info = mt5.terminal_info()
        terminal_trade_allowed = bool(
            terminal_info is not None and getattr(terminal_info, "trade_allowed", False)
        )
        expert_trade_allowed = bool(getattr(terms, "trade_expert", False))
        python_trade_enabled = bool(
            terminal_info is not None and not getattr(terminal_info, "tradeapi_disabled", True)
        )
        return Mt5ConnectionStatus(
            connected=True,
            account_number=terms.login,
            account_currency=terms.currency,
            account_balance=float(terms.balance),
            account_equity=float(terms.equity),
            account_margin=float(terms.margin),
            account_margin_free=float(terms.margin_free),
            account_margin_level=float(terms.margin_level) if terms.margin_level else None,
            server=terms.server,
            broker=terms.company,
            is_demo=terms.trade_mode == 0,  # ACCOUNT_TRADE_MODE_DEMO
            trade_allowed=terms.trade_allowed,
            automated_trading_enabled=(
                terminal_trade_allowed and expert_trade_allowed and python_trade_enabled
            ),
            account_mode=(
                "HEDGING"
                if getattr(terms, "margin_mode", None)
                == getattr(mt5, "ACCOUNT_MARGIN_MODE_RETAIL_HEDGING", 2)
                else "NETTING"
            ),
        )

    def start_ea(self) -> None:
        if (
            self._runtime is None
            or self._terminal_executable is None
            or self._active_config is None
        ):
            raise Mt5Error(
                "No approved MT5 EA attachment runtime is configured for this deployment"
            )
        if not self.get_connection_status().is_demo:
            raise Mt5Error("Only verified demo accounts are allowed")
        assert self._mt5 is not None
        self._mt5.shutdown()
        try:
            self._runtime.restart(self._terminal_executable, self._active_config)
        except Mt5RuntimeError as exc:
            raise Mt5Error(str(exc)) from exc
        if not self._mt5.initialize(
            self._terminal_executable,
            timeout=30_000,
            portable=True,
        ):
            error = self._mt5.last_error()
            self._runtime.stop()
            raise Mt5Error(
                f"MT5 initialize failed after EA launch: {error}",
                code=error[0] if error else None,
            )
        try:
            self._runtime.verify_runtime_integrity()
        except Mt5RuntimeError as exc:
            self._mt5.shutdown()
            self._runtime.stop()
            raise Mt5Error(str(exc)) from exc
        self._initialized = True
        self._logged_in = False

    def stop_ea(self) -> None:
        if (
            self._runtime is None
            or self._terminal_executable is None
            or self._disabled_config is None
        ):
            raise Mt5Error(
                "No approved MT5 EA detachment runtime is configured for this deployment"
            )
        assert self._mt5 is not None
        self._mt5.shutdown()
        try:
            self._runtime.restart(self._terminal_executable, self._disabled_config)
        except Mt5RuntimeError as exc:
            raise Mt5Error(str(exc)) from exc
        if not self._mt5.initialize(
            self._terminal_executable,
            timeout=30_000,
            portable=True,
        ):
            error = self._mt5.last_error()
            self._runtime.stop()
            raise Mt5Error(
                f"MT5 initialize failed after EA stop: {error}",
                code=error[0] if error else None,
            )
        try:
            self._runtime.verify_runtime_integrity()
        except Mt5RuntimeError as exc:
            self._mt5.shutdown()
            self._runtime.stop()
            raise Mt5Error(str(exc)) from exc
        self._initialized = True
        self._logged_in = False

    def get_positions(self) -> tuple[Mt5Position, ...]:
        if self._mt5 is None:
            return ()
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        positions = mt5.positions_get()
        if positions is None:
            return ()
        result: list[Mt5Position] = []
        for p in positions:
            result.append(
                Mt5Position(
                    ticket=p.ticket,
                    symbol=p.symbol,
                    position_type=p.type,
                    volume=float(p.volume),
                    open_price=float(p.price_open),
                    current_price=float(p.price_current),
                    profit=float(p.profit),
                    swap=float(p.swap),
                    comment=p.comment or "",
                )
            )
        return tuple(result)

    def get_orders(self) -> tuple[Mt5Order, ...]:
        if self._mt5 is None:
            return ()
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        orders = mt5.orders_get()
        if orders is None:
            return ()
        result: list[Mt5Order] = []
        for o in orders:
            result.append(
                Mt5Order(
                    ticket=o.ticket,
                    symbol=o.symbol,
                    order_type=o.type,
                    volume=float(o.volume_current),
                    open_price=float(o.price_open),
                    stop_loss=float(o.sl) if o.sl else 0.0,
                    take_profit=float(o.tp) if o.tp else 0.0,
                    comment=o.comment or "",
                    expiration=int(o.expiration) if o.expiration else None,
                )
            )
        return tuple(result)

    def get_deals(self, from_time: int | None = None) -> tuple[Mt5Deal, ...]:
        if self._mt5 is None:
            return ()
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        if from_time is None:
            from_time = 0
        deals = mt5.history_deals_get(from_time, int(time.time()) + 86400)
        if deals is None:
            return ()
        result: list[Mt5Deal] = []
        for d in deals:
            result.append(
                Mt5Deal(
                    ticket=d.ticket,
                    symbol=d.symbol,
                    deal_type=d.type,
                    volume=float(d.volume),
                    price=float(d.price),
                    profit=float(d.profit),
                    commission=float(d.commission),
                    swap=float(d.swap),
                    comment=d.comment or "",
                    time=int(d.time),
                    entry_type=int(d.entry),
                )
            )
        return tuple(result)

    def take_snapshot(self) -> Mt5Snapshot:
        return Mt5Snapshot(
            connection=self.get_connection_status(),
            positions=self.get_positions(),
            orders=self.get_orders(),
            deals=self.get_deals(),
            collected_at=time.time(),
        )

    def close_position(self, ticket: int) -> None:
        if self._mt5 is None:
            raise Mt5Error(_INIT_ERROR_MSG)
        import MetaTrader5 as mt5  # type: ignore[import-untyped,import-not-found]

        result = mt5.positions_close(ticket)
        if not result:
            error = mt5.last_error()
            error_msg = f"Failed to close position {ticket}: {error}"
            raise Mt5Error(error_msg, code=error[0] if error else None)

    def close_all_positions(self) -> None:
        positions = self.get_positions()
        errors: list[str] = []
        for p in positions:
            try:
                self.close_position(p.ticket)
            except Mt5Error as exc:
                errors.append(str(exc))
        if errors:
            raise Mt5Error(f"Failed to close some positions: {'; '.join(errors)}")

    def cancel_all_orders(self) -> None:
        if self._mt5 is None or not self._initialized:
            raise Mt5Error(_INIT_ERROR_MSG)
        orders = self._mt5.orders_get()
        if orders is None:
            error = self._mt5.last_error()
            raise Mt5Error(
                f"Failed to read pending orders: {error}",
                code=error[0] if error else None,
            )
        errors: list[str] = []
        done_code = getattr(self._mt5, "TRADE_RETCODE_DONE", 10009)
        for order in orders:
            result = self._mt5.order_send(
                {
                    "action": self._mt5.TRADE_ACTION_REMOVE,
                    "order": order.ticket,
                }
            )
            if result is None or getattr(result, "retcode", None) != done_code:
                errors.append(str(order.ticket))
        if errors:
            raise Mt5Error(f"Failed to cancel pending order tickets: {', '.join(errors)}")


class FakeMt5Adapter(Mt5Adapter):
    def __init__(
        self,
        *,
        is_demo: bool = True,
        broker: str = "Deriv",
    ) -> None:
        self._initialized = False
        self._logged_in = False
        self._connected = False
        self._positions: list[Mt5Position] = []
        self._orders: list[Mt5Order] = []
        self._deals: list[Mt5Deal] = []
        self._automated_trading = False
        self._ea_running = False
        self._account_number: int | None = 12345678
        self._server: str | None = "Deriv-Demo"
        self._broker: str | None = broker
        self._is_demo = is_demo
        self._fail_login = False
        self._shutdown_called = False

    def configure_runtime(
        self,
        deployment_root: str,
        terminal_executable: str,
        disabled_config: str,
        active_config: str | None,
    ) -> None:
        _ = (deployment_root, terminal_executable, disabled_config, active_config)

    def fail_next_login(self) -> None:
        self._fail_login = True

    def set_automated_trading(self, enabled: bool) -> None:
        self._automated_trading = enabled

    def add_position(self, position: Mt5Position) -> None:
        self._positions.append(position)

    def add_order(self, order: Mt5Order) -> None:
        self._orders.append(order)

    def add_deal(self, deal: Mt5Deal) -> None:
        self._deals.append(deal)

    @property
    def shutdown_called(self) -> bool:
        return self._shutdown_called

    def initialize(self, mt5_path: str | None = None) -> None:
        _ = mt5_path
        self._initialized = True

    def shutdown(self) -> None:
        self._shutdown_called = True
        self._initialized = False
        self._connected = False
        self._logged_in = False

    def login(
        self,
        account_number: int,
        password: str,
        server: str,
        timeout_seconds: int = 30,
    ) -> None:
        _ = timeout_seconds
        if self._fail_login:
            self._fail_login = False
            raise Mt5Error("Simulated login failure", code=-1)
        self._account_number = account_number
        self._server = server
        self._logged_in = True
        self._connected = True

    def start_ea(self) -> None:
        if not self._connected or not self._logged_in:
            raise Mt5Error(_LOGIN_ERROR_MSG)
        self._ea_running = True
        self._automated_trading = True

    def stop_ea(self) -> None:
        self._ea_running = False
        self._automated_trading = False

    def get_connection_status(self) -> Mt5ConnectionStatus:
        return Mt5ConnectionStatus(
            connected=self._connected and self._logged_in,
            account_number=self._account_number,
            account_currency="USD" if self._connected else None,
            account_balance=10000.0 if self._connected else None,
            account_equity=10000.0 if self._connected else None,
            account_margin=0.0 if self._connected else None,
            account_margin_free=10000.0 if self._connected else None,
            account_margin_level=0.0 if self._connected else None,
            server=self._server,
            broker=self._broker,
            is_demo=self._is_demo,
            trade_allowed=self._connected,
            automated_trading_enabled=self._automated_trading and self._connected,
            account_mode="HEDGING",
        )

    def get_positions(self) -> tuple[Mt5Position, ...]:
        return tuple(self._positions)

    def get_orders(self) -> tuple[Mt5Order, ...]:
        return tuple(self._orders)

    def get_deals(self, from_time: int | None = None) -> tuple[Mt5Deal, ...]:
        _ = from_time
        return tuple(self._deals)

    def take_snapshot(self) -> Mt5Snapshot:
        return Mt5Snapshot(
            connection=self.get_connection_status(),
            positions=self.get_positions(),
            orders=self.get_orders(),
            deals=self.get_deals(),
            collected_at=time.time(),
        )

    def close_position(self, ticket: int) -> None:
        removed = [p for p in self._positions if p.ticket != ticket]
        if len(removed) == len(self._positions):
            raise Mt5Error(f"Position {ticket} not found")
        self._positions = removed

    def close_all_positions(self) -> None:
        self._positions.clear()

    def cancel_all_orders(self) -> None:
        if not self._initialized:
            raise Mt5Error(_INIT_ERROR_MSG)
        self._orders.clear()


def mt5_snapshot_to_api(
    snapshot: Mt5Snapshot,
    deployment_id: str,
    terminal_instance_id: str,
    sequence: int,
) -> dict[str, object]:
    import datetime

    def _decimal(v: float | Decimal | None, field: str) -> str | None:
        if v is None:
            return None
        try:
            value = Decimal(str(v))
        except InvalidOperation as error:
            raise Mt5Error(f"{field} is not a valid decimal") from error
        if not value.is_finite():
            raise Mt5Error(f"{field} must be finite")
        exponent = value.as_tuple().exponent
        if not isinstance(exponent, int):
            raise Mt5Error(f"{field} must be finite")
        if max(0, -exponent) > 6:
            raise Mt5Error(f"{field} exceeds the approved 6-decimal precision")
        if value.adjusted() + 1 > 14:
            raise Mt5Error(f"{field} exceeds the approved integral precision")
        if value == 0:
            return "0"
        return format(value, "f")

    def _order_type_str(t: int) -> str:
        if t == 2:
            return "BUY_LIMIT"
        if t == 3:
            return "SELL_LIMIT"
        if t == 4:
            return "BUY_STOP"
        if t == 5:
            return "SELL_STOP"
        return str(t)

    status = snapshot.connection
    if status.account_mode not in {"HEDGING", "NETTING"}:
        raise Mt5Error("MT5 account mode is unavailable or unsupported")
    if not status.account_currency:
        raise Mt5Error("MT5 account currency is unavailable")
    account_dict: dict[str, object] = {
        "currency": status.account_currency,
        "balance": _decimal(status.account_balance, "balance"),
        "equity": _decimal(status.account_equity, "equity"),
        "margin": _decimal(status.account_margin, "margin"),
        "marginLevel": _decimal(status.account_margin_level, "marginLevel"),
        "freeMargin": _decimal(status.account_margin_free, "freeMargin"),
        "dailyLoss": None,
        "dailyProfit": None,
        "currentDrawdown": None,
        "totalOpenVolume": _decimal(
            sum((Decimal(str(position.volume)) for position in snapshot.positions), Decimal("0")),
            "totalOpenVolume",
        ),
        "positionCount": len(snapshot.positions),
        "pendingOrderCount": len(snapshot.orders),
    }

    positions_list: list[dict[str, object]] = []
    for p in snapshot.positions:
        positions_list.append(
            {
                "symbol": p.symbol,
                "volume": _decimal(p.volume, "position.volume"),
                "priceOpen": _decimal(p.open_price, "position.priceOpen"),
                "priceCurrent": _decimal(p.current_price, "position.priceCurrent"),
                "profit": _decimal(p.profit, "position.profit"),
                "swap": _decimal(p.swap, "position.swap"),
                "type": "BUY" if p.position_type == 0 else "SELL",
                "comment": p.comment or None,
                "magic": None,
                "ticket": str(p.ticket),
            }
        )

    orders_list: list[dict[str, object]] = []
    for o in snapshot.orders:
        exp_str: str | None = None
        if o.expiration:
            exp_str = (
                datetime.datetime.fromtimestamp(
                    o.expiration,
                    tz=datetime.UTC,
                )
                .isoformat()
                .replace("+00:00", "Z")
            )
        orders_list.append(
            {
                "symbol": o.symbol,
                "volume": _decimal(o.volume, "order.volume"),
                "priceOpen": _decimal(o.open_price, "order.priceOpen"),
                "stopLoss": _decimal(o.stop_loss, "order.stopLoss"),
                "takeProfit": _decimal(o.take_profit, "order.takeProfit"),
                "type": _order_type_str(o.order_type),
                "comment": o.comment or None,
                "magic": None,
                "ticket": str(o.ticket),
                "expiration": exp_str,
            }
        )

    deals_list: list[dict[str, object]] = []
    for d in snapshot.deals:
        deals_list.append(
            {
                "symbol": d.symbol,
                "volume": _decimal(d.volume, "deal.volume"),
                "price": _decimal(d.price, "deal.price"),
                "profit": _decimal(d.profit, "deal.profit"),
                "commission": _decimal(d.commission, "deal.commission"),
                "swap": _decimal(d.swap, "deal.swap"),
                "type": "BUY" if d.deal_type == 0 else "SELL",
                "entry": (
                    "ENTRY" if d.entry_type == 0 else "REVERSE" if d.entry_type == 2 else "EXIT"
                ),
                "ticket": str(d.ticket),
                "dealTicket": str(d.ticket),
                "comment": d.comment or None,
                "magic": None,
            }
        )

    captured_at = (
        datetime.datetime.fromtimestamp(
            snapshot.collected_at,
            tz=datetime.UTC,
        )
        .isoformat()
        .replace("+00:00", "Z")
    )

    return {
        "schemaVersion": "RT-TELEMETRY-1",
        "terminalInstanceId": terminal_instance_id,
        "deploymentId": deployment_id,
        "sequence": sequence,
        "capturedAt": captured_at,
        "isDemo": status.is_demo,
        "accountMode": status.account_mode,
        "connected": status.connected,
        "tradeAllowed": status.trade_allowed,
        "automatedTrading": status.automated_trading_enabled,
        "account": account_dict,
        "positions": positions_list,
        "orders": orders_list,
        "deals": deals_list,
    }
