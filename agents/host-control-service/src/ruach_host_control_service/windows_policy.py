from __future__ import annotations

import ctypes
import hashlib
import hmac
import json
import os
import re
from base64 import b64encode
from collections.abc import Callable
from ctypes import wintypes
from dataclasses import dataclass

_SC_MANAGER_CONNECT = 0x0001
_SERVICE_QUERY_STATUS = 0x0004
_SC_STATUS_PROCESS_INFO = 0
_SERVICE_RUNNING = 0x00000004
_APPLOCKER_COLLECTIONS = ("Exe", "Dll", "Script")
_APPLOCKER_BASE_KEY = r"SOFTWARE\Policies\Microsoft\Windows\SrpV2"
_APPLOCKER_ENFORCE_RULES = 1
_SHA256 = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True, slots=True)
class ApplicationControlPreflight:
    operating_system_supported: bool
    application_identity_service_running: bool
    enforced_collections: tuple[str, ...]
    collections_with_rules: tuple[str, ...]
    policy_digest_verified: bool

    @property
    def enforced(self) -> bool:
        required = frozenset(_APPLOCKER_COLLECTIONS)
        return (
            self.operating_system_supported
            and self.application_identity_service_running
            and frozenset(self.enforced_collections) == required
            and frozenset(self.collections_with_rules) == required
            and self.policy_digest_verified
        )


class _ServiceStatusProcess(ctypes.Structure):
    _fields_ = [
        ("dwServiceType", wintypes.DWORD),
        ("dwCurrentState", wintypes.DWORD),
        ("dwControlsAccepted", wintypes.DWORD),
        ("dwWin32ExitCode", wintypes.DWORD),
        ("dwServiceSpecificExitCode", wintypes.DWORD),
        ("dwCheckPoint", wintypes.DWORD),
        ("dwWaitHint", wintypes.DWORD),
        ("dwProcessId", wintypes.DWORD),
        ("dwServiceFlags", wintypes.DWORD),
    ]


def _default_service_running() -> bool:
    if os.name != "nt":
        return False
    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    advapi32.OpenSCManagerW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD]
    advapi32.OpenSCManagerW.restype = wintypes.HANDLE
    advapi32.OpenServiceW.argtypes = [wintypes.HANDLE, wintypes.LPCWSTR, wintypes.DWORD]
    advapi32.OpenServiceW.restype = wintypes.HANDLE
    advapi32.QueryServiceStatusEx.argtypes = [
        wintypes.HANDLE,
        ctypes.c_int,
        ctypes.POINTER(wintypes.BYTE),
        wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD),
    ]
    advapi32.QueryServiceStatusEx.restype = wintypes.BOOL
    advapi32.CloseServiceHandle.argtypes = [wintypes.HANDLE]
    advapi32.CloseServiceHandle.restype = wintypes.BOOL

    manager = advapi32.OpenSCManagerW(None, None, _SC_MANAGER_CONNECT)
    if not manager:
        return False
    service: int | None = None
    try:
        opened = advapi32.OpenServiceW(manager, "AppIDSvc", _SERVICE_QUERY_STATUS)
        if not opened:
            return False
        service = int(opened)
        status = _ServiceStatusProcess()
        bytes_needed = wintypes.DWORD()
        success = advapi32.QueryServiceStatusEx(
            service,
            _SC_STATUS_PROCESS_INFO,
            ctypes.cast(ctypes.byref(status), ctypes.POINTER(wintypes.BYTE)),
            ctypes.sizeof(status),
            ctypes.byref(bytes_needed),
        )
        return bool(success and status.dwCurrentState == _SERVICE_RUNNING)
    finally:
        if service is not None:
            advapi32.CloseServiceHandle(service)
        advapi32.CloseServiceHandle(manager)


