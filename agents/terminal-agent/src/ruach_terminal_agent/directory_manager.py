from __future__ import annotations

import hashlib
import os
import re
import shutil
import uuid
from collections.abc import Mapping
from pathlib import Path


class DirectoryManagerError(RuntimeError):
    """Raised when a directory operation fails."""


_SAFE_MT5_DIRECTORIES = ("Bases", "Config", "Profiles", "Sounds")
_SAFE_SYMBOL = re.compile(r"^[^\r\n=;\[\]]{1,64}$")
_SUPPORTED_TIMEFRAMES = frozenset(
    {
        "M1",
        "M2",
        "M3",
        "M4",
        "M5",
        "M6",
        "M10",
        "M12",
        "M15",
        "M20",
        "M30",
        "H1",
        "H2",
        "H3",
        "H4",
        "H6",
        "H8",
        "H12",
        "D1",
        "W1",
        "MN1",
    }
)


def _validated_deployment_id(deployment_id: str) -> str:
    try:
        parsed = uuid.UUID(deployment_id)
    except (AttributeError, ValueError) as exc:
        raise DirectoryManagerError("Deployment ID must be a UUID") from exc
    return str(parsed)


def _sha256_of(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(65_536)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()


class DeploymentDirectoryManager:
    def __init__(self, deployment_root: str, deployment_id: str) -> None:
        self._root = Path(deployment_root).resolve()
        self._deployment_id = _validated_deployment_id(deployment_id)
        self._base = (self._root / self._deployment_id).resolve()
        if self._root not in self._base.parents:
            raise DirectoryManagerError("Deployment directory escapes the configured root")

    @property
    def base_path(self) -> Path:
        return self._base

    @property
    def terminal_data_path(self) -> Path:
        return self._base / "terminal_data"

    @property
    def terminal_executable_path(self) -> Path:
        return self.terminal_data_path / "terminal64.exe"

    @property
    def experts_path(self) -> Path:
        return self._base / "terminal_data" / "MQL5" / "Experts"

    @property
    def presets_path(self) -> Path:
        return self._base / "terminal_data" / "MQL5" / "Presets"

    @property
    def config_path(self) -> Path:
        return self._base / "terminal_data" / "Config"

    @property
    def logs_path(self) -> Path:
        return self._base / "logs"

    def create_isolated_directory(self) -> None:
        if self._base.exists():
            if self.verify_deployment_directory():
                return
            raise DirectoryManagerError(f"Deployment directory already exists: {self._base}")
        self._base.mkdir(parents=True, exist_ok=False)
        self.terminal_data_path.mkdir(parents=True, exist_ok=False)
        mql5 = self._base / "terminal_data" / "MQL5"
        mql5.mkdir(parents=True, exist_ok=False)
        self.experts_path.mkdir(parents=False, exist_ok=False)
        self.presets_path.mkdir(parents=False, exist_ok=False)
        self.config_path.mkdir(parents=True, exist_ok=False)
        self.logs_path.mkdir(parents=True, exist_ok=False)

    def stage_terminal_install(self, source_path: str) -> str:
        source = Path(source_path).resolve()
        source_executable = source / "terminal64.exe" if source.is_dir() else source
        if source_executable.name.casefold() != "terminal64.exe" or not source_executable.is_file():
            raise DirectoryManagerError("Approved MT5 terminal64.exe was not found")
        if not self.terminal_data_path.is_dir():
            raise DirectoryManagerError("Deployment directory has not been created")

        shutil.copy2(source_executable, self.terminal_executable_path)
        if _sha256_of(source_executable) != _sha256_of(self.terminal_executable_path):
            self.terminal_executable_path.unlink(missing_ok=True)
            raise DirectoryManagerError("Staged MT5 executable hash verification failed")

        source_root = source_executable.parent
        for directory_name in _SAFE_MT5_DIRECTORIES:
            source_directory = source_root / directory_name
            if source_directory.is_dir():
                shutil.copytree(
                    source_directory,
                    self.terminal_data_path / directory_name,
                    dirs_exist_ok=True,
                )

        return str(self.terminal_executable_path)

    def place_ex5_file(self, source_path: str, expected_sha256: str) -> str:
        if Path(source_path).suffix.casefold() != ".ex5":
            raise DirectoryManagerError("Assigned EA file must have an .ex5 extension")
        dest = self.experts_path / os.path.basename(source_path)
        if Path(source_path).resolve() != dest.resolve():
            shutil.copy2(source_path, dest)
        actual = _sha256_of(dest)
        if actual.lower() != expected_sha256.lower():
            dest.unlink()
            raise DirectoryManagerError(
                f"SHA-256 mismatch for {dest.name}: expected {expected_sha256}, got {actual}"
            )
        return str(dest)

    def place_settings_file(self, source_path: str, expected_sha256: str) -> str:
        if Path(source_path).suffix.casefold() != ".set":
            raise DirectoryManagerError("Assigned settings file must have a .set extension")
        dest = self.presets_path / os.path.basename(source_path)
        if Path(source_path).resolve() != dest.resolve():
            shutil.copy2(source_path, dest)
        actual = _sha256_of(dest)
        if actual.lower() != expected_sha256.lower():
            dest.unlink()
            raise DirectoryManagerError(
                f"SHA-256 mismatch for {dest.name}: expected {expected_sha256}, got {actual}"
            )
        return str(dest)

    def write_startup_config(
        self,
        config: Mapping[str, str | int | bool],
    ) -> str:
        expert_path = self._validated_member_path(
            config.get("expertPath"),
            root=self.experts_path,
            suffix=".ex5",
            label="EA",
        )
        settings_value = config.get("settingsPath")
        settings_path = (
            self._validated_member_path(
                settings_value,
                root=self.presets_path,
                suffix=".set",
                label="settings",
            )
            if settings_value
            else None
        )

        symbol = str(config.get("symbol", "")).strip()
        if not _SAFE_SYMBOL.fullmatch(symbol):
            raise DirectoryManagerError("Chart symbol is invalid")

        timeframe = str(config.get("timeframe", "")).strip().upper()
        if timeframe.startswith("PERIOD_"):
            timeframe = timeframe.removeprefix("PERIOD_")
        if timeframe not in _SUPPORTED_TIMEFRAMES:
            raise DirectoryManagerError("Chart timeframe is unsupported")

        enabled = bool(config.get("enabled", False))
        allow_live_trading = bool(config.get("allowLiveTrading", False))
        if allow_live_trading and not enabled:
            raise DirectoryManagerError("EA trading cannot be enabled while EAs are disabled")

        expert_reference = str(expert_path.relative_to(self.experts_path).with_suffix("")).replace(
            "/", "\\"
        )
        if not _SAFE_SYMBOL.fullmatch(expert_reference):
            raise DirectoryManagerError("EA filename is invalid")
        if settings_path is not None and not _SAFE_SYMBOL.fullmatch(settings_path.name):
            raise DirectoryManagerError("Settings filename is invalid")
        lines = [
            "[Common]\n",
            "KeepPrivate=0\n",
            "NewsEnable=0\n",
            "CertInstall=0\n",
            "\n",
            "[Experts]\n",
            f"AllowLiveTrading={int(allow_live_trading)}\n",
            "AllowDllImport=0\n",
            f"Enabled={int(enabled)}\n",
            "Account=1\n",
            "Profile=1\n",
            "\n",
            "[StartUp]\n",
            f"Expert={expert_reference}\n",
        ]
        if settings_path is not None:
            lines.append(f"ExpertParameters={settings_path.name}\n")
        lines.extend(
            [
                f"Symbol={symbol}\n",
                f"Period={timeframe}\n",
                "ShutdownTerminal=0\n",
            ]
        )

        dest = self.config_path / "startup.ini"
        dest.write_text("".join(lines), encoding="utf-8", newline="\n")
        return str(dest)

    def write_bootstrap_config(self) -> str:
        lines = [
            "[Common]\n",
            "KeepPrivate=0\n",
            "NewsEnable=0\n",
            "CertInstall=0\n",
            "\n",
            "[Experts]\n",
            "AllowLiveTrading=0\n",
            "AllowDllImport=0\n",
            "Enabled=0\n",
            "Account=1\n",
            "Profile=1\n",
        ]
        dest = self.config_path / "bootstrap.ini"
        dest.write_text("".join(lines), encoding="utf-8", newline="\n")
        return str(dest)

    def write_active_startup_config(self) -> str:
        disabled = self.config_path / "startup.ini"
        if not disabled.is_file():
            raise DirectoryManagerError("Disabled MT5 startup configuration is missing")
        content = disabled.read_text(encoding="utf-8")
        required = (
            "KeepPrivate=0\n",
            "AllowLiveTrading=0\n",
            "AllowDllImport=0\n",
            "Enabled=0\n",
        )
        if any(line not in content for line in required):
            raise DirectoryManagerError("Disabled MT5 startup configuration is invalid")
        active_content = content.replace(
            "AllowLiveTrading=0\n",
            "AllowLiveTrading=1\n",
            1,
        ).replace("Enabled=0\n", "Enabled=1\n", 1)
        active = self.config_path / "startup-active.ini"
        active.write_text(active_content, encoding="utf-8", newline="\n")
        return str(active)

    def verify_deployment_directory(self) -> bool:
        required = [
            self._base,
            self.terminal_data_path,
            self.experts_path,
            self.presets_path,
            self.config_path,
            self.logs_path,
        ]
        return all(p.is_dir() and not p.is_symlink() for p in required) and (
            not self.terminal_executable_path.exists()
            or (
                self.terminal_executable_path.is_file()
                and not self.terminal_executable_path.is_symlink()
            )
        )

    def clean_up(self) -> None:
        if self._base.exists():
            shutil.rmtree(self._base)

    def quarantine_unexpected_files(self, allowed_names: set[str]) -> list[str]:
        quarantined: list[str] = []
        quarantine_dir = self._base / "quarantine"
        for child in self._base.iterdir():
            if child.name in allowed_names or child.name == "quarantine":
                continue
            if child.is_file() or child.is_dir():
                quarantine_dir.mkdir(exist_ok=True)
                dest = quarantine_dir / child.name
                shutil.move(str(child), str(dest))
                quarantined.append(child.name)
        return quarantined

    def _validated_member_path(
        self,
        value: str | int | bool | None,
        *,
        root: Path,
        suffix: str,
        label: str,
    ) -> Path:
        if not isinstance(value, str):
            raise DirectoryManagerError(f"{label} path is missing")
        candidate = Path(value).resolve()
        if root.resolve() not in candidate.parents:
            raise DirectoryManagerError(f"{label} path escapes the deployment directory")
        if candidate.suffix.casefold() != suffix or not candidate.is_file():
            raise DirectoryManagerError(f"{label} path must reference an existing {suffix} file")
        return candidate
