import os
import shutil
import tempfile
from pathlib import Path

import pytest
from ruach_terminal_agent.directory_manager import (
    DeploymentDirectoryManager,
    DirectoryManagerError,
)


class TestDeploymentDirectoryManager:
    def setup_method(self) -> None:
        self._tmp = tempfile.mkdtemp()
        self._deployment_id = "00000000-0000-4000-8000-000000000001"
        self._manager = DeploymentDirectoryManager(self._tmp, self._deployment_id)

    def teardown_method(self) -> None:
        shutil.rmtree(self._tmp, ignore_errors=True)

    def test_rejects_non_uuid_deployment_id(self) -> None:
        with pytest.raises(DirectoryManagerError, match="UUID"):
            DeploymentDirectoryManager(self._tmp, "../../outside")

    def test_create_isolated_directory(self) -> None:
        self._manager.create_isolated_directory()
        assert self._manager.base_path.exists()
        assert self._manager.experts_path.exists()
        assert self._manager.presets_path.exists()
        assert self._manager.config_path.exists()
        assert self._manager.logs_path.exists()

    def test_create_existing_directory_is_idempotent(self) -> None:
        self._manager.create_isolated_directory()
        self._manager.create_isolated_directory()
        assert self._manager.verify_deployment_directory()

    def test_verify_deployment_directory(self) -> None:
        self._manager.create_isolated_directory()
        assert self._manager.verify_deployment_directory()

    def test_verify_missing_directory(self) -> None:
        assert not self._manager.verify_deployment_directory()

    def test_clean_up(self) -> None:
        self._manager.create_isolated_directory()
        assert self._manager.base_path.exists()
        self._manager.clean_up()
        assert not self._manager.base_path.exists()

    def test_place_ex5_sha256_match(self) -> None:
        self._manager.create_isolated_directory()
        import hashlib

        content = b"fake ex5 content"
        source = os.path.join(self._tmp, "test.ex5")
        with open(source, "wb") as f:
            f.write(content)
        expected_sha256 = hashlib.sha256(content).hexdigest()
        result = self._manager.place_ex5_file(source, expected_sha256)
        assert os.path.isfile(result)
        assert "Experts" in result

    def test_place_ex5_sha256_mismatch(self) -> None:
        self._manager.create_isolated_directory()
        source = os.path.join(self._tmp, "test.ex5")
        with open(source, "wb") as f:
            f.write(b"content")
        raised = False
        try:
            self._manager.place_ex5_file(
                source, "0000000000000000000000000000000000000000000000000000000000000000"
            )
        except Exception:
            raised = True
        assert raised

    def test_place_settings_file(self) -> None:
        self._manager.create_isolated_directory()
        import hashlib

        content = "[settings]\nkey=value\n"
        source = os.path.join(self._tmp, "settings.set")
        with open(source, "w") as f:
            f.write(content)
        result = self._manager.place_settings_file(
            source,
            hashlib.sha256(Path(source).read_bytes()).hexdigest(),
        )
        assert os.path.isfile(result)
        assert "Presets" in result

    def test_write_startup_config(self) -> None:
        self._manager.create_isolated_directory()
        ex5 = self._manager.experts_path / "test.ex5"
        ex5.write_bytes(b"compiled ea fixture")
        settings = self._manager.presets_path / "settings.set"
        settings.write_text("risk=synthetic\n", encoding="utf-8")
        config = {
            "expertPath": str(ex5),
            "settingsPath": str(settings),
            "symbol": "Volatility 75 Index",
            "timeframe": "PERIOD_H1",
            "enabled": False,
            "allowLiveTrading": False,
        }
        path = self._manager.write_startup_config(config)
        with open(path) as f:
            content = f.read()
        assert "[Common]" in content
        assert "KeepPrivate=0" in content
        assert "AllowLiveTrading=0" in content
        assert "AllowDllImport=0" in content
        assert "Enabled=0" in content
        assert "Expert=test" in content
        assert "ExpertParameters=settings.set" in content
        assert "Symbol=Volatility 75 Index" in content
        assert "Period=H1" in content
        assert "login" not in content.casefold()
        assert "password" not in content.casefold()

        active_path = self._manager.write_active_startup_config()
        active_content = Path(active_path).read_text(encoding="utf-8")
        assert "AllowLiveTrading=1" in active_content
        assert "Enabled=1" in active_content
        assert "AllowDllImport=0" in active_content
        assert "login" not in active_content.casefold()
        assert "password" not in active_content.casefold()

    def test_startup_config_rejects_injection(self) -> None:
        self._manager.create_isolated_directory()
        ex5 = self._manager.experts_path / "test.ex5"
        ex5.write_bytes(b"compiled ea fixture")

        with pytest.raises(DirectoryManagerError, match="symbol"):
            self._manager.write_startup_config(
                {
                    "expertPath": str(ex5),
                    "symbol": "EURUSD\nAllowDllImport=1",
                    "timeframe": "H1",
                }
            )

    def test_startup_config_rejects_path_outside_deployment(self) -> None:
        self._manager.create_isolated_directory()
        outside = Path(self._tmp) / "outside.ex5"
        outside.write_bytes(b"compiled ea fixture")

        with pytest.raises(DirectoryManagerError, match="escapes"):
            self._manager.write_startup_config(
                {
                    "expertPath": str(outside),
                    "symbol": "EURUSD",
                    "timeframe": "H1",
                }
            )

    def test_stage_terminal_install_copies_only_runtime_files(self) -> None:
        self._manager.create_isolated_directory()
        source = Path(self._tmp) / "approved-mt5"
        source.mkdir()
        (source / "terminal64.exe").write_bytes(b"signed terminal fixture")
        (source / "MetaEditor64.exe").write_bytes(b"compiler must not be staged")
        (source / "metatester64.exe").write_bytes(b"tester must not be staged")
        for directory_name in ("Bases", "Config", "Profiles", "Sounds"):
            directory = source / directory_name
            directory.mkdir()
            (directory / "fixture.dat").write_bytes(b"runtime data")

        result = Path(self._manager.stage_terminal_install(str(source)))

        assert result == self._manager.terminal_executable_path
        assert result.read_bytes() == b"signed terminal fixture"
        assert not (self._manager.terminal_data_path / "MetaEditor64.exe").exists()
        assert not (self._manager.terminal_data_path / "metatester64.exe").exists()
        assert (self._manager.terminal_data_path / "Bases" / "fixture.dat").is_file()
