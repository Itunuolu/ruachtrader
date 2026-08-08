import tempfile

from ruach_terminal_agent.state_manager import DeploymentStateStore


class TestDeploymentStateStore:
    def setup_method(self) -> None:
        self._tmp = tempfile.mkdtemp()
        self._store = DeploymentStateStore(self._tmp)

    def teardown_method(self) -> None:
        import shutil

        shutil.rmtree(self._tmp, ignore_errors=True)

    def test_save_and_load(self) -> None:
        state = {"status": "RUNNING", "accountNumber": 12345}
        self._store.save("deploy-001", state)
        loaded = self._store.load("deploy-001")
        assert loaded is not None
        assert loaded["status"] == "RUNNING"
        assert loaded["accountNumber"] == 12345

    def test_load_missing(self) -> None:
        assert self._store.load("nonexistent") is None

    def test_remove(self) -> None:
        self._store.save("deploy-001", {"status": "STOPPED"})
        assert self._store.load("deploy-001") is not None
        self._store.remove("deploy-001")
        assert self._store.load("deploy-001") is None

    def test_command_epochs_advance_monotonically(self) -> None:
        assert self._store.advance_command_epochs("deploy-001", 2, 3)
        assert self._store.advance_command_epochs("deploy-001", 2, 4)
        assert not self._store.advance_command_epochs("deploy-001", 1, 4)
        assert not self._store.advance_command_epochs("deploy-001", 2, 3)
        assert self._store.load("deploy-001") == {
            "controlPlaneEpoch": 2,
            "safetyEpoch": 4,
        }

    def test_command_epoch_fence_fails_closed_on_corrupt_state(self) -> None:
        self._store.save(
            "deploy-001",
            {"controlPlaneEpoch": "invalid", "safetyEpoch": 1},
        )

        import pytest

        with pytest.raises(ValueError, match="epoch state"):
            self._store.advance_command_epochs("deploy-001", 2, 2)

    def test_runtime_manifest_generation_is_retry_safe_and_monotonic(self) -> None:
        first_generation = self._store.reserve_runtime_manifest_generation("deploy-001")
        assert first_generation == 1
        assert self._store.reserve_runtime_manifest_generation("deploy-001") == 1

        first_digest = "a" * 64
        self._store.record_runtime_manifest_candidate(
            "deploy-001",
            first_generation,
            first_digest,
        )
        self._store.commit_runtime_manifest(
            "deploy-001",
            first_generation,
            first_digest,
        )
        assert self._store.runtime_manifest_binding("deploy-001") == (first_digest, 1)
        assert self._store.reserve_runtime_manifest_generation("deploy-001") == 2

    def test_runtime_manifest_retry_rejects_changed_files(self) -> None:
        import pytest

        generation = self._store.reserve_runtime_manifest_generation("deploy-001")
        self._store.record_runtime_manifest_candidate(
            "deploy-001",
            generation,
            "a" * 64,
        )

        with pytest.raises(ValueError, match="changed"):
            self._store.record_runtime_manifest_candidate(
                "deploy-001",
                generation,
                "b" * 64,
            )

    def test_list_deployments(self) -> None:
        self._store.save("deploy-001", {})
        self._store.save("deploy-002", {})
        deployments = self._store.list_deployments()
        assert "deploy-001" in deployments
        assert "deploy-002" in deployments

    def test_reserves_durable_monotonic_telemetry_sequences(self) -> None:
        assert self._store.reserve_telemetry_sequence("deploy-001") == 1
        assert self._store.reserve_telemetry_sequence("deploy-001") == 2
        reopened = DeploymentStateStore(self._tmp)
        assert reopened.reserve_telemetry_sequence("deploy-001") == 3

    def test_global_state(self) -> None:
        state = {"terminalId": "term-001", "hostId": "host-001"}
        self._store.save_global(state)
        loaded = self._store.load_global()
        assert loaded is not None
        assert loaded["terminalId"] == "term-001"

    def test_load_global_missing(self) -> None:
        assert self._store.load_global() is None
