from ruach_host_control_service import HOST_CONTROL_CAPABILITY_STATUS


def test_runtime_launch_remains_explicitly_blocked() -> None:
    assert HOST_CONTROL_CAPABILITY_STATUS.endswith("runtime-launch-blocked")
