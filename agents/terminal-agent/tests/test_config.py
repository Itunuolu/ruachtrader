import base64

import pytest
from ruach_terminal_agent.config import AgentSettings


class TestAgentSettings:
    def test_from_environment_minimal(self) -> None:
        env = {
            "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
            "DEPLOYMENT_ROOT": "/var/ruach/deployments",
            "API_BASE_URL": "http://api.ruach.local:3001",
            "HEALTH_PORT": "3101",
        }
        settings = AgentSettings.from_environment(env)
        assert settings.service_name == "ruach-terminal-agent"
        assert settings.health_port == 3101
        assert settings.api_base_url == "http://api.ruach.local:3001"
        assert settings.deployment_root == "/var/ruach/deployments"
        assert settings.machine_identity_path == "/etc/ruach/identity.key"
        assert settings.poll_interval_seconds == 5.0
        assert settings.heartbeat_interval_seconds == 15.0
        assert not settings.host_control_configured

    def test_from_environment_custom(self) -> None:
        env = {
            "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
            "DEPLOYMENT_ROOT": "/var/ruach/deployments",
            "API_BASE_URL": "http://api.ruach.local:3001",
            "POLL_INTERVAL_SECONDS": "10",
            "HEARTBEAT_INTERVAL_SECONDS": "30",
            "MAX_RETRY_ATTEMPTS": "5",
            "AGENT_ID": "agent-win-01",
        }
        settings = AgentSettings.from_environment(env)
        assert settings.poll_interval_seconds == 10.0
        assert settings.heartbeat_interval_seconds == 30.0
        assert settings.max_retry_attempts == 5
        assert settings.agent_id == "agent-win-01"

    def test_missing_deployment_root_raises(self) -> None:
        env = {
            "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
            "API_BASE_URL": "http://api.ruach.local:3001",
        }
        raised = False
        try:
            AgentSettings.from_environment(env)
        except ValueError:
            raised = True
        assert raised

    def test_missing_identity_path_raises(self) -> None:
        env = {
            "DEPLOYMENT_ROOT": "/var/ruach/deployments",
            "API_BASE_URL": "http://api.ruach.local:3001",
        }
        raised = False
        try:
            AgentSettings.from_environment(env)
        except ValueError:
            raised = True
        assert raised

    def test_invalid_api_url_raises(self) -> None:
        env = {
            "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
            "DEPLOYMENT_ROOT": "/var/ruach/deployments",
            "API_BASE_URL": "ftp://bad",
        }
        raised = False
        try:
            AgentSettings.from_environment(env)
        except ValueError:
            raised = True
        assert raised

    def test_production_requires_https_api_transport(self) -> None:
        with pytest.raises(ValueError, match="HTTPS"):
            AgentSettings.from_environment(
                {
                    "NODE_ENV": "production",
                    "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
                    "DEPLOYMENT_ROOT": "/var/ruach/deployments",
                    "API_BASE_URL": "http://api.example.test",
                }
            )

        settings = AgentSettings.from_environment(
            {
                "NODE_ENV": "production",
                "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
                "DEPLOYMENT_ROOT": "/var/ruach/deployments",
                "API_BASE_URL": "https://api.example.test",
            }
        )
        assert settings.api_base_url == "https://api.example.test"

    def test_invalid_port_raises(self) -> None:
        env = {
            "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
            "DEPLOYMENT_ROOT": "/var/ruach/deployments",
            "API_BASE_URL": "http://api.ruach.local:3001",
            "HEALTH_PORT": "99999",
        }
        raised = False
        try:
            AgentSettings.from_environment(env)
        except ValueError:
            raised = True
        assert raised

    def test_complete_host_control_client_configuration_is_secret_safe(self) -> None:
        key = b"h" * 32
        encoded_key = base64.b64encode(key).decode("ascii")
        settings = AgentSettings.from_environment(
            {
                "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
                "DEPLOYMENT_ROOT": "/var/ruach/deployments",
                "HOST_CONTROL_HOST_ID": "cd6546a2-26e6-4d94-91bd-1f0d3c9246be",
                "HOST_CONTROL_AUTH_KEY_BASE64": encoded_key,
                "HOST_CONTROL_APPLOCKER_POLICY_SHA256": "a" * 64,
            }
        )

        assert settings.host_control_configured
        assert settings.host_control_authentication_key == key
        assert encoded_key not in repr(settings)

    def test_partial_or_short_host_control_client_configuration_is_rejected(self) -> None:
        base = {
            "MACHINE_IDENTITY_PATH": "/etc/ruach/identity.key",
            "DEPLOYMENT_ROOT": "/var/ruach/deployments",
            "HOST_CONTROL_HOST_ID": "cd6546a2-26e6-4d94-91bd-1f0d3c9246be",
        }
        with pytest.raises(ValueError, match="incomplete"):
            AgentSettings.from_environment(base)

        with pytest.raises(ValueError, match="decoded length"):
            AgentSettings.from_environment(
                {
                    **base,
                    "HOST_CONTROL_AUTH_KEY_BASE64": base64.b64encode(b"short").decode("ascii"),
                    "HOST_CONTROL_APPLOCKER_POLICY_SHA256": "a" * 64,
                }
            )

        with pytest.raises(ValueError, match="APPLOCKER"):
            AgentSettings.from_environment(
                {
                    **base,
                    "HOST_CONTROL_AUTH_KEY_BASE64": base64.b64encode(b"h" * 32).decode("ascii"),
                    "HOST_CONTROL_APPLOCKER_POLICY_SHA256": "not-a-digest",
                }
            )
