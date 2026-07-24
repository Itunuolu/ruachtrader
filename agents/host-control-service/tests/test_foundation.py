from ruach_host_control_service import HOST_CONTROL_CAPABILITY_STATUS


def test_privileged_operations_are_absent() -> None:
    assert HOST_CONTROL_CAPABILITY_STATUS == "privileged-operations-not-implemented"
