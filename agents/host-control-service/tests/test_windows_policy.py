from __future__ import annotations

import os

from ruach_host_control_service import WindowsApplicationControlProbe


def test_all_required_enforced_collections_and_service_are_required(monkeypatch) -> None:
    monkeypatch.setattr(os, "name", "nt")
    observed: list[str] = []

    def collection_status(collection: str) -> tuple[bool, bool]:
        observed.append(collection)
        return True, True

    result = WindowsApplicationControlProbe(
        expected_policy_digest="a" * 64,
        service_running=lambda: True,
        collection_status=collection_status,
        policy_digest=lambda: "a" * 64,
    ).inspect()

    assert result.enforced
    assert observed == ["Exe", "Dll", "Script"]


def test_audit_or_missing_rule_collection_fails_closed(monkeypatch) -> None:
    monkeypatch.setattr(os, "name", "nt")

    def collection_status(collection: str) -> tuple[bool, bool]:
        if collection == "Dll":
            return False, True
        if collection == "Script":
            return True, False
        return True, True

    result = WindowsApplicationControlProbe(
        expected_policy_digest="a" * 64,
        service_running=lambda: True,
        collection_status=collection_status,
        policy_digest=lambda: "a" * 64,
    ).inspect()

    assert not result.enforced
    assert result.enforced_collections == ("Exe", "Script")
    assert result.collections_with_rules == ("Exe", "Dll")


def test_stopped_application_identity_service_fails_closed(monkeypatch) -> None:
    monkeypatch.setattr(os, "name", "nt")
    result = WindowsApplicationControlProbe(
        expected_policy_digest="a" * 64,
        service_running=lambda: False,
        collection_status=lambda collection: (True, True),
        policy_digest=lambda: "a" * 64,
    ).inspect()

    assert not result.enforced


def test_policy_digest_must_match_the_approved_host_image(monkeypatch) -> None:
    monkeypatch.setattr(os, "name", "nt")
    result = WindowsApplicationControlProbe(
        expected_policy_digest="a" * 64,
        service_running=lambda: True,
        collection_status=lambda collection: (True, True),
        policy_digest=lambda: "b" * 64,
    ).inspect()

    assert not result.enforced
    assert not result.policy_digest_verified