def _default_collection_status(collection: str) -> tuple[bool, bool]:
    if os.name != "nt" or collection not in _APPLOCKER_COLLECTIONS:
        return False, False
    import winreg

    path = f"{_APPLOCKER_BASE_KEY}\\{collection}"
    try:
        with winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            path,
            0,
            winreg.KEY_READ | winreg.KEY_WOW64_64KEY,
        ) as key:
            enforcement_mode, _ = winreg.QueryValueEx(key, "EnforcementMode")
            try:
                winreg.EnumKey(key, 0)
                rules_present = True
            except OSError:
                rules_present = False
            return enforcement_mode == _APPLOCKER_ENFORCE_RULES, rules_present
    except OSError:
        return False, False


def _encoded_registry_value(value: object) -> object:
    if isinstance(value, bytes):
        return {"bytes": b64encode(value).decode("ascii")}
    if isinstance(value, list):
        return [str(entry) for entry in value]
    if isinstance(value, (int, str)):
        return value
    return str(value)


def _default_policy_digest() -> str | None:
    if os.name != "nt":
        return None
    import winreg

    policy: dict[str, object] = {}
    try:
        for collection in _APPLOCKER_COLLECTIONS:
            path = f"{_APPLOCKER_BASE_KEY}\\{collection}"
            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                path,
                0,
                winreg.KEY_READ | winreg.KEY_WOW64_64KEY,
            ) as key:
                enforcement_mode, _ = winreg.QueryValueEx(key, "EnforcementMode")
                rule_names: list[str] = []
                index = 0
                while True:
                    try:
                        rule_names.append(winreg.EnumKey(key, index))
                        index += 1
                    except OSError:
                        break

                rules: list[dict[str, object]] = []
                for rule_name in sorted(rule_names):
                    with winreg.OpenKey(key, rule_name) as rule_key:
                        values: list[tuple[str, int, object]] = []
                        value_index = 0
                        while True:
                            try:
                                name, value, registry_type = winreg.EnumValue(
                                    rule_key,
                                    value_index,
                                )
                                values.append(
                                    (
                                        name,
                                        registry_type,
                                        _encoded_registry_value(value),
                                    )
                                )
                                value_index += 1
                            except OSError:
                                break
                    rules.append(
                        {
                            "name": rule_name,
                            "values": sorted(values, key=lambda item: item[0]),
                        }
                    )
                policy[collection] = {
                    "enforcementMode": enforcement_mode,
                    "rules": rules,
                }
    except OSError:
        return None

    encoded = json.dumps(
        policy,
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("ascii")
    return hashlib.sha256(encoded).hexdigest()


class WindowsApplicationControlProbe:
    """Reads AppLocker enforcement prerequisites without invoking a shell."""

    def __init__(
        self,
        *,
        expected_policy_digest: str | None = None,
        service_running: Callable[[], bool] = _default_service_running,
        collection_status: Callable[[str], tuple[bool, bool]] = _default_collection_status,
        policy_digest: Callable[[], str | None] = _default_policy_digest,
    ) -> None:
        self._expected_policy_digest = (
            expected_policy_digest
            if expected_policy_digest is not None and _SHA256.fullmatch(expected_policy_digest)
            else None
        )
        self._service_running = service_running
        self._collection_status = collection_status
        self._policy_digest = policy_digest

    def inspect(self) -> ApplicationControlPreflight:
        if os.name != "nt":
            return ApplicationControlPreflight(False, False, (), (), False)
        enforced: list[str] = []
        with_rules: list[str] = []
        for collection in _APPLOCKER_COLLECTIONS:
            collection_enforced, rules_present = self._collection_status(collection)
            if collection_enforced:
                enforced.append(collection)
            if rules_present:
                with_rules.append(collection)
        actual_digest = self._policy_digest()
        digest_verified = bool(
            self._expected_policy_digest
            and actual_digest
            and hmac.compare_digest(self._expected_policy_digest, actual_digest)
        )
        return ApplicationControlPreflight(
            operating_system_supported=True,
            application_identity_service_running=self._service_running(),
            enforced_collections=tuple(enforced),
            collections_with_rules=tuple(with_rules),
            policy_digest_verified=digest_verified,
        )
