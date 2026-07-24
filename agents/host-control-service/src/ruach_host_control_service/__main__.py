from ruach_agent_common import FoundationSettings, StructuredLogger, run_health_server

from . import HOST_CONTROL_CAPABILITY_STATUS


def main() -> None:
    settings = FoundationSettings.from_environment(
        service_name="ruach-host-control-service",
        default_port=3103,
    )
    logger = StructuredLogger(settings.service_name)
    logger.info("capability_status", {"status": HOST_CONTROL_CAPABILITY_STATUS})
    run_health_server(settings, logger)


if __name__ == "__main__":
    main()
