# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 0.x     | Yes       |

## Reporting a Vulnerability

RuachTrader is a demo-only trading platform. Report security vulnerabilities
privately so they can be assessed before public disclosure. Do not use public
issues, pull requests, or discussions.

Open a [draft GitHub security advisory](https://github.com/Itunuolu/ruachtrader/security/advisories/new)
and include:

- the issue type and affected path;
- safe reproduction steps and proof of concept, if available;
- the expected impact; and
- a suggested fix, if available.

## Scope

The API, workers, dashboard, mobile application, Python agents, and shared
packages in this repository are in scope. Third-party dependencies and Docker
base images should be reported to their respective maintainers.

## Security Expectations

- This platform supports MT5 demo accounts only. Never connect a real trading
  account.
- Uploaded EA files must be private and isolated by user.
- Every sensitive action must create an audit event.
- Development and test environments must use synthetic credentials.
- Risk-monitoring failure must stop or quarantine the deployment.
- Guaranteed-profitability claims are prohibited.
