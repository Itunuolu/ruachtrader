from ruach_terminal_agent import TERMINAL_AGENT_CAPABILITY_STATUS


def test_terminal_agent_has_no_mt5_control() -> None:
    assert TERMINAL_AGENT_CAPABILITY_STATUS == "mt5-control-not-implemented"
