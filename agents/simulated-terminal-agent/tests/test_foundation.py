from ruach_simulated_terminal_agent import SIMULATION_CAPABILITY_STATUS


def test_simulator_has_no_terminal_behavior() -> None:
    assert SIMULATION_CAPABILITY_STATUS == "simulation-not-implemented"
