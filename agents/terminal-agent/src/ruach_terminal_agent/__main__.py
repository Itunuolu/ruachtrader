from ruach_agent_common import FoundationSettings, StructuredLogger, run_health_server

from . import TERMINAL_AGENT_CAPABILITY_STATUS


def main() -> None:
    settings = FoundationSettings.from_environment(
        service_name="ruach-terminal-agent",
        default_port=3101,
    )
    logger = StructuredLogger(settings.service_name)
    logger.info("capability_status", {"status": TERMINAL_AGENT_CAPABILITY_STATUS})
    run_health_server(settings, logger)


if __name__ == "__main__":
    main()
