from ruach_agent_common import FoundationSettings, StructuredLogger, run_health_server

from . import SIMULATION_CAPABILITY_STATUS


def main() -> None:
    settings = FoundationSettings.from_environment(
        service_name="ruach-simulated-terminal-agent",
        default_port=3102,
    )
    logger = StructuredLogger(settings.service_name)
    logger.info("capability_status", {"status": SIMULATION_CAPABILITY_STATUS})
    run_health_server(settings, logger)


if __name__ == "__main__":
    main()
