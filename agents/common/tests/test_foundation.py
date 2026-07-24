from __future__ import annotations

from io import StringIO

from ruach_agent_common import FoundationSettings, StructuredLogger, correlation_scope


def test_environment_validation_and_log_redaction() -> None:
    settings = FoundationSettings.from_environment(
        service_name="test-agent",
        default_port=3100,
        source={"HEALTH_PORT": "3100", "LOG_LEVEL": "info"},
    )
    output = StringIO()
    logger = StructuredLogger(settings.service_name, stream=output)

    with correlation_scope("b5d63842-bfed-4a41-88d9-11f4bbfcb71a"):
        logger.info("foundation_test", {"brokerPassword": "sentinel-password"})

    assert settings.health_port == 3100
    assert "sentinel-password" not in output.getvalue()
    assert "[REDACTED]" in output.getvalue()
